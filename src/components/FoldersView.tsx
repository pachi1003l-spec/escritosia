import {
  BookOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  Moon,
  Search,
  Sun,
  Trash2,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import type {
  AuthUser,
  CommunityPost,
  Folder,
  LibraryImage,
  LiteraryDocument,
  PublicFolderCollection,
} from '../types/escritosia';
import {
  fetchCommunityPostDetailShared,
  listSharedWorksByCategory,
  subscribeSharedUpdates,
} from '../services/sharedCloudService';
import {SyncStatusLabel} from './SyncStatusLabel';

interface FoldersViewProps {
  authToken: string;
  currentUser: AuthUser;
  isOnline: boolean;
  folders: Folder[];
  documents: LiteraryDocument[];
  images: LibraryImage[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onCreateFolder: (name: string, description: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onToggleFolderOffline: (folderId: string) => Promise<void>;
  onToggleFolderVisibility: (folderId: string, visibility: 'private' | 'public') => Promise<void>;
  onOpenFolderInEditor: (docId: string) => void;
  onOpenAIForFolder: (folder: Folder) => void;
  onAssignFolderCoverFromLibrary: (folderId: string, imageId: string) => Promise<void>;
}

export const FoldersView: React.FC<FoldersViewProps> = ({
  authToken,
  currentUser,
  isOnline,
  folders,
  documents,
  images,
  darkMode,
  onToggleDarkMode,
  onCreateFolder,
  onDeleteFolder,
  onToggleFolderOffline,
  onToggleFolderVisibility,
  onOpenFolderInEditor,
  onOpenAIForFolder,
  onAssignFolderCoverFromLibrary,
}) => {
  const [tab, setTab] = useState<'mine' | 'public'>('mine');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [pickingCoverFolderId, setPickingCoverFolderId] = useState<string | null>(null);
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);

  const [publicQuery, setPublicQuery] = useState('');
  const [publicCollections, setPublicCollections] = useState<PublicFolderCollection[]>([]);
  const [loadingPublic, setLoadingPublic] = useState(false);
  const [readingPost, setReadingPost] = useState<CommunityPost | null>(null);

  const loadPublicCollections = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!options?.silent) setLoadingPublic(true);
      try {
        const result = await listSharedWorksByCategory({
          authToken,
          currentUser,
          category: 'folders',
          query: publicQuery,
          isOnline,
        });
        if (result.category === 'folders') {
          setPublicCollections(result.collections);
        }
      } finally {
        if (!options?.silent) setLoadingPublic(false);
      }
    },
    [authToken, currentUser, publicQuery, isOnline]
  );

  useEffect(() => {
    if (tab === 'public') {
      void loadPublicCollections();
    }
  }, [tab, loadPublicCollections]);

  useEffect(() => {
    if (tab !== 'public') return;
    const triggerSilent = () => void loadPublicCollections({silent: true});
    const unsubscribe = subscribeSharedUpdates((event) => {
      if (event.type === 'folders_updated' || event.type === 'posts_updated') {
        triggerSilent();
      }
    });
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') triggerSilent();
    };
    window.addEventListener('focus', triggerSilent);
    window.addEventListener('online', triggerSilent);
    document.addEventListener('visibilitychange', handleVisibility);
    const intervalId = isOnline ? window.setInterval(triggerSilent, 15000) : null;
    return () => {
      unsubscribe();
      window.removeEventListener('focus', triggerSilent);
      window.removeEventListener('online', triggerSilent);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [tab, isOnline, loadPublicCollections]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await onCreateFolder(newName.trim(), newDesc.trim());
    setNewName('');
    setNewDesc('');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-6">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
            {tab === 'mine' ? 'Carpetas y colecciones' : 'Colecciones públicas'}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            {tab === 'mine'
              ? 'Organiza tus obras privadas, asigna portadas propias o generadas con IA y elige qué colecciones permanecen descargadas sin conexión o visibles públicamente.'
              : 'Explora colecciones compartidas por autores de la comunidad. Solo muestran obras publicadas; tus borradores privados jamás se exponen.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
            {(
              [
                {id: 'mine', label: 'Mis carpetas'},
                {id: 'public', label: 'Colecciones públicas'},
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                  tab === t.id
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
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 shrink-0"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkMode ? 'Modo claro' : 'Modo oscuro'}</span>
          </button>
        </div>
      </div>

      {tab === 'public' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:max-w-sm">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={publicQuery}
                onChange={(e) => setPublicQuery(e.target.value)}
                placeholder="Buscar colecciones o autores..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
              />
            </div>
            <span className="text-xs font-metrics text-zinc-500 dark:text-zinc-400">
              {publicCollections.length} colecciones públicas
            </span>
          </div>

          {loadingPublic ? (
            <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Cargando colecciones públicas...
            </div>
          ) : publicCollections.length === 0 ? (
            <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-12 text-center space-y-2">
              <BookOpen className="w-8 h-8 mx-auto text-zinc-400 dark:text-zinc-600" />
              <p className="font-editorial text-xl text-[#18181B] dark:text-zinc-100">
                Aún no hay colecciones públicas compartidas
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                Desde «Mis carpetas» puedes marcar una colección como Pública para compartir sus escritos publicados con la comunidad.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {publicCollections.map((col) => (
                <div
                  key={col.id}
                  className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 overflow-hidden flex flex-col"
                >
                  <div className="relative h-44 bg-[#E8DCC6] dark:bg-zinc-950 overflow-hidden">
                    {col.coverImageUrl ? (
                      <img
                        src={col.coverImageUrl}
                        alt={col.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-400 dark:text-zinc-600">
                        <ImageIcon className="w-8 h-8" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      <h2 className="font-editorial text-2xl font-semibold leading-tight">
                        {col.name}
                      </h2>
                      <p className="text-xs text-zinc-200 line-clamp-1 mt-0.5">
                        {col.description || 'Colección literaria pública'}
                      </p>
                    </div>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#18181B] dark:text-zinc-100">
                          <User className="w-3.5 h-3.5" />
                          {col.ownerAuthorName}
                        </span>
                        <span className="font-metrics">
                          {col.publicDocsCount} escritos publicados
                        </span>
                      </div>

                      {col.publicPosts.length > 0 ? (
                        <ul className="divide-y divide-[#D6C8AF] dark:divide-zinc-800 border-t border-b border-[#D6C8AF] dark:border-zinc-800">
                          {col.publicPosts.map((post) => (
                            <li key={post.id}>
                              <button
                                type="button"
                                disabled={Boolean(post.ageRestrictedForViewer)}
                                onClick={() => {
                                  setReadingPost(post);
                                  void fetchCommunityPostDetailShared({
                                    authToken,
                                    postId: post.id,
                                    isOnline,
                                  }).then((detail) => {
                                    if (detail.post) {
                                      setReadingPost((curr) =>
                                        curr?.id === detail.post!.id ? detail.post! : curr
                                      );
                                    }
                                  });
                                }}
                                className="w-full py-2 text-left flex items-center justify-between gap-3 text-[#18181B] dark:text-zinc-100 hover:text-[#1E40AF] dark:hover:text-blue-400 transition disabled:opacity-45"
                              >
                                <span className="text-sm truncate font-medium">
                                  {post.title || 'Sin título'}
                                </span>
                                <span className="text-[11px] font-metrics text-zinc-500 dark:text-zinc-400 shrink-0">
                                  {post.destination === 'rincon' ? 'Rincón' : 'Muro'} · {post.ageRating}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                          Esta colección pública aún no contiene obras publicadas visibles.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Nueva carpeta o colección
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej.: Novela de invierno"
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Nota breve (opcional)
              </label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Capítulos iniciales, bocetos y notas"
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Crear carpeta</span>
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {folders.map((folder) => {
              const folderDocs = documents.filter((d) => d.folderId === folder.id);
              const cover = images.find((img) => img.id === folder.coverImageId) ?? null;
              const isPublic = folder.visibility === 'public';

              return (
                <div
                  key={folder.id}
                  className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 overflow-hidden flex flex-col"
                >
                  <div className="relative h-44 bg-[#E8DCC6] dark:bg-zinc-950 overflow-hidden">
                    {cover ? (
                      <img
                        src={cover.url}
                        alt={folder.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-400 dark:text-zinc-600">
                        <ImageIcon className="w-8 h-8" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      <h2 className="font-editorial text-2xl font-semibold leading-tight">
                        {folder.name}
                      </h2>
                      <p className="text-xs text-zinc-200 line-clamp-1 mt-0.5">
                        {folder.description || 'Colección literaria'}
                      </p>
                    </div>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-metrics">{folderDocs.length} escritos</span>
                        <span aria-hidden="true">·</span>
                        <SyncStatusLabel status={folder.syncStatus} compact />
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          {folder.downloadedOffline ? (
                            <>
                              <HardDrive className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                              <span>Disponible sin conexión</span>
                            </>
                          ) : (
                            <>
                              <WifiOff className="w-3.5 h-3.5" />
                              <span>Solo en línea</span>
                            </>
                          )}
                        </span>
                      </div>

                      {folderDocs.length > 0 ? (
                        <ul className="divide-y divide-[#D6C8AF] dark:divide-zinc-800 border-t border-b border-[#D6C8AF] dark:border-zinc-800">
                          {folderDocs.slice(0, 4).map((doc) => (
                            <li key={doc.id}>
                              <button
                                type="button"
                                onClick={() => onOpenFolderInEditor(doc.id)}
                                className="w-full py-2 text-left flex items-center justify-between gap-3 text-[#18181B] dark:text-zinc-100 hover:text-[#1E40AF] dark:hover:text-blue-400 transition"
                              >
                                <span className="text-sm truncate font-medium">
                                  {doc.title || 'Sin título'}
                                </span>
                                <span className="text-[11px] font-metrics text-zinc-500 dark:text-zinc-400 shrink-0">
                                  {doc.publishDestination &&
                                  doc.publishDestination !== 'none' &&
                                  !doc.archived
                                    ? doc.publishDestination === 'rincon'
                                      ? 'Rincón'
                                      : 'Muro'
                                    : doc.syncStatus === 'synced'
                                      ? doc.downloadedOffline
                                        ? 'Nube y local'
                                        : 'En la nube'
                                      : doc.downloadedOffline
                                        ? 'Local'
                                        : 'En línea'}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                          Aún no hay escritos asignados a esta carpeta.
                        </p>
                      )}

                      {isPublic && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Visible en Colecciones públicas: solo muestra obras publicadas (los borradores privados permanecen ocultos).
                        </p>
                      )}

                      {pickingCoverFolderId === folder.id && (
                        <div className="pt-2 space-y-2">
                          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                            Elegir portada desde tu biblioteca:
                          </p>
                          <div className="grid grid-cols-5 gap-2">
                            {images.map((img) => (
                              <button
                                key={img.id}
                                type="button"
                                onClick={async () => {
                                  await onAssignFolderCoverFromLibrary(folder.id, img.id);
                                  setPickingCoverFolderId(null);
                                }}
                                className="aspect-square rounded-md overflow-hidden border border-[#C9B99C] dark:border-zinc-700 hover:border-[#1E40AF]"
                              >
                                <img
                                  src={img.url}
                                  alt={img.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenAIForFolder(folder)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 whitespace-nowrap"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>Generar imagen con IA</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPickingCoverFolderId((curr) => (curr === folder.id ? null : folder.id))
                          }
                          className="px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                        >
                          Elegir portada
                        </button>
                        <button
                          type="button"
                          onClick={() => void onToggleFolderOffline(folder.id)}
                          className="px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                        >
                          {folder.downloadedOffline ? 'Quitar de offline' : 'Descargar offline'}
                        </button>
                        <button
                          type="button"
                          disabled={togglingVisibilityId === folder.id}
                          onClick={async () => {
                            setTogglingVisibilityId(folder.id);
                            try {
                              await onToggleFolderVisibility(
                                folder.id,
                                isPublic ? 'private' : 'public'
                              );
                            } finally {
                              setTogglingVisibilityId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap disabled:opacity-50"
                          title={
                            isPublic
                              ? 'Colección pública: pulsa para volverla privada'
                              : 'Carpeta privada: pulsa para compartirla en Colecciones públicas'
                          }
                        >
                          {isPublic ? (
                            <>
                              <Globe className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
                              <span>Pública</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              <span>Privada</span>
                            </>
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void onDeleteFolder(folder.id)}
                        className="p-2 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg"
                        title="Eliminar carpeta"
                        aria-label="Eliminar carpeta"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {readingPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {readingPost.authorName} · {readingPost.destination === 'rincon' ? 'Rincón' : 'Muro'} · Clasificación {readingPost.ageRating}
                </p>
                <h2 className="font-editorial text-3xl font-semibold text-[#18181B] dark:text-zinc-100 mt-1">
                  {readingPost.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setReadingPost(null)}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                aria-label="Cerrar lectura"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {readingPost.coverImageUrl && (
              <img
                src={readingPost.coverImageUrl}
                alt={readingPost.title}
                referrerPolicy="no-referrer"
                className="w-full max-h-72 object-cover rounded-xl border border-[#D6C8AF] dark:border-zinc-800"
              />
            )}

            <div className="font-editorial text-lg leading-relaxed text-[#18181B] dark:text-zinc-200 whitespace-pre-line">
              {readingPost.content}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
