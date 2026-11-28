import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import type {ArtisticStyle, AspectRatio, ImageProviderInfo, SyncPushRequest} from './src/types/escritosia.ts';
import {
  getImageProviderAdapter,
  getImageProvidersInfo,
  validatePromptSafety,
} from './server/providers/imageProvider.ts';
import {
  applySyncPush,
  getImageSettings,
  getServerState,
  incrementImageUsage,
  resolveDocumentConflict,
  simulateRemoteDeviceEdit,
  updateImageSettings,
} from './server/syncStore.ts';

const PORT = 3000;
const app = express();

app.use(express.json({limit: '12mb'}));

// Anti-abuse sliding-window rate limiter for AI image generation (24.7)
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_MINUTE = 6;
const COOLDOWN_MS = 3_000;

function checkRateLimit(clientKey: string): {allowed: true} | {allowed: false; retryAfterSec: number} {
  const now = Date.now();
  const timestamps = (rateBuckets.get(clientKey) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  const lastTs = timestamps[timestamps.length - 1];

  if (lastTs && now - lastTs < COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((COOLDOWN_MS - (now - lastTs)) / 1000);
    return {allowed: false, retryAfterSec};
  }
  if (timestamps.length >= MAX_REQUESTS_PER_MINUTE) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    return {allowed: false, retryAfterSec};
  }

  timestamps.push(now);
  rateBuckets.set(clientKey, timestamps);
  return {allowed: true};
}

app.get('/api/health', (_req, res) => {
  res.json({ok: true, service: 'ESCRITOSIA', timestamp: new Date().toISOString()});
});

// Synchronization routes (Section 23)
app.get('/api/sync/state', (_req, res) => {
  try {
    const state = getServerState();
    res.json(state);
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Error al consultar el servidor.'});
  }
});

app.post('/api/sync/push', (req, res) => {
  try {
    const body = req.body as SyncPushRequest;
    if (!body || typeof body.deviceId !== 'string' || typeof body.deviceName !== 'string') {
      res.status(400).json({error: 'Solicitud de sincronización inválida.'});
      return;
    }
    const result = applySyncPush(body);
    res.json(result);
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Error al sincronizar cambios.'});
  }
});

app.post('/api/sync/resolve', (req, res) => {
  try {
    const {docId, resolution, mergedTitle, mergedContent, deviceName, localDoc} = req.body ?? {};
    if (
      typeof docId !== 'string' ||
      (resolution !== 'keep-local' &&
        resolution !== 'keep-remote' &&
        resolution !== 'merge' &&
        resolution !== 'keep-both') ||
      !localDoc
    ) {
      res.status(400).json({error: 'Parámetros de resolución de conflicto inválidos.'});
      return;
    }
    const result = resolveDocumentConflict({
      docId,
      resolution,
      mergedTitle,
      mergedContent,
      deviceName: typeof deviceName === 'string' ? deviceName : 'Dispositivo actual',
      localDoc,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Error al resolver conflicto.'});
  }
});

app.post('/api/sync/simulate-remote-edit', (req, res) => {
  try {
    const {docId, remoteDeviceName, appendedParagraph} = req.body ?? {};
    if (typeof docId !== 'string' || typeof appendedParagraph !== 'string') {
      res.status(400).json({error: 'Faltan datos para simular la edición remota.'});
      return;
    }
    const updated = simulateRemoteDeviceEdit(
      docId,
      typeof remoteDeviceName === 'string' && remoteDeviceName.trim()
        ? remoteDeviceName.trim()
        : 'iPad de viaje',
      appendedParagraph
    );
    res.json({document: updated});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'No se pudo simular la edición.'});
  }
});

// AI Image Generation Config & Endpoint (Section 24)
app.get('/api/images/config', (_req, res) => {
  const settings = getImageSettings();
  res.json({
    ...settings,
    cooldownSeconds: Math.ceil(COOLDOWN_MS / 1000),
    providers: getImageProvidersInfo(),
  });
});

app.put('/api/images/config', (req, res) => {
  const {activeProviderId, dailyLimit} = req.body ?? {};
  const validProvider =
    activeProviderId === 'gemini-editorial-svg' ||
    activeProviderId === 'gemini-flash-image' ||
    activeProviderId === 'compatible-http'
      ? (activeProviderId as ImageProviderInfo['id'])
      : undefined;

  const updated = updateImageSettings({
    activeProviderId: validProvider,
    dailyLimit: typeof dailyLimit === 'number' ? dailyLimit : undefined,
  });

  res.json({
    ...updated,
    cooldownSeconds: Math.ceil(COOLDOWN_MS / 1000),
    providers: getImageProvidersInfo(),
  });
});

app.post('/api/images/generate', async (req, res) => {
  try {
    const {prompt, style, aspectRatio, providerId, userConfirmedCost} = req.body ?? {};

    // Explicit user authorization required (24.8)
    if (userConfirmedCost !== true) {
      res.status(400).json({
        error: 'Se requiere autorización explícita del autor antes de generar una imagen con IA.',
      });
      return;
    }

    if (typeof prompt !== 'string') {
      res.status(400).json({error: 'La descripción de la imagen debe ser texto válido.'});
      return;
    }

    // Safety & content moderation (24.9)
    const safety = validatePromptSafety(prompt);
    if (!safety.ok) {
      res.status(400).json({error: safety.reason});
      return;
    }

    // Anti-abuse rate limit (24.7)
    const clientIp = req.ip || req.socket.remoteAddress || 'local';
    const rateCheck = checkRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Demasiadas solicitudes seguidas. Espera ${rateCheck.retryAfterSec} s antes de generar otra imagen.`,
      });
      return;
    }

    const settings = getImageSettings();
    const chosenProviderId: ImageProviderInfo['id'] =
      providerId === 'gemini-editorial-svg' ||
      providerId === 'gemini-flash-image' ||
      providerId === 'compatible-http'
        ? providerId
        : settings.activeProviderId;

    const adapter = getImageProviderAdapter(chosenProviderId);

    // Check daily consumption limits (24.8)
    if (settings.usedToday + adapter.creditCostPerImage > settings.dailyLimit) {
      res.status(429).json({
        error: `Has alcanzado tu límite diario de consumo (${settings.usedToday}/${settings.dailyLimit} créditos). Puedes ajustarlo o esperar a mañana.`,
      });
      return;
    }

    const validStyle: ArtisticStyle =
      typeof style === 'string' ? (style as ArtisticStyle) : 'libre';
    const validRatio: AspectRatio =
      aspectRatio === '1:1' ||
      aspectRatio === '3:4' ||
      aspectRatio === '4:3' ||
      aspectRatio === '16:9' ||
      aspectRatio === '9:16'
        ? aspectRatio
        : '3:4';

    const generated = await adapter.generate({
      prompt: prompt.trim(),
      style: validStyle,
      aspectRatio: validRatio,
      providerId: chosenProviderId,
    });

    const usage = incrementImageUsage(adapter.creditCostPerImage);

    res.json({
      ...generated,
      usedToday: usage.usedToday,
      dailyLimit: usage.dailyLimit,
      creditsConsumed: adapter.creditCostPerImage,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error inesperado al generar la imagen.';
    const statusCode =
      msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
        ? 429
        : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')
          ? 403
          : 500;
    const friendlyMessage =
      statusCode === 403
        ? 'La clave API configurada en Settings > Secrets no tiene permisos para este modelo. Verifica la clave o utiliza el proveedor Editorial IA incluido.'
        : statusCode === 429
          ? 'Cuota temporal del proveedor alcanzada. Intenta de nuevo en unos momentos o selecciona una clave de nivel pago en Settings > Secrets.'
          : msg;
    res.status(statusCode).json({error: friendlyMessage});
  }
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {server: httpServer},
        watch: null,
      },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
        res.setHeader('Cache-Control', 'no-store');
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ESCRITOSIA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
