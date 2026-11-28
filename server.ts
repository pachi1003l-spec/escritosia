import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import type {
  ArtisticStyle,
  AspectRatio,
  ImageProviderInfo,
  SyncPushRequest,
} from './src/types/escritosia.ts';
import {
  type AuthenticatedRequest,
  requireAuth,
  signAuthToken,
} from './server/auth.ts';
import {
  getImageProviderAdapter,
  getImageProvidersInfo,
  validatePromptSafety,
} from './server/providers/imageProvider.ts';
import {
  applySyncPush,
  authenticateUser,
  getImageSettings,
  getServerState,
  incrementImageUsage,
  registerUser,
  resolveDocumentConflict,
  simulateRemoteDeviceEdit,
  updateImageSettings,
  userExists,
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

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

app.get('/api/health', (_req, res) => {
  res.json({ok: true, service: 'ESCRITOSIA', timestamp: new Date().toISOString()});
});

// Authentication routes (mandatory private registration & sign-in)
app.post('/api/auth/register', (req, res) => {
  try {
    const {authorName, email, password, privacyAccepted} = req.body ?? {};
    if (privacyAccepted !== true) {
      res.status(400).json({error: 'Debes confirmar la política de privacidad para crear tu cuenta.'});
      return;
    }
    if (typeof authorName !== 'string' || authorName.trim().length < 2) {
      res.status(400).json({error: 'Ingresa un nombre de al menos 2 caracteres.'});
      return;
    }
    if (typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({error: 'Ingresa un correo electrónico válido.'});
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({error: 'La contraseña debe tener al menos 8 caracteres.'});
      return;
    }

    const user = registerUser({authorName, email, password});
    const token = signAuthToken({
      uid: user.id,
      email: user.email,
      authorName: user.authorName,
    });

    res.status(201).json({
      token,
      user,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'No se pudo completar el registro.',
    });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const {email, password} = req.body ?? {};
    if (typeof email !== 'string' || !isValidEmail(email) || typeof password !== 'string' || !password) {
      res.status(400).json({error: 'Ingresa tu correo y contraseña.'});
      return;
    }

    const user = authenticateUser({email, password});
    const token = signAuthToken({
      uid: user.id,
      email: user.email,
      authorName: user.authorName,
    });

    res.json({
      token,
      user,
    });
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Credenciales inválidas.',
    });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const auth = req.authUser!;
  if (!userExists(auth.uid)) {
    res.status(401).json({error: 'Cuenta no válida.'});
    return;
  }
  res.json({
    user: {
      id: auth.uid,
      email: auth.email,
      authorName: auth.authorName,
    },
  });
});

// Synchronization routes (strictly isolated per authenticated user)
app.get('/api/sync/state', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const state = getServerState(uid);
    res.json(state);
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Error al consultar el servidor.'});
  }
});

app.post('/api/sync/push', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const body = req.body as SyncPushRequest;
    if (!body || typeof body.deviceId !== 'string' || typeof body.deviceName !== 'string') {
      res.status(400).json({error: 'Solicitud de sincronización inválida.'});
      return;
    }
    const result = applySyncPush(uid, body);
    res.json(result);
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Error al sincronizar cambios.'});
  }
});

app.post('/api/sync/resolve', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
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
    const result = resolveDocumentConflict(uid, {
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

app.post('/api/sync/simulate-remote-edit', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const {docId, remoteDeviceName, appendedParagraph} = req.body ?? {};
    if (typeof docId !== 'string' || typeof appendedParagraph !== 'string') {
      res.status(400).json({error: 'Faltan datos para simular la edición remota.'});
      return;
    }
    const updated = simulateRemoteDeviceEdit(
      uid,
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

// AI Image Generation Config & Endpoint (strictly authenticated per user)
app.get('/api/images/config', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const settings = getImageSettings(uid);
  res.json({
    ...settings,
    cooldownSeconds: Math.ceil(COOLDOWN_MS / 1000),
    providers: getImageProvidersInfo(),
  });
});

app.put('/api/images/config', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const {activeProviderId, dailyLimit} = req.body ?? {};
  const validProvider =
    activeProviderId === 'gemini-editorial-svg' ||
    activeProviderId === 'gemini-flash-image' ||
    activeProviderId === 'compatible-http'
      ? (activeProviderId as ImageProviderInfo['id'])
      : undefined;

  const updated = updateImageSettings(uid, {
    activeProviderId: validProvider,
    dailyLimit: typeof dailyLimit === 'number' ? dailyLimit : undefined,
  });

  res.json({
    ...updated,
    cooldownSeconds: Math.ceil(COOLDOWN_MS / 1000),
    providers: getImageProvidersInfo(),
  });
});

app.post('/api/images/generate', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    const {prompt, style, aspectRatio, providerId, userConfirmedCost} = req.body ?? {};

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

    const safety = validatePromptSafety(prompt);
    if (!safety.ok) {
      res.status(400).json({error: safety.reason});
      return;
    }

    const rateKey = `${uid}:${req.ip || 'local'}`;
    const rateCheck = checkRateLimit(rateKey);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Demasiadas solicitudes seguidas. Espera ${rateCheck.retryAfterSec} s antes de generar otra imagen.`,
      });
      return;
    }

    const settings = getImageSettings(uid);
    const chosenProviderId: ImageProviderInfo['id'] =
      providerId === 'gemini-editorial-svg' ||
      providerId === 'gemini-flash-image' ||
      providerId === 'compatible-http'
        ? providerId
        : settings.activeProviderId;

    const adapter = getImageProviderAdapter(chosenProviderId);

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

    const usage = incrementImageUsage(uid, adapter.creditCostPerImage);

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
