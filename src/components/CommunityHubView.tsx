import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  BookOpen,
  Eye,
  Flag,
  Heart,
  Lock,
  MessageSquare,
  Moon,
  Search,
  Send,
  ShieldAlert,
  Sun,
  User,
  UserCheck,
  UserPlus,
  UserX,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import type {
  AuthUser,
  CommunityComment,
  CommunityPost,
  LiteraryDocument,
  PublicAuthorProfile,
  ReportReason,
  ReportTargetType,
} from '../types/escritosia';
import {ReportModal} from './ReportModal';
import {safeFetchJson} from '../utils/apiClient';
import {
  type AuthorStats,
  addCommentShared,
  fetchAuthorProfileShared,
  fetchAuthorStatsShared,
  fetchCommunityPostDetailShared,
  listSharedWorksByCategory,
  subscribeSharedUpdates,
  toggleFollowShared,
  toggleLikeShared,
  toggleSaveShared,
} from '../services/sharedCloudService';

interface CommunityHubViewProps {
  authToken: string;
  currentUser: AuthUser;
  documents: LiteraryDocument[];
  isOnline: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export const CommunityHubView: React.FC<CommunityHubViewProps> = ({
  authToken,
  currentUser,
  documents,
  isOnline,
  darkMode,
  onToggleDarkMode,
}) => {
  const [section, setSection] = useState<'muro' | 'rincon' | 'saved' | 'stats'>('muro');
  const [searchQuery, setSearchQuery] = useState('');
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<AuthorStats | null>(null);

  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [confirmedSensitiveIds, setConfirmedSensitiveIds] = useState<Set<string>>(new Set());

  const [profileModal, setProfileModal] = useState<PublicAuthorProfile | null>(null);
  const [reportState, setReportState] = useState<{
    targetType: ReportTargetType;
    targetId: string;
    targetLabel: string;
    defaultReason?: ReportReason;
  } | null>(null);

  const loadFeed = useCallback(
    async (options?: {silent?: boolean}) => {
      if (section === 'stats') return;
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const result = await listSharedWorksByCategory({
          authToken,
          currentUser,
          category: section === 'saved' ? 'saved' : section,
          query: searchQuery,
          isOnline,
        });
        if (result.category !== 'folders' && result.category !== 'library') {
          setPosts(result.posts);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [authToken, currentUser, section, searchQuery, isOnline]
  );

  const loadStats = useCallback(async () => {
    const nextStats = await fetchAuthorStatsShared({
      authToken,
      currentUser,
      documents,
      isOnline,
    });
    setStats(nextStats);
  }, [authToken, currentUser, documents, isOnline]);

  useEffect(() => {
    if (section === 'stats') void loadStats();
    else void loadFeed();
  }, [section, loadFeed, loadStats]);

  // Refresco automático ante eventos entre pestañas, retorno de foco o actualización periódica
  useEffect(() => {
    const triggerSilentRefresh = () => {
      if (section === 'stats') void loadStats();
      else void loadFeed({silent: true});
    };

    const unsubscribe = subscribeSharedUpdates((event) => {
      if (event.type === 'posts_updated') {
        triggerSilentRefresh();
      }
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentRefresh();
      }
    };

    window.addEventListener('focus', triggerSilentRefresh);
    window.addEventListener('online', triggerSilentRefresh);
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = isOnline
      ? window.setInterval(triggerSilentRefresh, 15000)
      : null;

    return () => {
      unsubscribe();
      window.removeEventListener('focus', triggerSilentRefresh);
      window.removeEventListener('online', triggerSilentRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [section, isOnline, loadFeed, loadStats]);

  const openPostDetail = async (post: CommunityPost) => {
    setSelectedPost(post);
    setCommentError(null);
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

    const updatedPost = await toggleLikeShared({
      authToken,
      currentUser,
      postId,
      isOnline,
    });
    if (updatedPost) {
      setPosts((prev) => prev.map((p) => (p.id === postId ? updatedPost : p)));
      setSelectedPost((prev) => (prev && prev.id === postId ? updatedPost : prev));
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

    const updatedPost = await toggleSaveShared({
      authToken,
      currentUser,
      postId,
      isOnline,
    });
    if (updatedPost) {
      setPosts((prev) => {
        if (section === 'saved' && !updatedPost.savedByMe) {
          return prev.filter((p) => p.id !== postId);
        }
        return prev.map((p) => (p.id === postId ? updatedPost : p));
      });
      setSelectedPost((prev) => (prev && prev.id === postId ? updatedPost : prev));
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost || !commentText.trim()) return;
    setCommentError(null);
    setPostingComment(true);
    try {
      const trimmed = commentText.trim();
      const {comment} = await addCommentShared({
        authToken,
        currentUser,
        postId: selectedPost.id,
        content: trimmed,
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
      setCommentError(err instanceof Error ? err.message : 'Error al comentar.');
    } finally {
      setPostingComment(false);
    }
  };

  const openAuthorProfile = async (userId: string) => {
    const profile = await fetchAuthorProfileShared({
      authToken,
      targetUserId: userId,
      currentUser,
      isOnline,
    });
    if (profile) {
      setProfileModal(profile);
    }
  };

  const handleFollowToggle = async (targetUserId: string) => {
    const {isFollowing} = await toggleFollowShared({
      authToken,
      currentUser,
      targetUserId,
      isOnline,
    });
    setProfileModal((prev) =>
      prev
        ? {
            ...prev,
            isFollowing,
            followersCount: Math.max(0, prev.followersCount + (isFollowing ? 1 : -1)),
          }
        : null
    );
  };

  const handleBlockOrMute = async (
    targetUserId: string,
    kind: 'block' | 'mute',
    enable: boolean
  ) => {
    const endpoint = kind === 'block' ? '/api/safety/block' : '/api/safety/mute';
    const body = kind === 'block' ? {targetUserId, block: enable} : {targetUserId, mute: enable};
    await safeFetchJson(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(body),
    });
    setProfileModal((prev) =>
      prev
        ? {
            ...prev,
            isBlocked: kind === 'block' ? enable : prev.isBlocked,
            isMuted: kind === 'mute' ? enable : prev.isMuted,
          }
        : null
    );
    if (enable) {
      setSelectedPost(null);
      void loadFeed({silent: true});
    }
  };

  const needsWarningGate = (post: CommunityPost) =>
    (post.ageRating !== 'ATP' || post.contentWarnings.length > 0) &&
    !confirmedSensitiveIds.has(post.id);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-6">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
            {section === 'muro'
              ? 'El Muro literario'
              : section === 'rincon'
                ? 'El Rincón íntimo'
                : section === 'saved'
                  ? 'Lecturas guardadas'
                  : 'Estadísticas de autoría'}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Comunidad protegida con clasificación por edades, advertencias previas, derechos de autor (Ley 11.723) y control de convivencia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
            {(
              [
                {id: 'muro', label: 'Muro'},
                {id: 'rincon', label: 'Rincón'},
                {id: 'saved', label: 'Guardados'},
                {id: 'stats', label: 'Estadísticas'},
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                  section === t.id
                    ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
            aria-label="Cambiar modo oscuro o claro"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-center gap-3 text-xs text-amber-900 dark:text-amber-200">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            El Muro comunitario, los perfiles y las denuncias requieren conexión a internet. Tus escritos descargados siguen plenamente disponibles en la pestaña Escritos.
          </span>
        </div>
      )}

      {section === 'stats' ? (
        <div className="space-y-6">
          {stats ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                {label: 'Escritos totales', value: stats.totalDocuments},
                {label: 'Disponibles sin conexión', value: stats.offlineDocuments},
                {label: 'Obras colaborativas', value: stats.collaborativeDocuments},
                {label: 'Palabras escritas', value: stats.totalWords},
                {label: 'Obras publicadas', value: stats.publishedCount},
                {label: 'Lecturas acumuladas', value: stats.totalViews},
                {label: 'Me gusta recibidos', value: stats.totalLikes},
                {label: 'Guardados por lectores', value: stats.totalSaves},
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5"
                >
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{item.label}</p>
                  <p className="mt-1 font-metrics text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              <BarChart3 className="w-8 h-8 mx-auto mb-2 opacity-50" />
              Cargando estadísticas de tus obras...
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar obras o autores..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
              />
            </div>

            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {currentUser.isMinor
                ? 'Protección activa: obras 18+ ocultadas automáticamente'
                : 'Clasificación orientativa declarada por cada autor'}
            </span>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Cargando publicaciones...
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-12 text-center space-y-2">
              <BookOpen className="w-8 h-8 mx-auto text-zinc-400 dark:text-zinc-600" />
              <p className="font-editorial text-xl text-[#18181B] dark:text-zinc-100">
                {section === 'saved'
                  ? 'Todavía no guardaste obras en tu lista'
                  : 'Aún no hay publicaciones en esta sección'}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                Desde la pestaña Escritos puedes abrir «Publicación, privacidad y colaboración» en cualquier manuscrito para compartirlo en el Muro o en el Rincón.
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
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <button
                        type="button"
                        onClick={() => void openAuthorProfile(post.authorUserId)}
                        className="font-medium text-[#18181B] dark:text-zinc-100 hover:text-[#1E40AF] dark:hover:text-blue-400 inline-flex items-center gap-1.5"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>{post.authorName}</span>
                      </button>

                      <div className="flex items-center gap-2 font-metrics text-[11px]">
                        <span>{post.destination === 'rincon' ? 'Rincón' : 'Muro'}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            post.ageRating === '18+'
                              ? 'text-rose-700 dark:text-rose-400 font-semibold'
                              : post.ageRating !== 'ATP'
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : ''
                          }
                        >
                          {post.ageRating}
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
                        <span>Obra restringida para el tramo de edad configurado en tu cuenta.</span>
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
                        title="Guardar en Guardados"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>

                      <span className="inline-flex items-center gap-1 text-[11px] font-metrics">
                        <Eye className="w-3.5 h-3.5" />
                        {post.viewsCount}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {post.authorUserId !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() =>
                            setReportState({
                              targetType: 'publication',
                              targetId: post.id,
                              targetLabel: post.title,
                            })
                          }
                          className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
                          title="Denunciar publicación"
                          aria-label="Denunciar publicación"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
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
        </>
      )}

      {/* Publication Reader + Sensitive Content Gate + Comments */}
      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPost(null);
                      void openAuthorProfile(selectedPost.authorUserId);
                    }}
                    className="font-medium text-[#1E40AF] dark:text-blue-400 hover:underline"
                  >
                    {selectedPost.authorName}
                  </button>
                  <span>·</span>
                  <span>Clasificación {selectedPost.ageRating}</span>
                  <span>·</span>
                  <span>© {selectedPost.authorName} · Ley 11.723</span>
                </div>
                <h2 className="font-editorial text-3xl font-semibold text-[#18181B] dark:text-zinc-100 mt-1">
                  {selectedPost.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setSelectedPost(null)}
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
                    <p>
                      El autor indicó que esta obra incluye temáticas sensibles:
                    </p>
                    <p className="font-semibold">
                      {selectedPost.contentWarnings.length > 0
                        ? selectedPost.contentWarnings.join(' · ')
                        : `Contenido clasificado para ${selectedPost.ageRating}`}
                    </p>
                    <p className="text-[11px] opacity-85">
                      Nota: La clasificación declarada por el autor es orientativa y no equivale a una verificación formal de edad. Tú decides si deseas continuar leyendo.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedPost(null)}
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

                <div className="font-editorial text-lg leading-relaxed text-[#18181B] dark:text-zinc-200 whitespace-pre-line">
                  {selectedPost.content}
                </div>

                {selectedPost.authorUserId !== currentUser.id && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#D6C8AF] dark:border-zinc-800 text-xs">
                    <span className="text-zinc-500 dark:text-zinc-400">
                      ¿Detectaste un incumplimiento o uso no autorizado de tu obra?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setReportState({
                            targetType: 'plagiarism',
                            targetId: selectedPost.id,
                            targetLabel: selectedPost.title,
                            defaultReason: 'plagio',
                          })
                        }
                        className="px-3 py-1.5 rounded-lg border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                      >
                        Denunciar plagio
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReportState({
                            targetType: 'publication',
                            targetId: selectedPost.id,
                            targetLabel: selectedPost.title,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        Denunciar publicación
                      </button>
                    </div>
                  </div>
                )}

                {/* Comments Section */}
                <div className="pt-4 border-t border-[#D6C8AF] dark:border-zinc-800 space-y-4">
                  <h3 className="text-sm font-semibold text-[#18181B] dark:text-zinc-100">
                    Comentarios ({comments.length})
                  </h3>

                  {selectedPost.commentPolicy === 'none' ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      El autor desactivó los comentarios en esta publicación.
                    </p>
                  ) : (
                    <form onSubmit={(e) => void handleAddComment(e)} className="flex gap-2">
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder={
                          selectedPost.commentPolicy === 'followers'
                            ? 'Solo seguidores pueden comentar...'
                            : 'Escribe un comentario respetuoso...'
                        }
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
                    </form>
                  )}

                  {commentError && (
                    <p className="text-xs text-rose-700 dark:text-rose-400">{commentError}</p>
                  )}

                  <div className="space-y-2.5">
                    {comments.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-3 flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPost(null);
                                void openAuthorProfile(c.authorUserId);
                              }}
                              className="font-semibold text-[#18181B] dark:text-zinc-100 hover:underline"
                            >
                              {c.authorName}
                            </button>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {new Date(c.createdAt).toLocaleString('es-AR')}
                            </span>
                          </div>
                          <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                            {c.content}
                          </p>
                        </div>

                        {c.authorUserId !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() =>
                              setReportState({
                                targetType: 'comment',
                                targetId: c.id,
                                targetLabel: `${c.authorName}: "${c.content.slice(0, 60)}"`,
                              })
                            }
                            className="p-1 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                            title="Denunciar comentario"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Author Profile Modal */}
      {profileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
              <div>
                <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {profileModal.authorName}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  {profileModal.followersCount} seguidores · {profileModal.followingCount} siguiendo · Visibilidad:{' '}
                  {profileModal.profileVisibility}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProfileModal(null)}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {profileModal.restrictedByPrivacy ? (
              <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-6 text-center space-y-2">
                <Lock className="w-6 h-6 mx-auto text-zinc-400" />
                <p className="text-sm font-medium text-[#18181B] dark:text-zinc-100">
                  Perfil privado o restringido
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Por configuración de privacidad o bloqueo mutuo, las publicaciones de este perfil no están visibles.
                </p>
              </div>
            ) : (
              <>
                {profileModal.bio && (
                  <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                    {profileModal.bio}
                  </p>
                )}

                {profileModal.id !== currentUser.id && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleFollowToggle(profileModal.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
                    >
                      {profileModal.isFollowing ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Siguiendo</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Seguir autor</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void handleBlockOrMute(profileModal.id, 'mute', !profileModal.isMuted)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>{profileModal.isMuted ? 'Quitar silencio' : 'Silenciar'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void handleBlockOrMute(profileModal.id, 'block', !profileModal.isBlocked)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>{profileModal.isBlocked ? 'Desbloquear' : 'Bloquear usuario'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setReportState({
                          targetType: 'profile',
                          targetId: profileModal.id,
                          targetLabel: profileModal.authorName,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Denunciar perfil</span>
                    </button>
                  </div>
                )}

                <div className="space-y-3 pt-2">
                  <h3 className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                    Publicaciones visibles ({profileModal.posts.length})
                  </h3>
                  {profileModal.posts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setProfileModal(null);
                        void openPostDetail(p);
                      }}
                      className="w-full text-left rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-4 hover:border-[#1E40AF] transition"
                    >
                      <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                        <span>{p.destination === 'rincon' ? 'Rincón' : 'Muro'}</span>
                        <span className="font-metrics">{p.ageRating}</span>
                      </div>
                      <p className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100 mt-1">
                        {p.title}
                      </p>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {reportState && (
        <ReportModal
          authToken={authToken}
          targetType={reportState.targetType}
          targetId={reportState.targetId}
          targetLabel={reportState.targetLabel}
          defaultReason={reportState.defaultReason}
          onClose={() => setReportState(null)}
        />
      )}
    </div>
  );
};
