import {Download, Loader2, Share, Smartphone, X} from 'lucide-react';
import React, {useState} from 'react';
import {APP_DOWNLOAD_CONFIG, getSafeDownloadUrl} from '../config/appDownload';
import {usePWAInstall} from '../hooks/usePWAInstall';

type PWAInstallVariant = 'compact' | 'panel' | 'header' | 'footer';

export const PWAInstallButton: React.FC<{variant?: PWAInstallVariant}> = ({
  variant = 'compact',
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const safeDownloadUrl = getSafeDownloadUrl();
  const isDiscreteAppButton = variant === 'header' || variant === 'footer';

  const handleAction = async () => {
    setStatusNote(null);

    if (safeDownloadUrl) {
      setPreparing(true);
      try {
        const anchor = window.document.createElement('a');
        anchor.href = safeDownloadUrl;
        anchor.download = '';
        anchor.rel = 'noopener noreferrer';
        anchor.click();
        setStatusNote('Iniciando la descarga de ESCRITOSIA...');
      } finally {
        setTimeout(() => setPreparing(false), 600);
      }
      return;
    }

    if (isInstallable) {
      setPreparing(true);
      try {
        const accepted = await install();
        if (!accepted) {
          setStatusNote(
            'Instalación cancelada. Puedes volver a intentarlo desde aquí cuando quieras.'
          );
          setShowGuide(true);
        }
      } finally {
        setPreparing(false);
      }
      return;
    }

    setShowGuide(true);
  };

  if (isInstalled && !safeDownloadUrl) {
    if (isDiscreteAppButton) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <Smartphone className="w-3.5 h-3.5" />
          <span>App instalada</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
        <Smartphone className="w-3.5 h-3.5" />
        Aplicación instalada en este dispositivo
      </span>
    );
  }

  const buttonClass =
    variant === 'header'
      ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition whitespace-nowrap disabled:opacity-60'
      : variant === 'footer'
        ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition whitespace-nowrap disabled:opacity-60'
        : variant === 'panel'
          ? 'inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition whitespace-nowrap shrink-0 disabled:opacity-60'
          : isInstallable
            ? 'inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 transition whitespace-nowrap shrink-0 disabled:opacity-60'
            : 'inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-[#18181B] dark:hover:text-white transition whitespace-nowrap disabled:opacity-60';

  const buttonLabel = preparing
    ? 'Preparando...'
    : isDiscreteAppButton
      ? 'Descargar app'
      : isInstallable
        ? 'Instalar aplicación'
        : isIOS
          ? 'Instalar en iOS / iPadOS'
          : 'Descargar app';

  return (
    <>
      <button
        type="button"
        disabled={preparing}
        onClick={() => void handleAction()}
        className={buttonClass}
        title="Descargar o instalar ESCRITOSIA en tu dispositivo"
      >
        {preparing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        <span>{buttonLabel}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-xl bg-[#FAF4E8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-xl text-[#18181B] dark:text-zinc-100">
            <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-3">
              <div>
                <h3 className="font-editorial text-2xl font-semibold">
                  Descargar {APP_DOWNLOAD_CONFIG.appName}
                </h3>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  {APP_DOWNLOAD_CONFIG.versionLabel} · Compatible con Windows, macOS, Android, iOS e iPadOS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 text-zinc-500 hover:text-[#18181B] dark:hover:text-zinc-100 rounded-lg"
                aria-label="Cerrar ventana de descarga"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {statusNote && (
              <div className="mt-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 p-2.5 text-xs text-blue-900 dark:text-blue-200">
                {statusNote}
              </div>
            )}

            {!safeDownloadUrl && !isInstallable && (
              <div className="mt-3 rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#F2E9D8] dark:bg-zinc-950 p-3 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                El paquete instalable directo (APK / escritorio) aún no se encuentra disponible para descarga directa desde este entorno. Mientras tanto, puedes instalar ESCRITOSIA directamente desde tu navegador para escribir sin conexión:
              </div>
            )}

            <div className="mt-4 space-y-3 text-sm text-zinc-700 dark:text-zinc-300">
              <div className="p-3 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800/70">
                <p className="font-medium text-[#18181B] dark:text-zinc-100 flex items-center gap-2 text-xs">
                  <Share className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
                  iPhone y iPad (Safari)
                </p>
                <p className="mt-1 text-xs leading-relaxed">
                  1. Pulsa el botón <strong>Compartir</strong> en la barra de Safari.
                  <br />
                  2. Selecciona <strong>Añadir a la pantalla de inicio</strong>.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800/70">
                <p className="font-medium text-[#18181B] dark:text-zinc-100 text-xs">
                  Windows, macOS y Android (Chrome / Edge)
                </p>
                <p className="mt-1 text-xs leading-relaxed">
                  Abre el menú del navegador y elige <strong>Instalar ESCRITOSIA</strong> o{' '}
                  <strong>Añadir a pantalla de inicio</strong>.
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
