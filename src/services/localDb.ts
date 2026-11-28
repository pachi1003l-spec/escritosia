import type {
  AccountProfile,
  Folder,
  LibraryImage,
  LiteraryDocument,
  SyncMutation,
} from '../types/escritosia';

const DB_VERSION = 1;
let currentScopeId = 'anonymous';

function getDbName(): string {
  return `escritosia_private_vault_${currentScopeId}`;
}

function getMediaCacheName(): string {
  return `escritosia-offline-media-${currentScopeId}`;
}

interface MetaRecord {
  key: string;
  value: unknown;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(getDbName(), DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains('folders')) {
        db.createObjectStore('folders', {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains('images')) {
        db.createObjectStore('images', {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains('syncQueue')) {
        db.createObjectStore('syncQueue', {keyPath: 'mutationId'});
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', {keyPath: 'key'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB.'));
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function putRecord<T>(storeName: string, record: T): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteRecord(storeName: string, id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function replaceAllInStore<T>(storeName: string, items: T[]): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function detectPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'Escritorio';
  const ua = navigator.userAgent.toLowerCase();
  if (/ipad/.test(ua) || (/macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return 'iPad · iPadOS';
  }
  if (/iphone|ipod/.test(ua)) return 'iPhone · iOS';
  if (/android/.test(ua)) return 'Móvil · Android';
  if (/macintosh|mac os x/.test(ua)) return 'Mac · macOS';
  if (/windows/.test(ua)) return 'PC · Windows';
  return 'Navegador Web';
}

export const localDb = {
  setActiveUserScope(userId: string) {
    currentScopeId = userId.replace(/[^a-zA-Z0-9_-]/g, '') || 'anonymous';
  },

  clearActiveUserScope() {
    currentScopeId = 'anonymous';
  },

  async getDocuments(): Promise<LiteraryDocument[]> {
    const docs = await getAllFromStore<LiteraryDocument>('documents');
    return docs.sort((a, b) => b.localUpdatedAt.localeCompare(a.localUpdatedAt));
  },

  async saveDocument(doc: LiteraryDocument): Promise<void> {
    await putRecord('documents', doc);
  },

  async deleteDocument(id: string): Promise<void> {
    await deleteRecord('documents', id);
  },

  async replaceDocuments(docs: LiteraryDocument[]): Promise<void> {
    await replaceAllInStore('documents', docs);
  },

  async getFolders(): Promise<Folder[]> {
    return getAllFromStore<Folder>('folders');
  },

  async saveFolder(folder: Folder): Promise<void> {
    await putRecord('folders', folder);
  },

  async deleteFolder(id: string): Promise<void> {
    await deleteRecord('folders', id);
  },

  async replaceFolders(folders: Folder[]): Promise<void> {
    await replaceAllInStore('folders', folders);
  },

  async getImages(): Promise<LibraryImage[]> {
    const imgs = await getAllFromStore<LibraryImage>('images');
    return imgs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveImage(image: LibraryImage): Promise<void> {
    await putRecord('images', image);
    if (image.downloadedOffline && image.url.startsWith('/')) {
      void this.cacheMediaUrl(image.url);
    }
  },

  async deleteImage(id: string): Promise<void> {
    await deleteRecord('images', id);
  },

  async replaceImages(images: LibraryImage[]): Promise<void> {
    await replaceAllInStore('images', images);
    for (const img of images) {
      if (img.downloadedOffline && img.url.startsWith('/')) {
        void this.cacheMediaUrl(img.url);
      }
    }
  },

  async getSyncQueue(): Promise<SyncMutation[]> {
    const q = await getAllFromStore<SyncMutation>('syncQueue');
    return q.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  },

  async enqueueMutation(mutation: SyncMutation): Promise<void> {
    await putRecord('syncQueue', mutation);
  },

  async clearSyncQueueIds(mutationIds: string[]): Promise<void> {
    for (const id of mutationIds) {
      await deleteRecord('syncQueue', id);
    }
  },

  async getMeta<T>(key: string): Promise<T | null> {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get(key);
      req.onsuccess = () => {
        const rec = req.result as MetaRecord | undefined;
        resolve(rec ? (rec.value as T) : null);
      };
      req.onerror = () => reject(req.error);
    });
  },

  async setMeta<T>(key: string, value: T): Promise<void> {
    await putRecord<MetaRecord>('meta', {key, value});
  },

  async getOrCreateDeviceIdentity(): Promise<{deviceId: string; deviceName: string}> {
    let deviceId = await this.getMeta<string>('deviceId');
    let deviceName = await this.getMeta<string>('deviceName');
    if (!deviceId) {
      deviceId = `dev-${crypto.randomUUID().slice(0, 8)}`;
      await this.setMeta('deviceId', deviceId);
    }
    if (!deviceName) {
      deviceName = detectPlatformLabel();
      await this.setMeta('deviceName', deviceName);
    }
    return {deviceId, deviceName};
  },

  async getAccount(): Promise<AccountProfile | null> {
    return this.getMeta<AccountProfile>('account');
  },

  async setAccount(account: AccountProfile): Promise<void> {
    await this.setMeta('account', account);
  },

  async cacheMediaUrl(url: string): Promise<void> {
    if (typeof caches === 'undefined' || !url.startsWith('/')) return;
    try {
      const cache = await caches.open(getMediaCacheName());
      const existing = await cache.match(url);
      if (!existing) {
        await cache.add(url);
      }
    } catch {
      // Ignore cache failure when offline
    }
  },

  async removeMediaUrlFromCache(url: string): Promise<void> {
    if (typeof caches === 'undefined' || !url.startsWith('/')) return;
    try {
      const cache = await caches.open(getMediaCacheName());
      await cache.delete(url);
    } catch {
      // Ignore
    }
  },

  async purgePrivateLocalVault(): Promise<void> {
    await replaceAllInStore('documents', []);
    await replaceAllInStore('folders', []);
    await replaceAllInStore('images', []);
    await replaceAllInStore('syncQueue', []);
    if (typeof caches !== 'undefined') {
      await caches.delete(getMediaCacheName());
    }
  },
};
