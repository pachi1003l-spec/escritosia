import type {
  AccountProfile,
  Folder,
  LibraryImage,
  LiteraryDocument,
  SyncMutation,
  SyncPushRequest,
  SyncPushResponse,
} from '../types/escritosia';
import {localDb} from './localDb';

export async function fetchInitialState(params: {
  isEffectivelyOnline: boolean;
  token: string;
  fallbackAccount: AccountProfile;
}): Promise<{
  account: AccountProfile;
  documents: LiteraryDocument[];
  folders: Folder[];
  images: LibraryImage[];
  fromOfflineVault: boolean;
}> {
  const localDocs = await localDb.getDocuments();
  const localFolders = await localDb.getFolders();
  const localImages = await localDb.getImages();
  const localAccount = await localDb.getAccount();
  const queue = await localDb.getSyncQueue();

  if (!params.isEffectivelyOnline) {
    return {
      account: localAccount ?? params.fallbackAccount,
      documents: localDocs,
      folders: localFolders,
      images: localImages,
      fromOfflineVault: true,
    };
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch('/api/sync/state', {
        headers: {
          Authorization: `Bearer ${params.token}`,
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
    if (!res.ok) throw new Error('Error de servidor');
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('Respuesta no JSON del servidor');
    }
    const server = (await res.json()) as {
      account: AccountProfile;
      documents: LiteraryDocument[];
      folders: Folder[];
      images: LibraryImage[];
    };

    const pendingDocIds = new Set(
      queue.filter((m) => m.entityType === 'document').map((m) => m.entityId)
    );
    const localDocMap = new Map(localDocs.map((d) => [d.id, d]));
    const localOfflineMap = new Map(localDocs.map((d) => [d.id, d.downloadedOffline]));

    const mergedDocs: LiteraryDocument[] = server.documents.map((doc) => {
      const localVersion = localDocMap.get(doc.id);
      if (localVersion && (pendingDocIds.has(doc.id) || localVersion.syncStatus === 'conflict')) {
        return localVersion;
      }
      const localPin = localOfflineMap.get(doc.id);
      const downloadedOffline = localPin !== undefined ? localPin : doc.downloadedOffline;
      return {
        ...doc,
        downloadedOffline,
        cloudOnly: !downloadedOffline && doc.cloudOnly,
        syncStatus: 'synced' as const,
      };
    });

    // Preserve purely local unsynced new drafts that have not been pushed yet
    const serverDocIdSet = new Set(server.documents.map((d) => d.id));
    for (const localDoc of localDocs) {
      if (!serverDocIdSet.has(localDoc.id) && pendingDocIds.has(localDoc.id)) {
        mergedDocs.unshift(localDoc);
      }
    }

    const pendingFolderIds = new Set(
      queue.filter((m) => m.entityType === 'folder').map((m) => m.entityId)
    );
    const localFolderMap = new Map(localFolders.map((f) => [f.id, f]));
    const mergedFolders: Folder[] = server.folders.map((folder) => {
      const localFolder = localFolderMap.get(folder.id);
      if (localFolder && pendingFolderIds.has(folder.id)) return localFolder;
      return {...folder, syncStatus: 'synced' as const};
    });
    const serverFolderIdSet = new Set(server.folders.map((f) => f.id));
    for (const lf of localFolders) {
      if (!serverFolderIdSet.has(lf.id) && pendingFolderIds.has(lf.id)) {
        mergedFolders.push(lf);
      }
    }

    const pendingImageIds = new Set(
      queue.filter((m) => m.entityType === 'image').map((m) => m.entityId)
    );
    const localImgMap = new Map(localImages.map((img) => [img.id, img]));
    const localImgOfflineMap = new Map(localImages.map((img) => [img.id, img.downloadedOffline]));
    const mergedImages: LibraryImage[] = server.images.map((img) => {
      const localImg = localImgMap.get(img.id);
      if (localImg && pendingImageIds.has(img.id)) return localImg;
      return {
        ...img,
        downloadedOffline: localImgOfflineMap.get(img.id) ?? img.downloadedOffline,
        syncStatus: 'synced' as const,
      };
    });
    const serverImgIdSet = new Set(server.images.map((img) => img.id));
    for (const li of localImages) {
      if (!serverImgIdSet.has(li.id) && pendingImageIds.has(li.id)) {
        mergedImages.unshift(li);
      }
    }

    await localDb.setAccount(server.account);
    await localDb.replaceFolders(mergedFolders);
    await localDb.replaceImages(mergedImages);
    await localDb.replaceDocuments(mergedDocs);

    return {
      account: server.account,
      documents: mergedDocs,
      folders: mergedFolders,
      images: mergedImages,
      fromOfflineVault: false,
    };
  } catch {
    return {
      account: localAccount ?? params.fallbackAccount,
      documents: localDocs,
      folders: localFolders,
      images: localImages,
      fromOfflineVault: true,
    };
  }
}

export async function runSynchronization(params: {
  token: string;
  deviceId: string;
  deviceName: string;
}): Promise<{
  ok: boolean;
  syncedAt?: string;
  conflictCount: number;
  error?: string;
  documents: LiteraryDocument[];
  folders: Folder[];
  images: LibraryImage[];
  account: AccountProfile | null;
}> {
  const queue = await localDb.getSyncQueue();
  const localDocs = await localDb.getDocuments();
  const localFolders = await localDb.getFolders();
  const localImages = await localDb.getImages();

  const docUpserts: SyncPushRequest['documents'] = [];
  const folderUpserts: SyncPushRequest['folders'] = [];
  const imageUpserts: SyncPushRequest['images'] = [];
  const deletedDocIds: string[] = [];
  const deletedFolderIds: string[] = [];
  const deletedImageIds: string[] = [];

  const latestByEntity = new Map<string, SyncMutation>();
  for (const m of queue) {
    latestByEntity.set(`${m.entityType}:${m.entityId}`, m);
  }

  for (const m of latestByEntity.values()) {
    if (m.entityType === 'document') {
      if (m.action === 'delete') deletedDocIds.push(m.entityId);
      else {
        const doc = localDocs.find((d) => d.id === m.entityId);
        if (doc && !doc.cloudOnly) {
          docUpserts.push({mutationId: m.mutationId, doc});
        }
      }
    } else if (m.entityType === 'folder') {
      if (m.action === 'delete') deletedFolderIds.push(m.entityId);
      else {
        const folder = localFolders.find((f) => f.id === m.entityId);
        if (folder) folderUpserts.push({mutationId: m.mutationId, folder});
      }
    } else if (m.entityType === 'image') {
      if (m.action === 'delete') deletedImageIds.push(m.entityId);
      else {
        const image = localImages.find((img) => img.id === m.entityId);
        if (image) imageUpserts.push({mutationId: m.mutationId, image});
      }
    }
  }

  const pushPayload: SyncPushRequest = {
    deviceId: params.deviceId,
    deviceName: params.deviceName,
    documents: docUpserts,
    folders: folderUpserts,
    images: imageUpserts,
    deletedDocIds,
    deletedFolderIds,
    deletedImageIds,
  };

  try {
    const res = await fetch('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify(pushPayload),
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');

    // If static deployment (e.g. Vercel without Express backend) returns 404 or HTML fallback,
    // preserve 'synced' on items already persisted in external cloud DB and mark vault-only items as 'local-saved'.
    if (!isJson || res.status === 404) {
      const hasExternalCloud = Boolean(
        ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').trim() &&
          ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim()
      ) ||
        Boolean(
          ((import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? '').trim() &&
            ((import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? '').trim()
        );

      const savedLocalDocs = localDocs.map((d) => {
        if (
          hasExternalCloud &&
          !d.archived &&
          d.publishedPostId &&
          d.publishDestination &&
          d.publishDestination !== 'none' &&
          (d.visibility === 'public' || d.visibility === 'followers')
        ) {
          return {...d, syncStatus: 'synced' as const, syncError: null};
        }
        return d.syncStatus === 'pending-sync' || d.syncStatus === 'syncing'
          ? {...d, syncStatus: 'local-saved' as const, syncError: null}
          : d;
      });
      const savedLocalFolders = localFolders.map((f) => {
        if (hasExternalCloud && f.visibility === 'public') {
          return {...f, syncStatus: 'synced' as const};
        }
        return f.syncStatus === 'pending-sync' || f.syncStatus === 'syncing'
          ? {...f, syncStatus: 'local-saved' as const}
          : f;
      });
      const savedLocalImages = localImages.map((img) => {
        if (hasExternalCloud && img.visibility === 'public') {
          return {...img, syncStatus: 'synced' as const};
        }
        return img.syncStatus === 'pending-sync' || img.syncStatus === 'syncing'
          ? {...img, syncStatus: 'local-saved' as const}
          : img;
      });
      await localDb.replaceDocuments(savedLocalDocs);
      await localDb.replaceFolders(savedLocalFolders);
      await localDb.replaceImages(savedLocalImages);
      await localDb.clearSyncQueueIds(queue.map((m) => m.mutationId));
      const nowIso = new Date().toISOString();
      const currentAcc = await localDb.getAccount();
      const updatedAcc: AccountProfile = {
        authorName: currentAcc?.authorName ?? 'Autor Literario',
        email: currentAcc?.email ?? '',
        planLabel: currentAcc?.planLabel ?? 'Cuenta privada ESCRITOSIA',
        lastSyncAt: nowIso,
      };
      await localDb.setAccount(updatedAcc);
      return {
        ok: true,
        syncedAt: nowIso,
        conflictCount: 0,
        documents: savedLocalDocs,
        folders: savedLocalFolders,
        images: savedLocalImages,
        account: updatedAcc,
      };
    }

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as {error?: string};
      throw new Error(errJson.error ?? `Error HTTP ${res.status}`);
    }

    const result = (await res.json()) as SyncPushResponse;
    const conflictMap = new Map(result.conflicts.map((c) => [c.docId, c.remote]));
    const localOfflineMap = new Map(localDocs.map((d) => [d.id, d.downloadedOffline]));
    const localDocMap = new Map(localDocs.map((d) => [d.id, d]));

    const mergedDocs: LiteraryDocument[] = result.serverState.documents.map((serverDoc) => {
      const conflictRemote = conflictMap.get(serverDoc.id);
      if (conflictRemote) {
        const localVersion = localDocMap.get(serverDoc.id)!;
        return {
          ...localVersion,
          syncStatus: 'conflict',
          conflictRemote,
          syncError: `Conflicto detectado con edición de ${conflictRemote.deviceName}`,
        };
      }
      const downloadedOffline = localOfflineMap.get(serverDoc.id) ?? serverDoc.downloadedOffline;
      return {
        ...serverDoc,
        downloadedOffline,
        cloudOnly: !downloadedOffline && serverDoc.cloudOnly,
        syncStatus: 'synced',
        syncError: null,
        conflictRemote: null,
      };
    });

    const clearIds: string[] = [];
    for (const m of queue) {
      if (m.entityType === 'document' && conflictMap.has(m.entityId)) {
        continue;
      }
      clearIds.push(m.mutationId);
    }
    await localDb.clearSyncQueueIds(clearIds);

    const localFolderOfflineMap = new Map(localFolders.map((f) => [f.id, f.downloadedOffline]));
    const syncedFolders: Folder[] = result.serverState.folders.map((f) => ({
      ...f,
      downloadedOffline: localFolderOfflineMap.get(f.id) ?? f.downloadedOffline,
      syncStatus: 'synced',
    }));

    const localImgOfflineMap = new Map(localImages.map((img) => [img.id, img.downloadedOffline]));
    const mergedImages: LibraryImage[] = result.serverState.images.map((img) => ({
      ...img,
      downloadedOffline: localImgOfflineMap.get(img.id) ?? img.downloadedOffline,
      syncStatus: 'synced',
    }));

    await localDb.setAccount(result.serverState.account);
    await localDb.replaceFolders(syncedFolders);
    await localDb.replaceImages(mergedImages);
    await localDb.replaceDocuments(mergedDocs);

    return {
      ok: result.conflicts.length === 0,
      syncedAt: result.syncedAt,
      conflictCount: result.conflicts.length,
      documents: mergedDocs,
      folders: syncedFolders,
      images: mergedImages,
      account: result.serverState.account,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'No se pudo conectar con el servidor.';
    const erroredDocs = localDocs.map((d) =>
      d.syncStatus === 'pending-sync' || d.syncStatus === 'syncing' || d.syncStatus === 'local-saved'
        ? {...d, syncStatus: 'local-saved' as const, syncError: null}
        : d
    );
    await localDb.replaceDocuments(erroredDocs);
    return {
      ok: false,
      conflictCount: 0,
      error: message,
      documents: erroredDocs,
      folders: localFolders,
      images: localImages,
      account: await localDb.getAccount(),
    };
  }
}
