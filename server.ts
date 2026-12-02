import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import type {
  AgeBracket,
  AgeRating,
  AppealStatus,
  ArtisticStyle,
  AspectRatio,
  CommentPolicy,
  ContentWarningTag,
  DocumentVisibility,
  ImageProviderInfo,
  LegalDocumentId,
  PrivacyArCoRequest,
  ReportReason,
  ReportTargetType,
  SanctionLevel,
  SyncPushRequest,
  UserRole,
} from './src/types/escritosia.ts';
import {
  type AuthenticatedRequest,
  requireAuth,
  signAuthToken,
} from './server/auth.ts';
import {
  acceptPoliciesForUser,
  addCommentToPost,
  assertAccountCanMutate,
  changeUserRoleByAdmin,
  claimAdminRoleWithServerCode,
  createModerationReport,
  createPrivacyArCoRequest,
  deleteUserAccount,
  exportUserPersonalData,
  generateAdminServerCode,
  getAdminBootstrapStatus,
  getAdminRestrictedDashboardData,
  getAuthorPersonalStats,
  getBlockedAndMutedList,
  getCollaborativeDocsForUser,
  getCommunityFeed,
  getCommunityPostDetail,
  getModerationDashboardData,
  getPublicAuthorProfile,
  getPublicFolders,
  getPublicLibraryAssets,
  getUserPrivacyRequests,
  getUserSafetyInbox,
  listAdminServerCodes,
  listLegalDocuments,
  manageDocumentCollaborator,
  markNotificationAsRead,
  processModerationAction,
  publishDocumentToCommunity,
  registerPushSubscription,
  removePushSubscription,
  resolveAppealByModerator,
  resolvePrivacyRequestByStaff,
  retryNotificationDelivery,
  revokeAdminServerCode,
  revokeSanctionByAdmin,
  setFolderVisibility,
  setLibraryImageVisibility,
  submitAppeal,
  toggleBlockUser,
  toggleFollowAuthor,
  toggleLikeOnPost,
  toggleMuteUser,
  toggleSaveOnPost,
  updateCollaborativeDoc,
  updateLegalDocumentByAdmin,
  updateNotificationPreferencesForUser,
  updatePrivacyAndBio,
  updateSanctionByAdmin,
} from './server/communityModerationStore.ts';
import {dispatchRealEmail, getVapidConfig, isSmtpConfigured} from './server/notifications.ts';
import {
  getImageProviderAdapter,
  getImageProvidersInfo,
  validatePromptSafety,
} from './server/providers/imageProvider.ts';
import {
  applySyncPush,
  authenticateUser,
  authenticateWithGoogleAccount,
  confirmPasswordReset,
  createPasswordResetRequest,
  getAuthUserById,
  getImageSettings,
  getServerState,
  incrementImageUsage,
  linkGoogleToUser,
  registerUser,
  resolveDocumentConflict,
  setUserAccountPassword,
  simulateRemoteDeviceEdit,
  unlinkGoogleFromUser,
  updateImageSettings,
} from './server/syncStore.ts';

const PORT = 3000;
const app = express();

app.use(express.json({limit: '12mb'}));
app.use(express.static(path.resolve(process.cwd(), 'public')));


// Anti-abuse sliding-window rate limiter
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

// General anti-spam limiter for community posts/comments/reports
const socialBuckets = new Map<string, number[]>();
function checkSocialRateLimit(key: string, maxPerMinute = 20): boolean {
  const now = Date.now();
  const list = (socialBuckets.get(key) ?? []).filter((ts) => now - ts < 60_000);
  if (list.length >= maxPerMinute) return false;
  list.push(now);
  socialBuckets.set(key, list);
  return true;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function sendError(res: express.Response, err: unknown, fallbackStatus = 400): void {
  const msg = err instanceof Error ? err.message : 'Error inesperado en la solicitud.';
  const isForbidden =
    msg.includes('Acceso denegado') ||
    msg.includes('Solo un Administrador') ||
    msg.includes('Contenido restringido') ||
    msg.includes('suspendida') ||
    msg.includes('bloqueo') ||
    msg.includes('reservada para seguidores') ||
    msg.includes('Solo cuentas con permiso') ||
    msg.includes('No tienes acceso');
  const status = isForbidden ? 403 : fallbackStatus;
  res.status(status).json({error: msg});
}

app.get('/api/health', (_req, res) => {
  res.json({ok: true, service: 'ESCRITOSIA', timestamp: new Date().toISOString()});
});

// Public read of Legal Center documents so users can read them before registering
app.get('/api/legal/documents', (_req, res) => {
  res.json({documents: listLegalDocuments()});
});

// Authentication routes (mandatory private registration & express policy consent)
app.post('/api/auth/register', (req, res) => {
  try {
    const {authorName, email, password, privacyAccepted, termsAccepted, ageBracket, acceptedPolicyIds} =
      req.body ?? {};
    if (privacyAccepted !== true || (termsAccepted !== undefined && termsAccepted !== true)) {
      res.status(400).json({
        error:
          'Debes aceptar expresamente los Términos y condiciones y la Política de privacidad para crear tu cuenta.',
      });
      return;
    }
    if (typeof authorName !== 'string' || authorName.trim().length < 2) {
      res.status(400).json({error: 'Ingresa un nombre o seudónimo de al menos 2 caracteres.'});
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

    const validAgeBracket: AgeBracket =
      ageBracket === 'teen-16-17' || ageBracket === 'minor-13-15' || ageBracket === 'under-13'
        ? ageBracket
        : 'adult';

    const validPolicies: LegalDocumentId[] = Array.isArray(acceptedPolicyIds)
      ? acceptedPolicyIds.filter(
          (id): id is LegalDocumentId =>
            id === 'terms' ||
            id === 'privacy' ||
            id === 'coexistence' ||
            id === 'content' ||
            id === 'intellectual_property' ||
            id === 'moderation'
        )
      : ['terms', 'privacy'];

    const user = registerUser({
      authorName,
      email,
      password,
      ageBracket: validAgeBracket,
      acceptedPolicyIds: validPolicies,
    });
    const token = signAuthToken({
      uid: user.id,
      email: user.email,
      authorName: user.authorName,
      role: user.role,
    });

    res.status(201).json({token, user});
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
      role: user.role,
    });

    res.json({token, user});
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Credenciales inválidas.',
    });
  }
});

async function verifyGooglePayload(body: {
  idToken?: unknown;
  accessToken?: unknown;
  email?: unknown;
  authorName?: unknown;
  googleId?: unknown;
}): Promise<{email: string; authorName: string; googleId: string}> {
  const configuredClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
  const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';

  if (idToken) {
    const resp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!resp.ok) {
      throw new Error('No se pudo validar el token de Google.');
    }
    const info = (await resp.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
    };
    if (configuredClientId && info.aud !== configuredClientId) {
      throw new Error('El token de Google no corresponde a esta aplicación.');
    }
    if (!info.email || !info.sub || (info.email_verified !== 'true' && info.email_verified !== true)) {
      throw new Error('La cuenta de Google no tiene un correo verificado.');
    }
    return {
      email: info.email.trim().toLowerCase(),
      authorName: (info.name || info.email.split('@')[0] || 'Escritor/a').trim(),
      googleId: info.sub,
    };
  }

  if (accessToken) {
    const tokenInfoResp = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!tokenInfoResp.ok) {
      throw new Error('La sesión de Google expiró o no es válida.');
    }
    const tokenMeta = (await tokenInfoResp.json()) as {aud?: string; azp?: string};
    if (
      configuredClientId &&
      tokenMeta.aud !== configuredClientId &&
      tokenMeta.azp !== configuredClientId
    ) {
      throw new Error('El token de Google no corresponde a esta aplicación.');
    }

    const userInfoResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: {Authorization: `Bearer ${accessToken}`},
    });
    if (!userInfoResp.ok) {
      throw new Error('No se pudo obtener el perfil verificado desde Google.');
    }
    const profile = (await userInfoResp.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!profile.email || !profile.sub || profile.email_verified === false) {
      throw new Error('La cuenta de Google no tiene un correo verificado.');
    }
    return {
      email: profile.email.trim().toLowerCase(),
      authorName: (profile.name || profile.email.split('@')[0] || 'Escritor/a').trim(),
      googleId: profile.sub,
    };
  }

  if (configuredClientId) {
    throw new Error('Falta el token de verificación de Google.');
  }

  // Local preview / unconfigured environment fallback
  const fallbackEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const fallbackName =
    typeof body.authorName === 'string' && body.authorName.trim().length >= 2
      ? body.authorName.trim()
      : fallbackEmail.split('@')[0] || 'Escritor/a';
  const fallbackGoogleId =
    typeof body.googleId === 'string' && body.googleId.trim()
      ? body.googleId.trim()
      : `google-local-${fallbackEmail}`;

  if (!isValidEmail(fallbackEmail)) {
    throw new Error('Ingresa un correo válido de Google.');
  }
  return {
    email: fallbackEmail,
    authorName: fallbackName,
    googleId: fallbackGoogleId,
  };
}

app.post('/api/auth/google', async (req, res) => {
  try {
    const body = req.body ?? {};
    const verified = await verifyGooglePayload(body);
    const validAgeBracket: AgeBracket =
      body.ageBracket === 'teen-16-17' ||
      body.ageBracket === 'minor-13-15' ||
      body.ageBracket === 'under-13'
        ? body.ageBracket
        : 'adult';

    const {user, isNewUser} = authenticateWithGoogleAccount({
      email: verified.email,
      authorName: verified.authorName,
      googleId: verified.googleId,
      ageBracket: validAgeBracket,
    });
    const token = signAuthToken({
      uid: user.id,
      email: user.email,
      authorName: user.authorName,
      role: user.role,
    });
    res.json({token, user, isNewUser});
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'No se pudo autenticar con Google.',
    });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const {email} = req.body ?? {};
    if (typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({error: 'Ingresa un correo electrónico válido.'});
      return;
    }
    const result = createPasswordResetRequest(email);
    if (result.userFound && result.code && isSmtpConfigured()) {
      await dispatchRealEmail({
        toEmail: email.trim().toLowerCase(),
        subject: 'ESCRITOSIA · Código para restablecer tu contraseña',
        textBody: `Hola ${result.authorName ?? ''},\n\nRecibimos una solicitud para restablecer tu contraseña en ESCRITOSIA.\nTu código de verificación (válido por 15 minutos) es: ${result.code}\n\nSi no solicitaste este cambio, puedes ignorar este mensaje.`,
      });
    }
    res.json({
      ok: true,
      emailConfigured: isSmtpConfigured(),
      message: isSmtpConfigured()
        ? 'Si el correo está registrado en ESCRITOSIA, te enviamos un código de verificación para restablecer tu contraseña.'
        : 'Si el correo está registrado en ESCRITOSIA, se registró la solicitud de recuperación. Configura SMTP en el servidor para envío real por correo.',
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'No se pudo procesar la recuperación de contraseña.',
    });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const {email, code, newPassword} = req.body ?? {};
    if (typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({error: 'Ingresa un correo electrónico válido.'});
      return;
    }
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({error: 'Ingresa el código de verificación.'});
      return;
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({error: 'La nueva contraseña debe tener al menos 8 caracteres.'});
      return;
    }
    confirmPasswordReset({email, code, newPassword});
    res.json({
      ok: true,
      message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión.',
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'No se pudo restablecer la contraseña.',
    });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = getAuthUserById(req.authUser!.uid);
  if (!user) {
    res.status(401).json({error: 'Cuenta no válida o eliminada.'});
    return;
  }
  res.json({user});
});

app.post('/api/legal/accept', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {docIds} = req.body ?? {};
    const validIds: LegalDocumentId[] = Array.isArray(docIds)
      ? docIds.filter(
          (id): id is LegalDocumentId =>
            id === 'terms' ||
            id === 'privacy' ||
            id === 'coexistence' ||
            id === 'content' ||
            id === 'intellectual_property' ||
            id === 'moderation'
        )
      : [];
    if (validIds.length === 0) {
      res.status(400).json({error: 'Selecciona al menos una política para aceptar.'});
      return;
    }
    const user = acceptPoliciesForUser(req.authUser!.uid, validIds);
    res.json({user});
  } catch (err) {
    sendError(res, err);
  }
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
    assertAccountCanMutate(uid);
    const body = req.body as SyncPushRequest;
    if (!body || typeof body.deviceId !== 'string' || typeof body.deviceName !== 'string') {
      res.status(400).json({error: 'Solicitud de sincronización inválida.'});
      return;
    }
    const result = applySyncPush(uid, body);
    res.json(result);
  } catch (err) {
    sendError(res, err, 403);
  }
});

app.post('/api/sync/resolve', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUser!.uid;
    assertAccountCanMutate(uid);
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
    sendError(res, err);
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
    sendError(res, err);
  }
});

// Privacy, Account Control, Block/Mute & ARCO routes
app.put('/api/account/privacy', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const user = updatePrivacyAndBio(req.authUser!.uid, req.body ?? {});
    res.json({user});
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/account/notification-preferences', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const user = updateNotificationPreferencesForUser(req.authUser!.uid, req.body ?? {});
    res.json({user});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/account/link-google', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const verified = await verifyGooglePayload(req.body ?? {});
    const user = linkGoogleToUser(req.authUser!.uid, {
      googleId: verified.googleId,
      googleEmail: verified.email,
    });
    res.json({user});
  } catch (err) {
    sendError(res, err, 400);
  }
});

app.post('/api/account/unlink-google', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const user = unlinkGoogleFromUser(req.authUser!.uid);
    res.json({user});
  } catch (err) {
    sendError(res, err, 400);
  }
});

app.post('/api/account/set-password', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {newPassword} = req.body ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({error: 'La contraseña debe tener al menos 8 caracteres.'});
      return;
    }
    const user = setUserAccountPassword(req.authUser!.uid, newPassword);
    res.json({user});
  } catch (err) {
    sendError(res, err, 400);
  }
});

app.get('/api/account/export', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const data = exportUserPersonalData(req.authUser!.uid);
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/account/privacy-requests', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json({requests: getUserPrivacyRequests(req.authUser!.uid)});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/account/privacy-requests', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {requestType, details} = req.body ?? {};
    if (
      requestType !== 'acceso' &&
      requestType !== 'rectificacion' &&
      requestType !== 'actualizacion' &&
      requestType !== 'eliminacion'
    ) {
      res.status(400).json({error: 'Tipo de solicitud ARCO inválido.'});
      return;
    }
    if (typeof details !== 'string' || details.trim().length < 5) {
      res.status(400).json({error: 'Describe brevemente tu solicitud de datos personales.'});
      return;
    }
    const created = createPrivacyArCoRequest({
      userId: req.authUser!.uid,
      requestType: requestType as PrivacyArCoRequest['requestType'],
      details,
    });
    res.status(201).json({request: created});
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/account', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {password} = req.body ?? {};
    if (typeof password !== 'string' || !password) {
      res.status(400).json({error: 'Confirma tu contraseña actual para eliminar la cuenta.'});
      return;
    }
    deleteUserAccount(req.authUser!.uid, password);
    res.json({deleted: true});
  } catch (err) {
    sendError(res, err, 401);
  }
});

app.get('/api/safety/blocked-muted', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json(getBlockedAndMutedList(req.authUser!.uid));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/safety/block', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {targetUserId, block} = req.body ?? {};
    if (typeof targetUserId !== 'string') {
      res.status(400).json({error: 'Usuario objetivo inválido.'});
      return;
    }
    res.json(toggleBlockUser(req.authUser!.uid, targetUserId, block !== false));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/safety/mute', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {targetUserId, mute} = req.body ?? {};
    if (typeof targetUserId !== 'string') {
      res.status(400).json({error: 'Usuario objetivo inválido.'});
      return;
    }
    res.json(toggleMuteUser(req.authUser!.uid, targetUserId, mute !== false));
  } catch (err) {
    sendError(res, err);
  }
});

// Collaborators & Collaborative Works
app.post('/api/documents/:docId/collaborators', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {targetEmail, role, action} = req.body ?? {};
    if (typeof targetEmail !== 'string' || !isValidEmail(targetEmail)) {
      res.status(400).json({error: 'Ingresa el correo electrónico válido del colaborador.'});
      return;
    }
    const validRole = role === 'lector' ? 'lector' : 'editor';
    const validAction = action === 'remove' ? 'remove' : 'add';
    const doc = manageDocumentCollaborator({
      ownerUserId: req.authUser!.uid,
      docId: String(req.params.docId),
      targetEmail,
      role: validRole,
      action: validAction,
    });
    res.json({document: doc});
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/collaborative/docs', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json({documents: getCollaborativeDocsForUser(req.authUser!.uid)});
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/collaborative/docs/:ownerUserId/:docId', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {title, content} = req.body ?? {};
    if (typeof title !== 'string' || typeof content !== 'string') {
      res.status(400).json({error: 'Título y contenido válidos son obligatorios.'});
      return;
    }
    const doc = updateCollaborativeDoc({
      actorUserId: req.authUser!.uid,
      ownerUserId: String(req.params.ownerUserId),
      docId: String(req.params.docId),
      title,
      content,
    });
    res.json({document: doc});
  } catch (err) {
    sendError(res, err);
  }
});

// Community: Muro, Rincón, Guardados, Perfiles, Comentarios, Likes, Seguidores & Estadísticas
app.get('/api/community/feed', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const section = String(req.query.section || 'all');
    const validSection =
      section === 'muro' || section === 'rincon' || section === 'saved' || section === 'following'
        ? section
        : 'all';
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const posts = getCommunityFeed({
      viewerUserId: req.authUser!.uid,
      section: validSection,
      query,
    });
    res.json({posts});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/community/publish', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {
      docId,
      destination,
      literaryCategory,
      visibility,
      commentPolicy,
      ageRating,
      contentWarnings,
      archived,
    } = req.body ?? {};
    if (typeof docId !== 'string') {
      res.status(400).json({error: 'Documento inválido.'});
      return;
    }
    const validDest = destination === 'muro' || destination === 'rincon' ? destination : 'none';
    const validCategory =
      literaryCategory === 'Poema' ||
      literaryCategory === 'Reflexión' ||
      literaryCategory === 'Cuento' ||
      literaryCategory === 'Ensayo' ||
      literaryCategory === 'Novela' ||
      literaryCategory === 'Carta'
        ? literaryCategory
        : 'Escrito';
    const validVis: DocumentVisibility =
      visibility === 'public' || visibility === 'followers' || visibility === 'collaborators'
        ? visibility
        : 'private';
    const validCommentPolicy: CommentPolicy =
      commentPolicy === 'followers' || commentPolicy === 'none' ? commentPolicy : 'everyone';
    const validAgeRating: AgeRating =
      ageRating === '13+' || ageRating === '16+' || ageRating === '18+' ? ageRating : 'ATP';
    const validWarnings: ContentWarningTag[] = Array.isArray(contentWarnings)
      ? contentWarnings.filter((w): w is ContentWarningTag => typeof w === 'string')
      : [];

    const result = publishDocumentToCommunity({
      userId: req.authUser!.uid,
      docId,
      destination: validDest,
      literaryCategory: validCategory,
      visibility: validVis,
      commentPolicy: validCommentPolicy,
      ageRating: validAgeRating,
      contentWarnings: validWarnings,
      archived: Boolean(archived),
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/community/posts/:postId', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const detail = getCommunityPostDetail(req.authUser!.uid, String(req.params.postId));
    res.json(detail);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/community/posts/:postId/like', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const post = await toggleLikeOnPost(req.authUser!.uid, String(req.params.postId));
    res.json({post});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/community/posts/:postId/save', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const post = toggleSaveOnPost(req.authUser!.uid, String(req.params.postId));
    res.json({post});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/community/posts/:postId/comments', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!checkSocialRateLimit(`comment:${req.authUser!.uid}`, 20)) {
      res.status(429).json({error: 'Demasiados comentarios seguidos. Espera un momento.'});
      return;
    }
    const {content} = req.body ?? {};
    if (typeof content !== 'string') {
      res.status(400).json({error: 'Escribe un comentario válido.'});
      return;
    }
    const comment = await addCommentToPost(req.authUser!.uid, String(req.params.postId), content);
    res.status(201).json({comment});
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/community/profiles/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const profile = getPublicAuthorProfile(req.authUser!.uid, String(req.params.userId));
    res.json({profile});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/community/follow/:userId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await toggleFollowAuthor(req.authUser!.uid, String(req.params.userId));
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/community/stats', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json({stats: getAuthorPersonalStats(req.authUser!.uid)});
  } catch (err) {
    sendError(res, err);
  }
});

// Public Folders / Collections & Public Shared Library
app.get('/api/community/folders', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({collections: getPublicFolders(req.authUser!.uid, query)});
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/folders/:folderId/visibility', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const visibility = req.body?.visibility === 'public' ? 'public' : 'private';
    const folder = setFolderVisibility(req.authUser!.uid, String(req.params.folderId), visibility);
    res.json({folder});
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/community/library', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json({assets: getPublicLibraryAssets(req.authUser!.uid)});
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/library/images/:imageId/visibility', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const visibility = req.body?.visibility === 'public' ? 'public' : 'private';
    const image = setLibraryImageVisibility(req.authUser!.uid, String(req.params.imageId), visibility);
    res.json({image});
  } catch (err) {
    sendError(res, err);
  }
});

// Reports & Appeals
app.post('/api/reports', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    if (!checkSocialRateLimit(`report:${req.authUser!.uid}`, 12)) {
      res.status(429).json({error: 'Límite temporal de reportes alcanzado. Espera un minuto.'});
      return;
    }
    const {targetType, targetId, reason, description, plagiarismReferenceUrl} = req.body ?? {};
    const validType: ReportTargetType | null =
      targetType === 'publication' ||
      targetType === 'comment' ||
      targetType === 'profile' ||
      targetType === 'plagiarism'
        ? targetType
        : null;
    if (!validType || typeof targetId !== 'string' || typeof reason !== 'string') {
      res.status(400).json({error: 'Datos de denuncia inválidos.'});
      return;
    }
    const report = createModerationReport({
      reporterUserId: req.authUser!.uid,
      targetType: validType,
      targetId,
      reason: reason as ReportReason,
      description: typeof description === 'string' ? description : '',
      plagiarismReferenceUrl:
        typeof plagiarismReferenceUrl === 'string' ? plagiarismReferenceUrl : undefined,
    });
    res.status(201).json({report});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/appeals', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {sanctionId, explanation} = req.body ?? {};
    if (typeof sanctionId !== 'string' || typeof explanation !== 'string') {
      res.status(400).json({error: 'Indica la sanción y los motivos de tu apelación.'});
      return;
    }
    const appeal = submitAppeal(req.authUser!.uid, sanctionId, explanation);
    res.status(201).json({appeal});
  } catch (err) {
    sendError(res, err);
  }
});

// Notifications & Web Push
app.get('/api/notifications/inbox', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json(getUserSafetyInbox(req.authUser!.uid));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const notification = markNotificationAsRead(req.authUser!.uid, String(req.params.id));
    res.json({notification});
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/notifications/:id/retry', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const notification = await retryNotificationDelivery(req.authUser!.uid, String(req.params.id));
    res.json({notification});
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/notifications/vapid-public-key', requireAuth, (_req, res) => {
  const vapid = getVapidConfig();
  res.json({publicKey: vapid.publicKey});
});

app.post('/api/notifications/push-subscribe', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {endpoint, keys} = req.body ?? {};
    if (
      typeof endpoint !== 'string' ||
      !endpoint.startsWith('https://') ||
      !keys ||
      typeof keys.p256dh !== 'string' ||
      typeof keys.auth !== 'string'
    ) {
      res.status(400).json({error: 'Suscripción push inválida.'});
      return;
    }
    res.json(registerPushSubscription(req.authUser!.uid, {endpoint, keys}));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/notifications/push-unsubscribe', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {endpoint} = req.body ?? {};
    res.json(
      removePushSubscription(
        req.authUser!.uid,
        typeof endpoint === 'string' ? endpoint : undefined
      )
    );
  } catch (err) {
    sendError(res, err);
  }
});

// Admin Bootstrap & Security / Moderation Panel
app.get('/api/admin/status', requireAuth, (_req, res) => {
  res.json(getAdminBootstrapStatus());
});

app.post('/api/admin/claim', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const rateCheck = checkRateLimit(`admin-claim:${req.authUser!.uid}`);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Demasiados intentos. Espera ${rateCheck.retryAfterSec} segundos antes de volver a intentar.`,
      });
      return;
    }
    const {passcode} = req.body ?? {};
    if (typeof passcode !== 'string' || !passcode.trim()) {
      res.status(400).json({error: 'Ingresa el código de administrador de servidor.'});
      return;
    }
    const user = claimAdminRoleWithServerCode(req.authUser!.uid, passcode);
    const token = signAuthToken({
      uid: user.id,
      email: user.email,
      authorName: user.authorName,
      role: user.role,
    });
    res.json({user, token});
  } catch (err) {
    sendError(res, err, 403);
  }
});

// Founder-exclusive Server Admin Code Management
app.get('/api/founder/admin-codes', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json({codes: listAdminServerCodes(req.authUser!.uid)});
  } catch (err) {
    sendError(res, err, 403);
  }
});

app.post('/api/founder/admin-codes', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const {label, singleUse, expiresInHours} = req.body ?? {};
    const parsedHours =
      typeof expiresInHours === 'number' && Number.isFinite(expiresInHours) && expiresInHours > 0
        ? expiresInHours
        : null;
    const result = generateAdminServerCode(req.authUser!.uid, {
      label: typeof label === 'string' ? label : undefined,
      singleUse: typeof singleUse === 'boolean' ? singleUse : true,
      expiresInHours: parsedHours,
    });
    res.status(201).json(result);
  } catch (err) {
    sendError(res, err, 403);
  }
});

app.post('/api/founder/admin-codes/:codeId/revoke', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const record = revokeAdminServerCode(req.authUser!.uid, String(req.params.codeId));
    res.json({record});
  } catch (err) {
    sendError(res, err, 403);
  }
});

app.get('/api/moderation/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json(getModerationDashboardData(req.authUser!.uid));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/moderation/action', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      reportId,
      targetUserId,
      action,
      targetContentType,
      targetContentId,
      sanctionLevel,
      ruleViolated,
      reason,
      correctionGuidance,
      durationHours,
      resolutionNote,
    } = req.body ?? {};

    if (typeof targetUserId !== 'string' || typeof action !== 'string') {
      res.status(400).json({error: 'Parámetros de moderación inválidos.'});
      return;
    }

    const validAction =
      action === 'mark_reviewing' ||
      action === 'dismiss' ||
      action === 'temp_hide_content' ||
      action === 'restore_content' ||
      action === 'sanction'
        ? action
        : null;
    if (!validAction) {
      res.status(400).json({error: 'Acción de moderación no válida.'});
      return;
    }

    const validLevel: SanctionLevel | undefined =
      sanctionLevel === 1 || sanctionLevel === 2 || sanctionLevel === 3 || sanctionLevel === 4
        ? sanctionLevel
        : undefined;

    const result = await processModerationAction({
      moderatorUserId: req.authUser!.uid,
      reportId: typeof reportId === 'string' ? reportId : undefined,
      targetUserId,
      action: validAction,
      targetContentType:
        targetContentType === 'publication' ||
        targetContentType === 'comment' ||
        targetContentType === 'profile'
          ? targetContentType
          : undefined,
      targetContentId: typeof targetContentId === 'string' ? targetContentId : undefined,
      sanctionLevel: validLevel,
      ruleViolated: typeof ruleViolated === 'string' ? ruleViolated : undefined,
      reason: typeof reason === 'string' ? reason : undefined,
      correctionGuidance: typeof correctionGuidance === 'string' ? correctionGuidance : undefined,
      durationHours: typeof durationHours === 'number' ? durationHours : undefined,
      resolutionNote: typeof resolutionNote === 'string' ? resolutionNote : undefined,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/moderation/appeals/:appealId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {decision, resolutionNote} = req.body ?? {};
    const validDecision: Extract<AppealStatus, 'aceptada' | 'rechazada' | 'en_revision'> | null =
      decision === 'aceptada' || decision === 'rechazada' || decision === 'en_revision'
        ? decision
        : null;
    if (!validDecision || typeof resolutionNote !== 'string') {
      res.status(400).json({error: 'Indica la decisión y los fundamentos de la resolución.'});
      return;
    }
    const appeal = await resolveAppealByModerator({
      reviewerUserId: req.authUser!.uid,
      appealId: String(req.params.appealId),
      decision: validDecision,
      resolutionNote,
    });
    res.json({appeal});
  } catch (err) {
    sendError(res, err);
  }
});

app.post(
  '/api/moderation/privacy-requests/:requestId',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const {status, adminNote} = req.body ?? {};
      if (
        status !== 'pendiente' &&
        status !== 'en_revision' &&
        status !== 'completada' &&
        status !== 'rechazada'
      ) {
        res.status(400).json({error: 'Estado inválido.'});
        return;
      }
      const updated = await resolvePrivacyRequestByStaff({
        staffUserId: req.authUser!.uid,
        requestId: String(req.params.requestId),
        status,
        adminNote: typeof adminNote === 'string' ? adminNote : '',
      });
      res.json({request: updated});
    } catch (err) {
      sendError(res, err);
    }
  }
);

app.put('/api/admin/legal/:docId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const docId = String(req.params.docId) as LegalDocumentId;
    const {version, summary, sections, requiresReacceptance} = req.body ?? {};
    if (typeof version !== 'string' || !version.trim() || typeof summary !== 'string' || !Array.isArray(sections)) {
      res.status(400).json({error: 'Datos de actualización legal inválidos.'});
      return;
    }
    const updated = await updateLegalDocumentByAdmin({
      adminUserId: req.authUser!.uid,
      docId,
      version,
      summary,
      sections,
      requiresReacceptance: Boolean(requiresReacceptance),
    });
    res.json({document: updated});
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/admin/users/:userId/role', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {role, adminCode} = req.body ?? {};
    const validRole: UserRole | null =
      role === 'user' || role === 'moderator' || role === 'admin' ? role : null;
    if (!validRole) {
      res.status(400).json({error: 'Rol inválido.'});
      return;
    }
    const user = await changeUserRoleByAdmin({
      adminUserId: req.authUser!.uid,
      targetUserId: String(req.params.userId),
      newRole: validRole,
      adminCode: typeof adminCode === 'string' ? adminCode : undefined,
    });
    res.json({user});
  } catch (err) {
    sendError(res, err);
  }
});

// Strictly Admin-only restricted endpoints for reports history & sanction management
app.get('/api/admin/reports-sanctions', requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    res.json(getAdminRestrictedDashboardData(req.authUser!.uid));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/admin/sanctions/:sanctionId/revoke', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {resolutionNote} = req.body ?? {};
    const result = await revokeSanctionByAdmin({
      adminUserId: req.authUser!.uid,
      sanctionId: String(req.params.sanctionId),
      resolutionNote: typeof resolutionNote === 'string' ? resolutionNote : undefined,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/admin/sanctions/:sanctionId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {level, durationHours, ruleViolated, reason, correctionGuidance} = req.body ?? {};
    const validLevel: SanctionLevel | null =
      level === 1 || level === 2 || level === 3 || level === 4 ? level : null;
    if (!validLevel || typeof reason !== 'string' || !reason.trim()) {
      res.status(400).json({error: 'Indica el nivel de sanción (1-4) y el motivo actualizado.'});
      return;
    }
    const result = await updateSanctionByAdmin({
      adminUserId: req.authUser!.uid,
      sanctionId: String(req.params.sanctionId),
      level: validLevel,
      durationHours: typeof durationHours === 'number' ? durationHours : undefined,
      ruleViolated: typeof ruleViolated === 'string' ? ruleViolated : '',
      reason,
      correctionGuidance: typeof correctionGuidance === 'string' ? correctionGuidance : '',
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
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
    assertAccountCanMutate(uid);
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
