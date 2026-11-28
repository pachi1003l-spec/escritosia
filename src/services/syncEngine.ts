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

export async function fetchInitialState(isEffectivelyOnline: boolean): Promise<{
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

  // If offline or local vault has pending mutations, prefer local vault first so zero local work is lost
  if (!isEffectivelyOnline) {
    return {
      account: localAccount ?? {
        authorName: 'Clara Mendoza',
        email: 'taller@escritosia.app',
        planLabel: 'Edición Literaria 3.0',
        lastSyncAt: null,
      },
      documents: localDocs,
      folders: localFolders,
      images: localImages,
      fromOfflineVault: true,
    };
  }

  try {
    const res = await fetch('/api/sync/state');
    if (!res.ok) throw new Error('Error de servidor');
    const server = (await res.json()) as {
      account: AccountProfile;
      documents: LiteraryDocument[];
      folders: Folder[];
      images: LibraryImage[];
    };

    // Preserve any local unsynced documents, offline flags, or conflicts
    if (queue.length > 0 || localDocs.some((d) => d.syncStatus !== 'synced')) {
      return {
        account: localAccount ?? server.account,
        documents: localDocs.length > 0 ? localDocs : server.documents,
        folders: localFolders.length > 0 ? localFolders : server.folders,
        images: localImages.length > 0 ? localImages : server.images,
        fromOfflineVault: false,
      };
    }

    // Merge local downloadedOffline preferences with server state
    const localOfflineMap = new Map(localDocs.map((d) => [d.id, d.downloadedOffline]));
    const mergedDocs = server.documents.map((doc) => {
      const localPin = localOfflineMap.get(doc.id);
      const downloadedOffline = localPin !== undefined ? localPin : doc.downloadedOffline;
      return {
        ...doc,
        downloadedOffline,
        cloudOnly: !downloadedOffline && doc.cloudOnly,
        syncStatus: 'synced' as const,
      };
    });

    const localImgOfflineMap = new Map(localImages.map((img) => [img.id, img.downloadedOffline]));
    const mergedImages = server.images.map((img) => ({
      ...img,
      downloadedOffline: localImgOfflineMap.get(img.id) ?? img.downloadedOffline,
      syncStatus: 'synced' as const,
    }));

    await localDb.setAccount(server.account);
    await localDb.replaceFolders(server.folders);
    await localDb.replaceImages(mergedImages);
    await localDb.replaceDocuments(mergedDocs);

    return {
      account: server.account,
      documents: mergedDocs,
      folders: server.folders,
      images: mergedImages,
      fromOfflineVault: false,
    };
  } catch {
    return {
      account: localAccount ?? {
        authorName: 'Clara Mendoza',
        email: 'taller@escritosia.app',
        planLabel: 'Edición Literaria 3.0',
        lastSyncAt: null,
      },
      documents: localDocs,
      folders: localFolders,
      images: localImages,
      fromOfflineVault: true,
    };
  }
}

export async function runSynchronization(params: {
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

  // Build deduplicated push payload from syncQueue + pending items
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
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(pushPayload),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as {error?: string};
      throw new Error(errJson.error ?? `Error HTTP ${res.status}`);
    }

    const result = (await res.json()) as SyncPushResponse;
    const conflictMap = new Map(result.conflicts.map((c) => [c.docId, c.remote]));
    const localOfflineMap = new Map(localDocs.map((d) => [d.id, d.downloadedOffline]));
    const localDocMap = new Map(localDocs.map((d) => [d.id, d]));

    // Preserve local versions for conflicted documents while attaching remote snapshot!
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

    // Clear only non-conflicting mutations from queue
    const clearIds: string[] = [];
    for (const m of queue) {
      if (m.entityType === 'document' && conflictMap.has(m.entityId)) {
        continue;
      }
      clearIds.push(m.mutationId);
    }
    await localDb.clearSyncQueueIds(clearIds);

    const localImgOfflineMap = new Map(localImages.map((img) => [img.id, img.downloadedOffline]));
    const mergedImages: LibraryImage[] = result.serverState.images.map((img) => ({
      ...img,
      downloadedOffline: localImgOfflineMap.get(img.id) ?? img.downloadedOffline,
      syncStatus: 'synced',
    }));

    await localDb.setAccount(result.serverState.account);
    await localDb.replaceFolders(result.serverState.folders);
    await localDb.replaceImages(mergedImages);
    await localDb.replaceDocuments(mergedDocs);

    return {
      ok: result.conflicts.length === 0,
      syncedAt: result.syncedAt,
      conflictCount: result.conflicts.length,
      documents: mergedDocs,
      folders: result.serverState.folders,
      images: mergedImages,
      account: result.serverState.account,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'No se pudo conectar con el servidor.';
    // Mark pending documents with sync-error while keeping local data intact
    const erroredDocs = localDocs.map((d) =>
      d.syncStatus === 'pending-sync' || d.syncStatus === 'syncing' || d.syncStatus === 'local-saved'
        ? {...d, syncStatus: 'sync-error' as const, syncError: message}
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
