import {Download, Share, Smartphone, X} from 'lucide-react';
import React, {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{variant?: 'compact' | 'panel'}> = ({variant = 'compact'}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
        <Smartphone className="w-3.5 h-3.5" />
        Aplicación instalada en este dispositivo
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 transition whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Instalar aplicación</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={
          variant === 'panel'
            ? 'inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium border border-[#D8D3C8] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#F1EFEA] dark:hover:bg-zinc-800 transition whitespace-nowrap shrink-0'
            : 'inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-[#18181B] dark:hover:text-white transition whitespace-nowrap'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>{isIOS ? 'Instalar en iOS / iPadOS' : 'Instalar PWA'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-[#FAF9F6] dark:bg-zinc-900 border border-[#E5E1D8] dark:border-zinc-800 p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                  Instalar ESCRITOSIA en tu dispositivo
                </h3>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  Compatible con Windows, macOS, Android, iOS e iPadOS para trabajar sin conexión.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-2 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 rounded-lg"
                aria-label="Cerrar guía de instalación"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-zinc-700 dark:text-zinc-300">
              <div className="p-3 rounded-lg bg-[#F1EFEA] dark:bg-zinc-800/70">
                <p className="font-medium text-[#18181B] dark:text-zinc-100 flex items-center gap-2">
                  <Share className="w-4 h-4 text-[#1E40AF] dark:text-blue-400" />
                  iPhone y iPad (Safari)
                </p>
                <p className="mt-1 text-xs leading-relaxed">
                  1. Pulsa el botón <strong>Compartir</strong> en la barra de Safari.
                  <br />
                  2. Selecciona <strong>Añadir a la pantalla de inicio</strong>.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#F1EFEA] dark:bg-zinc-800/70">
                <p className="font-medium text-[#18181B] dark:text-zinc-100">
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
                className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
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
