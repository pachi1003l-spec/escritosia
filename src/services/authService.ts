import type {User as SupabaseUser} from '@supabase/supabase-js';
import type {
  AdminServerCodeRecord,
  AdminServerCodeStatus,
  AgeBracket,
  AuthUser,
  LegalDocumentId,
  NotificationPreferences,
  PolicyConsentRecord,
  PrivacySettings,
  UserRole,
} from '../types/escritosia';
import {isBackendAvailable, safeFetchJson} from '../utils/apiClient';
import {getSupabaseClient, isSupabaseConfigured} from './supabaseClient';

export interface AuthSession {
  token: string;
  user: AuthUser;
}

const LOCAL_USERS_KEY = 'escritosia_local_users';
const LOCAL_RESET_PREFIX = 'escritosia_local_reset_';
const LOCAL_ADMIN_CODES_KEY = 'escritosia_local_admin_codes';

export interface LocalStoredUserEntry {
  email: string;
  password: string;
  user: AuthUser;
}

export interface GoogleCredentialInput {
  accessToken?: string;
  idToken?: string;
  email?: string;
  authorName?: string;
  googleId?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: {access_token?: string; error?: string; error_description?: string}) => void;
            error_callback?: (err: {type?: string; message?: string}) => void;
          }) => {requestAccessToken: (overrideConfig?: {prompt?: string}) => void};
        };
      };
    };
  }
}

const DEFAULT_FOUNDER_EMAIL = 'pachi.1003l@gmail.com';

function isValidFounderEmailSyntax(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function getFounderEmail(): string {
  const configured = ((import.meta.env.VITE_FOUNDER_EMAIL as string | undefined) ?? '')
    .trim()
    .toLowerCase();
  if (configured && isValidFounderEmailSyntax(configured)) {
    return configured;
  }
  return DEFAULT_FOUNDER_EMAIL;
}

export function isFounderEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return normalized === getFounderEmail() || normalized === DEFAULT_FOUNDER_EMAIL;
}

export function applyFounderRoleIfEligible(user: AuthUser): AuthUser {
  const eligible = isFounderEmail(user.email) || isFounderEmail(user.googleEmail);
  if (!eligible) {
    return {
      ...user,
      isFounder: Boolean(user.isFounder),
    };
  }
  return {
    ...user,
    role: 'admin',
    isFounder: true,
  };
}

export function isGoogleClientConfigured(): boolean {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  return Boolean(clientId);
}

function getGoogleClientId(): string {
  return ((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '').trim();
}

export function getLocalUsers(): LocalStoredUserEntry[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalUsers(users: LocalStoredUserEntry[]): void {
  try {
    window.localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors
  }
}

function createDefaultPrivacyForBracket(ageBracket: AgeBracket): PrivacySettings {
  const isMinor = ageBracket !== 'adult';
  return {
    profileVisibility: isMinor ? 'private' : 'community',
    defaultPostVisibility: 'private',
    allowCommentsFrom: isMinor ? 'none' : 'everyone',
    allowCollaboratorInvites: !isMinor,
    showStatsPublicly: !isMinor,
  };
}

export function buildLocalAuthUser(params: {
  id?: string;
  authorName: string;
  email: string;
  ageBracket?: AgeBracket;
  acceptedPolicyIds?: LegalDocumentId[];
  googleLinked?: boolean;
  googleEmail?: string | null;
  hasPassword?: boolean;
}): AuthUser {
  const ageBracket: AgeBracket = params.ageBracket ?? 'adult';
  const isMinor = ageBracket !== 'adult';
  const now = new Date().toISOString();
  const policies: LegalDocumentId[] =
    params.acceptedPolicyIds && params.acceptedPolicyIds.length > 0
      ? params.acceptedPolicyIds
      : ['terms', 'privacy'];

  const normalizedEmail = params.email.trim().toLowerCase();
  const founder =
    isFounderEmail(normalizedEmail) || isFounderEmail(params.googleEmail);

  return {
    id: params.id || `usr-local-${params.email.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'user'}`,
    authorName: params.authorName.trim() || 'Escritor/a',
    email: normalizedEmail,
    role: founder ? 'admin' : 'user',
    isFounder: founder,
    ageBracket,
    isMinor,
    accountStatus: 'active',
    suspendedUntil: null,
    suspensionReason: null,
    bio: '',
    privacySettings: createDefaultPrivacyForBracket(ageBracket),
    notificationPreferences: {
      likes: true,
      comments: true,
      newFollowers: true,
      collabInvites: true,
      workActivity: true,
      platformUpdates: true,
      channels: {inApp: true, email: true, push: true},
    },
    acceptedPolicies: policies.map((docId) => ({docId, version: '1.0.0', acceptedAt: now})),
    pendingPolicyUpdates: [],
    unreadNotificationsCount: 0,
    googleLinked: Boolean(params.googleLinked),
    googleEmail: params.googleEmail ?? null,
    hasPassword: params.hasPassword ?? true,
  };
}

function mirrorServerUserLocally(user: AuthUser, passwordIfKnown?: string): void {
  const users = getLocalUsers();
  const normalizedEmail = user.email.trim().toLowerCase();
  const idx = users.findIndex(
    (u) => u.user.id === user.id || u.email.toLowerCase() === normalizedEmail
  );
  if (idx !== -1) {
    users[idx] = {
      email: normalizedEmail,
      password: passwordIfKnown !== undefined ? passwordIfKnown : users[idx].password,
      user: {
        ...users[idx].user,
        ...user,
      },
    };
  } else {
    users.push({
      email: normalizedEmail,
      password: passwordIfKnown ?? '',
      user,
    });
  }
  saveLocalUsers(users);
}

function syncUpdatedUserInStorage(updatedUser: AuthUser): void {
  mirrorServerUserLocally(updatedUser);
  try {
    const raw = window.localStorage.getItem('escritosia_sesion');
    if (raw) {
      const parsed = JSON.parse(raw) as AuthSession;
      if (parsed?.user?.id === updatedUser.id) {
        const nextSession: AuthSession = {token: parsed.token, user: updatedUser};
        window.localStorage.setItem('escritosia_sesion', JSON.stringify(nextSession));
        window.localStorage.setItem('escritosia_session', JSON.stringify(nextSession));
      }
    }
  } catch {
    // Ignore storage read/write error
  }
}

interface SupabaseProfileRow {
  id: string;
  email?: string | null;
  author_name?: string | null;
  role?: string | null;
  is_founder?: boolean | null;
  age_bracket?: string | null;
  is_minor?: boolean | null;
  bio?: string | null;
  privacy_settings?: Partial<PrivacySettings> | null;
  notification_preferences?: Partial<NotificationPreferences> | null;
  accepted_policies?: PolicyConsentRecord[] | null;
}

function mapSupabaseError(err: {message?: string} | null | undefined, fallback: string): string {
  const msg = (err?.message || '').toLowerCase();
  if (msg.includes('invalid login credentials')) {
    return 'Correo electrónico o contraseña incorrectos.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Debes confirmar tu correo electrónico desde el enlace enviado por Supabase antes de iniciar sesión.';
  }
  if (msg.includes('user already registered') || msg.includes('already been registered')) {
    return 'Ya existe una cuenta registrada con ese correo electrónico.';
  }
  if (msg.includes('password should be at least')) {
    return 'La contraseña debe tener al menos 8 caracteres.';
  }
  if (msg.includes('rate limit')) {
    return 'Demasiados intentos en pocos segundos. Espera un momento e intenta nuevamente.';
  }
  return err?.message || fallback;
}

function mapSupabaseUserToAuthUser(
  sbUser: SupabaseUser,
  profileRow?: SupabaseProfileRow | null,
  extras?: {authorName?: string; ageBracket?: AgeBracket; acceptedPolicyIds?: LegalDocumentId[]}
): AuthUser {
  const meta = (sbUser.user_metadata ?? {}) as Record<string, unknown>;
  const rawAge =
    profileRow?.age_bracket ||
    (typeof meta.age_bracket === 'string' ? meta.age_bracket : undefined) ||
    extras?.ageBracket ||
    'adult';
  const ageBracket: AgeBracket =
    rawAge === 'teen-16-17' || rawAge === 'minor-13-15' || rawAge === 'under-13'
      ? rawAge
      : 'adult';
  const isMinor = ageBracket !== 'adult';
  const email = (sbUser.email || profileRow?.email || '').trim().toLowerCase();
  const authorName =
    (profileRow?.author_name || '').trim() ||
    (typeof meta.author_name === 'string' ? meta.author_name.trim() : '') ||
    (extras?.authorName || '').trim() ||
    email.split('@')[0] ||
    'Escritor/a';

  const defaultPrivacy = createDefaultPrivacyForBracket(ageBracket);
  const privacySettings: PrivacySettings = {
    ...defaultPrivacy,
    ...(profileRow?.privacy_settings ?? {}),
  };
  const defaultNotifs: NotificationPreferences = {
    likes: true,
    comments: true,
    newFollowers: true,
    collabInvites: true,
    workActivity: true,
    platformUpdates: true,
    channels: {inApp: true, email: true, push: false},
  };
  const notificationPreferences: NotificationPreferences = {
    ...defaultNotifs,
    ...(profileRow?.notification_preferences ?? {}),
    channels: {
      ...defaultNotifs.channels,
      ...(profileRow?.notification_preferences?.channels ?? {}),
    },
  };

  const nowIso = new Date().toISOString();
  const policyIds =
    extras?.acceptedPolicyIds && extras.acceptedPolicyIds.length > 0
      ? extras.acceptedPolicyIds
      : Array.isArray(meta.accepted_policy_ids)
        ? (meta.accepted_policy_ids as LegalDocumentId[])
        : (['terms', 'privacy'] as LegalDocumentId[]);
  const acceptedPolicies: PolicyConsentRecord[] =
    Array.isArray(profileRow?.accepted_policies) && profileRow.accepted_policies.length > 0
      ? profileRow.accepted_policies
      : policyIds.map((docId) => ({docId, version: '1.0.0', acceptedAt: nowIso}));

  const providers = Array.isArray(sbUser.app_metadata?.providers)
    ? (sbUser.app_metadata.providers as string[])
    : [];
  const googleLinked =
    sbUser.app_metadata?.provider === 'google' || providers.includes('google');

  const role: UserRole =
    profileRow?.role === 'admin' || profileRow?.role === 'moderator'
      ? profileRow.role
      : 'user';

  return applyFounderRoleIfEligible({
    id: sbUser.id,
    authorName,
    email,
    role,
    isFounder: Boolean(profileRow?.is_founder),
    ageBracket,
    isMinor,
    accountStatus: 'active',
    suspendedUntil: null,
    suspensionReason: null,
    bio: profileRow?.bio ?? '',
    privacySettings,
    notificationPreferences,
    acceptedPolicies,
    pendingPolicyUpdates: [],
    unreadNotificationsCount: 0,
    googleLinked,
    googleEmail: googleLinked ? email : null,
    hasPassword: providers.length === 0 || providers.includes('email'),
  });
}

async function ensureSupabaseProfile(
  sbUser: SupabaseUser,
  extras?: {authorName?: string; ageBracket?: AgeBracket; acceptedPolicyIds?: LegalDocumentId[]}
): Promise<AuthUser> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return mapSupabaseUserToAuthUser(sbUser, null, extras);
  }

  let existing: SupabaseProfileRow | null = null;
  try {
    const {data} = await supabase
      .from('profiles')
      .select('*')
      .eq('id', sbUser.id)
      .maybeSingle();
    if (data) existing = data as SupabaseProfileRow;
  } catch {
    // Table might not exist yet if user hasn't run SQL
  }

  const mapped = mapSupabaseUserToAuthUser(sbUser, existing, extras);

  try {
    await supabase.from('profiles').upsert(
      {
        id: mapped.id,
        email: mapped.email,
        author_name: mapped.authorName,
        role: mapped.role,
        is_founder: Boolean(mapped.isFounder),
        age_bracket: mapped.ageBracket,
        is_minor: mapped.isMinor,
        bio: mapped.bio,
        privacy_settings: mapped.privacySettings,
        notification_preferences: mapped.notificationPreferences,
        accepted_policies: mapped.acceptedPolicies,
        updated_at: new Date().toISOString(),
      },
      {onConflict: 'id'}
    );
  } catch {
    // Keep session functional even before SQL trigger/table setup
  }

  return mapped;
}

export async function getActiveSupabaseSession(): Promise<AuthSession | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    const {data, error} = await supabase.auth.getSession();
    if (error || !data.session?.user) return null;
    const user = await ensureSupabaseProfile(data.session.user);
    return {
      token: data.session.access_token,
      user,
    };
  } catch {
    return null;
  }
}

export async function signInWithSupabaseGoogleOAuth(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase no está configurado en las variables de entorno.');
  }
  const {error} = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
  if (error) {
    throw new Error(mapSupabaseError(error, 'No se pudo iniciar sesión con Google en Supabase.'));
  }
}

export async function signOutFromSupabase(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  try {
    await supabase.auth.signOut();
  } catch {
    // Ignore signout errors
  }
}

export async function loginWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  const normalizedEmail = params.email.trim().toLowerCase();

  if (await isBackendAvailable()) {
    const res = await safeFetchJson<{token?: string; user?: AuthUser; error?: string}>(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: normalizedEmail, password: params.password}),
      }
    );

    if (res.ok && res.data?.token && res.data?.user) {
      mirrorServerUserLocally(res.data.user, params.password);
      return {token: res.data.token, user: res.data.user};
    }

    if (!res.isHtmlFallback && res.status !== 404) {
      throw new Error(res.error || 'Correo electrónico o contraseña incorrectos.');
    }
  }

  // Supabase Cloud Auth
  const supabase = getSupabaseClient();
  if (supabase) {
    const {data, error} = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: params.password,
    });
    if (error || !data.user || !data.session) {
      throw new Error(mapSupabaseError(error, 'Correo electrónico o contraseña incorrectos.'));
    }
    const user = await ensureSupabaseProfile(data.user);
    return {
      token: data.session.access_token,
      user,
    };
  }

  // Fallback for static/offline deployments without Supabase configured
  const localUsers = getLocalUsers();
  const found = localUsers.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (!found) {
    throw new Error('Correo electrónico o contraseña incorrectos.');
  }
  if (!found.password || found.user.hasPassword === false) {
    throw new Error(
      'Esta cuenta fue creada con Google y aún no tiene contraseña configurada. Inicia sesión con Google o usa «¿Olvidaste tu contraseña?».'
    );
  }
  if (found.password !== params.password) {
    throw new Error('Correo electrónico o contraseña incorrectos.');
  }

  const resolvedUser = applyFounderRoleIfEligible({
    ...found.user,
    hasPassword: true,
    googleLinked: Boolean(found.user.googleLinked || found.user.googleEmail),
    googleEmail: found.user.googleEmail ?? null,
  });
  mirrorServerUserLocally(resolvedUser);

  return {
    token: `local-token-${resolvedUser.id}`,
    user: resolvedUser,
  };
}

export async function registerWithEmailPassword(params: {
  authorName: string;
  email: string;
  password: string;
  ageBracket: AgeBracket;
  acceptedPolicyIds: LegalDocumentId[];
  privacyAccepted: boolean;
  termsAccepted: boolean;
}): Promise<AuthSession> {
  const normalizedEmail = params.email.trim().toLowerCase();

  if (await isBackendAvailable()) {
    const res = await safeFetchJson<{token?: string; user?: AuthUser; error?: string}>(
      '/api/auth/register',
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          authorName: params.authorName.trim(),
          email: normalizedEmail,
          password: params.password,
          privacyAccepted: params.privacyAccepted,
          termsAccepted: params.termsAccepted,
          ageBracket: params.ageBracket,
          acceptedPolicyIds: params.acceptedPolicyIds,
        }),
      }
    );

    if (res.ok && res.data?.token && res.data?.user) {
      mirrorServerUserLocally(res.data.user, params.password);
      return {token: res.data.token, user: res.data.user};
    }

    if (!res.isHtmlFallback && res.status !== 404) {
      throw new Error(res.error || 'No se pudo crear la cuenta.');
    }
  }

  // Supabase Cloud Auth
  const supabase = getSupabaseClient();
  if (supabase) {
    const {data, error} = await supabase.auth.signUp({
      email: normalizedEmail,
      password: params.password,
      options: {
        data: {
          author_name: params.authorName.trim(),
          age_bracket: params.ageBracket,
          accepted_policy_ids: params.acceptedPolicyIds,
        },
      },
    });
    if (error) {
      throw new Error(mapSupabaseError(error, 'No se pudo registrar la cuenta en Supabase.'));
    }
    if (!data.user) {
      throw new Error('No se pudo completar el registro en Supabase.');
    }
    if (!data.session) {
      throw new Error(
        'Cuenta creada en la nube. Revisa tu correo para confirmar tu dirección antes de iniciar sesión.'
      );
    }
    const user = await ensureSupabaseProfile(data.user, {
      authorName: params.authorName.trim(),
      ageBracket: params.ageBracket,
      acceptedPolicyIds: params.acceptedPolicyIds,
    });
    return {
      token: data.session.access_token,
      user,
    };
  }

  const localUsers = getLocalUsers();
  if (localUsers.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    throw new Error('Ya existe una cuenta registrada con ese correo electrónico.');
  }

  const newUser = buildLocalAuthUser({
    authorName: params.authorName.trim(),
    email: normalizedEmail,
    ageBracket: params.ageBracket,
    acceptedPolicyIds: params.acceptedPolicyIds,
    hasPassword: true,
    googleLinked: false,
    googleEmail: null,
  });

  saveLocalUsers([
    ...localUsers,
    {email: normalizedEmail, password: params.password, user: newUser},
  ]);

  return {
    token: `local-token-${newUser.id}`,
    user: newUser,
  };
}

/**
 * Password Recovery Service
 * Uses Express backend SMTP, Supabase Auth `resetPasswordForEmail`, or local preview fallback.
 */
export async function requestPasswordReset(email: string): Promise<{
  mode: 'server' | 'local-preview';
  message: string;
  previewCode?: string;
}> {
  const normalizedEmail = email.trim().toLowerCase();

  if (await isBackendAvailable()) {
    const res = await safeFetchJson<{
      ok?: boolean;
      emailConfigured?: boolean;
      message?: string;
      error?: string;
    }>('/api/auth/forgot-password', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: normalizedEmail}),
    });

    if (res.ok && res.data) {
      return {
        mode: 'server',
        message:
          res.data.message ||
          'Si el correo está registrado, enviamos un código de verificación para restablecer tu contraseña.',
      };
    }

    if (!res.isHtmlFallback && res.status !== 404) {
      throw new Error(res.error || 'No se pudo procesar la recuperación de contraseña.');
    }
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const {error} = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    });
    if (error) {
      throw new Error(mapSupabaseError(error, 'No se pudo enviar el correo de recuperación.'));
    }
    return {
      mode: 'server',
      message:
        'Si el correo está registrado, Supabase envió un enlace para restablecer tu contraseña.',
    };
  }

  // Local/static deployment simulation (used when no backend/provider is connected)
  const localUsers = getLocalUsers();
  const found = localUsers.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (!found) {
    throw new Error('No encontramos ninguna cuenta registrada con ese correo electrónico.');
  }

  const randomArray = new Uint32Array(1);
  crypto.getRandomValues(randomArray);
  const code = String(100000 + (randomArray[0] % 900000));
  const expiresAt = Date.now() + 15 * 60 * 1000;

  try {
    window.sessionStorage.setItem(
      `${LOCAL_RESET_PREFIX}${normalizedEmail}`,
      JSON.stringify({code, expiresAt})
    );
  } catch {
    // Ignore sessionStorage errors
  }

  return {
    mode: 'local-preview',
    previewCode: code,
    message:
      'Modo local/desarrollo: no hay servicio SMTP externo conectado en este despliegue estático. Usa el código temporal generado para completar el restablecimiento.',
  };
}

export async function confirmPasswordReset(params: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{message: string}> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const res = await safeFetchJson<{ok?: boolean; message?: string; error?: string}>(
    '/api/auth/reset-password',
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        email: normalizedEmail,
        code: params.code.trim(),
        newPassword: params.newPassword,
      }),
    }
  );

  if (res.ok && res.data) {
    const localUsers = getLocalUsers();
    const idx = localUsers.findIndex((u) => u.email.toLowerCase() === normalizedEmail);
    if (idx !== -1) {
      localUsers[idx] = {
        ...localUsers[idx],
        password: params.newPassword,
        user: {...localUsers[idx].user, hasPassword: true},
      };
      saveLocalUsers(localUsers);
    }
    return {
      message: res.data.message || 'Contraseña actualizada correctamente. Ya puedes iniciar sesión.',
    };
  }

  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo restablecer la contraseña.');
  }

  // Local/static fallback verification
  let storedCode = '';
  let expiresAt = 0;
  try {
    const raw = window.sessionStorage.getItem(`${LOCAL_RESET_PREFIX}${normalizedEmail}`);
    if (raw) {
      const parsed = JSON.parse(raw) as {code?: string; expiresAt?: number};
      storedCode = parsed.code ?? '';
      expiresAt = parsed.expiresAt ?? 0;
    }
  } catch {
    // Ignore
  }

  if (!storedCode || params.code.trim() !== storedCode || Date.now() > expiresAt) {
    throw new Error('El código de verificación es incorrecto o ya expiró.');
  }

  const localUsers = getLocalUsers();
  const idx = localUsers.findIndex((u) => u.email.toLowerCase() === normalizedEmail);
  if (idx === -1) {
    throw new Error('No encontramos ninguna cuenta registrada con ese correo electrónico.');
  }

  localUsers[idx] = {
    ...localUsers[idx],
    password: params.newPassword,
    user: {...localUsers[idx].user, hasPassword: true},
  };
  saveLocalUsers(localUsers);
  try {
    window.sessionStorage.removeItem(`${LOCAL_RESET_PREFIX}${normalizedEmail}`);
  } catch {
    // Ignore
  }

  return {
    message: 'Contraseña actualizada correctamente. Ya puedes iniciar sesión con tu nueva clave.',
  };
}

let gsiScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiScriptPromise) return gsiScriptPromise;
  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), {once: true});
      existing.addEventListener('error', () => reject(new Error('No se pudo cargar Google Sign-In.')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('No se pudo cargar el servicio de Google Sign-In.'));
    document.head.appendChild(script);
  });
  return gsiScriptPromise;
}

/**
 * Triggers Google Identity Services OAuth2 popup when `VITE_GOOGLE_CLIENT_ID` is configured.
 * Ready to swap directly for Firebase Auth (`signInWithPopup`) or Supabase (`signInWithOAuth`).
 */
export async function obtainGoogleCredentialFromGIS(
  explicitClientId?: string
): Promise<GoogleCredentialInput> {
  const clientId = (explicitClientId ?? getGoogleClientId()).trim();
  if (!clientId) {
    throw new Error('VITE_GOOGLE_CLIENT_ID no está configurado.');
  }
  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('El módulo de Google Identity Services no está disponible en este navegador.');
  }

  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description ||
                'No se completó el acceso con Google.'
            )
          );
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Se canceló o bloqueó la ventana de Google.'));
      },
    });
    client.requestAccessToken({prompt: 'select_account'});
  });

  const profileResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: {Authorization: `Bearer ${accessToken}`},
  });
  if (!profileResp.ok) {
    throw new Error('No se pudo leer tu perfil verificado de Google.');
  }
  const profile = (await profileResp.json()) as {
    sub?: string;
    email?: string;
    name?: string;
  };
  if (!profile.email || !profile.sub) {
    throw new Error('Google no devolvió un correo electrónico válido.');
  }

  return {
    accessToken,
    email: profile.email.trim().toLowerCase(),
    authorName: (profile.name || profile.email.split('@')[0] || 'Escritor/a').trim(),
    googleId: profile.sub,
  };
}

export async function authenticateWithGoogle(params: {
  credential: GoogleCredentialInput;
  ageBracket?: AgeBracket;
}): Promise<AuthSession> {
  const res = await safeFetchJson<{token?: string; user?: AuthUser; error?: string}>(
    '/api/auth/google',
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        idToken: params.credential.idToken,
        accessToken: params.credential.accessToken,
        email: params.credential.email,
        authorName: params.credential.authorName,
        googleId: params.credential.googleId,
        ageBracket: params.ageBracket ?? 'adult',
      }),
    }
  );

  if (res.ok && res.data?.token && res.data?.user) {
    mirrorServerUserLocally(res.data.user);
    return {token: res.data.token, user: res.data.user};
  }

  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo iniciar sesión con Google.');
  }

  // Local/static fallback preserving existing user ID, role and private vault
  const googleEmail = (params.credential.email || '').trim().toLowerCase();
  if (!googleEmail) {
    throw new Error('Ingresa un correo electrónico válido de Google.');
  }
  const googleId = params.credential.googleId?.trim() || `google-local-${googleEmail}`;
  const localUsers = getLocalUsers();

  const existingIdx = localUsers.findIndex(
    (u) =>
      u.user.googleEmail?.toLowerCase() === googleEmail ||
      u.email.toLowerCase() === googleEmail
  );

  if (existingIdx !== -1) {
    const existingEntry = localUsers[existingIdx];
    const updatedUser = applyFounderRoleIfEligible({
      ...existingEntry.user,
      googleLinked: true,
      googleEmail,
      hasPassword: existingEntry.user.hasPassword ?? Boolean(existingEntry.password),
    });
    localUsers[existingIdx] = {...existingEntry, user: updatedUser};
    saveLocalUsers(localUsers);
    return {
      token: `local-token-${updatedUser.id}`,
      user: updatedUser,
    };
  }

  const createdUser = buildLocalAuthUser({
    id: `usr-local-${googleId.replace(/[^a-z0-9]/gi, '').slice(0, 14) || Date.now()}`,
    authorName:
      params.credential.authorName?.trim() || googleEmail.split('@')[0] || 'Escritor/a',
    email: googleEmail,
    ageBracket: params.ageBracket ?? 'adult',
    acceptedPolicyIds: ['terms', 'privacy'],
    googleLinked: true,
    googleEmail,
    hasPassword: false,
  });

  saveLocalUsers([
    ...localUsers,
    {email: googleEmail, password: '', user: createdUser},
  ]);

  return {
    token: `local-token-${createdUser.id}`,
    user: createdUser,
  };
}

export async function linkGoogleToCurrentAccount(params: {
  currentUser: AuthUser;
  authToken: string;
  credential: GoogleCredentialInput;
}): Promise<AuthUser> {
  const res = await safeFetchJson<{user?: AuthUser; error?: string}>(
    '/api/account/link-google',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.authToken}`,
      },
      body: JSON.stringify({
        idToken: params.credential.idToken,
        accessToken: params.credential.accessToken,
        email: params.credential.email,
        authorName: params.credential.authorName,
        googleId: params.credential.googleId,
      }),
    }
  );

  if (res.ok && res.data?.user) {
    syncUpdatedUserInStorage(res.data.user);
    return res.data.user;
  }

  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo vincular la cuenta de Google.');
  }

  // Local fallback linking with conflict validation
  const googleEmail = (params.credential.email || '').trim().toLowerCase();
  if (!googleEmail) {
    throw new Error('Ingresa un correo electrónico válido de Google.');
  }

  const localUsers = getLocalUsers();
  const conflict = localUsers.find(
    (u) =>
      u.user.id !== params.currentUser.id &&
      (u.user.googleEmail?.toLowerCase() === googleEmail ||
        u.email.toLowerCase() === googleEmail)
  );
  if (conflict) {
    throw new Error(
      'Esta cuenta de Google ya pertenece o está vinculada a otro usuario de ESCRITOSIA.'
    );
  }

  const updatedUser = applyFounderRoleIfEligible({
    ...params.currentUser,
    googleLinked: true,
    googleEmail,
  });
  syncUpdatedUserInStorage(updatedUser);
  return updatedUser;
}

export async function unlinkGoogleFromCurrentAccount(params: {
  currentUser: AuthUser;
  authToken: string;
}): Promise<AuthUser> {
  const res = await safeFetchJson<{user?: AuthUser; error?: string}>(
    '/api/account/unlink-google',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.authToken}`,
      },
    }
  );

  if (res.ok && res.data?.user) {
    syncUpdatedUserInStorage(res.data.user);
    return res.data.user;
  }

  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo desvincular la cuenta de Google.');
  }

  // Local fallback check: require active password before unlinking
  const localUsers = getLocalUsers();
  const found = localUsers.find(
    (u) =>
      u.user.id === params.currentUser.id ||
      u.email.toLowerCase() === params.currentUser.email.toLowerCase()
  );
  const hasPass =
    params.currentUser.hasPassword === true || Boolean(found?.password && found.password.length > 0);
  if (!hasPass) {
    throw new Error(
      'No puedes desvincular Google porque tu cuenta aún no tiene una contraseña propia configurada. Define una contraseña primero para no perder el acceso.'
    );
  }

  const updatedUser: AuthUser = {
    ...params.currentUser,
    googleLinked: false,
    googleEmail: null,
  };
  syncUpdatedUserInStorage(updatedUser);
  return updatedUser;
}

export async function setAccountPassword(params: {
  currentUser: AuthUser;
  authToken: string;
  newPassword: string;
}): Promise<AuthUser> {
  if (params.newPassword.length < 8) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }

  if (await isBackendAvailable()) {
    const res = await safeFetchJson<{user?: AuthUser; error?: string}>(
      '/api/account/set-password',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.authToken}`,
        },
        body: JSON.stringify({newPassword: params.newPassword}),
      }
    );

    if (res.ok && res.data?.user) {
      mirrorServerUserLocally(res.data.user, params.newPassword);
      syncUpdatedUserInStorage(res.data.user);
      return res.data.user;
    }

    if (!res.isHtmlFallback && res.status !== 404) {
      throw new Error(res.error || 'No se pudo configurar la contraseña.');
    }
  }

  const supabase = getSupabaseClient();
  if (supabase && isSupabaseConfigured()) {
    const {error} = await supabase.auth.updateUser({password: params.newPassword});
    if (error) {
      throw new Error(mapSupabaseError(error, 'No se pudo actualizar la contraseña en Supabase.'));
    }
  }

  const updatedUser: AuthUser = {
    ...params.currentUser,
    hasPassword: true,
  };
  mirrorServerUserLocally(updatedUser, params.newPassword);
  syncUpdatedUserInStorage(updatedUser);
  return updatedUser;
}

// ---------- Founder Server Admin Codes & Role Elevation ----------

interface LocalStoredAdminCode {
  id: string;
  label: string;
  codeHash: string;
  codePreview: string;
  singleUse: boolean;
  expiresAt: string | null;
  createdAt: string;
  createdByUserId: string;
  createdByName: string;
  usedCount: number;
  usedAt?: string | null;
  usedByEmail?: string | null;
  revokedAt?: string | null;
}

function normalizeAdminCodeInput(rawCode: string): string {
  return rawCode
    .trim()
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/[\u200B-\u200D\uFEFF\s]+/g, '')
    .toUpperCase();
}

async function sha256HexClient(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizeAdminCodeInput(input));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getLocalAdminCodes(): LocalStoredAdminCode[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_ADMIN_CODES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalAdminCodes(codes: LocalStoredAdminCode[]): void {
  try {
    window.localStorage.setItem(LOCAL_ADMIN_CODES_KEY, JSON.stringify(codes));
  } catch {
    // Ignore storage errors
  }
}

function toClientAdminCodeRecord(
  entry: LocalStoredAdminCode & {status?: AdminServerCodeStatus}
): AdminServerCodeRecord {
  const nowIso = new Date().toISOString();
  const expired = Boolean(entry.expiresAt && entry.expiresAt <= nowIso);
  const status: AdminServerCodeStatus =
    entry.revokedAt || entry.status === 'revocado'
      ? 'revocado'
      : (entry.singleUse && entry.usedAt) || entry.status === 'usado'
        ? 'usado'
        : 'activo';
  return {
    id: entry.id,
    label: entry.label,
    codePreview: entry.codePreview,
    singleUse: entry.singleUse,
    expiresAt: entry.expiresAt,
    expired,
    status,
    createdAt: entry.createdAt,
    createdByUserId: entry.createdByUserId,
    createdByName: entry.createdByName,
    usedCount: entry.usedCount,
    usedAt: entry.usedAt ?? null,
    usedByEmail: entry.usedByEmail ?? null,
    revokedAt: entry.revokedAt ?? null,
  };
}

function assertLocalFounder(user: AuthUser): void {
  const checked = applyFounderRoleIfEligible(user);
  if (checked.role !== 'admin' || !checked.isFounder) {
    throw new Error('Acceso denegado: esta función es exclusiva del Fundador / Administrador.');
  }
}

async function consumeLocalAdminCode(
  targetEmail: string,
  rawCode: string
): Promise<void> {
  const trimmed = rawCode.trim();
  const normalized = normalizeAdminCodeInput(trimmed);
  if (!normalized || normalized.length < 8) {
    throw new Error('Ingresa un código válido de administrador de servidor generado por el Fundador.');
  }
  const candidateHash = await sha256HexClient(normalized);
  const codes = getLocalAdminCodes();
  if (codes.length === 0) {
    throw new Error(
      'No hay códigos registrados en este dispositivo. Si el código fue emitido en otro navegador o teléfono sobre un despliegue estático sin servidor conectado, solo puede canjearse cuando la app está conectada a su servidor backend o desde el mismo navegador donde se generó.'
    );
  }
  const idx = codes.findIndex((c) => c.codeHash === candidateHash);
  if (idx === -1) {
    throw new Error(
      'El código de administrador no es válido o no existe en este navegador.'
    );
  }
  const entry = codes[idx];
  const record = toClientAdminCodeRecord(entry);
  if (record.status === 'revocado') {
    throw new Error('Este código de administrador fue revocado por el Fundador y ya no está activo.');
  }
  if (record.status === 'usado') {
    throw new Error('Este código de un solo uso ya fue utilizado y dejó de estar activo.');
  }
  if (record.expired) {
    throw new Error('Este código de administrador ha expirado y ya no está activo.');
  }
  if (record.status !== 'activo') {
    throw new Error('El código de administrador no se encuentra en estado activo.');
  }
  codes[idx] = {
    ...entry,
    usedCount: (entry.usedCount ?? 0) + 1,
    usedAt: new Date().toISOString(),
    usedByEmail: targetEmail,
  };
  saveLocalAdminCodes(codes);
}

export async function listFounderAdminCodesWithScope(params: {
  currentUser: AuthUser;
  authToken: string;
}): Promise<{codes: AdminServerCodeRecord[]; storageScope: 'server' | 'browser'}> {
  const res = await safeFetchJson<{codes?: AdminServerCodeRecord[]; error?: string}>(
    '/api/founder/admin-codes',
    {
      headers: {Authorization: `Bearer ${params.authToken}`},
    }
  );
  if (res.ok && Array.isArray(res.data?.codes)) {
    return {codes: res.data.codes, storageScope: 'server'};
  }
  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudieron consultar los códigos de administrador.');
  }
  assertLocalFounder(params.currentUser);
  return {
    codes: getLocalAdminCodes().map(toClientAdminCodeRecord),
    storageScope: 'browser',
  };
}

export async function listFounderAdminCodes(params: {
  currentUser: AuthUser;
  authToken: string;
}): Promise<AdminServerCodeRecord[]> {
  const result = await listFounderAdminCodesWithScope(params);
  return result.codes;
}

export async function generateFounderAdminCode(params: {
  currentUser: AuthUser;
  authToken: string;
  label?: string;
  singleUse?: boolean;
  expiresInHours?: number | null;
}): Promise<{record: AdminServerCodeRecord; plainCode: string; storageScope: 'server' | 'browser'}> {
  const res = await safeFetchJson<{
    record?: AdminServerCodeRecord;
    plainCode?: string;
    error?: string;
  }>('/api/founder/admin-codes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.authToken}`,
    },
    body: JSON.stringify({
      label: params.label,
      singleUse: params.singleUse,
      expiresInHours: params.expiresInHours,
    }),
  });
  if (res.ok && res.data?.record && res.data?.plainCode) {
    return {record: res.data.record, plainCode: res.data.plainCode, storageScope: 'server'};
  }
  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo generar el código de administrador.');
  }

  assertLocalFounder(params.currentUser);
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  const plainCode = `ESC-ADM-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
  const codeHash = await sha256HexClient(plainCode);
  const nowIso = new Date().toISOString();
  const singleUse = params.singleUse !== false;
  const expiresAt =
    params.expiresInHours && params.expiresInHours > 0
      ? new Date(Date.now() + params.expiresInHours * 3600_000).toISOString()
      : null;

  const entry: LocalStoredAdminCode = {
    id: `admcode-${Date.now().toString(36)}-${hex.slice(0, 4).toLowerCase()}`,
    label: (params.label ?? '').trim().slice(0, 80) || 'Código de administrador de servidor',
    codeHash,
    codePreview: `ESC-ADM-••••-${hex.slice(8, 12)}`,
    singleUse,
    expiresAt,
    createdAt: nowIso,
    createdByUserId: params.currentUser.id,
    createdByName: params.currentUser.authorName,
    usedCount: 0,
    usedAt: null,
    usedByEmail: null,
    revokedAt: null,
  };
  saveLocalAdminCodes([entry, ...getLocalAdminCodes()]);
  return {record: toClientAdminCodeRecord(entry), plainCode, storageScope: 'browser'};
}

export async function revokeFounderAdminCode(params: {
  currentUser: AuthUser;
  authToken: string;
  codeId: string;
}): Promise<AdminServerCodeRecord> {
  const res = await safeFetchJson<{record?: AdminServerCodeRecord; error?: string}>(
    `/api/founder/admin-codes/${params.codeId}/revoke`,
    {
      method: 'POST',
      headers: {Authorization: `Bearer ${params.authToken}`},
    }
  );
  if (res.ok && res.data?.record) {
    return res.data.record;
  }
  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo revocar el código.');
  }

  assertLocalFounder(params.currentUser);
  const codes = getLocalAdminCodes();
  const idx = codes.findIndex((c) => c.id === params.codeId);
  if (idx === -1) {
    throw new Error('Código de administrador no encontrado.');
  }
  codes[idx] = {...codes[idx], revokedAt: new Date().toISOString()};
  saveLocalAdminCodes(codes);
  return toClientAdminCodeRecord(codes[idx]);
}

export async function claimAdminWithServerCode(params: {
  currentUser: AuthUser;
  authToken: string;
  passcode: string;
}): Promise<{user: AuthUser; token?: string}> {
  const normalizedCode = normalizeAdminCodeInput(params.passcode);
  if (!normalizedCode) {
    throw new Error('Ingresa el código de administrador de servidor antes de validar.');
  }

  const res = await safeFetchJson<{user?: AuthUser; token?: string; error?: string}>(
    '/api/admin/claim',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.authToken}`,
      },
      body: JSON.stringify({passcode: normalizedCode}),
    }
  );
  if (res.ok && res.data?.user) {
    syncUpdatedUserInStorage(res.data.user);
    return {user: res.data.user, token: res.data.token};
  }
  if (!res.isHtmlFallback && res.status !== 404) {
    throw new Error(res.error || 'No se pudo activar el rol Administrador.');
  }

  const checkedFounder = applyFounderRoleIfEligible(params.currentUser);
  if (checkedFounder.isFounder) {
    syncUpdatedUserInStorage(checkedFounder);
    return {user: checkedFounder};
  }

  await consumeLocalAdminCode(params.currentUser.email, normalizedCode);
  const upgraded: AuthUser = {
    ...params.currentUser,
    role: 'admin',
  };
  syncUpdatedUserInStorage(upgraded);
  return {user: upgraded};
}

export async function changeUserRoleWithOptionalCode(params: {
  authToken: string;
  targetUserId: string;
  role: UserRole;
  adminCode?: string;
}): Promise<AuthUser> {
  const cleanedCode =
    typeof params.adminCode === 'string' && params.adminCode.trim()
      ? normalizeAdminCodeInput(params.adminCode)
      : undefined;
  const res = await safeFetchJson<{user?: AuthUser; error?: string}>(
    `/api/admin/users/${params.targetUserId}/role`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.authToken}`,
      },
      body: JSON.stringify({
        role: params.role,
        adminCode: cleanedCode,
      }),
    }
  );
  if (res.ok && res.data?.user) {
    return res.data.user;
  }
  throw new Error(res.error || 'No se pudo actualizar el rol del usuario.');
}
