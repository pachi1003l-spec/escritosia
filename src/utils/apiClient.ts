/**
 * Universal safe fetch helper for ESCRITOSIA
 * Guarantees that fetch responses are only parsed as JSON if response.ok is true
 * and content-type is application/json, preventing "Unexpected token 'T'..." syntax errors
 * on static hosts (like Vercel) where missing API routes return HTML error pages.
 */

export interface SafeFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  isHtmlFallback?: boolean;
}

export async function safeFetchJson<T = unknown>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeFetchResult<T>> {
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
      return {
        ok: false,
        status: res.status,
        data: null,
        isHtmlFallback: !isJson,
        error: `Servicio no disponible en este entorno (${res.status}). Se usará almacenamiento local.`,
      };
    }

    // Status is 200/2xx, but not JSON (e.g. index.html SPA fallback on Vercel)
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
