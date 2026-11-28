export type SyncStatus =
  | 'local-saved'
  | 'pending-sync'
  | 'syncing'
  | 'synced'
  | 'sync-error'
  | 'conflict';

export type ArtisticStyle =
  | 'libre'
  | 'realista'
  | 'ilustracion-digital'
  | 'acuarela'
  | 'anime'
  | 'fantasia'
  | 'minimalista'
  | 'vintage'
  | 'cinematografico'
  | 'surrealista'
  | 'arte-abstracto';

export type AspectRatio = '1:1' | '3:4' | '4:3' | '16:9' | '9:16';

export type ImageUsageTarget =
  | 'insert'
  | 'doc-cover'
  | 'folder-cover'
  | 'background'
  | 'quote-card'
  | 'library';

export interface DocumentFormatting {
  fontFamily: 'serif' | 'sans';
  fontSize: number;
  lineHeight: number;
  measure: 'narrow' | 'standard' | 'wide';
}

export interface EmbeddedImage {
  id: string;
  imageId: string;
  url: string;
  title: string;
  caption: string;
  size: 'small' | 'medium' | 'full';
  align: 'left' | 'center' | 'right';
  aiGenerated: boolean;
}

export interface DocumentVersion {
  version: number;
  title: string;
  content: string;
  formatting: DocumentFormatting;
  savedAt: string;
  deviceName: string;
  note: string;
}

export interface ConflictSnapshot {
  serverVersion: number;
  title: string;
  content: string;
  formatting: DocumentFormatting;
  updatedAt: string;
  deviceName: string;
}

export interface LiteraryDocument {
  id: string;
  title: string;
  content: string;
  folderId: string | null;
  formatting: DocumentFormatting;
  coverImageId: string | null;
  backgroundImageId: string | null;
  embeddedImages: EmbeddedImage[];
  downloadedOffline: boolean;
  cloudOnly?: boolean;
  version: number;
  baseVersion: number;
  localUpdatedAt: string;
  serverUpdatedAt: string | null;
  lastEditedDevice: string;
  syncStatus: SyncStatus;
  syncError?: string | null;
  history: DocumentVersion[];
  conflictRemote?: ConflictSnapshot | null;
}

export interface Folder {
  id: string;
  name: string;
  description: string;
  coverImageId: string | null;
  downloadedOffline: boolean;
  version: number;
  baseVersion: number;
  updatedAt: string;
  syncStatus: SyncStatus;
}

export interface LibraryImage {
  id: string;
  title: string;
  url: string;
  source: 'ai' | 'upload' | 'editorial';
  prompt?: string;
  style?: ArtisticStyle;
  aspectRatio: AspectRatio;
  aiGenerated: boolean;
  providerLabel: string;
  downloadedOffline: boolean;
  associatedDocIds: string[];
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface AuthUser {
  id: string;
  authorName: string;
  email: string;
}

export interface AccountProfile {
  authorName: string;
  email: string;
  planLabel: string;
  lastSyncAt: string | null;
}

export interface SyncMutation {
  mutationId: string;
  entityType: 'document' | 'folder' | 'image';
  action: 'upsert' | 'delete';
  entityId: string;
  payload: unknown;
  queuedAt: string;
}

export interface ImageProviderInfo {
  id: 'gemini-editorial-svg' | 'gemini-flash-image' | 'compatible-http';
  name: string;
  description: string;
  requiresPaidKey: boolean;
  creditCostPerImage: number;
  configured: boolean;
}

export interface ImageGenerationConfig {
  activeProviderId: 'gemini-editorial-svg' | 'gemini-flash-image' | 'compatible-http';
  dailyLimit: number;
  maxAllowedDailyLimit: number;
  usedToday: number;
  cooldownSeconds: number;
  providers: ImageProviderInfo[];
}

export interface SyncPushRequest {
  deviceId: string;
  deviceName: string;
  documents: Array<{
    mutationId: string;
    doc: LiteraryDocument;
  }>;
  folders: Array<{
    mutationId: string;
    folder: Folder;
  }>;
  images: Array<{
    mutationId: string;
    image: LibraryImage;
  }>;
  deletedDocIds: string[];
  deletedFolderIds: string[];
  deletedImageIds: string[];
}

export interface SyncPushResponse {
  syncedAt: string;
  acceptedDocIds: string[];
  conflicts: Array<{
    docId: string;
    remote: ConflictSnapshot;
  }>;
  serverState: {
    account: AccountProfile;
    documents: LiteraryDocument[];
    folders: Folder[];
    images: LibraryImage[];
  };
}
