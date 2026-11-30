import type {
  AgeRating,
  AuthUser,
  CommentPolicy,
  CommunityComment,
  CommunityPost,
  DocumentVisibility,
  Folder,
  LibraryImage,
  LiteraryDocument,
  PublicAuthorProfile,
  PublicFolderCollection,
  PublicLibraryAsset,
  PublishDestination,
  ContentWarningTag,
} from '../types/escritosia';
import {safeFetchJson} from '../utils/apiClient';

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
const LOCAL_USER_FOLLOWS_PREFIX = 'escritosia_local_follows_';
const BROADCAST_CHANNEL_NAME = 'escritosia_shared_sync';

export type SharedSyncEvent =
  | {type: 'posts_updated'; at: number}
  | {type: 'folders_updated'; at: number}
  | {type: 'library_updated'; at: number};

function getSupabaseConfig(): {url: string; anonKey: string} | null {
  const url = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').trim().replace(/\/+$/, '');
  const anonKey = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim();
  if (!url || !anonKey) return null;
  return {url, anonKey};
}

function getFirebaseRestConfig(): {projectId: string; apiKey: string} | null {
  const projectId = ((import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? '').trim();
  const apiKey = ((import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? '').trim();
  if (!projectId || !apiKey) return null;
  return {projectId, apiKey};
}

export function isExternalCloudConfigured(): boolean {
  return Boolean(getSupabaseConfig() || getFirebaseRestConfig());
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
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    ch.onmessage = (e: MessageEvent<SharedSyncEvent>) => {
      if (e.data && typeof e.data.type === 'string') {
        listener(e.data);
      }
    };
    return () => {
      ch.close();
    };
  } catch {
    return () => {};
  }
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
  for (const p of incomingPosts) map.set(p.id, p);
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
}

function removePostFromCache(docId: string, publishedPostId?: string | null): void {
  const current = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const filtered = current.filter(
    (p) => p.docId !== docId && (!publishedPostId || p.id !== publishedPostId)
  );
  writeJsonStorage(LOCAL_POSTS_KEY, filtered);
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

function filterPostsForViewer(
  posts: CommunityPost[],
  params: {
    viewer: AuthUser;
    section: 'muro' | 'rincon' | 'saved' | 'following' | 'all';
    query?: string;
  }
): CommunityPost[] {
  const savedSet = new Set(getLocalUserIdList(LOCAL_USER_SAVES_PREFIX, params.viewer.id));
  const likedSet = new Set(getLocalUserIdList(LOCAL_USER_LIKES_PREFIX, params.viewer.id));
  const followingSet = new Set(getLocalUserIdList(LOCAL_USER_FOLLOWS_PREFIX, params.viewer.id));
  const q = (params.query ?? '').trim().toLowerCase();

  return posts
    .filter((p) => {
      if (!isPostPubliclyShareable(p)) return false;
      if (p.visibility === 'followers' && p.authorUserId !== params.viewer.id) {
        if (!followingSet.has(p.authorUserId)) return false;
      }
      const isSaved = savedSet.has(p.id) || (p.authorUserId === params.viewer.id && p.savedByMe);
      if (params.section === 'saved' && !isSaved) return false;
      if (params.section === 'muro' && p.destination !== 'muro') return false;
      if (params.section === 'rincon' && p.destination !== 'rincon') return false;
      if (
        params.section === 'following' &&
        p.authorUserId !== params.viewer.id &&
        !followingSet.has(p.authorUserId)
      ) {
        return false;
      }
      if (q) {
        const hay = `${p.title} ${p.authorName} ${p.excerpt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => ({
      ...p,
      likedByMe: likedSet.has(p.id),
      savedByMe: savedSet.has(p.id),
      ageRestrictedForViewer:
        params.viewer.isMinor &&
        (p.ageRating === '18+' || (params.viewer.ageBracket === 'under-13' && p.ageRating !== 'ATP')),
    }));
}

// ---------- Optional External Cloud Adapters (Supabase REST & Firestore REST) ----------

async function supabaseRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T | null> {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation,resolution=merge-duplicates',
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) return null;
    if (res.status === 204) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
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

async function mirrorPostToExternalCloud(post: CommunityPost): Promise<boolean> {
  if (getSupabaseConfig()) {
    const res = await supabaseRequest('escritosia_public_posts', {
      method: 'POST',
      body: JSON.stringify({
        id: post.id,
        doc_id: post.docId,
        author_user_id: post.authorUserId,
        destination: post.destination,
        visibility: post.visibility,
        payload: post,
        updated_at: post.updatedAt,
      }),
    });
    if (res) return true;
  }
  if (getFirebaseRestConfig()) {
    return firestoreUpsertDoc('escritosia_public_posts', post.id, post);
  }
  return false;
}

async function removePostFromExternalCloud(postId: string): Promise<void> {
  if (getSupabaseConfig()) {
    await supabaseRequest(`escritosia_public_posts?id=eq.${encodeURIComponent(postId)}`, {
      method: 'DELETE',
    });
  }
  if (getFirebaseRestConfig()) {
    await firestoreDeleteDoc('escritosia_public_posts', postId);
  }
}

async function fetchPostsFromExternalCloud(): Promise<CommunityPost[] | null> {
  if (getSupabaseConfig()) {
    const rows = await supabaseRequest<Array<{payload?: CommunityPost}>>(
      'escritosia_public_posts?select=payload&order=updated_at.desc&limit=200'
    );
    if (Array.isArray(rows)) {
      return rows.map((r) => r.payload).filter((p): p is CommunityPost => Boolean(p));
    }
  }
  if (getFirebaseRestConfig()) {
    return firestoreListCollection<CommunityPost>('escritosia_public_posts');
  }
  return null;
}

// ---------- Unified Public API: Community Posts (Muro, El Rincón, Guardados) ----------

export async function publishDocumentToSharedCloud(params: {
  authToken: string;
  currentUser: AuthUser;
  doc: LiteraryDocument;
  coverImageUrl: string | null;
  destination: PublishDestination;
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
    visibility,
    commentPolicy,
    ageRating,
    contentWarnings,
    archived,
    isOnline,
  } = params;

  const shouldBeShared =
    destination !== 'none' &&
    (visibility === 'public' || visibility === 'followers') &&
    !archived;

  // 1. Primary Express backend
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
        visibility,
        commentPolicy,
        ageRating,
        contentWarnings,
        archived,
      }),
    });

    if (result.ok && result.data?.document) {
      if (result.data.post) {
        upsertPostInCache(result.data.post);
        void mirrorPostToExternalCloud(result.data.post);
      } else {
        removePostFromCache(doc.id, doc.publishedPostId);
        if (doc.publishedPostId) void removePostFromExternalCloud(doc.publishedPostId);
      }
      broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
      return {
        ok: true,
        source: 'server',
        document: result.data.document,
        post: result.data.post ?? null,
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

  // 2. Static deployment / external cloud DB or local fallback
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
        visibility,
        commentPolicy,
        ageRating,
        contentWarnings,
        archived,
        publishedPostId: visibility === 'private' || visibility === 'collaborators' || destination === 'none' ? null : doc.publishedPostId,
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
    title: doc.title || 'Escrito sin título',
    excerpt: doc.content.trim().slice(0, 280) || 'Sin contenido aún.',
    content: doc.content,
    coverImageUrl: coverImageUrl ?? existingPost?.coverImageUrl ?? null,
    destination: destination as 'muro' | 'rincon',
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
    syncedToCloud = await mirrorPostToExternalCloud(postItem);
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
  authToken: string;
  currentUser: AuthUser;
  section: 'muro' | 'rincon' | 'saved' | 'following';
  query: string;
  isOnline: boolean;
}): Promise<{posts: CommunityPost[]; source: 'server' | 'cloud' | 'local'}> {
  const qs = new URLSearchParams({
    section: params.section,
    q: params.query.trim(),
  });

  if (params.isOnline) {
    const result = await safeFetchJson<{posts?: CommunityPost[]}>(
      `/api/community/feed?${qs.toString()}`,
      {
        headers: {Authorization: `Bearer ${params.authToken}`},
      }
    );
    if (result.ok && Array.isArray(result.data?.posts)) {
      syncUserInteractionListsFromServer(params.currentUser.id, result.data.posts);
      mergePostsIntoCache(result.data.posts);
      return {posts: result.data.posts, source: 'server'};
    }

    if (isExternalCloudConfigured()) {
      const cloudPosts = await fetchPostsFromExternalCloud();
      if (cloudPosts) {
        const cleanCloudPosts = cloudPosts.filter(isPostPubliclyShareable);
        mergePostsIntoCache(cleanCloudPosts);
        return {
          posts: filterPostsForViewer(cleanCloudPosts, {
            viewer: params.currentUser,
            section: params.section,
            query: params.query,
          }),
          source: 'cloud',
        };
      }
    }
  }

  const localPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  return {
    posts: filterPostsForViewer(localPosts, {
      viewer: params.currentUser,
      section: params.section,
      query: params.query,
    }),
    source: 'local',
  };
}

export async function fetchCommunityPostDetailShared(params: {
  authToken: string;
  postId: string;
  isOnline: boolean;
}): Promise<{post?: CommunityPost; comments?: CommunityComment[]}> {
  if (params.isOnline) {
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
      }
      return result.data;
    }

    if (getSupabaseConfig()) {
      const rows = await supabaseRequest<Array<{payload?: CommunityComment}>>(
        `escritosia_public_comments?post_id=eq.${encodeURIComponent(params.postId)}&select=payload&order=created_at.asc`
      );
      if (Array.isArray(rows)) {
        const comments = rows.map((r) => r.payload).filter((c): c is CommunityComment => Boolean(c));
        const cached = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
        return {post: cached, comments};
      }
    } else if (getFirebaseRestConfig()) {
      const allComments = await firestoreListCollection<CommunityComment>('escritosia_public_comments');
      if (allComments) {
        const postComments = allComments
          .filter((c) => c.postId === params.postId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const cached = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
        return {post: cached, comments: postComments};
      }
    }
  }

  const allComments = readJsonStorage<Record<string, CommunityComment[]>>(LOCAL_COMMENTS_KEY, {});
  const cachedPost = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find(
    (p) => p.id === params.postId
  );
  return {
    post: cachedPost,
    comments: allComments[params.postId] ?? [],
  };
}

export async function toggleLikeShared(params: {
  authToken: string;
  currentUser: AuthUser;
  postId: string;
  isOnline: boolean;
}): Promise<CommunityPost | null> {
  const likedIds = getLocalUserIdList(LOCAL_USER_LIKES_PREFIX, params.currentUser.id);
  const alreadyLiked = likedIds.includes(params.postId);
  const nextLikedIds = alreadyLiked
    ? likedIds.filter((id) => id !== params.postId)
    : [...likedIds, params.postId];
  setLocalUserIdList(LOCAL_USER_LIKES_PREFIX, params.currentUser.id, nextLikedIds);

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

  if (params.isOnline) {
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
      // Revert optimistic local update on real server rejection
      setLocalUserIdList(LOCAL_USER_LIKES_PREFIX, params.currentUser.id, likedIds);
      if (target) upsertPostInCache(target);
      return target ?? null;
    }
    if (target && isExternalCloudConfigured()) {
      const updated = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
      if (updated) await mirrorPostToExternalCloud(updated);
    }
  }

  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId) ?? null;
}

export async function toggleSaveShared(params: {
  authToken: string;
  currentUser: AuthUser;
  postId: string;
  isOnline: boolean;
}): Promise<CommunityPost | null> {
  const savedIds = getLocalUserIdList(LOCAL_USER_SAVES_PREFIX, params.currentUser.id);
  const alreadySaved = savedIds.includes(params.postId);
  const nextSavedIds = alreadySaved
    ? savedIds.filter((id) => id !== params.postId)
    : [params.postId, ...savedIds];
  setLocalUserIdList(LOCAL_USER_SAVES_PREFIX, params.currentUser.id, nextSavedIds);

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

  if (params.isOnline) {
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
      setLocalUserIdList(LOCAL_USER_SAVES_PREFIX, params.currentUser.id, savedIds);
      if (target) upsertPostInCache(target);
      return target ?? null;
    }
    if (target && isExternalCloudConfigured()) {
      const updated = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId);
      if (updated) await mirrorPostToExternalCloud(updated);
    }
  }

  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).find((p) => p.id === params.postId) ?? null;
}

export async function addCommentShared(params: {
  authToken: string;
  currentUser: AuthUser;
  postId: string;
  content: string;
  isOnline: boolean;
}): Promise<{comment: CommunityComment; fromServer: boolean}> {
  const trimmed = params.content.trim();
  const localComment: CommunityComment = {
    id: `cmt-local-${Date.now()}`,
    postId: params.postId,
    authorUserId: params.currentUser.id,
    authorName: params.currentUser.authorName,
    content: trimmed,
    createdAt: new Date().toISOString(),
    moderationStatus: 'ok',
  };

  if (params.isOnline) {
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

  const posts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []);
  const target = posts.find((p) => p.id === params.postId);
  if (target) {
    const updated = {...target, commentsCount: target.commentsCount + 1};
    upsertPostInCache(updated);
    if (params.isOnline && isExternalCloudConfigured()) {
      await mirrorPostToExternalCloud(updated);
    }
  }

  if (params.isOnline) {
    if (getSupabaseConfig()) {
      await supabaseRequest('escritosia_public_comments', {
        method: 'POST',
        body: JSON.stringify({
          id: localComment.id,
          post_id: localComment.postId,
          author_user_id: localComment.authorUserId,
          payload: localComment,
          created_at: localComment.createdAt,
        }),
      });
    } else if (getFirebaseRestConfig()) {
      await firestoreUpsertDoc('escritosia_public_comments', localComment.id, localComment);
    }
  }

  broadcastSharedUpdate({type: 'posts_updated', at: Date.now()});
  return {comment: localComment, fromServer: false};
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

  const ownPosts = readJsonStorage<CommunityPost[]>(LOCAL_POSTS_KEY, []).filter(
    (p) => p.authorUserId === params.currentUser.id && !p.archived
  );
  const totalWords = params.documents.reduce(
    (sum, d) => sum + (d.content.trim() ? d.content.trim().split(/\s+/).length : 0),
    0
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
      if (getSupabaseConfig()) {
        await supabaseRequest(`escritosia_public_folders?id=eq.${encodeURIComponent(folder.id)}`, {
          method: 'DELETE',
        });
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
    if (getSupabaseConfig()) {
      const res = await supabaseRequest('escritosia_public_folders', {
        method: 'POST',
        body: JSON.stringify({
          id: collection.id,
          owner_user_id: collection.ownerUserId,
          payload: collection,
          updated_at: collection.updatedAt,
        }),
      });
      if (res) cloudOk = true;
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

    if (getSupabaseConfig()) {
      const rows = await supabaseRequest<Array<{payload?: PublicFolderCollection}>>(
        'escritosia_public_folders?select=payload&order=updated_at.desc&limit=150'
      );
      if (Array.isArray(rows)) {
        const list = rows.map((r) => r.payload).filter((c): c is PublicFolderCollection => Boolean(c));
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
      if (getSupabaseConfig()) {
        await supabaseRequest(`escritosia_public_library?id=eq.${encodeURIComponent(image.id)}`, {
          method: 'DELETE',
        });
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
    if (getSupabaseConfig()) {
      const res = await supabaseRequest('escritosia_public_library', {
        method: 'POST',
        body: JSON.stringify({
          id: asset.id,
          owner_user_id: asset.ownerUserId,
          payload: asset,
          created_at: asset.createdAt,
        }),
      });
      if (res) cloudOk = true;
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

    if (getSupabaseConfig()) {
      const rows = await supabaseRequest<Array<{payload?: PublicLibraryAsset}>>(
        'escritosia_public_library?select=payload&order=created_at.desc&limit=150'
      );
      if (Array.isArray(rows)) {
        const list = rows.map((r) => r.payload).filter((a): a is PublicLibraryAsset => Boolean(a));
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
    visibility: params.doc.visibility ?? 'private',
    commentPolicy: params.doc.commentPolicy ?? 'everyone',
    ageRating: params.doc.ageRating ?? 'ATP',
    contentWarnings: params.doc.contentWarnings ?? [],
    archived: Boolean(params.doc.archived),
    isOnline: params.isOnline,
  });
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
    if (getSupabaseConfig()) {
      await supabaseRequest(`escritosia_public_folders?id=eq.${encodeURIComponent(params.folderId)}`, {
        method: 'DELETE',
      });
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
    if (getSupabaseConfig()) {
      await supabaseRequest(`escritosia_public_library?id=eq.${encodeURIComponent(params.imageId)}`, {
        method: 'DELETE',
      });
    }
    if (getFirebaseRestConfig()) {
      await firestoreDeleteDoc('escritosia_public_library', params.imageId);
    }
  }
  broadcastSharedUpdate({type: 'library_updated', at: Date.now()});
}

export type SharedCategoryListResult =
  | {category: 'muro' | 'rincon' | 'saved' | 'following'; posts: CommunityPost[]; source: 'server' | 'cloud' | 'local'}
  | {category: 'folders'; collections: PublicFolderCollection[]}
  | {category: 'library'; assets: PublicLibraryAsset[]};

export async function listSharedWorksByCategory(params: {
  authToken: string;
  currentUser: AuthUser;
  category: 'muro' | 'rincon' | 'saved' | 'following' | 'folders' | 'library';
  query?: string;
  isOnline: boolean;
}): Promise<SharedCategoryListResult> {
  if (params.category === 'folders') {
    const collections = await fetchPublicFoldersShared({
      authToken: params.authToken,
      query: params.query,
      isOnline: params.isOnline,
    });
    return {category: 'folders', collections};
  }
  if (params.category === 'library') {
    const assets = await fetchPublicLibraryShared({
      authToken: params.authToken,
      isOnline: params.isOnline,
    });
    return {category: 'library', assets};
  }
  const feed = await fetchCommunityFeedShared({
    authToken: params.authToken,
    currentUser: params.currentUser,
    section: params.category,
    query: params.query ?? '',
    isOnline: params.isOnline,
  });
  return {category: params.category, posts: feed.posts, source: feed.source};
}

