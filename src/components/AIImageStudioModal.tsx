import {
  AlertCircle,
  BookOpen,
  Check,
  FolderPlus,
  ImagePlus,
  Layers,
  Loader2,
  Quote,
  RefreshCw,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import type {
  ArtisticStyle,
  AspectRatio,
  Folder,
  ImageGenerationConfig,
  LibraryImage,
  LiteraryDocument,
} from '../types/escritosia';
import {safeFetchJson} from '../utils/apiClient';

interface AIImageStudioModalProps {
  authToken: string;
  isOnline: boolean;
  contextMode: 'editor' | 'folder';
  activeDocument: LiteraryDocument | null;
  activeFolder: Folder | null;
  onSaveToLibrary: (img: LibraryImage) => Promise<void>;
  onInsertIntoDocument: (docId: string, img: LibraryImage) => Promise<void>;
  onSetDocumentCover: (docId: string, img: LibraryImage) => Promise<void>;
  onSetDocumentBackground: (docId: string, img: LibraryImage) => Promise<void>;
  onSetFolderCover: (folderId: string, img: LibraryImage) => Promise<void>;
  onOpenQuoteCard: (img: LibraryImage) => void;
  onDeleteImage: (imgId: string) => Promise<void>;
  onClose: () => void;
}

const ARTISTIC_STYLES: Array<{id: ArtisticStyle; label: string}> = [
  {id: 'libre', label: 'Libre (según descripción)'},
  {id: 'realista', label: 'Realista'},
  {id: 'ilustracion-digital', label: 'Ilustración digital'},
  {id: 'acuarela', label: 'Acuarela'},
  {id: 'anime', label: 'Anime'},
  {id: 'fantasia', label: 'Fantasía'},
  {id: 'minimalista', label: 'Minimalista'},
  {id: 'vintage', label: 'Vintage'},
  {id: 'cinematografico', label: 'Cinematográfico'},
  {id: 'surrealista', label: 'Surrealista'},
  {id: 'arte-abstracto', label: 'Arte abstracto'},
];

const ASPECT_RATIOS: Array<{id: AspectRatio; label: string; hint: string}> = [
  {id: '3:4', label: '3:4', hint: 'Portada'},
  {id: '4:3', label: '4:3', hint: 'Relato'},
  {id: '1:1', label: '1:1', hint: 'Cita'},
  {id: '16:9', label: '16:9', hint: 'Fondo / Carpeta'},
  {id: '9:16', label: '9:16', hint: 'Vertical'},
];

export const AIImageStudioModal: React.FC<AIImageStudioModalProps> = ({
  authToken,
  isOnline,
  contextMode,
  activeDocument,
  activeFolder,
  onSaveToLibrary,
  onInsertIntoDocument,
  onSetDocumentCover,
  onSetDocumentBackground,
  onSetFolderCover,
  onOpenQuoteCard,
  onDeleteImage,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<ArtisticStyle>('acuarela');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(
    contextMode === 'folder' ? '16:9' : '3:4'
  );
  const [config, setConfig] = useState<ImageGenerationConfig | null>(null);
  const [authorizedCost, setAuthorizedCost] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<LibraryImage | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!isOnline || !authToken) return;
    void safeFetchJson<ImageGenerationConfig>('/api/images/config', {
      headers: {Authorization: `Bearer ${authToken}`},
    }).then((result) => {
      if (result.ok && result.data) setConfig(result.data);
    });
  }, [isOnline, authToken]);

  const activeProvider = config?.providers.find((p) => p.id === config.activeProviderId);
  const remainingCredits = config ? Math.max(0, config.dailyLimit - config.usedToday) : 15;

  const handleGenerate = async () => {
    if (!isOnline) {
      setErrorMsg(
        'Estás trabajando sin conexión. Conéctate a internet para generar nuevas imágenes con IA o usa imágenes de tu biblioteca local.'
      );
      return;
    }
    if (!authorizedCost) {
      setErrorMsg('Confirma el uso de créditos antes de iniciar la generación.');
      return;
    }
    if (prompt.trim().length < 4) {
      setErrorMsg('Escribe una descripción más detallada de la escena que deseas ilustrar.');
      return;
    }

    setGenerating(true);
    setErrorMsg(null);
    setSavedFlag(false);
    setActionFeedback(null);

    try {
      const result = await safeFetchJson<{
        error?: string;
        imageUrl?: string;
        providerLabel?: string;
        usedToday?: number;
        dailyLimit?: number;
      }>('/api/images/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          prompt: prompt.trim(),
          style,
          aspectRatio,
          providerId: config?.activeProviderId,
          userConfirmedCost: true,
        }),
      });

      const data = result.data;
      if (!result.ok || !data?.imageUrl) {
        throw new Error(
          result.error ?? data?.error ?? 'No se pudo completar la generación de imagen.'
        );
      }

      if (typeof data.usedToday === 'number' && typeof data.dailyLimit === 'number') {
        setConfig((prev) =>
          prev
            ? {
                ...prev,
                usedToday: data.usedToday!,
                dailyLimit: data.dailyLimit!,
              }
            : prev
        );
      }

      const generated: LibraryImage = {
        id: `img-ai-${Date.now()}`,
        title: prompt.trim().slice(0, 56),
        url: data.imageUrl,
        source: 'ai',
        prompt: prompt.trim(),
        style,
        aspectRatio,
        aiGenerated: true,
        providerLabel: data.providerLabel ?? activeProvider?.name ?? 'Generación IA',
        downloadedOffline: true,
        associatedDocIds: activeDocument ? [activeDocument.id] : [],
        createdAt: new Date().toISOString(),
        syncStatus: 'pending-sync',
      };

      setPreviewImage(generated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado al generar la imagen.');
    } finally {
      setGenerating(false);
    }
  };

  const ensureSaved = async (): Promise<LibraryImage | null> => {
    if (!previewImage) return null;
    if (!savedFlag) {
      await onSaveToLibrary(previewImage);
      setSavedFlag(true);
    }
    return previewImage;
  };

  const handleSaveOnly = async () => {
    await ensureSaved();
    setActionFeedback('Guardada en tu biblioteca personal.');
  };

  const handleInsert = async () => {
    if (!activeDocument) return;
    const img = await ensureSaved();
    if (!img) return;
    await onInsertIntoDocument(activeDocument.id, img);
    setActionFeedback('Ilustración insertada en el escrito activo.');
  };

  const handleDocCover = async () => {
    if (!activeDocument) return;
    const img = await ensureSaved();
    if (!img) return;
    await onSetDocumentCover(activeDocument.id, img);
    setActionFeedback('Establecida como portada del escrito.');
  };

  const handleDocBackground = async () => {
    if (!activeDocument) return;
    const img = await ensureSaved();
    if (!img) return;
    await onSetDocumentBackground(activeDocument.id, img);
    setActionFeedback('Establecida como fondo personalizado del escrito.');
  };

  const handleFolderCover = async () => {
    if (!activeFolder) return;
    const img = await ensureSaved();
    if (!img) return;
    await onSetFolderCover(activeFolder.id, img);
    setActionFeedback(`Establecida como portada de «${activeFolder.name}».`);
  };

  const handleDiscard = async () => {
    if (!previewImage) return;
    if (savedFlag) {
      await onDeleteImage(previewImage.id);
    }
    setPreviewImage(null);
    setSavedFlag(false);
    setActionFeedback('Imagen descartada.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 text-[#18181B] dark:text-zinc-100 p-6 shadow-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4 shrink-0">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Generar imagen con IA
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              {contextMode === 'folder' && activeFolder
                ? `Creando recurso visual privado para la colección «${activeFolder.name}».`
                : activeDocument
                  ? `Acompaña «${activeDocument.title || 'Sin título'}» sin alterar el texto escrito.`
                  : 'Crea ilustraciones literarias para tus obras y biblioteca privada.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            aria-label="Cerrar generador"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 overflow-y-auto pr-1">
          <div className="lg:col-span-7 space-y-4">
            {!isOnline && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Sin conexión a internet. La generación con IA requiere conexión, pero puedes seguir usando e insertando las imágenes ya guardadas en tu biblioteca local.
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Descripción de la escena o portada
              </label>
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ej.: Una persona sentada frente a una ventana mientras llueve, con una iluminación tenue, una atmósfera nostálgica y un estilo de ilustración artística."
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3.5 py-2.5 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Estilo artístico de referencia (opcional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ARTISTIC_STYLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStyle(item.id)}
                    className={`px-3 py-1.5 text-xs rounded-lg border transition whitespace-nowrap ${
                      style === item.id
                        ? 'border-[#1E40AF] bg-[#1E40AF] text-white font-medium'
                        : 'border-[#D6C8AF] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Proporción de imagen
              </label>
              <div className="grid grid-cols-5 gap-2">
                {ASPECT_RATIOS.map((ratio) => (
                  <button
                    key={ratio.id}
                    type="button"
                    onClick={() => setAspectRatio(ratio.id)}
                    className={`px-2 py-2 rounded-lg border text-center transition ${
                      aspectRatio === ratio.id
                        ? 'border-[#1E40AF] bg-[#1E40AF]/10 dark:bg-blue-950/40 text-[#1E40AF] dark:text-blue-300 font-medium'
                        : 'border-[#D6C8AF] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <span className="block text-xs font-metrics">{ratio.label}</span>
                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                      {ratio.hint}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#E8DCC6]/70 dark:bg-zinc-950 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#18181B] dark:text-zinc-100 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
                  <span>{activeProvider?.name ?? 'Proveedor editorial IA'}</span>
                </span>
                <span className="font-metrics text-zinc-600 dark:text-zinc-400">
                  Cupo diario: {remainingCredits} / {config?.dailyLimit ?? 15} disponibles
                </span>
              </div>

              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Cada generación consume{' '}
                <strong className="text-[#18181B] dark:text-zinc-200">
                  {activeProvider?.creditCostPerImage ?? 1} crédito(s)
                </strong>{' '}
                de tu límite configurado{' '}
                {activeProvider?.requiresPaidKey
                  ? '(este proveedor utiliza una clave con facturación en el servidor).'
                  : '(incluido sin cobros automáticos).'}
              </p>

              <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={authorizedCost}
                  onChange={(e) => setAuthorizedCost(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-400 text-[#1E40AF] focus:ring-[#1E40AF]"
                />
                <span className="text-xs text-[#18181B] dark:text-zinc-200">
                  Autorizo esta generación y confirmo que la descripción respeta los derechos de terceros y las normas de uso.
                </span>
              </label>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={generating || !isOnline}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 disabled:opacity-50 transition whitespace-nowrap"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generando ilustración...</span>
                  </>
                ) : (
                  <>
                    <ImagePlus className="w-4 h-4" />
                    <span>{previewImage ? 'Volver a generar' : 'Generar imagen'}</span>
                  </>
                )}
              </button>
              {previewImage && (
                <button
                  type="button"
                  disabled={generating || !isOnline}
                  onClick={() => void handleGenerate()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Nueva variación</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-4">
            {previewImage ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>Previsualización · Generada con IA</span>
                  <span className="font-metrics">{previewImage.aspectRatio}</span>
                </div>

                <div className="rounded-lg overflow-hidden border border-[#D6C8AF] dark:border-zinc-800 bg-[#E8DCC6] dark:bg-zinc-900 flex items-center justify-center max-h-72">
                  <img
                    src={previewImage.url}
                    alt={previewImage.title}
                    referrerPolicy="no-referrer"
                    className="max-h-72 w-auto object-contain"
                  />
                </div>

                {actionFeedback && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    <span>{actionFeedback}</span>
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveOnly()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savedFlag ? 'Guardada' : 'Guardar'}</span>
                  </button>

                  {activeDocument && (
                    <button
                      type="button"
                      onClick={() => void handleInsert()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Insertar en escrito</span>
                    </button>
                  )}

                  {activeDocument && (
                    <button
                      type="button"
                      onClick={() => void handleDocCover()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Usar como portada</span>
                    </button>
                  )}

                  {activeDocument && (
                    <button
                      type="button"
                      onClick={() => void handleDocBackground()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Establecer fondo</span>
                    </button>
                  )}

                  {activeFolder && (
                    <button
                      type="button"
                      onClick={() => void handleFolderCover()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 col-span-2"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>Usar como portada de carpeta</span>
                    </button>
                  )}

                  {activeDocument && (
                    <button
                      type="button"
                      onClick={async () => {
                        const saved = await ensureSaved();
                        if (saved) onOpenQuoteCard(saved);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      <Quote className="w-3.5 h-3.5" />
                      <span>Tarjeta de cita</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDiscard()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
                <div className="w-12 h-12 rounded-full bg-[#E8DCC6] dark:bg-zinc-800 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
                  <ImagePlus className="w-5 h-5" />
                </div>
                <p className="mt-3 font-editorial text-lg font-medium text-[#18181B] dark:text-zinc-200">
                  Previsualización literaria
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 max-w-xs leading-relaxed">
                  Describe la imagen, elige un estilo artístico y autoriza la generación para ver el resultado antes de insertarlo o guardarlo.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
