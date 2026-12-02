/**
 * Universal safe fetch helper for ESCRITOSIA
 * Detects static deployments (e.g. Vercel without Express backend) once via /api/health
 * so missing /api/... routes never throw HTML-as-JSON syntax errors or spam failing requests.
 */

export interface SafeFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  isHtmlFallback?: boolean;
}

let cachedBackendAvailable: boolean | null = null;
let pendingBackendProbe: Promise<boolean> | null = null;

export function markBackendUnavailable(): void {
  cachedBackendAvailable = false;
}

export async function isBackendAvailable(): Promise<boolean> {
  if (cachedBackendAvailable !== null) {
    return cachedBackendAvailable;
  }
  if (pendingBackendProbe) {
    return pendingBackendProbe;
  }

  pendingBackendProbe = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      let res: Response;
      try {
        res = await fetch('/api/health', {
          method: 'GET',
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) {
        cachedBackendAvailable = false;
        return false;
      }
      const data = (await res.json().catch(() => null)) as {ok?: boolean; service?: string} | null;
      cachedBackendAvailable = Boolean(data?.ok);
      return cachedBackendAvailable;
    } catch {
      cachedBackendAvailable = false;
      return false;
    } finally {
      pendingBackendProbe = null;
    }
  })();

  return pendingBackendProbe;
}

export async function safeFetchJson<T = unknown>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeFetchResult<T>> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.pathname : '';
  if (urlStr.startsWith('/api/') && urlStr !== '/api/health') {
    const available = await isBackendAvailable();
    if (!available) {
      return {
        ok: false,
        status: 404,
        data: null,
        isHtmlFallback: true,
        error: 'Almacenamiento directo en navegador activo.',
      };
    }
  }

  try {
    const res = await fetch(input, init);
    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');

    if (res.ok && isJson) {
      try {
        const data = (await res.json()) as T;
        return {
          ok: true,
          status: res.status,
          data,
        };
      } catch {
        return {
          ok: false,
          status: res.status,
          data: null,
          error: 'Error al interpretar los datos del servidor.',
        };
      }
    }

    if (!res.ok) {
      if (isJson) {
        try {
          const errData = (await res.json()) as {error?: string; message?: string};
          return {
            ok: false,
            status: res.status,
            data: null,
            error: errData.error || errData.message || `Error del servidor (${res.status}).`,
          };
        } catch {
          // Fall through
        }
      }
      if (urlStr.startsWith('/api/') && (!isJson || res.status === 404)) {
        cachedBackendAvailable = false;
      }
      return {
        ok: false,
        status: res.status,
        data: null,
        isHtmlFallback: !isJson,
        error: `Servicio no disponible en este entorno (${res.status}). Se usará almacenamiento local.`,
      };
    }

    // Status is 200/2xx, but not JSON (e.g. index.html SPA fallback on Vercel)
    if (urlStr.startsWith('/api/')) {
      cachedBackendAvailable = false;
    }
    return {
      ok: false,
      status: res.status,
      data: null,
      isHtmlFallback: true,
      error: 'La respuesta no es JSON válido.',
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : 'Error de conexión con el servidor.',
    };
  }
}
