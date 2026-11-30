import {
  BookOpen,
  Download,
  Globe,
  HardDrive,
  ImagePlus,
  Lock,
  Moon,
  Sun,
  Trash2,
  Upload,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import type {
  AuthUser,
  LibraryImage,
  LiteraryDocument,
  PublicLibraryAsset,
} from '../types/escritosia';
import {listSharedWorksByCategory, subscribeSharedUpdates} from '../services/sharedCloudService';

interface LibraryViewProps {
  authToken: string;
  currentUser: AuthUser;
  isOnline: boolean;
  images: LibraryImage[];
  documents: LiteraryDocument[];
  activeDocument: LiteraryDocument | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUploadImage: (file: File) => Promise<void>;
  onOpenAIStudio: () => void;
  onToggleImageOffline: (imageId: string) => Promise<void>;
  onToggleImageVisibility: (imageId: string, visibility: 'private' | 'public') => Promise<void>;
  onAssociateDoc: (imageId: string, docId: string) => Promise<void>;
  onInsertIntoActiveDoc: (image: LibraryImage) => Promise<void>;
  onSetCoverOnActiveDoc: (image: LibraryImage) => Promise<void>;
  onDeleteImage: (imageId: string) => Promise<void>;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  authToken,
  currentUser,
  isOnline,
  images,
  documents,
  activeDocument,
  darkMode,
  onToggleDarkMode,
  onUploadImage,
  onOpenAIStudio,
  onToggleImageOffline,
  onToggleImageVisibility,
  onAssociateDoc,
  onInsertIntoActiveDoc,
  onSetCoverOnActiveDoc,
  onDeleteImage,
}) => {
  const [filter, setFilter] = useState<'all' | 'ai' | 'upload' | 'offline' | 'community'>('all');
  const [lightboxImg, setLightboxImg] = useState<LibraryImage | null>(null);
  const [lightboxAsset, setLightboxAsset] = useState<PublicLibraryAsset | null>(null);
  const [togglingVisibilityId, setTogglingVisibilityId] = useState<string | null>(null);
  const [communityAssets, setCommunityAssets] = useState<PublicLibraryAsset[]>([]);
  const [loadingCommunity, setLoadingCommunity] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadCommunityLibrary = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!options?.silent) setLoadingCommunity(true);
      try {
        const result = await listSharedWorksByCategory({
          authToken,
          currentUser,
          category: 'library',
          isOnline,
        });
        if (result.category === 'library') {
          setCommunityAssets(result.assets);
        }
      } finally {
        if (!options?.silent) setLoadingCommunity(false);
      }
    },
    [authToken, currentUser, isOnline]
  );

  useEffect(() => {
    if (filter === 'community') {
      void loadCommunityLibrary();
    }
  }, [filter, loadCommunityLibrary]);

  useEffect(() => {
    if (filter !== 'community') return;
    const triggerSilent = () => void loadCommunityLibrary({silent: true});
    const unsubscribe = subscribeSharedUpdates((event) => {
      if (event.type === 'library_updated') triggerSilent();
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
  }, [filter, isOnline, loadCommunityLibrary]);

  const filtered = images.filter((img) => {
    if (filter === 'ai') return img.aiGenerated;
    if (filter === 'upload') return img.source === 'upload';
    if (filter === 'offline') return img.downloadedOffline;
    return true;
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await onUploadImage(file);
    e.target.value = '';
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-6">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
            {filter === 'community' ? 'Biblioteca compartida' : 'Biblioteca personal de imágenes'}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {filter === 'community'
              ? 'Ilustraciones y fotografías compartidas públicamente por autores de ESCRITOSIA.'
              : 'Conserva ilustraciones generadas con IA y fotografías propias de forma privada para reutilizarlas en portadas, relatos y tarjetas de citas.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
            aria-label="Cambiar modo oscuro o claro"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Subir imagen propia</span>
          </button>
          <button
            type="button"
            onClick={onOpenAIStudio}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Generar imagen con IA</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800 overflow-x-auto">
          {(
            [
              {id: 'all', label: 'Todas'},
              {id: 'ai', label: 'Generadas con IA'},
              {id: 'upload', label: 'Subidas por mí'},
              {id: 'offline', label: 'Disponibles sin conexión'},
              {id: 'community', label: 'Comunidad'},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs font-metrics text-zinc-500 dark:text-zinc-400">
          {filter === 'community'
            ? `${communityAssets.length} recursos compartidos`
            : `${filtered.length} recursos en archivo`}
        </span>
      </div>

      {filter === 'community' ? (
        loadingCommunity ? (
          <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Cargando biblioteca compartida...
          </div>
        ) : communityAssets.length === 0 ? (
          <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-12 text-center">
            <p className="font-editorial text-xl text-[#18181B] dark:text-zinc-200">
              Aún no hay imágenes compartidas en la comunidad
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Tus imágenes permanecen privadas por defecto. Puedes marcar cualquiera como Pública desde tu biblioteca personal.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {communityAssets.map((asset) => (
              <article
                key={asset.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxAsset(asset)}
                  className="relative aspect-[4/3] bg-[#E8DCC6] dark:bg-zinc-950 overflow-hidden group text-left"
                >
                  <img
                    src={asset.url}
                    alt={asset.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1 font-medium text-[#18181B] dark:text-zinc-200">
                        <User className="w-3 h-3" />
                        {asset.ownerAuthorName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{asset.aiGenerated ? 'Generada con IA' : 'Imagen compartida'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-metrics">{asset.aspectRatio}</span>
                    </div>
                    <h3 className="mt-1 font-editorial text-lg font-semibold text-[#18181B] dark:text-zinc-100 line-clamp-1">
                      {asset.title}
                    </h3>
                    {asset.prompt && (
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">
                        {asset.prompt}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#D6C8AF] dark:border-zinc-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setLightboxAsset(asset)}
                      className="px-2.5 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-md hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      Ver detalle
                    </button>
                    <a
                      href={asset.url}
                      download={`${asset.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'imagen'}`}
                      className="inline-flex items-center justify-center p-1.5 border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-md hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                      title="Descargar imagen"
                      aria-label="Descargar imagen"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-12 text-center">
          <p className="font-editorial text-xl text-[#18181B] dark:text-zinc-200">
            No hay imágenes en esta vista
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Genera una ilustración nueva con IA o sube un archivo desde tu dispositivo.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((img) => {
            const isPublic = img.visibility === 'public';
            return (
              <article
                key={img.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxImg(img)}
                  className="relative aspect-[4/3] bg-[#E8DCC6] dark:bg-zinc-950 overflow-hidden group text-left"
                >
                  <img
                    src={img.url}
                    alt={img.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span>{img.aiGenerated ? 'Generada con IA' : 'Imagen propia'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-metrics">{img.aspectRatio}</span>
                      <span aria-hidden="true">·</span>
                      <span>{img.downloadedOffline ? 'Sin conexión' : 'En línea'}</span>
                    </div>
                    <h3 className="mt-1 font-editorial text-lg font-semibold text-[#18181B] dark:text-zinc-100 line-clamp-1">
                      {img.title}
                    </h3>
                    {img.prompt && (
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">
                        {img.prompt}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeDocument && (
                        <>
                          <button
                            type="button"
                            onClick={() => void onInsertIntoActiveDoc(img)}
                            className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-md hover:opacity-90 whitespace-nowrap"
                          >
                            Insertar en escrito
                          </button>
                          <button
                            type="button"
                            onClick={() => void onSetCoverOnActiveDoc(img)}
                            className="px-2.5 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-md hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                          >
                            Portada
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={togglingVisibilityId === img.id}
                        onClick={async () => {
                          setTogglingVisibilityId(img.id);
                          try {
                            await onToggleImageVisibility(
                              img.id,
                              isPublic ? 'private' : 'public'
                            );
                          } finally {
                            setTogglingVisibilityId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-md hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
                        title={
                          isPublic
                            ? 'Imagen pública en Comunidad: pulsa para volverla privada'
                            : 'Imagen privada: pulsa para compartirla en Comunidad'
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
                      <button
                        type="button"
                        onClick={() => void onToggleImageOffline(img.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-md hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                        title={
                          img.downloadedOffline
                            ? 'Disponible sin conexión'
                            : 'Marcar para uso sin conexión'
                        }
                      >
                        {img.downloadedOffline ? (
                          <HardDrive className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <WifiOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <a
                        href={img.url}
                        download={`${img.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'imagen'}`}
                        className="inline-flex items-center justify-center p-1.5 border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-md hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                        title="Descargar imagen"
                        aria-label="Descargar imagen"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void onDeleteImage(img.id)}
                        className="ml-auto p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
                        title="Eliminar imagen"
                        aria-label="Eliminar imagen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {lightboxImg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-3xl rounded-xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 text-[#18181B] dark:text-zinc-100 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {lightboxImg.title}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {lightboxImg.aiGenerated ? 'Generada con IA' : 'Imagen subida por el autor'} ·{' '}
                  {lightboxImg.providerLabel} · {lightboxImg.aspectRatio}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                aria-label="Cerrar vista"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-lg overflow-hidden bg-[#E8DCC6] dark:bg-zinc-950 max-h-[55vh] flex items-center justify-center">
              <img
                src={lightboxImg.url}
                alt={lightboxImg.title}
                referrerPolicy="no-referrer"
                className="max-h-[55vh] w-auto object-contain"
              />
            </div>

            {lightboxImg.prompt && (
              <p className="text-xs text-zinc-600 dark:text-zinc-300">
                <strong>Descripción:</strong> {lightboxImg.prompt}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-zinc-500" />
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      void onAssociateDoc(lightboxImg.id, e.target.value);
                    }
                  }}
                  className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 px-3 py-1.5 text-xs"
                >
                  <option value="" disabled>
                    Asociar a un escrito...
                  </option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title || 'Sin título'}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 font-metrics">
                  {lightboxImg.associatedDocIds.length} asociados
                </span>
              </div>

              <a
                href={lightboxImg.url}
                download={`${lightboxImg.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'imagen'}`}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar archivo</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {lightboxAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-3xl rounded-xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 text-[#18181B] dark:text-zinc-100 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {lightboxAsset.title}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Compartida por {lightboxAsset.ownerAuthorName} ·{' '}
                  {lightboxAsset.aiGenerated ? 'Generada con IA' : 'Imagen compartida'} ·{' '}
                  {lightboxAsset.providerLabel} · {lightboxAsset.aspectRatio}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxAsset(null)}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                aria-label="Cerrar vista"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-lg overflow-hidden bg-[#E8DCC6] dark:bg-zinc-950 max-h-[55vh] flex items-center justify-center">
              <img
                src={lightboxAsset.url}
                alt={lightboxAsset.title}
                referrerPolicy="no-referrer"
                className="max-h-[55vh] w-auto object-contain"
              />
            </div>

            {lightboxAsset.prompt && (
              <p className="text-xs text-zinc-600 dark:text-zinc-300">
                <strong>Descripción:</strong> {lightboxAsset.prompt}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
              <a
                href={lightboxAsset.url}
                download={`${lightboxAsset.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'imagen'}`}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar archivo</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
