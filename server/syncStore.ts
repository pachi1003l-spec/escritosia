import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AccountProfile,
  AccountStatus,
  AdminAuditEntry,
  AgeBracket,
  AuthUser,
  CommunityComment,
  CommunityPost,
  Folder,
  ImageProviderInfo,
  LegalDocumentId,
  LegalDocumentRecord,
  LibraryImage,
  LiteraryDocument,
  ModerationAppeal,
  ModerationReport,
  ModerationSanction,
  NotificationPreferences,
  PolicyConsentRecord,
  PrivacyArCoRequest,
  PrivacySettings,
  SyncPushRequest,
  SyncPushResponse,
  UserNotification,
  UserRole,
} from '../src/types/escritosia.ts';
import {hashPassword, verifyPassword} from './auth.ts';
import {createInitialLegalDocuments} from './legalDefaults.ts';
import type {StoredPushSubscription} from './notifications.ts';

export interface StoredUser {
  id: string;
  authorName: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  ageBracket: AgeBracket;
  isMinor: boolean;
  bio: string;
  accountStatus: AccountStatus;
  suspendedUntil?: string | null;
  suspensionReason?: string | null;
  privacySettings: PrivacySettings;
  notificationPreferences: NotificationPreferences;
  acceptedPolicies: PolicyConsentRecord[];
  blockedUserIds: string[];
  mutedUserIds: string[];
  followingUserIds: string[];
  savedPostIds: string[];
  pushSubscriptions: StoredPushSubscription[];
  googleId?: string | null;
  googleEmail?: string | null;
  hasPassword?: boolean;
  createdAt: string;
}

export interface PasswordResetRecord {
  email: string;
  codeHash: string;
  expiresAt: string;
  requestedAt: string;
}

export interface UserWorkspace {
  account: AccountProfile;
  documents: LiteraryDocument[];
  folders: Folder[];
  images: LibraryImage[];
  processedMutationIds: string[];
  imageSettings: {
    activeProviderId: ImageProviderInfo['id'];
    dailyLimit: number;
    usageByDate: Record<string, number>;
  };
}

export interface StoredCommunityPost extends Omit<CommunityPost, 'likedByMe' | 'savedByMe' | 'likesCount' | 'savesCount' | 'commentsCount' | 'ageRestrictedForViewer'> {
  likedByUserIds: string[];
  savedByUserIds: string[];
  viewedByKeys: string[];
}

export interface StoredAdminServerCode {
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
  usedByUserId?: string | null;
  usedByEmail?: string | null;
  revokedAt?: string | null;
}

export interface ServerDatabase {
  users: StoredUser[];
  workspaces: Record<string, UserWorkspace>;
  publications: StoredCommunityPost[];
  comments: CommunityComment[];
  reports: ModerationReport[];
  sanctions: ModerationSanction[];
  appeals: ModerationAppeal[];
  notifications: UserNotification[];
  legalDocuments: LegalDocumentRecord[];
  privacyRequests: PrivacyArCoRequest[];
  auditLogs: AdminAuditEntry[];
  passwordResets?: PasswordResetRecord[];
  adminCodes?: StoredAdminServerCode[];
  securityConfig: {
    adminClaimed: boolean;
  };
}

const DEFAULT_FOUNDER_EMAIL = 'pachi.1003l@gmail.com';

function isValidFounderEmailSyntax(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function getFounderEmail(): string {
  const candidates = [process.env.FOUNDER_EMAIL, process.env.VITE_FOUNDER_EMAIL];
  for (const raw of candidates) {
    const cleaned = (raw ?? '').trim().toLowerCase();
    if (cleaned && isValidFounderEmailSyntax(cleaned)) {
      return cleaned;
    }
  }
  return DEFAULT_FOUNDER_EMAIL;
}

export function isFounderEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return normalized === getFounderEmail() || normalized === DEFAULT_FOUNDER_EMAIL;
}

export function isFounderUser(
  user?: Pick<StoredUser, 'email' | 'googleEmail'> | null
): boolean {
  if (!user) return false;
  return isFounderEmail(user.email) || isFounderEmail(user.googleEmail);
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'escritosia-server-db.json');

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function defaultPrivacySettings(isMinor: boolean): PrivacySettings {
  if (isMinor) {
    return {
      profileVisibility: 'private',
      defaultPostVisibility: 'private',
      allowCommentsFrom: 'none',
      allowCollaboratorInvites: false,
      showStatsPublicly: false,
    };
  }
  return {
    profileVisibility: 'community',
    defaultPostVisibility: 'private',
    allowCommentsFrom: 'everyone',
    allowCollaboratorInvites: true,
    showStatsPublicly: true,
  };
}

export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    likes: true,
    comments: true,
    newFollowers: true,
    collabInvites: true,
    workActivity: true,
    platformUpdates: true,
    channels: {
      inApp: true,
      email: true,
      push: true,
    },
  };
}

export function normalizeUserRecord(u: Partial<StoredUser> & {id: string; email: string; authorName: string; passwordHash: string; createdAt: string}): StoredUser {
  const ageBracket: AgeBracket =
    u.ageBracket === 'teen-16-17' || u.ageBracket === 'minor-13-15' || u.ageBracket === 'under-13'
      ? u.ageBracket
      : 'adult';
  const isMinor = ageBracket !== 'adult';
  const now = new Date().toISOString();

  // Auto-lift expired temporary suspensions cleanly
  let accountStatus: AccountStatus = u.accountStatus ?? 'active';
  let suspendedUntil = u.suspendedUntil ?? null;
  let suspensionReason = u.suspensionReason ?? null;
  if (accountStatus === 'temporarily_suspended' && suspendedUntil && suspendedUntil <= now) {
    accountStatus = 'active';
    suspendedUntil = null;
    suspensionReason = null;
  }

  const founderMatch = isFounderEmail(u.email) || isFounderEmail(u.googleEmail);
  return {
    id: u.id,
    authorName: u.authorName,
    email: u.email,
    passwordHash: u.passwordHash,
    role: founderMatch ? 'admin' : u.role === 'admin' || u.role === 'moderator' ? u.role : 'user',
    ageBracket,
    isMinor,
    bio: typeof u.bio === 'string' ? u.bio : '',
    accountStatus,
    suspendedUntil,
    suspensionReason,
    privacySettings: u.privacySettings ?? defaultPrivacySettings(isMinor),
    notificationPreferences: u.notificationPreferences ?? defaultNotificationPreferences(),
    acceptedPolicies: Array.isArray(u.acceptedPolicies) ? u.acceptedPolicies : [],
    blockedUserIds: Array.isArray(u.blockedUserIds) ? u.blockedUserIds : [],
    mutedUserIds: Array.isArray(u.mutedUserIds) ? u.mutedUserIds : [],
    followingUserIds: Array.isArray(u.followingUserIds) ? u.followingUserIds : [],
    savedPostIds: Array.isArray(u.savedPostIds) ? u.savedPostIds : [],
    pushSubscriptions: Array.isArray(u.pushSubscriptions) ? u.pushSubscriptions : [],
    googleId: typeof u.googleId === 'string' && u.googleId ? u.googleId : null,
    googleEmail: typeof u.googleEmail === 'string' && u.googleEmail ? u.googleEmail : null,
    hasPassword: typeof u.hasPassword === 'boolean' ? u.hasPassword : Boolean(u.passwordHash),
    createdAt: u.createdAt,
  };
}

function createEmptyPrivateWorkspace(user: {
  id: string;
  authorName: string;
  email: string;
}): UserWorkspace {
  const now = new Date().toISOString();

  const folders: Folder[] = [
    {
      id: `folder-${crypto.randomUUID().slice(0, 8)}`,
      name: 'Borradores privados',
      description: 'Espacio inicial reservado exclusivamente para tus escritos.',
      coverImageId: null,
      downloadedOffline: true,
      version: 1,
      baseVersion: 1,
      updatedAt: now,
      syncStatus: 'synced',
    },
  ];

  const defaultFormatting = {
    fontFamily: 'serif' as const,
    fontSize: 19,
    lineHeight: 1.75,
    measure: 'standard' as const,
  };

  const firstDocId = `doc-${crypto.randomUUID().slice(0, 8)}`;
  const welcomeContent =
    'Este cuaderno pertenece exclusivamente a tu cuenta privada.\n\nTodo lo que escribas aquí se guarda primero en tu dispositivo para trabajar sin conexión y se sincroniza de forma privada únicamente cuando inicias sesión. Cuando quieras compartir una obra con la comunidad, puedes configurar su visibilidad, clasificación por edad y advertencias desde el editor.';

  const documents: LiteraryDocument[] = [
    {
      id: firstDocId,
      title: 'Primer manuscrito',
      content: welcomeContent,
      folderId: folders[0].id,
      formatting: defaultFormatting,
      coverImageId: null,
      backgroundImageId: null,
      embeddedImages: [],
      downloadedOffline: true,
      cloudOnly: false,
      version: 1,
      baseVersion: 1,
      localUpdatedAt: now,
      serverUpdatedAt: now,
      lastEditedDevice: 'Taller inicial',
      syncStatus: 'synced',
      ownerUserId: user.id,
      ownerAuthorName: user.authorName,
      visibility: 'private',
      publishDestination: 'none',
      commentPolicy: 'everyone',
      ageRating: 'ATP',
      contentWarnings: [],
      contentCategory: 'permitido',
      collaborators: [],
      archived: false,
      publishedPostId: null,
      moderationStatus: 'ok',
      history: [
        {
          version: 1,
          title: 'Primer manuscrito',
          content: welcomeContent,
          formatting: defaultFormatting,
          savedAt: now,
          deviceName: 'Taller inicial',
          note: 'Creación de cuenta privada',
        },
      ],
    },
  ];

  const images: LibraryImage[] = [
    {
      id: `img-editorial-${crypto.randomUUID().slice(0, 6)}`,
      title: 'Ventana bajo la lluvia',
      url: '/src/assets/images/cover_lluvia_ventana_1795840620506.jpg',
      source: 'editorial',
      prompt: 'Ilustración de cortesía disponible en tu biblioteca personal',
      style: 'acuarela',
      aspectRatio: '3:4',
      aiGenerated: true,
      providerLabel: 'Colección de cortesía ESCRITOSIA',
      downloadedOffline: true,
      associatedDocIds: [],
      createdAt: now,
      syncStatus: 'synced',
    },
    {
      id: `img-editorial-${crypto.randomUUID().slice(0, 6)}`,
      title: 'Cuaderno de bruma y cedro',
      url: '/src/assets/images/cover_bosque_niebla_1795840620073.jpg',
      source: 'editorial',
      prompt: 'Paisaje editorial de cortesía',
      style: 'minimalista',
      aspectRatio: '3:4',
      aiGenerated: true,
      providerLabel: 'Colección de cortesía ESCRITOSIA',
      downloadedOffline: true,
      associatedDocIds: [],
      createdAt: now,
      syncStatus: 'synced',
    },
  ];

  const envProvider = process.env.IMAGE_PROVIDER;
  const activeProviderId: ImageProviderInfo['id'] =
    envProvider === 'gemini-flash-image' || envProvider === 'compatible-http'
      ? envProvider
      : 'gemini-editorial-svg';

  return {
    account: {
      authorName: user.authorName,
      email: user.email,
      planLabel: 'Cuenta privada ESCRITOSIA',
      lastSyncAt: now,
    },
    documents,
    folders,
    images,
    processedMutationIds: [],
    imageSettings: {
      activeProviderId,
      dailyLimit: 15,
      usageByDate: {},
    },
  };
}

function emptyDb(): ServerDatabase {
  return {
    users: [],
    workspaces: {},
    publications: [],
    comments: [],
    reports: [],
    sanctions: [],
    appeals: [],
    notifications: [],
    legalDocuments: createInitialLegalDocuments(),
    privacyRequests: [],
    auditLogs: [],
    passwordResets: [],
    adminCodes: [],
    securityConfig: {
      adminClaimed: false,
    },
  };
}

export function loadDb(): ServerDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(DB_PATH)) {
    const fresh = emptyDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(fresh, null, 2), 'utf-8');
    return fresh;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ServerDatabase>;
    if (!Array.isArray(parsed.users) || typeof parsed.workspaces !== 'object' || !parsed.workspaces) {
      const fresh = emptyDb();
      fs.writeFileSync(DB_PATH, JSON.stringify(fresh, null, 2), 'utf-8');
      return fresh;
    }

    const db: ServerDatabase = {
      users: parsed.users.map((u) => normalizeUserRecord(u)),
      workspaces: parsed.workspaces,
      publications: Array.isArray(parsed.publications) ? parsed.publications : [],
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      sanctions: Array.isArray(parsed.sanctions) ? parsed.sanctions : [],
      appeals: Array.isArray(parsed.appeals) ? parsed.appeals : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      legalDocuments:
        Array.isArray(parsed.legalDocuments) && parsed.legalDocuments.length >= 6
          ? parsed.legalDocuments
          : createInitialLegalDocuments(),
      privacyRequests: Array.isArray(parsed.privacyRequests) ? parsed.privacyRequests : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      passwordResets: Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [],
      adminCodes: Array.isArray(parsed.adminCodes) ? parsed.adminCodes : [],
      securityConfig: {
        adminClaimed:
          Boolean(parsed.securityConfig?.adminClaimed) ||
          parsed.users.some((u) => u.role === 'admin' || isFounderUser(u)),
      },
    };
    return db;
  } catch {
    const fresh = emptyDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(fresh, null, 2), 'utf-8');
    return fresh;
  }
}

export function saveDb(db: ServerDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

export function requireUserWorkspace(db: ServerDatabase, userId: string): UserWorkspace {
  const user = db.users.find((u) => u.id === userId);
  if (!user) {
    throw new Error('Cuenta no encontrada o eliminada.');
  }
  if (!db.workspaces[userId]) {
    db.workspaces[userId] = createEmptyPrivateWorkspace({
      id: user.id,
      authorName: user.authorName,
      email: user.email,
    });
    saveDb(db);
  }
  return db.workspaces[userId];
}

export function toPublicAuthUser(db: ServerDatabase, user: StoredUser): AuthUser {
  const pendingPolicyUpdates: LegalDocumentId[] = [];
  for (const doc of db.legalDocuments) {
    if (!doc.requiresReacceptance) continue;
    const accepted = user.acceptedPolicies.find((p) => p.docId === doc.id);
    if (!accepted || accepted.version !== doc.version) {
      pendingPolicyUpdates.push(doc.id);
    }
  }
  const unreadNotificationsCount = db.notifications.filter(
    (n) => n.userId === user.id && !n.read
  ).length;

  const isFounder = isFounderUser(user);
  return {
    id: user.id,
    authorName: user.authorName,
    email: user.email,
    role: isFounder ? 'admin' : user.role,
    isFounder,
    ageBracket: user.ageBracket,
    isMinor: user.isMinor,
    accountStatus: user.accountStatus,
    suspendedUntil: user.suspendedUntil ?? null,
    suspensionReason: user.suspensionReason ?? null,
    bio: user.bio,
    privacySettings: user.privacySettings,
    notificationPreferences: user.notificationPreferences,
    acceptedPolicies: user.acceptedPolicies,
    pendingPolicyUpdates,
    unreadNotificationsCount,
    googleLinked: Boolean(user.googleEmail || user.googleId),
    googleEmail: user.googleEmail ?? null,
    hasPassword: typeof user.hasPassword === 'boolean' ? user.hasPassword : Boolean(user.passwordHash),
  };
}

export function registerUser(params: {
  authorName: string;
  email: string;
  password: string;
  ageBracket?: AgeBracket;
  acceptedPolicyIds?: LegalDocumentId[];
}): AuthUser {
  const db = loadDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanedName = params.authorName.trim();

  if (db.users.some((u) => u.email === normalizedEmail)) {
    throw new Error('Ya existe una cuenta registrada con ese correo electrónico.');
  }

  const ageBracket: AgeBracket =
    params.ageBracket === 'teen-16-17' ||
    params.ageBracket === 'minor-13-15' ||
    params.ageBracket === 'under-13'
      ? params.ageBracket
      : 'adult';
  const isMinor = ageBracket !== 'adult';
  const now = new Date().toISOString();

  const acceptedSet = new Set<LegalDocumentId>(params.acceptedPolicyIds ?? ['terms', 'privacy']);
  const acceptedPolicies: PolicyConsentRecord[] = db.legalDocuments
    .filter((doc) => acceptedSet.has(doc.id))
    .map((doc) => ({
      docId: doc.id,
      version: doc.version,
      acceptedAt: now,
    }));

  const userId = `usr-${crypto.randomUUID().slice(0, 12)}`;
  const isFounder = isFounderEmail(normalizedEmail);
  const newUser: StoredUser = {
    id: userId,
    authorName: cleanedName,
    email: normalizedEmail,
    passwordHash: hashPassword(params.password),
    role: isFounder ? 'admin' : 'user',
    ageBracket,
    isMinor,
    bio: '',
    accountStatus: 'active',
    suspendedUntil: null,
    suspensionReason: null,
    privacySettings: defaultPrivacySettings(isMinor),
    notificationPreferences: defaultNotificationPreferences(),
    acceptedPolicies,
    blockedUserIds: [],
    mutedUserIds: [],
    followingUserIds: [],
    savedPostIds: [],
    pushSubscriptions: [],
    googleId: null,
    googleEmail: null,
    hasPassword: true,
    createdAt: now,
  };

  db.users.push(newUser);
  db.workspaces[userId] = createEmptyPrivateWorkspace({
    id: userId,
    authorName: cleanedName,
    email: normalizedEmail,
  });
  saveDb(db);

  return toPublicAuthUser(db, newUser);
}

export function authenticateUser(params: {
  email: string;
  password: string;
}): AuthUser {
  const db = loadDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const idx = db.users.findIndex((u) => u.email === normalizedEmail);
  if (idx === -1) {
    throw new Error('Correo electrónico o contraseña incorrectos.');
  }
  const found = db.users[idx];
  if (!found.passwordHash || found.hasPassword === false) {
    throw new Error(
      'Esta cuenta fue creada con Google y aún no tiene contraseña configurada. Inicia sesión con Google o usa «¿Olvidaste tu contraseña?».'
    );
  }
  if (!verifyPassword(params.password, found.passwordHash)) {
    throw new Error('Correo electrónico o contraseña incorrectos.');
  }
  const user = normalizeUserRecord(found);
  db.users[idx] = user;
  saveDb(db);
  return toPublicAuthUser(db, user);
}

function hashResetCode(email: string, code: string): string {
  return crypto.createHash('sha256').update(`${email.toLowerCase()}:${code}`).digest('hex');
}

export function createPasswordResetRequest(email: string): {
  userFound: boolean;
  code: string | null;
  authorName: string | null;
} {
  const db = loadDb();
  const normalizedEmail = email.trim().toLowerCase();
  const user = db.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    return {userFound: false, code: null, authorName: null};
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const now = Date.now();
  const expiresAt = new Date(now + 15 * 60 * 1000).toISOString();
  const list = Array.isArray(db.passwordResets) ? db.passwordResets : [];
  db.passwordResets = [
    ...list.filter((r) => r.email !== normalizedEmail && r.expiresAt > new Date(now).toISOString()),
    {
      email: normalizedEmail,
      codeHash: hashResetCode(normalizedEmail, code),
      expiresAt,
      requestedAt: new Date(now).toISOString(),
    },
  ];
  saveDb(db);

  return {userFound: true, code, authorName: user.authorName};
}

export function confirmPasswordReset(params: {
  email: string;
  code: string;
  newPassword: string;
}): AuthUser {
  const db = loadDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanedCode = params.code.trim();
  const nowIso = new Date().toISOString();
  const resets = Array.isArray(db.passwordResets) ? db.passwordResets : [];
  const expectedHash = hashResetCode(normalizedEmail, cleanedCode);

  const matchIdx = resets.findIndex(
    (r) => r.email === normalizedEmail && r.codeHash === expectedHash && r.expiresAt > nowIso
  );
  if (matchIdx === -1) {
    throw new Error('El código de verificación es incorrecto o ya expiró.');
  }

  const userIdx = db.users.findIndex((u) => u.email === normalizedEmail);
  if (userIdx === -1) {
    throw new Error('No encontramos una cuenta asociada a ese correo.');
  }

  db.users[userIdx] = normalizeUserRecord({
    ...db.users[userIdx],
    passwordHash: hashPassword(params.newPassword),
    hasPassword: true,
  });
  db.passwordResets = resets.filter((r) => r.email !== normalizedEmail);
  saveDb(db);
  return toPublicAuthUser(db, db.users[userIdx]);
}

export function authenticateWithGoogleAccount(params: {
  email: string;
  authorName?: string;
  googleId: string;
  ageBracket?: AgeBracket;
}): {user: AuthUser; isNewUser: boolean} {
  const db = loadDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanedGoogleId = params.googleId.trim();
  if (!normalizedEmail || !cleanedGoogleId) {
    throw new Error('No se recibieron los datos verificados de la cuenta de Google.');
  }

  // Match by googleId first, then by existing account email so drafts, profile & roles stay unified
  const byGoogleIdx = db.users.findIndex((u) => u.googleId === cleanedGoogleId);
  const byEmailIdx = db.users.findIndex((u) => u.email === normalizedEmail);

  if (byGoogleIdx !== -1 && byEmailIdx !== -1 && byGoogleIdx !== byEmailIdx) {
    throw new Error(
      'Esta cuenta de Google ya está vinculada a otro usuario registrado en ESCRITOSIA.'
    );
  }

  const existingIdx = byGoogleIdx !== -1 ? byGoogleIdx : byEmailIdx;
  if (existingIdx !== -1) {
    const existing = normalizeUserRecord(db.users[existingIdx]);
    const updated: StoredUser = normalizeUserRecord({
      ...existing,
      googleId: cleanedGoogleId,
      googleEmail: normalizedEmail,
    });
    db.users[existingIdx] = updated;
    requireUserWorkspace(db, updated.id);
    saveDb(db);
    return {user: toPublicAuthUser(db, updated), isNewUser: false};
  }

  const ageBracket: AgeBracket =
    params.ageBracket === 'teen-16-17' ||
    params.ageBracket === 'minor-13-15' ||
    params.ageBracket === 'under-13'
      ? params.ageBracket
      : 'adult';
  const isMinor = ageBracket !== 'adult';
  const now = new Date().toISOString();
  const fallbackName = normalizedEmail.split('@')[0] || 'Escritor/a';
  const cleanedName =
    params.authorName && params.authorName.trim().length >= 2
      ? params.authorName.trim()
      : fallbackName;

  const acceptedPolicies: PolicyConsentRecord[] = db.legalDocuments
    .filter((doc) => doc.id === 'terms' || doc.id === 'privacy')
    .map((doc) => ({
      docId: doc.id,
      version: doc.version,
      acceptedAt: now,
    }));

  const userId = `usr-${crypto.randomUUID().slice(0, 12)}`;
  const isFounder = isFounderEmail(normalizedEmail);
  const newUser: StoredUser = {
    id: userId,
    authorName: cleanedName,
    email: normalizedEmail,
    passwordHash: '',
    role: isFounder ? 'admin' : 'user',
    ageBracket,
    isMinor,
    bio: '',
    accountStatus: 'active',
    suspendedUntil: null,
    suspensionReason: null,
    privacySettings: defaultPrivacySettings(isMinor),
    notificationPreferences: defaultNotificationPreferences(),
    acceptedPolicies,
    blockedUserIds: [],
    mutedUserIds: [],
    followingUserIds: [],
    savedPostIds: [],
    pushSubscriptions: [],
    googleId: cleanedGoogleId,
    googleEmail: normalizedEmail,
    hasPassword: false,
    createdAt: now,
  };

  db.users.push(newUser);
  db.workspaces[userId] = createEmptyPrivateWorkspace({
    id: userId,
    authorName: cleanedName,
    email: normalizedEmail,
  });
  saveDb(db);
  return {user: toPublicAuthUser(db, newUser), isNewUser: true};
}

export function linkGoogleToUser(
  userId: string,
  params: {googleId: string; googleEmail: string}
): AuthUser {
  const db = loadDb();
  const normalizedGoogleEmail = params.googleEmail.trim().toLowerCase();
  const cleanedGoogleId = params.googleId.trim();
  const userIdx = db.users.findIndex((u) => u.id === userId);
  if (userIdx === -1) {
    throw new Error('Cuenta no encontrada o eliminada.');
  }

  const conflict = db.users.find(
    (u) =>
      u.id !== userId &&
      ((cleanedGoogleId && u.googleId === cleanedGoogleId) ||
        (normalizedGoogleEmail && u.googleEmail?.toLowerCase() === normalizedGoogleEmail) ||
        (normalizedGoogleEmail && u.email === normalizedGoogleEmail))
  );
  if (conflict) {
    throw new Error(
      'Esta cuenta de Google ya pertenece o está vinculada a otro usuario de ESCRITOSIA.'
    );
  }

  const updated = normalizeUserRecord({
    ...db.users[userIdx],
    googleId: cleanedGoogleId,
    googleEmail: normalizedGoogleEmail,
  });
  db.users[userIdx] = updated;
  saveDb(db);
  return toPublicAuthUser(db, updated);
}

export function unlinkGoogleFromUser(userId: string): AuthUser {
  const db = loadDb();
  const userIdx = db.users.findIndex((u) => u.id === userId);
  if (userIdx === -1) {
    throw new Error('Cuenta no encontrada o eliminada.');
  }
  const current = normalizeUserRecord(db.users[userIdx]);
  if (!current.hasPassword || !current.passwordHash) {
    throw new Error(
      'No puedes desvincular Google porque esta cuenta no tiene contraseña propia configurada. Crea una contraseña primero para no perder tu acceso.'
    );
  }

  const updated = normalizeUserRecord({
    ...current,
    googleId: null,
    googleEmail: null,
  });
  db.users[userIdx] = updated;
  saveDb(db);
  return toPublicAuthUser(db, updated);
}

export function setUserAccountPassword(userId: string, newPassword: string): AuthUser {
  const db = loadDb();
  const userIdx = db.users.findIndex((u) => u.id === userId);
  if (userIdx === -1) {
    throw new Error('Cuenta no encontrada o eliminada.');
  }
  const updated = normalizeUserRecord({
    ...db.users[userIdx],
    passwordHash: hashPassword(newPassword),
    hasPassword: true,
  });
  db.users[userIdx] = updated;
  saveDb(db);
  return toPublicAuthUser(db, updated);
}

export function getAuthUserById(userId: string): AuthUser | null {
  const db = loadDb();
  const idx = db.users.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  const user = normalizeUserRecord(db.users[idx]);
  if (user.accountStatus !== db.users[idx].accountStatus) {
    db.users[idx] = user;
    saveDb(db);
  }
  return toPublicAuthUser(db, user);
}

export function userExists(userId: string): boolean {
  const db = loadDb();
  return db.users.some((u) => u.id === userId);
}

export function getServerState(userId: string) {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  return {
    account: ws.account,
    documents: ws.documents,
    folders: ws.folders,
    images: ws.images,
  };
}

export function getImageSettings(userId: string) {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  const key = todayKey();
  return {
    activeProviderId: ws.imageSettings.activeProviderId,
    dailyLimit: ws.imageSettings.dailyLimit,
    maxAllowedDailyLimit: 50,
    usedToday: ws.imageSettings.usageByDate[key] ?? 0,
  };
}

export function updateImageSettings(
  userId: string,
  patch: {
    activeProviderId?: ImageProviderInfo['id'];
    dailyLimit?: number;
  }
) {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  if (patch.activeProviderId) {
    ws.imageSettings.activeProviderId = patch.activeProviderId;
  }
  if (typeof patch.dailyLimit === 'number' && Number.isFinite(patch.dailyLimit)) {
    ws.imageSettings.dailyLimit = Math.max(1, Math.min(50, Math.round(patch.dailyLimit)));
  }
  saveDb(db);
  return getImageSettings(userId);
}

export function incrementImageUsage(
  userId: string,
  cost: number
): {usedToday: number; dailyLimit: number} {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  const key = todayKey();
  const current = ws.imageSettings.usageByDate[key] ?? 0;
  ws.imageSettings.usageByDate[key] = current + cost;
  saveDb(db);
  return {
    usedToday: ws.imageSettings.usageByDate[key],
    dailyLimit: ws.imageSettings.dailyLimit,
  };
}

export function applySyncPush(userId: string, payload: SyncPushRequest): SyncPushResponse {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  const user = db.users.find((u) => u.id === userId)!;
  const now = new Date().toISOString();
  const acceptedDocIds: string[] = [];
  const conflicts: SyncPushResponse['conflicts'] = [];
  const seenSet = new Set(ws.processedMutationIds);

  for (const item of payload.folders ?? []) {
    if (!item || !item.folder || seenSet.has(item.mutationId)) continue;
    seenSet.add(item.mutationId);
    const existingIdx = ws.folders.findIndex((f) => f.id === item.folder.id);
    const folderVisibility: 'private' | 'public' =
      item.folder.visibility === 'public' ? 'public' : 'private';
    if (existingIdx === -1) {
      ws.folders.push({
        ...item.folder,
        visibility: folderVisibility,
        ownerUserId: userId,
        ownerAuthorName: user.authorName,
        version: 1,
        baseVersion: 1,
        syncStatus: 'synced',
        updatedAt: now,
      });
    } else {
      const current = ws.folders[existingIdx];
      ws.folders[existingIdx] = {
        ...item.folder,
        visibility:
          item.folder.visibility === 'public' || item.folder.visibility === 'private'
            ? item.folder.visibility
            : current.visibility ?? 'private',
        ownerUserId: current.ownerUserId ?? userId,
        ownerAuthorName: user.authorName,
        version: current.version + 1,
        baseVersion: current.version + 1,
        syncStatus: 'synced',
        updatedAt: now,
      };
    }
  }

  for (const folderId of payload.deletedFolderIds ?? []) {
    ws.folders = ws.folders.filter((f) => f.id !== folderId);
  }

  for (const item of payload.images ?? []) {
    if (!item || !item.image || seenSet.has(item.mutationId)) continue;
    seenSet.add(item.mutationId);
    const existingIdx = ws.images.findIndex((img) => img.id === item.image.id);
    const imgVisibility: 'private' | 'public' =
      item.image.visibility === 'public' ? 'public' : 'private';
    if (existingIdx === -1) {
      ws.images.push({
        ...item.image,
        visibility: imgVisibility,
        ownerUserId: userId,
        ownerAuthorName: user.authorName,
        syncStatus: 'synced',
      });
    } else {
      const current = ws.images[existingIdx];
      ws.images[existingIdx] = {
        ...item.image,
        visibility:
          item.image.visibility === 'public' || item.image.visibility === 'private'
            ? item.image.visibility
            : current.visibility ?? 'private',
        ownerUserId: current.ownerUserId ?? userId,
        ownerAuthorName: user.authorName,
        syncStatus: 'synced',
      };
    }
  }

  for (const imageId of payload.deletedImageIds ?? []) {
    ws.images = ws.images.filter((img) => img.id !== imageId);
  }

  for (const item of payload.documents ?? []) {
    if (!item || !item.doc) continue;
    const incoming = item.doc;
    if (seenSet.has(item.mutationId)) {
      acceptedDocIds.push(incoming.id);
      continue;
    }

    const existingIdx = ws.documents.findIndex((d) => d.id === incoming.id);
    if (existingIdx === -1) {
      seenSet.add(item.mutationId);
      const nextVersion = 1;
      const savedDoc: LiteraryDocument = {
        ...incoming,
        ownerUserId: userId,
        ownerAuthorName: user.authorName,
        cloudOnly: false,
        version: nextVersion,
        baseVersion: nextVersion,
        serverUpdatedAt: now,
        syncStatus: 'synced',
        conflictRemote: null,
        history:
          incoming.history.length > 0
            ? incoming.history
            : [
                {
                  version: nextVersion,
                  title: incoming.title,
                  content: incoming.content,
                  formatting: incoming.formatting,
                  savedAt: now,
                  deviceName: payload.deviceName,
                  note: 'Sincronización inicial',
                },
              ],
      };
      ws.documents.unshift(savedDoc);
      acceptedDocIds.push(incoming.id);
    } else {
      const serverDoc = ws.documents[existingIdx];
      const hasDivergence =
        serverDoc.version > incoming.baseVersion &&
        (serverDoc.title !== incoming.title || serverDoc.content !== incoming.content);

      if (hasDivergence) {
        conflicts.push({
          docId: incoming.id,
          remote: {
            serverVersion: serverDoc.version,
            title: serverDoc.title,
            content: serverDoc.content,
            formatting: serverDoc.formatting,
            updatedAt: serverDoc.serverUpdatedAt ?? serverDoc.localUpdatedAt,
            deviceName: serverDoc.lastEditedDevice,
          },
        });
      } else {
        seenSet.add(item.mutationId);
        const nextVersion = serverDoc.version + 1;
        const mergedHistory = [
          ...serverDoc.history.slice(-14),
          {
            version: nextVersion,
            title: incoming.title,
            content: incoming.content,
            formatting: incoming.formatting,
            savedAt: now,
            deviceName: payload.deviceName,
            note: `Sincronizado desde ${payload.deviceName}`,
          },
        ];
        // Preserve authoritative server moderation state
        ws.documents[existingIdx] = {
          ...incoming,
          ownerUserId: serverDoc.ownerUserId ?? userId,
          ownerAuthorName: serverDoc.ownerAuthorName ?? user.authorName,
          moderationStatus: serverDoc.moderationStatus ?? 'ok',
          moderationNote: serverDoc.moderationNote ?? null,
          publishedPostId: serverDoc.publishedPostId ?? incoming.publishedPostId ?? null,
          cloudOnly: false,
          version: nextVersion,
          baseVersion: nextVersion,
          serverUpdatedAt: now,
          lastEditedDevice: payload.deviceName,
          syncStatus: 'synced',
          conflictRemote: null,
          history: mergedHistory,
        };
        acceptedDocIds.push(incoming.id);

        // Keep community publication text and cover synced if this doc is published & not moderated
        if (ws.documents[existingIdx].publishedPostId) {
          const postIdx = db.publications.findIndex(
            (p) => p.id === ws.documents[existingIdx].publishedPostId && p.authorUserId === userId
          );
          if (postIdx !== -1 && db.publications[postIdx].moderationStatus === 'ok') {
            const coverImg = ws.documents[existingIdx].coverImageId
              ? ws.images.find((img) => img.id === ws.documents[existingIdx].coverImageId)
              : null;
            db.publications[postIdx].title = incoming.title || 'Sin título';
            db.publications[postIdx].content = incoming.content;
            db.publications[postIdx].excerpt = incoming.content.trim().slice(0, 280);
            db.publications[postIdx].coverImageUrl = coverImg?.url ?? null;
            db.publications[postIdx].updatedAt = now;
          }
        }
      }
    }
  }

  for (const docId of payload.deletedDocIds ?? []) {
    ws.documents = ws.documents.filter((d) => d.id !== docId);
    db.publications = db.publications.filter(
      (p) => !(p.docId === docId && p.authorUserId === userId)
    );
  }

  ws.account.lastSyncAt = now;
  ws.processedMutationIds = Array.from(seenSet).slice(-500);
  saveDb(db);

  return {
    syncedAt: now,
    acceptedDocIds,
    conflicts,
    serverState: {
      account: ws.account,
      documents: ws.documents,
      folders: ws.folders,
      images: ws.images,
    },
  };
}

export function resolveDocumentConflict(
  userId: string,
  params: {
    docId: string;
    resolution: 'keep-local' | 'keep-remote' | 'merge' | 'keep-both';
    mergedTitle?: string;
    mergedContent?: string;
    deviceName: string;
    localDoc: LiteraryDocument;
  }
) {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  const now = new Date().toISOString();
  const idx = ws.documents.findIndex((d) => d.id === params.docId);
  if (idx === -1) {
    throw new Error('No se encontró el escrito en tu cuenta para resolver el conflicto.');
  }
  const serverDoc = ws.documents[idx];

  if (params.resolution === 'keep-remote') {
    ws.account.lastSyncAt = now;
    saveDb(db);
    return {serverState: getServerState(userId)};
  }

  if (params.resolution === 'keep-both') {
    const copyId = `${params.docId}-copia-${Date.now()}`;
    const copyDoc: LiteraryDocument = {
      ...params.localDoc,
      id: copyId,
      title: `${params.localDoc.title} (Copia de ${params.deviceName})`,
      version: 1,
      baseVersion: 1,
      serverUpdatedAt: now,
      lastEditedDevice: params.deviceName,
      syncStatus: 'synced',
      conflictRemote: null,
      publishedPostId: null,
      visibility: 'private',
      publishDestination: 'none',
      history: [
        {
          version: 1,
          title: `${params.localDoc.title} (Copia de ${params.deviceName})`,
          content: params.localDoc.content,
          formatting: params.localDoc.formatting,
          savedAt: now,
          deviceName: params.deviceName,
          note: 'Conservado como copia independiente tras conflicto',
        },
      ],
    };
    ws.documents.unshift(copyDoc);
    ws.account.lastSyncAt = now;
    saveDb(db);
    return {serverState: getServerState(userId)};
  }

  const nextVersion = serverDoc.version + 1;
  const finalTitle =
    params.resolution === 'merge' ? params.mergedTitle ?? params.localDoc.title : params.localDoc.title;
  const finalContent =
    params.resolution === 'merge'
      ? params.mergedContent ?? params.localDoc.content
      : params.localDoc.content;

  ws.documents[idx] = {
    ...serverDoc,
    ...params.localDoc,
    title: finalTitle,
    content: finalContent,
    version: nextVersion,
    baseVersion: nextVersion,
    serverUpdatedAt: now,
    lastEditedDevice: params.deviceName,
    syncStatus: 'synced',
    conflictRemote: null,
    history: [
      ...serverDoc.history.slice(-14),
      {
        version: nextVersion,
        title: finalTitle,
        content: finalContent,
        formatting: params.localDoc.formatting,
        savedAt: now,
        deviceName: params.deviceName,
        note:
          params.resolution === 'merge'
            ? 'Versiones combinadas manualmente'
            : 'Versión local conservada tras conflicto',
      },
    ],
  };

  ws.account.lastSyncAt = now;
  saveDb(db);
  return {serverState: getServerState(userId)};
}

export function simulateRemoteDeviceEdit(
  userId: string,
  docId: string,
  remoteDeviceName: string,
  appendedParagraph: string
) {
  const db = loadDb();
  const ws = requireUserWorkspace(db, userId);
  const idx = ws.documents.findIndex((d) => d.id === docId);
  if (idx === -1) {
    throw new Error('Escrito no encontrado en tu cuenta.');
  }
  const now = new Date().toISOString();
  const doc = ws.documents[idx];
  const nextVersion = doc.version + 1;
  const nextContent = `${doc.content.trim()}\n\n${appendedParagraph.trim()}`;

  ws.documents[idx] = {
    ...doc,
    content: nextContent,
    version: nextVersion,
    baseVersion: nextVersion,
    serverUpdatedAt: now,
    localUpdatedAt: now,
    lastEditedDevice: remoteDeviceName,
    syncStatus: 'synced',
    history: [
      ...doc.history.slice(-14),
      {
        version: nextVersion,
        title: doc.title,
        content: nextContent,
        formatting: doc.formatting,
        savedAt: now,
        deviceName: remoteDeviceName,
        note: `Edición remota desde ${remoteDeviceName}`,
      },
    ],
  };
  ws.account.lastSyncAt = now;
  saveDb(db);
  return ws.documents[idx];
}
