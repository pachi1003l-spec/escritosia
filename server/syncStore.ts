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

interface ServerDatabase {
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

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'escritosia-server-db.json');

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function createSeedDatabase(): ServerDatabase {
  const now = new Date().toISOString();

  const folders: Folder[] = [
    {
      id: 'folder-relatos',
      name: 'Relatos de otoño',
      description: 'Prosa breve, memorias urbanas y apuntes nocturnos.',
      coverImageId: 'img-cover-tranvia',
      downloadedOffline: true,
      version: 1,
      baseVersion: 1,
      updatedAt: now,
      syncStatus: 'synced',
    },
    {
      id: 'folder-poesia',
      name: 'Poesía y fragmentos',
      description: 'Verso libre, cuadernos de viaje y citas literarias.',
      coverImageId: 'img-folder-poesia',
      downloadedOffline: true,
      version: 1,
      baseVersion: 1,
      updatedAt: now,
      syncStatus: 'synced',
    },
  ];

  const images: LibraryImage[] = [
    {
      id: 'img-cover-lluvia',
      title: 'Ventana bajo la lluvia',
      url: '/src/assets/images/cover_lluvia_ventana_1795840620506.jpg',
      source: 'editorial',
      prompt: 'Una persona sentada frente a una ventana mientras llueve con iluminación tenue',
      style: 'acuarela',
      aspectRatio: '3:4',
      aiGenerated: true,
      providerLabel: 'Edición inicial ESCRITOSIA',
      downloadedOffline: true,
      associatedDocIds: ['doc-cartas-ventana'],
      createdAt: now,
      syncStatus: 'synced',
    },
    {
      id: 'img-cover-bosque',
      title: 'Cuaderno de bruma y cedro',
      url: '/src/assets/images/cover_bosque_niebla_1795840620073.jpg',
      source: 'editorial',
      prompt: 'Cedros altos entre la niebla matinal sobre un lago quieto',
      style: 'minimalista',
      aspectRatio: '3:4',
      aiGenerated: true,
      providerLabel: 'Edición inicial ESCRITOSIA',
      downloadedOffline: true,
      associatedDocIds: ['doc-bruma-cedro'],
      createdAt: now,
      syncStatus: 'synced',
    },
    {
      id: 'img-cover-tranvia',
      title: 'Último tranvía nocturno',
      url: '/src/assets/images/cover_tranvia_nocturno_1795840620330.jpg',
      source: 'editorial',
      prompt: 'Tranvía clásico avanzando por calles empedradas bajo farolas de medianoche',
      style: 'cinematografico',
      aspectRatio: '3:4',
      aiGenerated: true,
      providerLabel: 'Edición inicial ESCRITOSIA',
      downloadedOffline: true,
      associatedDocIds: ['doc-archivo-nube'],
      createdAt: now,
      syncStatus: 'synced',
    },
    {
      id: 'img-folder-poesia',
      title: 'Mesa de poesía y pluma',
      url: '/src/assets/images/folder_poesia_atelier_1795840621275.jpg',
      source: 'editorial',
      prompt: 'Cuaderno de lino abierto con pluma estilográfica sobre piedra marfil',
      style: 'realista',
      aspectRatio: '16:9',
      aiGenerated: true,
      providerLabel: 'Edición inicial ESCRITOSIA',
      downloadedOffline: true,
      associatedDocIds: [],
      createdAt: now,
      syncStatus: 'synced',
    },
  ];

  const defaultFormatting = {
    fontFamily: 'serif' as const,
    fontSize: 19,
    lineHeight: 1.75,
    measure: 'standard' as const,
  };

  const documents: LiteraryDocument[] = [
    {
      id: 'doc-cartas-ventana',
      title: 'Cartas desde la ventana húmeda',
      content:
        'La lluvia empezó antes de que terminara el primer párrafo, trazando líneas lentas sobre el vidrio como si también buscara una forma de puntuación.\n\nSobre la mesa, la lámpara encendida dejaba un círculo tibio alrededor del cuaderno. Afuera, la ciudad seguía su ritmo apresurado, pero aquí adentro cada palabra encontraba tiempo para respirar antes de quedar escrita.\n\nEscribir despacio no significa dudar; significa escuchar el peso exacto de lo que permanece incluso cuando se apaga la conexión con el mundo.',
      folderId: 'folder-relatos',
      formatting: defaultFormatting,
      coverImageId: 'img-cover-lluvia',
      backgroundImageId: null,
      embeddedImages: [
        {
          id: 'emb-1',
          imageId: 'img-cover-lluvia',
          url: '/src/assets/images/cover_lluvia_ventana_1795840620506.jpg',
          title: 'Ventana bajo la lluvia',
          caption: 'Estudio nocturno frente a la avenida mojada.',
          size: 'medium',
          align: 'center',
          aiGenerated: true,
        },
      ],
      downloadedOffline: true,
      cloudOnly: false,
      version: 1,
      baseVersion: 1,
      localUpdatedAt: now,
      serverUpdatedAt: now,
      lastEditedDevice: 'Taller principal',
      syncStatus: 'synced',
      history: [
        {
          version: 1,
          title: 'Cartas desde la ventana húmeda',
          content:
            'La lluvia empezó antes de que terminara el primer párrafo, trazando líneas lentas sobre el vidrio como si también buscara una forma de puntuación.\n\nSobre la mesa, la lámpara encendida dejaba un círculo tibio alrededor del cuaderno. Afuera, la ciudad seguía su ritmo apresurado, pero aquí adentro cada palabra encontraba tiempo para respirar antes de quedar escrita.\n\nEscribir despacio no significa dudar; significa escuchar el peso exacto de lo que permanece incluso cuando se apaga la conexión con el mundo.',
          formatting: defaultFormatting,
          savedAt: now,
          deviceName: 'Taller principal',
          note: 'Versión inicial sincronizada',
        },
      ],
    },
    {
      id: 'doc-bruma-cedro',
      title: 'Cuaderno de bruma y cedro',
      content:
        'A las seis de la mañana el lago no refleja el cielo: lo recuerda en voz baja.\n\nPrimer apunte: el remo apenas rompe la superficie.\nSegundo apunte: entre los cedros altos, la neblina borra los contornos innecesarios y deja solo lo esencial del paisaje.',
      folderId: 'folder-poesia',
      formatting: {
        ...defaultFormatting,
        lineHeight: 1.9,
      },
      coverImageId: 'img-cover-bosque',
      backgroundImageId: null,
      embeddedImages: [],
      downloadedOffline: true,
      cloudOnly: false,
      version: 1,
      baseVersion: 1,
      localUpdatedAt: now,
      serverUpdatedAt: now,
      lastEditedDevice: 'Taller principal',
      syncStatus: 'synced',
      history: [
        {
          version: 1,
          title: 'Cuaderno de bruma y cedro',
          content:
            'A las seis de la mañana el lago no refleja el cielo: lo recuerda en voz baja.\n\nPrimer apunte: el remo apenas rompe la superficie.\nSegundo apunte: entre los cedros altos, la neblina borra los contornos innecesarios y deja solo lo esencial del paisaje.',
          formatting: {...defaultFormatting, lineHeight: 1.9},
          savedAt: now,
          deviceName: 'Taller principal',
          note: 'Versión inicial sincronizada',
        },
      ],
    },
    {
      id: 'doc-archivo-nube',
      title: 'Archivo de invierno (solo en servidor)',
      content:
        'Este manuscrito extenso permanece archivado en el servidor remoto para ahorrar espacio local. Descárgalo para trabajar sin conexión cuando vayas a viajar.',
      folderId: 'folder-relatos',
      formatting: defaultFormatting,
      coverImageId: 'img-cover-tranvia',
      backgroundImageId: null,
      embeddedImages: [],
      downloadedOffline: false,
      cloudOnly: true,
      version: 1,
      baseVersion: 1,
      localUpdatedAt: now,
      serverUpdatedAt: now,
      lastEditedDevice: 'Archivo remoto',
      syncStatus: 'synced',
      history: [
        {
          version: 1,
          title: 'Archivo de invierno (solo en servidor)',
          content:
            'Este manuscrito extenso permanece archivado en el servidor remoto para ahorrar espacio local. Descárgalo para trabajar sin conexión cuando vayas a viajar.',
          formatting: defaultFormatting,
          savedAt: now,
          deviceName: 'Archivo remoto',
          note: 'Respaldo exclusivo en servidor',
        },
      ],
    },
  ];

  const envProvider = process.env.IMAGE_PROVIDER;
  const activeProviderId: ImageProviderInfo['id'] =
    envProvider === 'gemini-flash-image' || envProvider === 'compatible-http'
      ? envProvider
      : 'gemini-editorial-svg';

  return {
    account: {
      authorName: 'Clara Mendoza',
      email: 'taller@escritosia.app',
      planLabel: 'Edición Literaria 3.0',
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
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    return JSON.parse(raw) as ServerDatabase;
  } catch {
    const seed = createSeedDatabase();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function saveDb(db: ServerDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

export function getServerState() {
  const db = loadDb();
  return {
    account: db.account,
    documents: db.documents,
    folders: db.folders,
    images: db.images,
  };
}

export function getImageSettings() {
  const db = loadDb();
  const key = todayKey();
  return {
    activeProviderId: db.imageSettings.activeProviderId,
    dailyLimit: db.imageSettings.dailyLimit,
    maxAllowedDailyLimit: 50,
    usedToday: db.imageSettings.usageByDate[key] ?? 0,
  };
}

export function updateImageSettings(patch: {
  activeProviderId?: ImageProviderInfo['id'];
  dailyLimit?: number;
}) {
  const db = loadDb();
  if (patch.activeProviderId) {
    db.imageSettings.activeProviderId = patch.activeProviderId;
  }
  if (typeof patch.dailyLimit === 'number' && Number.isFinite(patch.dailyLimit)) {
    db.imageSettings.dailyLimit = Math.max(1, Math.min(50, Math.round(patch.dailyLimit)));
  }
  saveDb(db);
  return getImageSettings();
}

export function incrementImageUsage(cost: number): {usedToday: number; dailyLimit: number} {
  const db = loadDb();
  const key = todayKey();
  const current = db.imageSettings.usageByDate[key] ?? 0;
  db.imageSettings.usageByDate[key] = current + cost;
  saveDb(db);
  return {
    usedToday: db.imageSettings.usageByDate[key],
    dailyLimit: db.imageSettings.dailyLimit,
  };
}

export function applySyncPush(payload: SyncPushRequest): SyncPushResponse {
  const db = loadDb();
  const now = new Date().toISOString();
  const acceptedDocIds: string[] = [];
  const conflicts: SyncPushResponse['conflicts'] = [];
  const seenSet = new Set(db.processedMutationIds);

  // Folders upsert
  for (const item of payload.folders ?? []) {
    if (seenSet.has(item.mutationId)) continue;
    seenSet.add(item.mutationId);
    const existingIdx = db.folders.findIndex((f) => f.id === item.folder.id);
    if (existingIdx === -1) {
      db.folders.push({
        ...item.folder,
        version: 1,
        baseVersion: 1,
        syncStatus: 'synced',
        updatedAt: now,
      });
    } else {
      const current = db.folders[existingIdx];
      db.folders[existingIdx] = {
        ...item.folder,
        version: current.version + 1,
        baseVersion: current.version + 1,
        syncStatus: 'synced',
        updatedAt: now,
      };
    }
  }

  for (const folderId of payload.deletedFolderIds ?? []) {
    db.folders = db.folders.filter((f) => f.id !== folderId);
  }

  // Images upsert (deduplicated by ID)
  for (const item of payload.images ?? []) {
    if (seenSet.has(item.mutationId)) continue;
    seenSet.add(item.mutationId);
    const existingIdx = db.images.findIndex((img) => img.id === item.image.id);
    if (existingIdx === -1) {
      db.images.push({
        ...item.image,
        syncStatus: 'synced',
      });
    } else {
      db.images[existingIdx] = {
        ...item.image,
        syncStatus: 'synced',
      };
    }
  }

  for (const imageId of payload.deletedImageIds ?? []) {
    db.images = db.images.filter((img) => img.id !== imageId);
  }

  // Documents upsert with version conflict detection (23.3)
  for (const item of payload.documents ?? []) {
    const incoming = item.doc;
    if (seenSet.has(item.mutationId)) {
      acceptedDocIds.push(incoming.id);
      continue;
    }

    const existingIdx = db.documents.findIndex((d) => d.id === incoming.id);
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
      db.documents.unshift(savedDoc);
      acceptedDocIds.push(incoming.id);
    } else {
      const serverDoc = db.documents[existingIdx];
      // Conflict check: server has a newer version than client's baseVersion AND content/title differs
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
        db.documents[existingIdx] = {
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
    db.documents = db.documents.filter((d) => d.id !== docId);
  }

  db.account.lastSyncAt = now;
  db.processedMutationIds = Array.from(seenSet).slice(-500);
  saveDb(db);

  return {
    syncedAt: now,
    acceptedDocIds,
    conflicts,
    serverState: {
      account: db.account,
      documents: db.documents,
      folders: db.folders,
      images: db.images,
    },
  };
}

export function resolveDocumentConflict(params: {
  docId: string;
  resolution: 'keep-local' | 'keep-remote' | 'merge' | 'keep-both';
  mergedTitle?: string;
  mergedContent?: string;
  deviceName: string;
  localDoc: LiteraryDocument;
}) {
  const db = loadDb();
  const now = new Date().toISOString();
  const idx = db.documents.findIndex((d) => d.id === params.docId);
  if (idx === -1) {
    throw new Error('No se encontró el escrito en el servidor para resolver el conflicto.');
  }
  const serverDoc = db.documents[idx];

  if (params.resolution === 'keep-remote') {
    db.account.lastSyncAt = now;
    saveDb(db);
    return {serverState: getServerState()};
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
    db.documents.unshift(copyDoc);
    db.account.lastSyncAt = now;
    saveDb(db);
    return {serverState: getServerState()};
  }

  const nextVersion = serverDoc.version + 1;
  const finalTitle =
    params.resolution === 'merge' ? params.mergedTitle ?? params.localDoc.title : params.localDoc.title;
  const finalContent =
    params.resolution === 'merge'
      ? params.mergedContent ?? params.localDoc.content
      : params.localDoc.content;

  db.documents[idx] = {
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

  db.account.lastSyncAt = now;
  saveDb(db);
  return {serverState: getServerState()};
}

export function simulateRemoteDeviceEdit(docId: string, remoteDeviceName: string, appendedParagraph: string) {
  const db = loadDb();
  const idx = db.documents.findIndex((d) => d.id === docId);
  if (idx === -1) {
    throw new Error('Escrito no encontrado en el servidor.');
  }
  const now = new Date().toISOString();
  const doc = db.documents[idx];
  const nextVersion = doc.version + 1;
  const nextContent = `${doc.content.trim()}\n\n${appendedParagraph.trim()}`;

  db.documents[idx] = {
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
  db.account.lastSyncAt = now;
  saveDb(db);
  return db.documents[idx];
}
