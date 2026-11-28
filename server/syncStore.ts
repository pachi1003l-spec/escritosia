import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AccountProfile,
  Folder,
  ImageProviderInfo,
  LibraryImage,
  LiteraryDocument,
  SyncPushRequest,
  SyncPushResponse,
} from '../src/types/escritosia.ts';
import {hashPassword, verifyPassword} from './auth.ts';

export interface StoredUser {
  id: string;
  authorName: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

interface UserWorkspace {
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

interface ServerDatabase {
  users: StoredUser[];
  workspaces: Record<string, UserWorkspace>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'escritosia-server-db.json');

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyPrivateWorkspace(user: {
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
    'Este cuaderno pertenece exclusivamente a tu cuenta privada.\n\nTodo lo que escribas aquí se guarda primero en tu dispositivo para trabajar sin conexión y se sincroniza de forma privada únicamente cuando inicias sesión.';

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

function loadDb(): ServerDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(DB_PATH)) {
    const empty: ServerDatabase = {users: [], workspaces: {}};
    fs.writeFileSync(DB_PATH, JSON.stringify(empty, null, 2), 'utf-8');
    return empty;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ServerDatabase>;
    if (!Array.isArray(parsed.users) || typeof parsed.workspaces !== 'object' || !parsed.workspaces) {
      const empty: ServerDatabase = {users: [], workspaces: {}};
      fs.writeFileSync(DB_PATH, JSON.stringify(empty, null, 2), 'utf-8');
      return empty;
    }
    return parsed as ServerDatabase;
  } catch {
    const empty: ServerDatabase = {users: [], workspaces: {}};
    fs.writeFileSync(DB_PATH, JSON.stringify(empty, null, 2), 'utf-8');
    return empty;
  }
}

function saveDb(db: ServerDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function requireUserWorkspace(db: ServerDatabase, userId: string): UserWorkspace {
  const user = db.users.find((u) => u.id === userId);
  if (!user) {
    throw new Error('Cuenta no encontrada o eliminada.');
  }
  if (!db.workspaces[userId]) {
    db.workspaces[userId] = createEmptyPrivateWorkspace(user);
    saveDb(db);
  }
  return db.workspaces[userId];
}

export function registerUser(params: {
  authorName: string;
  email: string;
  password: string;
}): {id: string; authorName: string; email: string} {
  const db = loadDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanedName = params.authorName.trim();

  if (db.users.some((u) => u.email === normalizedEmail)) {
    throw new Error('Ya existe una cuenta registrada con ese correo electrónico.');
  }

  const userId = `usr-${crypto.randomUUID().slice(0, 12)}`;
  const newUser: StoredUser = {
    id: userId,
    authorName: cleanedName,
    email: normalizedEmail,
    passwordHash: hashPassword(params.password),
    createdAt: new Date().toISOString(),
  };

  db.users.push(newUser);
  db.workspaces[userId] = createEmptyPrivateWorkspace({
    authorName: cleanedName,
    email: normalizedEmail,
  });
  saveDb(db);

  return {
    id: newUser.id,
    authorName: newUser.authorName,
    email: newUser.email,
  };
}

export function authenticateUser(params: {
  email: string;
  password: string;
}): {id: string; authorName: string; email: string} {
  const db = loadDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const user = db.users.find((u) => u.email === normalizedEmail);
  if (!user || !verifyPassword(params.password, user.passwordHash)) {
    throw new Error('Correo electrónico o contraseña incorrectos.');
  }
  return {
    id: user.id,
    authorName: user.authorName,
    email: user.email,
  };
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
  const now = new Date().toISOString();
  const acceptedDocIds: string[] = [];
  const conflicts: SyncPushResponse['conflicts'] = [];
  const seenSet = new Set(ws.processedMutationIds);

  for (const item of payload.folders ?? []) {
    if (seenSet.has(item.mutationId)) continue;
    seenSet.add(item.mutationId);
    const existingIdx = ws.folders.findIndex((f) => f.id === item.folder.id);
    if (existingIdx === -1) {
      ws.folders.push({
        ...item.folder,
        version: 1,
        baseVersion: 1,
        syncStatus: 'synced',
        updatedAt: now,
      });
    } else {
      const current = ws.folders[existingIdx];
      ws.folders[existingIdx] = {
        ...item.folder,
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
    if (seenSet.has(item.mutationId)) continue;
    seenSet.add(item.mutationId);
    const existingIdx = ws.images.findIndex((img) => img.id === item.image.id);
    if (existingIdx === -1) {
      ws.images.push({
        ...item.image,
        syncStatus: 'synced',
      });
    } else {
      ws.images[existingIdx] = {
        ...item.image,
        syncStatus: 'synced',
      };
    }
  }

  for (const imageId of payload.deletedImageIds ?? []) {
    ws.images = ws.images.filter((img) => img.id !== imageId);
  }

  for (const item of payload.documents ?? []) {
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
        ws.documents[existingIdx] = {
          ...incoming,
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
      }
    }
  }

  for (const docId of payload.deletedDocIds ?? []) {
    ws.documents = ws.documents.filter((d) => d.id !== docId);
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
