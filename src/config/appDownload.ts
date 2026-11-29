/**
 * Configuración centralizada para la descarga o instalación de ESCRITOSIA.
 *
 * Para habilitar una descarga directa de paquete instalable (por ejemplo .apk, .exe o .dmg),
 * define `VITE_APP_DOWNLOAD_URL` en las variables de entorno o actualiza `directDownloadUrl` aquí.
 * Si queda vacío, el botón «Descargar app» usa la instalación PWA nativa del navegador
 * o muestra la guía de instalación y estado de disponibilidad en español.
 */
export const APP_DOWNLOAD_CONFIG = {
  appName: 'ESCRITOSIA',
  /** Ruta o URL HTTPS del instalador directo (ej. '/descargas/escritosia.apk' o 'https://...') */
  directDownloadUrl: ((import.meta.env.VITE_APP_DOWNLOAD_URL as string | undefined) ?? '').trim(),
  versionLabel: 'Versión web instalable (PWA)',
} as const;

export function getSafeDownloadUrl(): string | null {
  const raw = APP_DOWNLOAD_CONFIG.directDownloadUrl;
  if (!raw) return null;
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}
