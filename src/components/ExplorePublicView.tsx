import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Calendar,
  Check,
  Compass,
  Eye,
  Heart,
  Lock,
  MessageSquare,
  Moon,
  Search,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Sun,
  User,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import {
  addCommentShared,
  fetchCommunityPostDetailShared,
  getPostShareUrl,
  listSharedWorksByCategory,
  subscribeSharedUpdates,
  toggleLikeShared,
  toggleReactionShared,
  toggleSaveShared,
} from '../services/sharedCloudService';
import type {
  AuthUser,
  CommunityComment,
  CommunityPost,
  LiteraryCategory,
  LiteraryReactionKind,
} from '../types/escritosia';
import {AppIcon} from './BrandAssets';

const CATEGORY_OPTIONS: Array<'Todos' | LiteraryCategory> = [
  'Todos',
  'Escrito',
  'Poema',
  'Reflexión',
  'Cuento',
  'Ensayo',
  'Novela',
  'Carta',
];

const REACTION_ITEMS: Array<{key: LiteraryReactionKind; label: string}> = [
  {key: 'inspirador', label: 'Inspirador'},
  {key: 'conmovedor', label: 'Conmovedor'},
  {key: 'aplausos', label: 'Aplausos'},
];

interface ExplorePublicViewProps {
  authToken?: string | null;
  currentUser: AuthUser | null;
  isOnline: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  initialPostId?: string | null;
  onClearInitialPostId?: () => void;
  onBackToAuth?: () => void;
}

function formatPublicationDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const ExplorePublicView: React.FC<ExplorePublicViewProps> = ({
  authToken = null,
  currentUser,
  isOnline,
  darkMode,
  onToggleDarkMode,
  initialPostId = null,
  onClearInitialPostId,
  onBackToAuth,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'Todos' | LiteraryCategory>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(false);

  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [guestName, setGuestName] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [confirmedSensitiveIds, setConfirmedSensitiveIds] = useState<Set<string>>(new Set());

  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);
  const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);
  const [deepLinkMissing, setDeepLinkMissing] = useState(false);

  const loadExploreFeed = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const result = await listSharedWorksByCategory({
          authToken,
          currentUser,
          category: 'explore',
          query: searchQuery,
          literaryCategory: selectedCategory,
          isOnline,
        });
        if (result.category === 'explore') {
          setPosts(result.posts);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [authToken, currentUser, searchQuery, selectedCategory, isOnline]
  );

  useEffect(() => {
    void loadExploreFeed();
  }, [loadExploreFeed]);

  // Real-time refresh across tabs, focus, and connectivity changes
  useEffect(() => {
    const triggerSilent = () => {
      void loadExploreFeed({silent: true});
    };
    const unsubscribe = subscribeSharedUpdates((event) => {
      if (event.type === 'posts_updated') {
        triggerSilent();
      }
    });
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerSilent();
      }
    };

    window.addEventListener('focus', triggerSilent);
    window.addEventListener('online', triggerSilent);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unsubscribe();
      window.removeEventListener('focus', triggerSilent);
      window.removeEventListener('online', triggerSilent);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadExploreFeed]);

  const openPostDetail = useCallback(
    async (post: CommunityPost) => {
      setSelectedPost(post);
      setCommentError(null);
      setDeepLinkMissing(false);
      if (post.ageRestrictedForViewer) return;
      const detail = await fetchCommunityPostDetailShared({
        authToken,
        postId: post.id,
        isOnline,
      });
      if (detail.post) {
        setSelectedPost(detail.post);
        setPosts((prev) => prev.map((p) => (p.id === detail.post!.id ? detail.post! : p)));
      }
      if (Array.isArray(detail.comments)) {
        setComments(detail.comments);
      }
    },
    [authToken, isOnline]
  );

  // Open deep-linked post (?escrito=<postId>) automatically when provided
  useEffect(() => {
    if (!initialPostId) return;
    let cancelled = false;
    (async () => {
      const detail = await fetchCommunityPostDetailShared({
        authToken,
        postId: initialPostId,
        isOnline,
      });
      if (cancelled) return;
      if (detail.post) {
        setSelectedPost(detail.post);
        setComments(detail.comments ?? []);
        setDeepLinkMissing(false);
      } else {
        setDeepLinkMissing(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialPostId, authToken, isOnline]);

  const handleShareLink = async (postId: string) => {
    const url = getPostShareUrl(postId);
    const copied = await copyTextSafely(url);
    if (copied) {
      setCopiedPostId(postId);
      setShareFallbackUrl(null);
      window.setTimeout(() => {
        setCopiedPostId((prev) => (prev === postId ? null : prev));
      }, 2400);
    } else {
      setShareFallbackUrl(url);
    }
  };

  const handleToggleLike = async (postId: string) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              likedByMe: !p.likedByMe,
              likesCount: p.likedByMe ? Math.max(0, p.likesCount - 1) : p.likesCount + 1,
            }
          : p
      )
    );
    setSelectedPost((prev) =>
      prev && prev.id === postId
        ? {
            ...prev,
            likedByMe: !prev.likedByMe,
            likesCount: prev.likedByMe ? Math.max(0, prev.likesCount - 1) : prev.likesCount + 1,
          }
        : prev
    );

    const updated = await toggleLikeShared({
      authToken,
      currentUser,
      postId,
      isOnline,
    });
    if (updated) {
      setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)));
      setSelectedPost((prev) => (prev && prev.id === postId ? updated : prev));
    }
  };

  const handleToggleReaction = async (postId: string, reaction: LiteraryReactionKind) => {
    const updated = await toggleReactionShared({
      currentUser,
      postId,
      reaction,
      isOnline,
    });
    if (updated) {
      setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)));
      setSelectedPost((prev) => (prev && prev.id === postId ? updated : prev));
    }
  };

  const handleToggleSave = async (postId: string) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              savedByMe: !p.savedByMe,
              savesCount: p.savedByMe ? Math.max(0, p.savesCount - 1) : p.savesCount + 1,
            }
          : p
      )
    );
    setSelectedPost((prev) =>
      prev && prev.id === postId
        ? {
            ...prev,
            savedByMe: !prev.savedByMe,
            savesCount: prev.savedByMe ? Math.max(0, prev.savesCount - 1) : prev.savesCount + 1,
          }
        : prev
    );

    const updated = await toggleSaveShared({
      authToken,
      currentUser,
      postId,
      isOnline,
    });
    if (updated) {
      setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)));
      setSelectedPost((prev) => (prev && prev.id === postId ? updated : prev));
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost || !commentText.trim()) return;
    setCommentError(null);
    setPostingComment(true);
    try {
      const {comment} = await addCommentShared({
        authToken,
        currentUser,
        guestAuthorName: guestName,
        postId: selectedPost.id,
        content: commentText.trim(),
        isOnline,
      });
      setComments((prev) => [...prev, comment]);
      setCommentText('');
      setPosts((prev) =>
        prev.map((p) =>
          p.id === selectedPost.id ? {...p, commentsCount: p.commentsCount + 1} : p
        )
      );
      setSelectedPost((prev) =>
        prev && prev.id === selectedPost.id
          ? {...prev, commentsCount: prev.commentsCount + 1}
          : prev
      );
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'No se pudo publicar el comentario.');
    } finally {
      setPostingComment(false);
    }
  };

  const needsWarningGate = (post: CommunityPost) =>
    (post.ageRating !== 'ATP' || post.contentWarnings.length > 0) &&
    !confirmedSensitiveIds.has(post.id);

  const closeSelectedPost = () => {
    setSelectedPost(null);
    if (initialPostId && onClearInitialPostId) {
      onClearInitialPostId();
    }
  };

  return (
    <div className="min-h-full bg-[#F2E9D8] dark:bg-[#111214] text-[#18181B] dark:text-[#F4F3EE] flex-1 flex flex-col">
      {/* Guest Header when opened from AuthGate or shared link */}
      {!currentUser && (
        <header className="h-16 border-b border-[#D6C8AF] dark:border-zinc-800 px-6 sm:px-10 flex items-center justify-between gap-4 bg-[#F2E9D8] dark:bg-[#111214]">
          <div className="flex items-center gap-3">
            <AppIcon className="w-8 h-8 rounded-lg shadow-sm" />
            <span className="font-editorial text-2xl font-bold tracking-tight text-[#302A26] dark:text-zinc-100">
              ESCRITOSIA
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {onBackToAuth && (
              <button
                type="button"
                onClick={onBackToAuth}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Iniciar sesión / Escribir</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
              aria-label="Cambiar modo oscuro o claro"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>
      )}

      <div className="max-w-6xl w-full mx-auto px-4 sm:px-8 py-8 space-y-6 flex-1">
        {/* Page Title & Actions */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-6">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E40AF] dark:text-blue-400 mb-1">
              <Compass className="w-3.5 h-3.5" />
              <span>Descubrir Escritos</span>
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
              Explorar / Lecturas Públicas
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Obras literarias publicadas en tiempo real por los autores de ESCRITOSIA. Lee con calma, deja una reacción o comparte el enlace.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-metrics text-zinc-600 dark:text-zinc-400">
              {posts.length} {posts.length === 1 ? 'obra pública' : 'obras públicas'}
            </span>
            {currentUser && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                aria-label="Cambiar modo oscuro o claro"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>

        {deepLinkMissing && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <span>
              No encontramos el escrito compartido en este almacenamiento o su autor lo volvió privado.
            </span>
            <button
              type="button"
              onClick={() => {
                setDeepLinkMissing(false);
                if (onClearInitialPostId) onClearInitialPostId();
              }}
              className="underline font-medium shrink-0"
            >
              Cerrar aviso
            </button>
          </div>
        )}

        {shareFallbackUrl && (
          <div className="rounded-xl border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-zinc-600 dark:text-zinc-300">Enlace del escrito listo para copiar:</span>
            <input
              type="text"
              readOnly
              value={shareFallbackUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 min-w-[220px] rounded-md border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-2.5 py-1 text-xs font-mono text-[#18181B] dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => setShareFallbackUrl(null)}
              className="text-zinc-500 hover:text-[#18181B] dark:hover:text-white"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Filters: Literary Category + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
            {CATEGORY_OPTIONS.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar título, seudónimo o tema..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
            />
          </div>
        </div>

        {/* Feed Cards */}
        {loading ? (
          <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Cargando lecturas públicas...
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-12 text-center space-y-2.5">
            <BookOpen className="w-8 h-8 mx-auto text-zinc-400 dark:text-zinc-600" />
            <p className="font-editorial text-xl text-[#18181B] dark:text-zinc-100">
              {selectedCategory === 'Todos'
                ? 'Aún no hay escritos públicos en esta selección'
                : `No hay obras públicas en la categoría «${selectedCategory}»`}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Cuando un autor presiona «Publicar» en su editor de ESCRITOSIA, su obra aparece al instante aquí para que cualquiera pueda leerla y compartirla.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {posts.map((post) => (
              <article
                key={post.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  {/* Author + Category + Date */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <div className="inline-flex items-center gap-1.5 font-medium text-[#18181B] dark:text-zinc-100">
                      <User className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
                      <span>{post.authorName}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 font-metrics text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-[#E8DCC6] dark:bg-zinc-800 text-[#18181B] dark:text-zinc-200 font-medium">
                        {post.literaryCategory || 'Escrito'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {formatPublicationDate(post.publishedAt)}
                      </span>
                    </div>
                  </div>

                  {post.coverImageUrl && (
                    <img
                      src={post.coverImageUrl}
                      alt={post.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-44 object-cover rounded-lg border border-[#D6C8AF] dark:border-zinc-800"
                    />
                  )}

                  <div>
                    <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100 leading-snug">
                      {post.title}
                    </h2>
                    {post.collaborators.length > 0 && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Con colaboración de: {post.collaborators.map((c) => c.authorName).join(', ')}
                      </p>
                    )}
                  </div>

                  {post.ageRestrictedForViewer ? (
                    <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>Obra clasificada 18+ restringida para este modo de lectura.</span>
                    </div>
                  ) : post.contentWarnings.length > 0 ? (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                      <p className="font-medium flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Advertencias de contenido:
                      </p>
                      <p className="text-[11px]">{post.contentWarnings.join(' · ')}</p>
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-600 dark:text-zinc-300 line-clamp-3 leading-relaxed">
                      {post.excerpt || 'Sin extracto disponible.'}
                    </p>
                  )}
                </div>

                {/* Card Footer: Reactions, Share, Read */}
                <div className="pt-3 border-t border-[#D6C8AF] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(post.id)}
                      className={`inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 ${
                        post.likedByMe ? 'text-rose-600 dark:text-rose-400 font-medium' : ''
                      }`}
                    >
                      <Heart className="w-3.5 h-3.5" />
                      <span className="font-metrics">{post.likesCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void openPostDetail(post)}
                      className="inline-flex items-center gap-1 hover:text-[#1E40AF] dark:hover:text-blue-400"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span className="font-metrics">{post.commentsCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleSave(post.id)}
                      className={`inline-flex items-center gap-1 hover:text-[#1E40AF] dark:hover:text-blue-400 ${
                        post.savedByMe ? 'text-[#1E40AF] dark:text-blue-400 font-medium' : ''
                      }`}
                      title="Guardar lectura"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                    </button>

                    <span className="inline-flex items-center gap-1 text-[11px] font-metrics">
                      <Eye className="w-3.5 h-3.5" />
                      {post.viewsCount}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleShareLink(post.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition"
                      title="Compartir enlace del escrito"
                    >
                      {copiedPostId === post.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          <span className="text-emerald-700 dark:text-emerald-400">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Compartir enlace</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(post.ageRestrictedForViewer)}
                      onClick={() => void openPostDetail(post)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 disabled:opacity-40"
                    >
                      Leer obra
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Clean Reading Mode Modal */}
      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="font-medium text-[#1E40AF] dark:text-blue-400">
                    {selectedPost.authorName}
                  </span>
                  <span>·</span>
                  <span className="px-2 py-0.5 rounded bg-[#E8DCC6] dark:bg-zinc-800 text-[#18181B] dark:text-zinc-200 font-medium">
                    {selectedPost.literaryCategory || 'Escrito'}
                  </span>
                  <span>·</span>
                  <span>{formatPublicationDate(selectedPost.publishedAt)}</span>
                  <span>·</span>
                  <span>© {selectedPost.authorName} · Ley 11.723</span>
                </div>
                <h2 className="font-editorial text-3xl font-semibold text-[#18181B] dark:text-zinc-100 mt-1">
                  {selectedPost.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={closeSelectedPost}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                aria-label="Cerrar lectura"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {needsWarningGate(selectedPost) ? (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-6 h-6 text-amber-700 dark:text-amber-400 shrink-0" />
                  <div className="space-y-2 text-xs text-amber-950 dark:text-amber-100">
                    <h3 className="font-editorial text-xl font-semibold">
                      Advertencia previa de contenido ({selectedPost.ageRating})
                    </h3>
                    <p>El autor indicó que esta obra incluye temáticas sensibles:</p>
                    <p className="font-semibold">
                      {selectedPost.contentWarnings.length > 0
                        ? selectedPost.contentWarnings.join(' · ')
                        : `Contenido clasificado para ${selectedPost.ageRating}`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={closeSelectedPost}
                    className="px-4 py-2 text-xs font-medium border border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-100 rounded-lg"
                  >
                    Volver atrás
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmedSensitiveIds((prev) => new Set(prev).add(selectedPost.id))
                    }
                    className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
                  >
                    Continuar y leer obra
                  </button>
                </div>
              </div>
            ) : (
              <>
                {selectedPost.coverImageUrl && (
                  <img
                    src={selectedPost.coverImageUrl}
                    alt={selectedPost.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-72 object-cover rounded-xl border border-[#D6C8AF] dark:border-zinc-800"
                  />
                )}

                <div className="font-editorial text-lg leading-relaxed text-[#18181B] dark:text-zinc-200 whitespace-pre-line bg-[#FAF4E8] dark:bg-zinc-950/60 border border-[#D6C8AF]/70 dark:border-zinc-800 rounded-xl p-5 sm:p-7">
                  {selectedPost.content || 'Esta obra aún no tiene contenido escrito.'}
                </div>

                {/* Reactions & Share Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(selectedPost.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition ${
                        selectedPost.likedByMe
                          ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-medium'
                          : 'border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <Heart className="w-3.5 h-3.5" />
                      <span>Me gusta ({selectedPost.likesCount})</span>
                    </button>

                    {REACTION_ITEMS.map((item) => {
                      const active = selectedPost.myReactions?.includes(item.key);
                      const count = selectedPost.reactions?.[item.key] ?? 0;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => void handleToggleReaction(selectedPost.id, item.key)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition ${
                            active
                              ? 'border-[#1E40AF] bg-blue-50/70 dark:bg-blue-950/30 text-[#1E40AF] dark:text-blue-300 font-medium'
                              : 'border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>
                            {item.label}
                            {count > 0 ? ` (${count})` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleShareLink(selectedPost.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 transition"
                  >
                    {copiedPostId === selectedPost.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Enlace copiado</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Compartir enlace del escrito</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Respectful Comments Section */}
                <div className="pt-4 border-t border-[#D6C8AF] dark:border-zinc-800 space-y-4">
                  <h3 className="text-sm font-semibold text-[#18181B] dark:text-zinc-100">
                    Comentarios respetuosos ({comments.length})
                  </h3>

                  {selectedPost.commentPolicy === 'none' ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      El autor desactivó los comentarios en esta publicación.
                    </p>
                  ) : selectedPost.commentPolicy === 'followers' && !currentUser ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      El autor habilitó comentarios solo para seguidores registrados.
                    </p>
                  ) : (
                    <form onSubmit={(e) => void handleAddComment(e)} className="space-y-2.5">
                      {!currentUser && (
                        <input
                          type="text"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Tu nombre o seudónimo (opcional)"
                          className="w-full sm:max-w-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-1.5 text-xs text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400"
                        />
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder="Escribe un comentario respetuoso sobre la obra..."
                          className="flex-1 rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                        />
                        <button
                          type="submit"
                          disabled={postingComment || !commentText.trim()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Comentar</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {commentError && (
                    <p className="text-xs text-rose-700 dark:text-rose-400">{commentError}</p>
                  )}

                  {comments.length > 0 && (
                    <div className="space-y-2.5">
                      {comments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-3 space-y-1 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#18181B] dark:text-zinc-100">
                              {c.authorName}
                            </span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {new Date(c.createdAt).toLocaleString('es-AR')}
                            </span>
                          </div>
                          <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                            {c.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
