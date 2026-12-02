import type {
  AgeRating,
  AuthUser,
  CommentPolicy,
  CommunityComment,
  CommunityPost,
  ContentWarningTag,
  DocumentVisibility,
  LiteraryCategory,
  LiteraryDocument,
  LiteraryReactionKind,
  Folder,
  LibraryImage,
  PublicAuthorProfile,
  PublicFolderCollection,
  PublicLibraryAsset,
  PublishDestination,
} from '../types/escritosia';
import {safeFetchJson} from '../utils/apiClient';
import {getSupabaseClient, isSupabaseConfigured} from './supabaseClient';

/**
 * SERVICIO UNIFICADO DE PERSISTENCIA COMPARTIDA EN LA NUBE (ESCRITOSIA)
 *
 * Centraliza lectura y escritura de TODAS las categorías y espacios compartidos:
 * - El Muro (`muro`)
 * - El Rincón (`rincon`)
 * - Lecturas guardadas (`saved`)
 * - Carpetas / colecciones públicas (`escritosia_public_folders`)
 * - Biblioteca compartida (`escritosia_public_library`)
 * - Comentarios, Me gusta, Guardados, Vistas, Seguidores, Perfiles y Estadísticas
 *
 * ESTRATEGIA DE CONEXIÓN POR CAPAS (sin secretos en el cliente):
 * 1. Backend Express (`/api/community/*`, `/api/folders/...`, `/api/library/...`):
 *    Se usa automáticamente cuando el servidor Node/Express responde JSON válido.
 * 2. Base de datos en la nube externa (para despliegues estáticos como Vercel sin backend Express):
 *    a) Supabase REST API: define `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (NUNCA service_role).
 *       Tablas recomendadas (con RLS activado para aislar borradores privados):
 *         - escritosia_public_posts (id text pk, doc_id text, author_user_id text, destination text, visibility text, payload jsonb, updated_at timestamptz)
 *         - escritosia_public_comments (id text pk, post_id text, author_user_id text, payload jsonb, created_at timestamptz)
 *         - escritosia_public_folders (id text pk, owner_user_id text, payload jsonb, updated_at timestamptz)
 *         - escritosia_public_library (id text pk, owner_user_id text, payload jsonb, created_at timestamptz)
 *    b) Firebase Firestore REST API: define `VITE_FIREBASE_PROJECT_ID` y `VITE_FIREBASE_API_KEY`.
 *       Colecciones recomendadas (con Firestore Security Rules para lectura pública controlada):
 *         - escritosia_public_posts/{postId}
 *         - escritosia_public_comments/{commentId}
 *         - escritosia_public_folders/{folderId}
 *         - escritosia_public_library/{assetId}
 * 3. Caché local + BroadcastChannel (`escritosia_shared_sync`):
 *    Mantiene sincronizadas las pestañas abiertas y el modo sin conexión sin mezclar ni filtrar
 *    nunca borradores privados (`visibility === 'private'`) ni carpetas/imágenes privadas.
 */

export interface AuthorStats {
  totalDocuments: number;
  offlineDocuments: number;
  collaborativeDocuments: number;
  totalWords: number;
  publishedCount: number;
  totalViews: number;
  totalLikes: number;
  totalSaves: number;
  totalComments: number;
  followersCount: number;
}

const LOCAL_POSTS_KEY = 'escritosia_local_community_posts';
const LOCAL_COMMENTS_KEY = 'escritosia_local_community_comments';
const LOCAL_PUBLIC_FOLDERS_KEY = 'escritosia_local_public_folders';
const LOCAL_PUBLIC_LIBRARY_KEY = 'escritosia_local_public_library';
const LOCAL_USER_SAVES_PREFIX = 'escritosia_local_saved_ids_';
const LOCAL_USER_LIKES_PREFIX = 'escritosia_local_liked_ids_';
const LOCAL_USER_REACTIONS_PREFIX = 'escritosia_local_reactions_';
const LOCAL_USER_FOLLOWS_PREFIX = 'escritosia_local_follows_';
const BROADCAST_CHANNEL_NAME = 'escritosia_shared_sync';
const SHARED_IDB_NAME = 'escritosia_shared_public_db';
const SHARED_IDB_VERSION = 1;

export type SharedSyncEvent =
  | {type: 'posts_updated'; at: number}
  | {type: 'folders_updated'; at: number}
  | {type: 'library_updated'; at: number};

function openSharedPublicDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SHARED_IDB_NAME, SHARED_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('posts')) {
          db.createObjectStore('posts', {keyPath: 'id'});
        }
        if (!db.objectStoreNames.contains('comments')) {
          db.createObjectStore('comments', {keyPath: 'id'});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function savePostToSharedIdb(post: CommunityPost): Promise<void> {
  const db = await openSharedPublicDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('posts', 'readwrite');
      tx.objectStore('posts').put(post);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function deletePostFromSharedIdb(docId: string, publishedPostId?: string | null): Promise<void> {
  const db = await openSharedPublicDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('posts', 'readwrite');
      const store = tx.objectStore('posts');
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const rows = (getAllReq.result as CommunityPost[]) ?? [];
        for (const r of rows) {
          if (r.docId === docId || (publishedPostId && r.id === publishedPostId)) {
            store.delete(r.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getAllPostsFromSharedIdb(): Promise<CommunityPost[]> {
  const db = await openSharedPublicDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('posts', 'readonly');
      const req = tx.objectStore('posts').getAll();
      req.onsuccess = () => resolve((req.result as CommunityPost[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function saveCommentToSharedIdb(comment: CommunityComment): Promise<void> {
  const db = await openSharedPublicDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction('comments', 'readwrite');
      tx.objectStore('comments').put(comment);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getCommentsFromSharedIdb(postId: string): Promise<CommunityComment[]> {
  const db = await openSharedPublicDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('comments', 'readonly');
      const req = tx.objectStore('comments').getAll();
      req.onsuccess = () => {
        const rows = ((req.result as CommunityComment[]) ?? [])
          .filter((c) => c.postId === postId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export function getPostShareUrl(postId: string): string {
  if (typeof window === 'undefined') return `/?escrito=${encodeURIComponent(postId)}`;
  return `${window.location.origin}${window.location.pathname}?escrito=${encodeURIComponent(postId)}`;
}

function getFirebaseRestConfig(): {projectId: string; apiKey: string} | null {
  const projectId = ((import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? '').trim();
  const apiKey = ((import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? '').trim();
  if (!projectId || !apiKey) return null;
  return {projectId, apiKey};
}

export function isExternalCloudConfigured(): boolean {
  return Boolean(isSupabaseConfigured() || getFirebaseRestConfig());
}

export function broadcastSharedUpdate(event: SharedSyncEvent): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    ch.postMessage(event);
    ch.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function subscribeSharedUpdates(listener: (event: SharedSyncEvent) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_POSTS_KEY || e.key === LOCAL_COMMENTS_KEY) {
      listener({type: 'posts_updated', at: Date.now()});
    } else if (e.key === LOCAL_PUBLIC_FOLDERS_KEY) {
      listener({type: 'folders_updated', at: Date.now()});
    } else if (e.key === LOCAL_PUBLIC_LIBRARY_KEY) {
      listener({type: 'library_updated', at: Date.now()});
    }
  };
  window.addEventListener('storage', onStorage);

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.onmessage = (e: MessageEvent<SharedSyncEvent>) => {
        if (e.data && typeof e.data.type === 'string') {
          listener(e.data);
        }
      };
    } catch {
      ch = null;
    }
  }

  const supabase = getSupabaseClient();
  const channel = supabase
    ? supabase
        .channel(`escritosia-realtime-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          {event: '*', schema: 'public', table: 'escritosia_public_posts'},
          () => listener({type: 'posts_updated', at: Date.now()})
        )
        .on(
          'postgres_changes',
          {event: '*', schema: 'public', table: 'escritosia_public_comments'},
          () => listener({type: 'posts_updated', at: Date.now()})
        )
        .on(
          'postgres_changes',
          {event: '*', schema: 'public', table: 'escritosia_public_folders'},
          () => listener({type: 'folders_updated', at: Date.now()})
        )
        .on(
          'postgres_changes',
          {event: '*', schema: 'public', table: 'escritosia_public_library'},
          () => listener({type: 'library_updated', at: Date.now()})
        )
        .subscribe()
    : null;

  return () => {
    window.removeEventListener('storage', onStorage);
    if (ch) {
      try {
        ch.close();
      } catch {
        // Ignore
      }
    }
    if (supabase && channel) {
      void supabase.removeChannel(channel);
    }
  };
}

// ---------- Local Cache Helpers (Strict Merge, Never Overwrites Other Categories) ----------

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota failures
  }
}

function getLocalUserIdList(prefix: string, userId: string): string[] {
  const list = readJsonStorage<unknown>(`${prefix}${userId}`, []);
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}

function setLocalUserIdList(prefix: string, userId: string, ids: string[]): void {
  writeJsonStorage(`${prefix}${userId}`, Array.from(new Set(ids)));
}

function mergePostsIntoCache(incomingPosts: CommunityPost[]): void {
  const current = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const map = new Map<string, CommunityPost>();
  for (const p of current) map.set(p.id, p);
  for (const p of incomingPosts) {
    if (isPostPubliclyShareable(p)) {
      map.set(p.id, p);
      void savePostToSharedIdb(p);
    }
  }
  const merged = Array.from(map.values()).sort((a, b) =>
    (b.publishedAt || b.updatedAt).localeCompare(a.publishedAt || a.updatedAt)
  );
  writeJsonStorage(LOCAL_POSTS_KEY, merged);
}

function upsertPostInCache(post: CommunityPost): void {
  // Nunca almacenar borradores privados o sin destino público en la caché compartida
  if (
    post.archived ||
    (post.visibility as string) === 'private' ||
    (post.visibility as string) === 'collaborators' ||
    (post.destination as string) === 'none'
  ) {
    removePostFromCache(post.docId, post.id);
    return;
  }
  const current = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const filtered = current.filter((p) => p.id !== post.id && p.docId !== post.docId);
  filtered.unshift(post);
  filtered.sort((a, b) =>
    (b.publishedAt || b.updatedAt).localeCompare(a.publishedAt || a.updatedAt)
  );
  writeJsonStorage(LOCAL_POSTS_KEY, filtered);
  void savePostToSharedIdb(post);
}

function removePostFromCache(docId: string, publishedPostId?: string | null): void {
  const current = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const filtered = current.filter(
    (p) => p.docId !== docId && (!publishedPostId || p.id !== publishedPostId)
  );
  writeJsonStorage(LOCAL_POSTS_KEY, filtered);
  void deletePostFromSharedIdb(docId, publishedPostId);
}

function syncUserInteractionListsFromServer(userId: string, posts: CommunityPost[]): void {
  const likedIds = getLocalUserIdList(LOCAL_USER_LIKES_PREFIX, userId);
  const savedIds = getLocalUserIdList(LOCAL_USER_SAVES_PREFIX, userId);
  const likedSet = new Set(likedIds);
  const savedSet = new Set(savedIds);

  for (const p of posts) {
    if (p.likedByMe) likedSet.add(p.id);
    else likedSet.delete(p.id);

    if (p.savedByMe) savedSet.add(p.id);
    else savedSet.delete(p.id);
  }

  setLocalUserIdList(LOCAL_USER_LIKES_PREFIX, userId, Array.from(likedSet));
  setLocalUserIdList(LOCAL_USER_SAVES_PREFIX, userId, Array.from(savedSet));
}

function isPostPubliclyShareable(p: CommunityPost): boolean {
  if (p.archived) return false;
  if (p.moderationStatus === 'removed' || p.moderationStatus === 'temp_hidden') return false;
  if ((p.visibility as string) === 'private' || (p.visibility as string) === 'collaborators') {
    return false;
  }
  if ((p.destination as string) === 'none') return false;
  return true;
}

function getViewerReactionMap(userId: string): Record<string, LiteraryReactionKind[]> {
  const raw = readJsonStorage<Record<string, unknown>>(`${LOCAL_USER_REACTIONS_PREFIX}${userId}`, {});
  const out: Record<string, LiteraryReactionKind[]> = {};
  if (raw && typeof raw === 'object') {
    for (const [postId, arr] of Object.entries(raw)) {
      if (Array.isArray(arr)) {
        out[postId] = arr.filter(
          (x): x is LiteraryReactionKind =>
            x === 'inspirador' || x === 'conmovedor' || x === 'aplausos'
        );
      }
    }
  }
  return out;
}

function setViewerReactionMap(userId: string, map: Record<string, LiteraryReactionKind[]>): void {
  writeJsonStorage(`${LOCAL_USER_REACTIONS_PREFIX}${userId}`, map);
}

function filterPostsForViewer(
  posts: CommunityPost[],
  params: {
    viewer: AuthUser | null;
    section: 'muro' | 'rincon' | 'saved' | 'following' | 'explore' | 'all';
    query?: string;
    literaryCategory?: string;
  }
): CommunityPost[] {
  const viewerId = params.viewer?.id ?? 'guest-reader';
  const savedSet = new Set(getLocalUserIdList(LOCAL_USER_SAVES_PREFIX, viewerId));
  const likedSet = new Set(getLocalUserIdList(LOCAL_USER_LIKES_PREFIX, viewerId));
  const followingSet = new Set(getLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, viewerId));
  const reactionMap = getViewerReactionMap(viewerId);
  const q = (params.query ?? '').trim().toLowerCase();
  const catFilter = (params.literaryCategory ?? '').trim();

  return posts
    .filter((p) => {
      if (!isPostPubliclyShareable(p)) return false;
      if (p.visibility === 'followers') {
        if (!params.viewer) return false;
        if (p.authorUserId !== params.viewer.id && !followingSet.has(p.authorUserId)) {
          return false;
        }
      }
      if (params.section === 'explore') {
        if (p.visibility !== 'public' && (!params.viewer || p.authorUserId !== params.viewer.id)) {
          return false;
        }
      }
      const isSaved =
        savedSet.has(p.id) || (Boolean(params.viewer) && p.authorUserId === params.viewer!.id && p.savedByMe);
      if (params.section === 'saved' && !isSaved) return false;
      if (params.section === 'muro' && p.destination !== 'muro') return false;
      if (params.section === 'rincon' && p.destination !== 'rincon') return false;
      if (
        params.section === 'following' &&
        (!params.viewer || (p.authorUserId !== params.viewer.id && !followingSet.has(p.authorUserId)))
      ) {
        return false;
      }
      if (catFilter && catFilter !== 'Todos') {
        const postCat = p.literaryCategory || 'Escrito';
        if (postCat !== catFilter) return false;
      }
      if (q) {
        const hay = `${p.title} ${p.authorName} ${p.excerpt} ${p.literaryCategory || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => ({
      ...p,
      literaryCategory: p.literaryCategory || 'Escrito',
      likedByMe: likedSet.has(p.id),
      savedByMe: savedSet.has(p.id),
      myReactions: reactionMap[p.id] ?? p.myReactions ?? [],
      ageRestrictedForViewer: params.viewer
        ? params.viewer.isMinor &&
          (p.ageRating === '18+' || (params.viewer.ageBracket === 'under-13' && p.ageRating !== 'ATP'))
        : p.ageRating === '18+',
    }));
}

// ---------- External Cloud Adapters (Supabase SDK & Firestore REST) ----------

interface SupabasePublicPostRow {
  id: string;
  doc_id?: string | null;
  author_user_id: string;
  author_name?: string | null;
  title?: string | null;
  excerpt?: string | null;
  content?: string | null;
  cover_image_url?: string | null;
  destination?: string | null;
  literary_category?: string | null;
  visibility?: string | null;
  comment_policy?: string | null;
  age_rating?: string | null;
  content_warnings?: ContentWarningTag[] | null;
  collaborators?: CommunityPost['collaborators'] | null;
  archived?: boolean | null;
  moderation_status?: string | null;
  likes_count?: number | null;
  saves_count?: number | null;
  views_count?: number | null;
  comments_count?: number | null;
  payload?: CommunityPost | null;
  published_at?: string | null;
  updated_at?: string | null;
}

const PUBLIC_POST_SELECT =
  'id, doc_id, author_user_id, author_name, title, excerpt, content, cover_image_url, destination, literary_category, visibility, comment_policy, age_rating, content_warnings, collaborators, archived, moderation_status, likes_count, saves_count, views_count, comments_count, payload, published_at, updated_at';

function mapRowToCommunityPost(row: SupabasePublicPostRow): CommunityPost {
  const base = (row.payload ?? {}) as Partial<CommunityPost>;
  const ageRating =
    row.age_rating === '13+' || row.age_rating === '16+' || row.age_rating === '18+'
      ? row.age_rating
      : base.ageRating ?? 'ATP';
  const contentWarnings = Array.isArray(row.content_warnings)
    ? row.content_warnings
    : Array.isArray(base.contentWarnings)
      ? base.contentWarnings
      : [];
  const collaborators = Array.isArray(row.collaborators)
    ? row.collaborators
    : Array.isArray(base.collaborators)
      ? base.collaborators
      : [];
  const publishedAt = row.published_at || base.publishedAt || row.updated_at || new Date().toISOString();
  const updatedAt = row.updated_at || base.updatedAt || publishedAt;

  return {
    ...base,
    id: row.id,
    docId: row.doc_id || base.docId || row.id,
    authorUserId: row.author_user_id || base.authorUserId || '',
    authorName: row.author_name || base.authorName || 'Autor de ESCRITOSIA',
    collaborators,
    title: row.title || base.title || 'Escrito sin título',
    excerpt: row.excerpt ?? base.excerpt ?? '',
    content: row.content ?? base.content ?? '',
    coverImageUrl: row.cover_image_url !== undefined ? row.cover_image_url : base.coverImageUrl ?? null,
    destination: row.destination === 'rincon' ? 'rincon' : base.destination === 'rincon' ? 'rincon' : 'muro',
    literaryCategory: (row.literary_category as LiteraryCategory) || base.literaryCategory || 'Escrito',
    visibility: row.visibility === 'followers' ? 'followers' : 'public',
    commentPolicy:
      row.comment_policy === 'followers' || row.comment_policy === 'none'
        ? row.comment_policy
        : base.commentPolicy ?? 'everyone',
    ageRating,
    contentWarnings,
    contentCategory:
      contentWarnings.length > 0 || ageRating === '16+' || ageRating === '18+'
        ? 'restringido'
        : base.contentCategory ?? 'permitido',
    likesCount: typeof row.likes_count === 'number' ? row.likes_count : base.likesCount ?? 0,
    likedByMe: Boolean(base.likedByMe),
    reactions: base.reactions ?? {},
    myReactions: base.myReactions ?? [],
    savedByMe: Boolean(base.savedByMe),
    savesCount: typeof row.saves_count === 'number' ? row.saves_count : base.savesCount ?? 0,
    viewsCount: typeof row.views_count === 'number' ? row.views_count : base.viewsCount ?? 0,
    commentsCount: typeof row.comments_count === 'number' ? row.comments_count : base.commentsCount ?? 0,
    archived: Boolean(row.archived ?? base.archived ?? false),
    moderationStatus:
      (row.moderation_status as CommunityPost['moderationStatus']) || base.moderationStatus || 'ok',
    publishedAt,
    updatedAt,
  };
}

function toFirestoreJsonDoc(obj: unknown): {fields: Record<string, unknown>} {
  return {
    fields: {
      payloadJson: {stringValue: JSON.stringify(obj)},
      updatedAt: {stringValue: new Date().toISOString()},
    },
  };
}

function fromFirestoreJsonDoc<T>(doc: {fields?: {payloadJson?: {stringValue?: string}}}): T | null {
  const raw = doc?.fields?.payloadJson?.stringValue;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function firestoreListCollection<T>(collection: string): Promise<T[] | null> {
  const cfg = getFirebaseRestConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/${collection}?key=${encodeURIComponent(cfg.apiKey)}&pageSize=200`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      documents?: Array<{fields?: {payloadJson?: {stringValue?: string}}}>;
    };
    return (data.documents ?? [])
      .map((d) => fromFirestoreJsonDoc<T>(d))
      .filter((x): x is T => Boolean(x));
  } catch {
    return null;
  }
}

async function firestoreUpsertDoc(collection: string, id: string, obj: unknown): Promise<boolean> {
  const cfg = getFirebaseRestConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/${collection}/${encodeURIComponent(id)}?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(toFirestoreJsonDoc(obj)),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function firestoreDeleteDoc(collection: string, id: string): Promise<void> {
  const cfg = getFirebaseRestConfig();
  if (!cfg) return;
  try {
    await fetch(
      `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/${collection}/${encodeURIComponent(id)}?key=${encodeURIComponent(cfg.apiKey)}`,
      {method: 'DELETE'}
    );
  } catch {
    // Ignore
  }
}

async function mirrorPostToExternalCloud(
  post: CommunityPost
): Promise<{ok: boolean; error?: string}> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const {data: authData} = await supabase.auth.getUser().catch(() => ({data: {user: null}}));
    const resolvedAuthorId = authData?.user?.id || post.authorUserId;
    const {error} = await supabase.from('escritosia_public_posts').upsert(
      {
        id: post.id,
        doc_id: post.docId,
        author_user_id: resolvedAuthorId,
        author_name: post.authorName,
        title: post.title,
        excerpt: post.excerpt,
        content: post.content,
        cover_image_url: post.coverImageUrl,
        destination: post.destination,
        literary_category: post.literaryCategory || 'Escrito',
        visibility: post.visibility,
        comment_policy: post.commentPolicy,
        age_rating: post.ageRating,
        content_warnings: post.contentWarnings ?? [],
        collaborators: post.collaborators ?? [],
        archived: Boolean(post.archived),
        moderation_status: post.moderationStatus || 'ok',
        likes_count: post.likesCount ?? 0,
        saves_count: post.savesCount ?? 0,
        views_count: post.viewsCount ?? 0,
        comments_count: post.commentsCount ?? 0,
        payload: {
          ...post,
          authorUserId: resolvedAuthorId,
        },
        published_at: post.publishedAt,
        updated_at: post.updatedAt,
      },
      {onConflict: 'id'}
    );
    if (error) {
      return {ok: false, error: error.message};
    }
    return {ok: true};
  }
  if (getFirebaseRestConfig()) {
    const ok = await firestoreUpsertDoc('escritosia_public_posts', post.id, post);
    return {ok};
  }
  return {ok: false};
}

async function removePostFromExternalCloud(postId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.from('escritosia_public_posts').delete().eq('id', postId);
  }
  if (getFirebaseRestConfig()) {
    await firestoreDeleteDoc('escritosia_public_posts', postId);
  }
}

async function fetchPostsFromExternalCloud(): Promise<CommunityPost[] | null> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const {data, error} = await supabase
      .from('escritosia_public_posts')
      .select(PUBLIC_POST_SELECT)
      .eq('archived', false)
      .order('published_at', {ascending: false})
      .limit(200);
    if (!error && Array.isArray(data)) {
      return (data as SupabasePublicPostRow[]).map(mapRowToCommunityPost);
    }
  }
  if (getFirebaseRestConfig()) {
    return firestoreListCollection<CommunityPost>('escritosia_public_posts');
  }
  return null;
}

async function updateSupabasePostMetric(
  postId: string,
  metric: 'likes' | 'saves' | 'views' | 'comments',
  delta: number
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  try {
    await supabase.rpc('escritosia_update_post_metric', {
      p_post_id: postId,
      p_metric: metric,
      p_delta: delta,
    });
  } catch {
    // Ignore metric RPC failures if schema hasn't been executed yet
  }
}

// ---------- Unified Public API: Community Posts (Muro, El Rincón, Guardados) ----------

export async function publishDocumentToSharedCloud(params: {
  authToken: string;
  currentUser: AuthUser;
  doc: LiteraryDocument;
  coverImageUrl: string | null;
  destination: PublishDestination;
  literaryCategory?: LiteraryCategory;
  visibility: DocumentVisibility;
  commentPolicy: CommentPolicy;
  ageRating: AgeRating;
  contentWarnings: ContentWarningTag[];
  archived: boolean;
  isOnline: boolean;
}): Promise<{
  ok: boolean;
  source: 'server' | 'cloud' | 'local';
  document?: LiteraryDocument;
  post?: CommunityPost | null;
  error?: string;
}> {
  const {
    authToken,
    currentUser,
    doc,
    coverImageUrl,
    destination,
    literaryCategory = doc.literaryCategory ?? 'Escrito',
    commentPolicy,
    contentWarnings,
    archived,
    isOnline,
  } = params;

  let visibility = params.visibility;
  const ageRating = params.ageRating;
  if (currentUser.isMinor) {
    if (ageRating === '18+') {
      return {
        ok: false,
        source: 'local',
        error: 'Las cuentas declaradas como menores de edad no pueden publicar contenido clasificado como 18+.',
      };
    }
    if (currentUser.ageBracket === 'under-13' && visibility === 'public') {
      visibility = 'followers';
    }
  }

  const shouldBeShared =
    destination !== 'none' &&
    (visibility === 'public' || visibility === 'followers') &&
    !archived;

  // 1. Primary Express backend (solo si el servidor está disponible en este entorno)
  if (isOnline) {
    const result = await safeFetchJson<{
      document?: LiteraryDocument;
      post?: CommunityPost | null;
      error?: string;
    }>('/api/community/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        docId: doc.id,
        destination,
        literaryCategory,
        visibility,
        commentPolicy,
        ageRating,
        contentWarnings,
        archived,
      }),
    });

    if (result.ok && result.data?.document) {
      const serverDoc: LiteraryDocument = {
        ...result.data.document,
        literaryCategory,
      };
      const serverPost = result.data.post
        ? {...result.data.post, literaryCategory: result.data.post.literaryCategory || literaryCategory}
        : null;
      if (serverPost) {
        upsertPostInCache(serverPost);
        void mirrorPostToExternalCloud(serverPost);
      } else {
        removePostFromCache(doc.id, doc.publishedPostId);
        if (doc.publishedPostId) void removePostFromExternalCloud(doc.publishedPostId);
      }
      broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
      return {
        ok: true,
        source: 'server',
        document: serverDoc,
        post: serverPost,
      };
    }

    // Real backend validation / moderation / permission error (do not mask as success)
    if (!result.isHtmlFallback && result.status !== 404 && result.status !== 0) {
      return {
        ok: false,
        source: 'server',
        error: result.error || 'No se pudo publicar la obra en el servidor.',
      };
    }
  }

  // 2. Static deployment / browser shared storage (localStorage + IndexedDB) & optional external cloud
  const existingPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const existingPost = existingPosts.find(
    (p) => p.docId === doc.id || (doc.publishedPostId && p.id === doc.publishedPostId)
  );

  if (!shouldBeShared) {
    const targetPostId = doc.publishedPostId || existingPost?.id;
    removePostFromCache(doc.id, targetPostId);
    if (isOnline && targetPostId) {
      await removePostFromExternalCloud(targetPostId);
    }
    broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
    return {
      ok: true,
      source: isExternalCloudConfigured() ? 'cloud' : 'local',
      document: {
        ...doc,
        publishDestination: destination === 'none' ? 'none' : doc.publishDestination,
        literaryCategory,
        visibility,
        commentPolicy,
        ageRating,
        contentWarnings,
        archived,
        publishedPostId:
          visibility === 'private' || visibility === 'collaborators' || destination === 'none'
            ? null
            : doc.publishedPostId,
      },
      post: null,
    };
  }

  const nowIso = new Date().toISOString();
  const postId = doc.publishedPostId || existingPost?.id || `post-shared-${doc.id}`;
  const postItem: CommunityPost = {
    id: postId,
    docId: doc.id,
    authorUserId: currentUser.id,
    authorName: currentUser.authorName,
    collaborators: (doc.collaborators || []).map((c) => ({
      userId: c.userId,
      authorName: c.authorName,
      role: c.role,
    })),
    title: doc.title.trim() || 'Escrito sin título',
    excerpt: doc.content.trim().slice(0, 280) || 'Sin contenido aún.',
    content: doc.content,
    coverImageUrl: coverImageUrl ?? existingPost?.coverImageUrl ?? null,
    destination: destination as 'muro' | 'rincon',
    literaryCategory,
    visibility: visibility as 'public' | 'followers',
    commentPolicy,
    ageRating,
    contentWarnings,
    contentCategory:
      contentWarnings.length > 0 || ageRating === '16+' || ageRating === '18+'
        ? 'restringido'
        : 'permitido',
    likesCount: existingPost?.likesCount ?? 0,
    likedByMe: existingPost?.likedByMe ?? false,
    reactions: existingPost?.reactions ?? {},
    myReactions: existingPost?.myReactions ?? [],
    savedByMe: existingPost?.savedByMe ?? false,
    savesCount: existingPost?.savesCount ?? 0,
    viewsCount: existingPost?.viewsCount ?? 0,
    commentsCount: existingPost?.commentsCount ?? 0,
    archived: false,
    moderationStatus: 'ok',
    publishedAt: existingPost?.publishedAt ?? nowIso,
    updatedAt: nowIso,
  };

  upsertPostInCache(postItem);
  let syncedToCloud = false;
  if (isOnline && isExternalCloudConfigured()) {
    const cloudRes = await mirrorPostToExternalCloud(postItem);
    syncedToCloud = cloudRes.ok;
    if (!cloudRes.ok && isSupabaseConfigured()) {
      return {
        ok: false,
        source: 'cloud',
        error:
          cloudRes.error ||
          'No se pudo guardar la publicación en Supabase. Verifica que hayas ejecutado el SQL de tablas y políticas públicas.',
      };
    }
  }
  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});

  return {
    ok: true,
    source: syncedToCloud ? 'cloud' : 'local',
    document: {
      ...doc,
      ownerUserId: currentUser.id,
      ownerAuthorName: currentUser.authorName,
      publishDestination: destination,
      literaryCategory,
      visibility,
      commentPolicy,
      ageRating,
      contentWarnings,
      archived: false,
      publishedPostId: postId,
    },
    post: postItem,
  };
}

export async function fetchCommunityFeedShared(params: {
  authToken?: string | null;
  currentUser: AuthUser | null;
  section: 'muro' | 'rincon' | 'saved' | 'following' | 'explore';
  query: string;
  literaryCategory?: string;
  isOnline: boolean;
}): Promise<{posts: CommunityPost[]; source: 'server' | 'cloud' | 'local'}> {
  if (params.isOnline && params.authToken && params.section !== 'explore') {
    const qs = new URLSearchParams({
      section: params.section,
      q: params.query.trim(),
    });
    const result = await safeFetchJson<{posts?: CommunityPost[]}>(
      `/api/community/feed?${qs.toString()}`,
      {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && Array.isArray(result.data?.posts)) {
      if (params.currentUser) {
        syncUserInteractionListsFromServer(params.currentUser.id, result.data.posts);
      }
      mergePostsIntoCache(result.data.posts);
      return {
        posts: filterPostsForViewer(result.data.posts, {
          viewer: params.currentUser,
          section: params.section,
          query: params.query,
          literaryCategory: params.literaryCategory,
        }),
        source: 'server',
      };
    }
  }

  if (params.isOnline && params.authToken && params.section === 'explore') {
    const [muroRes, rinconRes] = await Promise.all([
      safeFetchJson<{posts?: CommunityPost[]}>('/api/community/feed?section=muro', {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }),
      safeFetchJson<{posts?: CommunityPost[]}>('/api/community/feed?section=rincon', {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }),
    ]);
    if (muroRes.ok || rinconRes.ok) {
      const combined = [...(muroRes.data?.posts ?? []), ...(rinconRes.data?.posts ?? [])];
      if (params.currentUser) {
        syncUserInteractionListsFromServer(params.currentUser.id, combined);
      }
      mergePostsIntoCache(combined);
      const localAfterMerge = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
      return {
        posts: filterPostsForViewer(localAfterMerge, {
          viewer: params.currentUser,
          section: 'explore',
          query: params.query,
          literaryCategory: params.literaryCategory,
        }),
        source: 'server',
      };
    }
  }

  if (params.isOnline && isExternalCloudConfigured()) {
    const cloudPosts = await fetchPostsFromExternalCloud();
    if (cloudPosts) {
      const cleanCloudPosts = cloudPosts
        .filter(isPostPubliclyShareable)
        .sort((a, b) => (b.publishedAt || b.updatedAt).localeCompare(a.publishedAt || a.updatedAt));
      writeJsonStorage(LOCAL_POSTS_KEY, cleanCloudPosts);
      for (const p of cleanCloudPosts) {
        void savePostToSharedIdb(p);
      }
      return {
        posts: filterPostsForViewer(cleanCloudPosts, {
          viewer: params.currentUser,
          section: params.section,
          query: params.query,
          literaryCategory: params.literaryCategory,
        }),
        source: 'cloud',
      };
    }
  }

  let localPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  if (localPosts.length === 0) {
    const idbPosts = await getAllPostsFromSharedIdb();
    if (idbPosts.length > 0) {
      localPosts = idbPosts.filter(isPostPubliclyShareable);
      mergePostsIntoCache(localPosts);
    }
  }
  return {
    posts: filterPostsForViewer(localPosts, {
      viewer: params.currentUser,
      section: params.section,
      query: params.query,
      literaryCategory: params.literaryCategory,
    }),
    source: 'local',
  };
}

export async function fetchCommunityPostDetailShared(params: {
  authToken?: string | null;
  postId: string;
  isOnline: boolean;
}): Promise<{post?: CommunityPost; comments?: CommunityComment[]}> {
  if (params.isOnline && params.authToken) {
    const result = await safeFetchJson<{post?: CommunityPost; comments?: CommunityComment[]}>(
      `/api/community/posts/${params.postId}`,
      {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && result.data?.post) {
      upsertPostInCache(result.data.post);
      if (Array.isArray(result.data.comments)) {
        const allComments = readJsonStorage<Record<string, CommunityComment[]>>(LOCAL_COMMENTS_KEY, {});
        allComments[params.postId] = result.data.comments;
        writeJsonStorage(LOCAL_COMMENTS_KEY, allComments);
        for (const c of result.data.comments) {
          void saveCommentToSharedIdb(c);
        }
      }
      return result.data;
    }
  }

  if (params.isOnline && isExternalCloudConfigured()) {
    const supabase = getSupabaseClient();
    if (supabase) {
      const [{data: postRow}, {data: commentRows}] = await Promise.all([
        supabase
          .from('escritosia_public_posts')
          .select(PUBLIC_POST_SELECT)
          .eq('id', params.postId)
          .maybeSingle(),
        supabase
          .from('escritosia_public_comments')
          .select('id, post_id, author_user_id, author_name, content, payload, created_at')
          .eq('post_id', params.postId)
          .order('created_at', {ascending: true}),
      ]);

      let post = postRow ? mapRowToCommunityPost(postRow as SupabasePublicPostRow) : undefined;
      if (!post) {
        post = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
      }
      if (post && isPostPubliclyShareable(post)) {
        upsertPostInCache(post);
        void updateSupabasePostMetric(params.postId, 'views', 1);
      } else {
        post = undefined;
      }

      const comments: CommunityComment[] = Array.isArray(commentRows)
        ? commentRows.map((r) => {
            const p = (r.payload ?? {}) as Partial<CommunityComment>;
            return {
              id: r.id,
              postId: r.post_id,
              authorUserId: r.author_user_id,
              authorName: r.author_name,
              content: r.content,
              createdAt: r.created_at,
              moderationStatus: p.moderationStatus ?? 'ok',
            };
          })
        : [];
      const allComments = readJsonStorage<Record<string, CommunityComment[]>>(LOCAL_COMMENTS_KEY, {});
      allComments[params.postId] = comments;
      writeJsonStorage(LOCAL_COMMENTS_KEY, allComments);
      return {post, comments};
    } else if (getFirebaseRestConfig()) {
      const allComments = await firestoreListCollection<CommunityComment>('escritosia_public_comments');
      if (allComments) {
        const postComments = allComments
          .filter((c) => c.postId === params.postId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        let cached = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
        if (!cached) {
          const cloudPosts = await fetchPostsFromExternalCloud();
          cached = cloudPosts?.find((p) => p.id === params.postId && isPostPubliclyShareable(p));
          if (cached) upsertPostInCache(cached);
        }
        return {post: cached, comments: postComments};
      }
    }
  }

  const allComments = readJsonStorage<Record<string, CommunityComment[]>>(LOCAL_COMMENTS_KEY, {});
  let comments = allComments[params.postId] ?? [];
  if (comments.length === 0) {
    const idbComments = await getCommentsFromSharedIdb(params.postId);
    if (idbComments.length > 0) {
      comments = idbComments;
      allComments[params.postId] = comments;
      writeJsonStorage(LOCAL_COMMENTS_KEY, allComments);
    }
  }

  let cachedPost = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find(
    (p) => p.id === params.postId
  );
  if (!cachedPost) {
    const idbPosts = await getAllPostsFromSharedIdb();
    const found = idbPosts.find((p) => p.id === params.postId && isPostPubliclyShareable(p));
    if (found) {
      cachedPost = found;
      upsertPostInCache(found);
    }
  }

  if (cachedPost && isPostPubliclyShareable(cachedPost)) {
    const incremented: CommunityPost = {
      ...cachedPost,
      viewsCount: (cachedPost.viewsCount ?? 0) + 1,
    };
    upsertPostInCache(incremented);
    cachedPost = incremented;
  }

  return {
    post: cachedPost && isPostPubliclyShareable(cachedPost) ? cachedPost : undefined,
    comments,
  };
}

export async function toggleLikeShared(params: {
  authToken?: string | null;
  currentUser: AuthUser | null;
  postId: string;
  isOnline: boolean;
}): Promise<CommunityPost | null> {
  const viewerId = params.currentUser?.id ?? 'guest-reader';
  const likedIds = getLocalUserIdList(LOCAL_USER_LIKES_PREFIX, viewerId);
  const alreadyLiked = likedIds.includes(params.postId);
  const nextLikedIds = alreadyLiked
    ? likedIds.filter((id) => id !== params.postId)
    : [...likedIds, params.postId];
  setLocalUserIdList(LOCAL_USER_LIKES_PREFIX, viewerId, nextLikedIds);

  const posts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const target = posts.find((p) => p.id === params.postId);
  if (target) {
    const updated: CommunityPost = {
      ...target,
      likedByMe: !alreadyLiked,
      likesCount: alreadyLiked ? Math.max(0, target.likesCount - 1) : target.likesCount + 1,
    };
    upsertPostInCache(updated);
  }

  if (params.isOnline && params.authToken) {
    const result = await safeFetchJson<{post?: CommunityPost; error?: string}>(
      `/api/community/posts/${params.postId}/like`,
      {
        method: 'POST',
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && result.data?.post) {
      upsertPostInCache(result.data.post);
      if (isExternalCloudConfigured()) {
        void mirrorPostToExternalCloud(result.data.post);
      }
      broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
      return result.data.post;
    }
    if (!result.isHtmlFallback && result.status !== 404 && result.status !== 0) {
      setLocalUserIdList(LOCAL_USER_LIKES_PREFIX, viewerId, likedIds);
      if (target) upsertPostInCache(target);
      return target ?? null;
    }
  }

  if (params.isOnline && isSupabaseConfigured()) {
    await updateSupabasePostMetric(params.postId, 'likes', alreadyLiked ? -1 : 1);
  } else if (params.isOnline && getFirebaseRestConfig()) {
    const updated = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
    if (updated) await mirrorPostToExternalCloud(updated);
  }

  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId) ?? null;
}

export async function toggleReactionShared(params: {
  currentUser: AuthUser | null;
  postId: string;
  reaction: LiteraryReactionKind;
  isOnline: boolean;
}): Promise<CommunityPost | null> {
  const viewerId = params.currentUser?.id ?? 'guest-reader';
  const reactionMap = getViewerReactionMap(viewerId);
  const currentForPost = reactionMap[params.postId] ?? [];
  const hasReacted = currentForPost.includes(params.reaction);
  const nextForPost = hasReacted
    ? currentForPost.filter((r) => r !== params.reaction)
    : [...currentForPost, params.reaction];
  reactionMap[params.postId] = nextForPost;
  setViewerReactionMap(viewerId, reactionMap);

  const posts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const target = posts.find((p) => p.id === params.postId);
  if (!target) return null;

  const currentCounts = target.reactions ?? {};
  const prevCount = currentCounts[params.reaction] ?? 0;
  const updated: CommunityPost = {
    ...target,
    reactions: {
      ...currentCounts,
      [params.reaction]: hasReacted ? Math.max(0, prevCount - 1) : prevCount + 1,
    },
    myReactions: nextForPost,
  };
  upsertPostInCache(updated);
  if (
    params.isOnline &&
    isExternalCloudConfigured() &&
    (!isSupabaseConfigured() || (params.currentUser && target.authorUserId === params.currentUser.id))
  ) {
    void mirrorPostToExternalCloud(updated);
  }
  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return updated;
}

export async function toggleSaveShared(params: {
  authToken?: string | null;
  currentUser: AuthUser | null;
  postId: string;
  isOnline: boolean;
}): Promise<CommunityPost | null> {
  const viewerId = params.currentUser?.id ?? 'guest-reader';
  const savedIds = getLocalUserIdList(LOCAL_USER_SAVES_PREFIX, viewerId);
  const alreadySaved = savedIds.includes(params.postId);
  const nextSavedIds = alreadySaved
    ? savedIds.filter((id) => id !== params.postId)
    : [params.postId, ...savedIds];
  setLocalUserIdList(LOCAL_USER_SAVES_PREFIX, viewerId, nextSavedIds);

  const posts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const target = posts.find((p) => p.id === params.postId);
  if (target) {
    const updated: CommunityPost = {
      ...target,
      savedByMe: !alreadySaved,
      savesCount: alreadySaved ? Math.max(0, target.savesCount - 1) : target.savesCount + 1,
    };
    upsertPostInCache(updated);
  }

  if (params.isOnline && params.authToken) {
    const result = await safeFetchJson<{post?: CommunityPost; error?: string}>(
      `/api/community/posts/${params.postId}/save`,
      {
        method: 'POST',
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && result.data?.post) {
      upsertPostInCache(result.data.post);
      if (isExternalCloudConfigured()) {
        void mirrorPostToExternalCloud(result.data.post);
      }
      broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
      return result.data.post;
    }
    if (!result.isHtmlFallback && result.status !== 404 && result.status !== 0) {
      setLocalUserIdList(LOCAL_USER_SAVES_PREFIX, viewerId, savedIds);
      if (target) upsertPostInCache(target);
      return target ?? null;
    }
  }

  if (params.isOnline && isSupabaseConfigured()) {
    await updateSupabasePostMetric(params.postId, 'saves', alreadySaved ? -1 : 1);
  } else if (params.isOnline && getFirebaseRestConfig()) {
    const updated = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
    if (updated) await mirrorPostToExternalCloud(updated);
  }

  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId) ?? null;
}

export async function addCommentShared(params: {
  authToken?: string | null;
  currentUser: AuthUser | null;
  guestAuthorName?: string;
  postId: string;
  content: string;
  isOnline: boolean;
}): Promise<{comment: CommunityComment; fromServer: boolean}> {
  const trimmed = params.content.trim();
  const resolvedName =
    params.currentUser?.authorName || (params.guestAuthorName ?? '').trim() || 'Lector/a invitado';
  const resolvedUserId = params.currentUser?.id ?? 'guest-reader';

  const localComment: CommunityComment = {
    id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    postId: params.postId,
    authorUserId: resolvedUserId,
    authorName: resolvedName,
    content: trimmed,
    createdAt: new Date().toISOString(),
    moderationStatus: 'ok',
  };

  if (params.isOnline && params.authToken) {
    const result = await safeFetchJson<{comment?: CommunityComment; error?: string}>(
      `/api/community/posts/${params.postId}/comments`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.authToken}`,
        },
        body: JSON.stringify({content: trimmed}),
      }
    );
    if (result.ok && result.data?.comment) {
      const allComments = readJsonStorage<Record<string, CommunityComment[]>>(LOCAL_COMMENTS_KEY, {});
      allComments[params.postId] = [...(allComments[params.postId] ?? []), result.data.comment];
      writeJsonStorage(LOCAL_COMMENTS_KEY, allComments);
      void saveCommentToSharedIdb(result.data.comment);
      const posts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
      const cachedPost = posts.find((p) => p.id === params.postId);
      if (cachedPost) {
        upsertPostInCache({...cachedPost, commentsCount: cachedPost.commentsCount + 1});
      }
      broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
      return {comment: result.data.comment, fromServer: true};
    }
    if (!result.isHtmlFallback && result.status !== 404 && result.status !== 0) {
      throw new Error(result.error || 'No se pudo publicar el comentario.');
    }
  }

  const allComments = readJsonStorage<Record<string, CommunityComment[]>>(LOCAL_COMMENTS_KEY, {});
  allComments[params.postId] = [...(allComments[params.postId] ?? []), localComment];
  writeJsonStorage(LOCAL_COMMENTS_KEY, allComments);
  void saveCommentToSharedIdb(localComment);

  const posts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const target = posts.find((p) => p.id === params.postId);
  if (target) {
    const updated = {...target, commentsCount: target.commentsCount + 1};
    upsertPostInCache(updated);
  }

  let savedToCloud = false;
  if (params.isOnline) {
    const supabase = getSupabaseClient();
    if (supabase) {
      const {error} = await supabase.from('escritosia_public_comments').insert({
        id: localComment.id,
        post_id: localComment.postId,
        author_user_id: localComment.authorUserId,
        author_name: localComment.authorName,
        content: localComment.content,
        payload: localComment,
        created_at: localComment.createdAt,
      });
      if (!error) {
        savedToCloud = true;
        await updateSupabasePostMetric(params.postId, 'comments', 1);
      }
    } else if (getFirebaseRestConfig()) {
      await firestoreUpsertDoc('escritosia_public_comments', localComment.id, localComment);
      if (target) {
        await mirrorPostToExternalCloud({...target, commentsCount: target.commentsCount + 1});
      }
      savedToCloud = true;
    }
  }

  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return {comment: localComment, fromServer: savedToCloud};
}

export async function fetchAuthorProfileShared(params: {
  authToken: string;
  targetUserId: string;
  currentUser: AuthUser;
  isOnline: boolean;
}): Promise<PublicAuthorProfile | null> {
  if (params.isOnline) {
    const result = await safeFetchJson<{profile?: PublicAuthorProfile}>(
      `/api/community/profiles/${params.targetUserId}`,
      {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && result.data?.profile) {
      return result.data.profile;
    }
  }

  const supabase = getSupabaseClient();
  if (params.isOnline && supabase) {
    try {
      const [{data: prof}, {data: postRows}] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, author_name, bio, is_minor, privacy_settings')
          .eq('id', params.targetUserId)
          .maybeSingle(),
        supabase
          .from('escritosia_public_posts')
          .select(PUBLIC_POST_SELECT)
          .eq('author_user_id', params.targetUserId)
          .eq('archived', false)
          .order('published_at', {ascending: false}),
      ]);

      const authorPosts = Array.isArray(postRows)
        ? (postRows as SupabasePublicPostRow[]).map(mapRowToCommunityPost).filter(isPostPubliclyShareable)
        : [];
      const followingSet = new Set(getLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.currentUser.id));
      const authorName =
        (prof?.author_name as string | undefined) ||
        authorPosts[0]?.authorName ||
        'Autor de ESCRITOSIA';

      return {
        id: params.targetUserId,
        authorName,
        bio: (prof?.bio as string | undefined) ?? '',
        isMinor: Boolean(prof?.is_minor),
        followersCount: followingSet.has(params.targetUserId) ? 1 : 0,
        followingCount: 0,
        isFollowing: followingSet.has(params.targetUserId),
        isBlocked: false,
        isMuted: false,
        profileVisibility:
          (prof?.privacy_settings as {profileVisibility?: 'public' | 'community' | 'private'} | undefined)
            ?.profileVisibility ?? 'community',
        restrictedByPrivacy: false,
        posts: authorPosts,
        stats: {
          totalViews: authorPosts.reduce((s, p) => s + p.viewsCount, 0),
          totalLikes: authorPosts.reduce((s, p) => s + p.likesCount, 0),
          totalSaves: authorPosts.reduce((s, p) => s + p.savesCount, 0),
          totalPosts: authorPosts.length,
        },
      };
    } catch {
      // Fallback below
    }
  }

  const localPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).filter(
    (p) => p.authorUserId === params.targetUserId && !p.archived && p.moderationStatus === 'ok'
  );
  const followingSet = new Set(getLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.currentUser.id));
  const firstAuthor = localPosts[0]?.authorName ?? 'Autor de ESCRITOSIA';

  return {
    id: params.targetUserId,
    authorName: firstAuthor,
    bio: '',
    isMinor: false,
    followersCount: followingSet.has(params.targetUserId) ? 1 : 0,
    followingCount: 0,
    isFollowing: followingSet.has(params.targetUserId),
    isBlocked: false,
    isMuted: false,
    profileVisibility: 'community',
    restrictedByPrivacy: false,
    posts: localPosts,
    stats: {
      totalViews: localPosts.reduce((s, p) => s + p.viewsCount, 0),
      totalLikes: localPosts.reduce((s, p) => s + p.likesCount, 0),
      totalSaves: localPosts.reduce((s, p) => s + p.savesCount, 0),
      totalPosts: localPosts.length,
    },
  };
}

export async function toggleFollowShared(params: {
  authToken: string;
  currentUser: AuthUser;
  targetUserId: string;
  isOnline: boolean;
}): Promise<{isFollowing: boolean}> {
  if (params.isOnline) {
    const result = await safeFetchJson<{isFollowing?: boolean}>(
      `/api/community/follow/${params.targetUserId}`,
      {
        method: 'POST',
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && typeof result.data?.isFollowing === 'boolean') {
      const current = getLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.currentUser.id);
      const next = result.data.isFollowing
        ? [...current, params.targetUserId]
        : current.filter((id) => id !== params.targetUserId);
      setLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.currentUser.id, next);
      return {isFollowing: result.data.isFollowing};
    }
  }

  const current = getLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.currentUser.id);
  const nowFollowing = !current.includes(params.targetUserId);
  const next = nowFollowing
    ? [...current, params.targetUserId]
    : current.filter((id) => id !== params.targetUserId);
  setLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.currentUser.id, next);
  return {isFollowing: nowFollowing};
}

export async function fetchAuthorStatsShared(params: {
  authToken: string;
  currentUser: AuthUser;
  documents: LiteraryDocument[];
  isOnline: boolean;
}): Promise<AuthorStats> {
  if (params.isOnline) {
    const result = await safeFetchJson<{stats?: AuthorStats}>('/api/community/stats', {
      headers: {Authorization: `Bearer ${params.authToken}`},
    });
    if (result.ok && result.data?.stats) {
      return result.data.stats;
    }
  }

  const totalWords = params.documents.reduce(
    (sum, d) => sum + (d.content.trim() ? d.content.trim().split(/\s+/).length : 0),
    0
  );

  const supabase = getSupabaseClient();
  if (params.isOnline && supabase) {
    try {
      const {data: rows} = await supabase
        .from('escritosia_public_posts')
        .select(PUBLIC_POST_SELECT)
        .eq('author_user_id', params.currentUser.id)
        .eq('archived', false);
      if (Array.isArray(rows)) {
        const ownPosts = (rows as SupabasePublicPostRow[]).map(mapRowToCommunityPost);
        return {
          totalDocuments: params.documents.length,
          offlineDocuments: params.documents.filter((d) => d.downloadedOffline).length,
          collaborativeDocuments: params.documents.filter((d) => (d.collaborators ?? []).length > 0).length,
          totalWords,
          publishedCount: ownPosts.length,
          totalViews: ownPosts.reduce((sum, p) => sum + p.viewsCount, 0),
          totalLikes: ownPosts.reduce((sum, p) => sum + p.likesCount, 0),
          totalSaves: ownPosts.reduce((sum, p) => sum + p.savesCount, 0),
          totalComments: ownPosts.reduce((sum, p) => sum + p.commentsCount, 0),
          followersCount: 0,
        };
      }
    } catch {
      // Fallback below
    }
  }

  const ownPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).filter(
    (p) => p.authorUserId === params.currentUser.id && !p.archived
  );

  return {
    totalDocuments: params.documents.length,
    offlineDocuments: params.documents.filter((d) => d.downloadedOffline).length,
    collaborativeDocuments: params.documents.filter((d) => (d.collaborators ?? []).length > 0).length,
    totalWords,
    publishedCount: ownPosts.length,
    totalViews: ownPosts.reduce((sum, p) => sum + p.viewsCount, 0),
    totalLikes: ownPosts.reduce((sum, p) => sum + p.likesCount, 0),
    totalSaves: ownPosts.reduce((sum, p) => sum + p.savesCount, 0),
    totalComments: ownPosts.reduce((sum, p) => sum + p.commentsCount, 0),
    followersCount: 0,
  };
}

// ---------- Unified Public API: Carpetas / Colecciones Públicas ----------

export async function setFolderVisibilityShared(params: {
  authToken: string;
  currentUser: AuthUser;
  folder: Folder;
  visibility: 'private' | 'public';
  documents: LiteraryDocument[];
  images: LibraryImage[];
  isOnline: boolean;
}): Promise<{folder: Folder; syncedToCloud: boolean; error?: string}> {
  const {authToken, currentUser, folder, visibility, documents, images, isOnline} = params;

  if (isOnline) {
    const result = await safeFetchJson<{folder?: Folder; error?: string}>(
      `/api/folders/${folder.id}/visibility`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({visibility}),
      }
    );
    if (result.ok && result.data?.folder) {
      const serverFolder: Folder = {
        ...result.data.folder,
        syncStatus: 'synced',
      };
      await syncPublicFolderMirror({
        folder: serverFolder,
        currentUser,
        documents,
        images,
        isOnline,
      });
      broadcastSharedUpdate({type: 'folders_updated', at: Date.now()});
      return {folder: serverFolder, syncedToCloud: true};
    }
    if (!result.isHtmlFallback && result.status !== 404 && result.status !== 0) {
      return {
        folder,
        syncedToCloud: false,
        error: result.error || 'No se pudo cambiar la visibilidad de la carpeta.',
      };
    }
  }

  const draftFolder: Folder = {
    ...folder,
    visibility,
    ownerUserId: currentUser.id,
    ownerAuthorName: currentUser.authorName,
    updatedAt: new Date().toISOString(),
  };

  const mirroredToCloud = await syncPublicFolderMirror({
    folder: draftFolder,
    currentUser,
    documents,
    images,
    isOnline,
  });
  const finalizedFolder: Folder = {
    ...draftFolder,
    syncStatus: mirroredToCloud ? 'synced' : 'local-saved',
  };
  broadcastSharedUpdate({type: 'folders_updated', at: Date.now()});
  return {folder: finalizedFolder, syncedToCloud: mirroredToCloud};
}

async function syncPublicFolderMirror(params: {
  folder: Folder;
  currentUser: AuthUser;
  documents: LiteraryDocument[];
  images: LibraryImage[];
  isOnline: boolean;
}): Promise<boolean> {
  const {folder, currentUser, documents, images, isOnline} = params;
  const cached = readJsonStorage<PublicFolderCollection[]>(LOCAL_PUBLIC_FOLDERS_KEY, []);

  if (folder.visibility !== 'public') {
    const next = cached.filter((c) => c.id !== folder.id);
    writeJsonStorage(LOCAL_PUBLIC_FOLDERS_KEY, next);
    let removedCloud = false;
    if (isOnline) {
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.from('escritosia_public_folders').delete().eq('id', folder.id);
        removedCloud = true;
      }
      if (getFirebaseRestConfig()) {
        await firestoreDeleteDoc('escritosia_public_folders', folder.id);
        removedCloud = true;
      }
    }
    return removedCloud;
  }

  const coverImg = folder.coverImageId
    ? images.find((i) => i.id === folder.coverImageId) ?? null
    : null;
  const cachedPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const publicPostsInFolder = documents
    .filter(
      (d) =>
        d.folderId === folder.id &&
        !d.archived &&
        d.publishDestination &&
        d.publishDestination !== 'none' &&
        (d.visibility === 'public' || d.visibility === 'followers')
    )
    .map((d): CommunityPost => {
      const existing = cachedPosts.find((p) => p.docId === d.id);
      if (existing) return existing;
      const docCover = d.coverImageId ? images.find((i) => i.id === d.coverImageId) : null;
      return {
        id: d.publishedPostId || `post-shared-${d.id}`,
        docId: d.id,
        authorUserId: currentUser.id,
        authorName: currentUser.authorName,
        collaborators: (d.collaborators ?? []).map((c) => ({
          userId: c.userId,
          authorName: c.authorName,
          role: c.role,
        })),
        title: d.title || 'Sin título',
        excerpt: d.content.trim().slice(0, 280),
        content: d.content,
        coverImageUrl: docCover?.url ?? null,
        destination: d.publishDestination === 'rincon' ? 'rincon' : 'muro',
        visibility: d.visibility === 'followers' ? 'followers' : 'public',
        commentPolicy: d.commentPolicy ?? 'everyone',
        ageRating: d.ageRating ?? 'ATP',
        contentWarnings: d.contentWarnings ?? [],
        contentCategory: d.contentCategory ?? 'permitido',
        likesCount: 0,
        likedByMe: false,
        savedByMe: false,
        savesCount: 0,
        viewsCount: 0,
        commentsCount: 0,
        archived: false,
        moderationStatus: 'ok',
        publishedAt: d.localUpdatedAt,
        updatedAt: d.localUpdatedAt,
      };
    });

  const collection: PublicFolderCollection = {
    id: folder.id,
    ownerUserId: currentUser.id,
    ownerAuthorName: currentUser.authorName,
    name: folder.name,
    description: folder.description,
    coverImageUrl: coverImg?.url ?? null,
    publicDocsCount: publicPostsInFolder.length,
    publicPosts: publicPostsInFolder,
    updatedAt: folder.updatedAt,
  };

  const next = [collection, ...cached.filter((c) => c.id !== folder.id)];
  writeJsonStorage(LOCAL_PUBLIC_FOLDERS_KEY, next);

  let cloudOk = false;
  if (isOnline) {
    const supabase = getSupabaseClient();
    if (supabase) {
      const {data: authData} = await supabase.auth.getUser().catch(() => ({data: {user: null}}));
      const resolvedOwnerId = authData?.user?.id || collection.ownerUserId;
      const {error} = await supabase.from('escritosia_public_folders').upsert(
        {
          id: collection.id,
          owner_user_id: resolvedOwnerId,
          payload: {...collection, ownerUserId: resolvedOwnerId},
          updated_at: collection.updatedAt,
        },
        {onConflict: 'id'}
      );
      if (!error) cloudOk = true;
    }
    if (getFirebaseRestConfig()) {
      const ok = await firestoreUpsertDoc('escritosia_public_folders', collection.id, collection);
      if (ok) cloudOk = true;
    }
  }
  return cloudOk;
}

export async function fetchPublicFoldersShared(params: {
  authToken: string;
  query?: string;
  isOnline: boolean;
}): Promise<PublicFolderCollection[]> {
  const q = (params.query ?? '').trim();
  if (params.isOnline) {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    const result = await safeFetchJson<{collections?: PublicFolderCollection[]}>(
      `/api/community/folders${qs}`,
      {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && Array.isArray(result.data?.collections)) {
      if (!q) writeJsonStorage(LOCAL_PUBLIC_FOLDERS_KEY, result.data.collections);
      return result.data.collections;
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const {data: rows, error} = await supabase
        .from('escritosia_public_folders')
        .select('payload')
        .order('updated_at', {ascending: false})
        .limit(150);
      if (!error && Array.isArray(rows)) {
        const list = rows
          .map((r) => (r as {payload?: PublicFolderCollection}).payload)
          .filter((c): c is PublicFolderCollection => Boolean(c));
        writeJsonStorage(LOCAL_PUBLIC_FOLDERS_KEY, list);
        return filterCollectionsByQuery(list, q);
      }
    } else if (getFirebaseRestConfig()) {
      const list = await firestoreListCollection<PublicFolderCollection>('escritosia_public_folders');
      if (list) {
        writeJsonStorage(LOCAL_PUBLIC_FOLDERS_KEY, list);
        return filterCollectionsByQuery(list, q);
      }
    }
  }

  const cached = readJsonStorage<PublicFolderCollection[]>(LOCAL_PUBLIC_FOLDERS_KEY, []);
  return filterCollectionsByQuery(cached, q);
}

function filterCollectionsByQuery(
  collections: PublicFolderCollection[],
  query: string
): PublicFolderCollection[] {
  const q = query.trim().toLowerCase();
  if (!q) return collections;
  return collections.filter((c) => {
    const hay = `${c.name} ${c.description} ${c.ownerAuthorName} ${c.publicPosts
      .map((p) => p.title)
      .join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
}

// ---------- Unified Public API: Biblioteca Pública Compartida ----------

export async function setLibraryImageVisibilityShared(params: {
  authToken: string;
  currentUser: AuthUser;
  image: LibraryImage;
  visibility: 'private' | 'public';
  isOnline: boolean;
}): Promise<{image: LibraryImage; syncedToCloud: boolean; error?: string}> {
  const {authToken, currentUser, image, visibility, isOnline} = params;

  if (isOnline) {
    const result = await safeFetchJson<{image?: LibraryImage; error?: string}>(
      `/api/library/images/${image.id}/visibility`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({visibility}),
      }
    );
    if (result.ok && result.data?.image) {
      const serverImage: LibraryImage = {
        ...result.data.image,
        syncStatus: 'synced',
      };
      await syncPublicLibraryMirror(serverImage, currentUser, isOnline);
      broadcastSharedUpdate({type: 'library_updated', at: Date.now()});
      return {image: serverImage, syncedToCloud: true};
    }
    if (!result.isHtmlFallback && result.status !== 404 && result.status !== 0) {
      return {
        image,
        syncedToCloud: false,
        error: result.error || 'No se pudo cambiar la visibilidad de la imagen.',
      };
    }
  }

  const draftImage: LibraryImage = {
    ...image,
    visibility,
    ownerUserId: currentUser.id,
    ownerAuthorName: currentUser.authorName,
  };
  const mirroredToCloud = await syncPublicLibraryMirror(draftImage, currentUser, isOnline);
  const finalizedImage: LibraryImage = {
    ...draftImage,
    syncStatus: mirroredToCloud ? 'synced' : 'local-saved',
  };
  broadcastSharedUpdate({type: 'library_updated', at: Date.now()});
  return {image: finalizedImage, syncedToCloud: mirroredToCloud};
}

async function syncPublicLibraryMirror(
  image: LibraryImage,
  currentUser: AuthUser,
  isOnline: boolean
): Promise<boolean> {
  const cached = readJsonStorage<PublicLibraryAsset[]>(LOCAL_PUBLIC_LIBRARY_KEY, []);

  if (image.visibility !== 'public') {
    const next = cached.filter((a) => a.id !== image.id);
    writeJsonStorage(LOCAL_PUBLIC_LIBRARY_KEY, next);
    let removedCloud = false;
    if (isOnline) {
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.from('escritosia_public_library').delete().eq('id', image.id);
        removedCloud = true;
      }
      if (getFirebaseRestConfig()) {
        await firestoreDeleteDoc('escritosia_public_library', image.id);
        removedCloud = true;
      }
    }
    return removedCloud;
  }

  const asset: PublicLibraryAsset = {
    id: image.id,
    ownerUserId: currentUser.id,
    ownerAuthorName: currentUser.authorName,
    title: image.title,
    url: image.url,
    source: image.source,
    prompt: image.prompt,
    aspectRatio: image.aspectRatio,
    aiGenerated: image.aiGenerated,
    providerLabel: image.providerLabel,
    createdAt: image.createdAt,
  };

  const next = [asset, ...cached.filter((a) => a.id !== image.id)];
  writeJsonStorage(LOCAL_PUBLIC_LIBRARY_KEY, next);

  let cloudOk = false;
  if (isOnline) {
    const supabase = getSupabaseClient();
    if (supabase) {
      const {data: authData} = await supabase.auth.getUser().catch(() => ({data: {user: null}}));
      const resolvedOwnerId = authData?.user?.id || asset.ownerUserId;
      const {error} = await supabase.from('escritosia_public_library').upsert(
        {
          id: asset.id,
          owner_user_id: resolvedOwnerId,
          payload: {...asset, ownerUserId: resolvedOwnerId},
          created_at: asset.createdAt,
        },
        {onConflict: 'id'}
      );
      if (!error) cloudOk = true;
    }
    if (getFirebaseRestConfig()) {
      const ok = await firestoreUpsertDoc('escritosia_public_library', asset.id, asset);
      if (ok) cloudOk = true;
    }
  }
  return cloudOk;
}

export async function fetchPublicLibraryShared(params: {
  authToken: string;
  isOnline: boolean;
}): Promise<PublicLibraryAsset[]> {
  if (params.isOnline) {
    const result = await safeFetchJson<{assets?: PublicLibraryAsset[]}>('/api/community/library', {
      headers: {Authorization: `Bearer ${params.authToken}`},
    });
    if (result.ok && Array.isArray(result.data?.assets)) {
      writeJsonStorage(LOCAL_PUBLIC_LIBRARY_KEY, result.data.assets);
      return result.data.assets;
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const {data: rows, error} = await supabase
        .from('escritosia_public_library')
        .select('payload')
        .order('created_at', {ascending: false})
        .limit(150);
      if (!error && Array.isArray(rows)) {
        const list = rows
          .map((r) => (r as {payload?: PublicLibraryAsset}).payload)
          .filter((a): a is PublicLibraryAsset => Boolean(a));
        writeJsonStorage(LOCAL_PUBLIC_LIBRARY_KEY, list);
        return list;
      }
    } else if (getFirebaseRestConfig()) {
      const list = await firestoreListCollection<PublicLibraryAsset>('escritosia_public_library');
      if (list) {
        const sorted = list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        writeJsonStorage(LOCAL_PUBLIC_LIBRARY_KEY, sorted);
        return sorted;
      }
    }
  }

  return readJsonStorage<PublicLibraryAsset[]>(LOCAL_PUBLIC_LIBRARY_KEY, []);
}

// ---------- Funciones unificadas de actualización, baja y listado por categoría ----------

export async function updatePublishedPostInSharedCloud(params: {
  authToken: string;
  currentUser: AuthUser;
  doc: LiteraryDocument;
  coverImageUrl: string | null;
  isOnline: boolean;
}) {
  return publishDocumentToSharedCloud({
    authToken: params.authToken,
    currentUser: params.currentUser,
    doc: params.doc,
    coverImageUrl: params.coverImageUrl,
    destination: params.doc.publishDestination ?? 'none',
    literaryCategory: params.doc.literaryCategory ?? 'Escrito',
    visibility: params.doc.visibility ?? 'private',
    commentPolicy: params.doc.commentPolicy ?? 'everyone',
    ageRating: params.doc.ageRating ?? 'ATP',
    contentWarnings: params.doc.contentWarnings ?? [],
    archived: Boolean(params.doc.archived),
    isOnline: params.isOnline,
  });
}

export function syncEditedPublishedDocInBrowserCache(
  doc: LiteraryDocument,
  currentUser: AuthUser,
  coverImageUrl: string | null
): void {
  const isActivelyShared =
    !doc.archived &&
    doc.publishDestination &&
    doc.publishDestination !== 'none' &&
    (doc.visibility === 'public' || doc.visibility === 'followers');

  if (!isActivelyShared) return;

  const existingPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const existingPost = existingPosts.find(
    (p) => p.docId === doc.id || (doc.publishedPostId && p.id === doc.publishedPostId)
  );
  if (!existingPost) return;

  const updated: CommunityPost = {
    ...existingPost,
    title: doc.title.trim() || 'Escrito sin título',
    excerpt: doc.content.trim().slice(0, 280) || 'Sin contenido aún.',
    content: doc.content,
    coverImageUrl: coverImageUrl ?? existingPost.coverImageUrl,
    literaryCategory: doc.literaryCategory ?? existingPost.literaryCategory ?? 'Escrito',
    destination: doc.publishDestination === 'rincon' ? 'rincon' : 'muro',
    updatedAt: new Date().toISOString(),
  };
  upsertPostInCache(updated);
  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
}

export async function removePublishedDocFromSharedCloud(params: {
  docId: string;
  publishedPostId?: string | null;
  isOnline: boolean;
}): Promise<void> {
  removePostFromCache(params.docId, params.publishedPostId);
  if (params.isOnline && params.publishedPostId) {
    await removePostFromExternalCloud(params.publishedPostId);
  }
  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
}

export async function removePublicFolderFromSharedCloud(params: {
  folderId: string;
  isOnline: boolean;
}): Promise<void> {
  const cached = readJsonStorage<PublicFolderCollection[]>(LOCAL_PUBLIC_FOLDERS_KEY, []);
  writeJsonStorage(
    LOCAL_PUBLIC_FOLDERS_KEY,
    cached.filter((c) => c.id !== params.folderId)
  );
  if (params.isOnline) {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.from('escritosia_public_folders').delete().eq('id', params.folderId);
    }
    if (getFirebaseRestConfig()) {
      await firestoreDeleteDoc('escritosia_public_folders', params.folderId);
    }
  }
  broadcastSharedUpdate({type: 'folders_updated', at: Date.now()});
}

export async function removePublicAssetFromSharedCloud(params: {
  imageId: string;
  isOnline: boolean;
}): Promise<void> {
  const cached = readJsonStorage<PublicLibraryAsset[]>(LOCAL_PUBLIC_LIBRARY_KEY, []);
  writeJsonStorage(
    LOCAL_PUBLIC_LIBRARY_KEY,
    cached.filter((a) => a.id !== params.imageId)
  );
  if (params.isOnline) {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.from('escritosia_public_library').delete().eq('id', params.imageId);
    }
    if (getFirebaseRestConfig()) {
      await firestoreDeleteDoc('escritosia_public_library', params.imageId);
    }
  }
  broadcastSharedUpdate({type: 'library_updated', at: Date.now()});
}

export type SharedCategoryListResult =
  | {
      category: 'muro' | 'rincon' | 'saved' | 'following' | 'explore';
      posts: CommunityPost[];
      source: 'server' | 'cloud' | 'local';
    }
  | {category: 'folders'; collections: PublicFolderCollection[]}
  | {category: 'library'; assets: PublicLibraryAsset[]};

export async function listSharedWorksByCategory(params: {
  authToken?: string | null;
  currentUser: AuthUser | null;
  category: 'muro' | 'rincon' | 'saved' | 'following' | 'explore' | 'folders' | 'library';
  query?: string;
  literaryCategory?: string;
  isOnline: boolean;
}): Promise<SharedCategoryListResult> {
  if (params.category === 'folders') {
    const collections = await fetchPublicFoldersShared({
      authToken: params.authToken ?? '',
      query: params.query,
      isOnline: params.isOnline,
    });
    return {category: 'folders', collections};
  }
  if (params.category === 'library') {
    const assets = await fetchPublicLibraryShared({
      authToken: params.authToken ?? '',
      isOnline: params.isOnline,
    });
    return {category: 'library', assets};
  }
  const feed = await fetchCommunityFeedShared({
    authToken: params.authToken,
    currentUser: params.currentUser,
    section: params.category,
    query: params.query ?? '',
    literaryCategory: params.literaryCategory,
    isOnline: params.isOnline,
  });
  return {category: params.category, posts: feed.posts, source: feed.source};
}

