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

export type UserRole = 'user' | 'moderator' | 'admin';

export type AdminServerCodeStatus = 'activo' | 'usado' | 'revocado';

export interface AdminServerCodeRecord {
  id: string;
  label: string;
  codePreview: string;
  singleUse: boolean;
  expiresAt: string | null;
  expired: boolean;
  status: AdminServerCodeStatus;
  createdAt: string;
  createdByUserId: string;
  createdByName: string;
  usedCount: number;
  usedAt?: string | null;
  usedByEmail?: string | null;
  revokedAt?: string | null;
}

export type AgeBracket = 'adult' | 'teen-16-17' | 'minor-13-15' | 'under-13';

export type AccountStatus = 'active' | 'temporarily_suspended' | 'permanently_suspended';

export type AgeRating = 'ATP' | '13+' | '16+' | '18+';

export type ContentWarningTag =
  | 'Violencia'
  | 'Lenguaje explícito'
  | 'Contenido sexual adulto'
  | 'Abuso y maltrato'
  | 'Autolesiones'
  | 'Suicidio'
  | 'Drogas y alcohol'
  | 'Discriminación'
  | 'Muerte y duelo'
  | 'Terror y situaciones perturbadoras';

export type ContentCategory = 'permitido' | 'restringido' | 'prohibido';

export type DocumentVisibility = 'private' | 'collaborators' | 'followers' | 'public';

export type PublishDestination = 'none' | 'muro' | 'rincon';

export type LiteraryCategory =
  | 'Escrito'
  | 'Poema'
  | 'Reflexión'
  | 'Cuento'
  | 'Ensayo'
  | 'Novela'
  | 'Carta';

export type LiteraryReactionKind = 'inspirador' | 'conmovedor' | 'aplausos';

export type CommentPolicy = 'everyone' | 'followers' | 'none';

export interface CollaboratorEntry {
  userId: string;
  authorName: string;
  email: string;
  role: 'editor' | 'lector';
  addedAt: string;
}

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
  // Legal, privacy, collaboration & community fields (v3.1)
  ownerUserId?: string;
  ownerAuthorName?: string;
  visibility?: DocumentVisibility;
  publishDestination?: PublishDestination;
  literaryCategory?: LiteraryCategory;
  commentPolicy?: CommentPolicy;
  ageRating?: AgeRating;
  contentWarnings?: ContentWarningTag[];
  contentCategory?: ContentCategory;
  collaborators?: CollaboratorEntry[];
  archived?: boolean;
  publishedPostId?: string | null;
  moderationStatus?: 'ok' | 'temp_hidden' | 'removed';
  moderationNote?: string | null;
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
  visibility?: 'private' | 'public';
  ownerUserId?: string;
  ownerAuthorName?: string;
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
  visibility?: 'private' | 'public';
  ownerUserId?: string;
  ownerAuthorName?: string;
}

export type LegalDocumentId =
  | 'terms'
  | 'privacy'
  | 'coexistence'
  | 'content'
  | 'intellectual_property'
  | 'moderation';

export interface LegalDocumentRecord {
  id: LegalDocumentId;
  title: string;
  version: string;
  effectiveDate: string;
  requiresReacceptance: boolean;
  summary: string;
  sections: Array<{
    heading: string;
    body: string;
  }>;
  updatedBy?: string;
}

export interface PolicyConsentRecord {
  docId: LegalDocumentId;
  version: string;
  acceptedAt: string;
}

export interface PrivacySettings {
  profileVisibility: 'public' | 'community' | 'private';
  defaultPostVisibility: DocumentVisibility;
  allowCommentsFrom: CommentPolicy;
  allowCollaboratorInvites: boolean;
  showStatsPublicly: boolean;
}

export interface NotificationPreferences {
  likes: boolean;
  comments: boolean;
  newFollowers: boolean;
  collabInvites: boolean;
  workActivity: boolean;
  platformUpdates: boolean;
  channels: {
    inApp: boolean;
    email: boolean;
    push: boolean;
  };
}

export interface AuthUser {
  id: string;
  authorName: string;
  email: string;
  role: UserRole;
  ageBracket: AgeBracket;
  isMinor: boolean;
  accountStatus: AccountStatus;
  suspendedUntil?: string | null;
  suspensionReason?: string | null;
  bio?: string;
  privacySettings: PrivacySettings;
  notificationPreferences: NotificationPreferences;
  acceptedPolicies: PolicyConsentRecord[];
  pendingPolicyUpdates?: LegalDocumentId[];
  unreadNotificationsCount?: number;
  googleLinked?: boolean;
  googleEmail?: string | null;
  hasPassword?: boolean;
  isFounder?: boolean;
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

export interface CommunityComment {
  id: string;
  postId: string;
  authorUserId: string;
  authorName: string;
  content: string;
  createdAt: string;
  moderationStatus: 'ok' | 'temp_hidden' | 'removed';
}

export interface CommunityPost {
  id: string;
  docId: string;
  authorUserId: string;
  authorName: string;
  collaborators: Array<{userId: string; authorName: string; role: 'editor' | 'lector'}>;
  title: string;
  excerpt: string;
  content: string;
  coverImageUrl: string | null;
  destination: 'muro' | 'rincon';
  literaryCategory?: LiteraryCategory;
  visibility: 'public' | 'followers';
  commentPolicy: CommentPolicy;
  ageRating: AgeRating;
  contentWarnings: ContentWarningTag[];
  contentCategory: ContentCategory;
  likesCount: number;
  likedByMe: boolean;
  reactions?: Partial<Record<LiteraryReactionKind, number>>;
  myReactions?: LiteraryReactionKind[];
  savedByMe: boolean;
  savesCount: number;
  viewsCount: number;
  commentsCount: number;
  archived: boolean;
  moderationStatus: 'ok' | 'temp_hidden' | 'removed';
  moderationReason?: string | null;
  publishedAt: string;
  updatedAt: string;
  ageRestrictedForViewer?: boolean;
}

export interface PublicFolderCollection {
  id: string;
  ownerUserId: string;
  ownerAuthorName: string;
  name: string;
  description: string;
  coverImageUrl: string | null;
  publicDocsCount: number;
  publicPosts: CommunityPost[];
  updatedAt: string;
}

export interface PublicLibraryAsset {
  id: string;
  ownerUserId: string;
  ownerAuthorName: string;
  title: string;
  url: string;
  source: 'ai' | 'upload' | 'editorial';
  prompt?: string;
  aspectRatio: AspectRatio;
  aiGenerated: boolean;
  providerLabel: string;
  createdAt: string;
}

export interface PublicAuthorProfile {
  id: string;
  authorName: string;
  bio: string;
  isMinor: boolean;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  isBlocked: boolean;
  isMuted: boolean;
  profileVisibility: PrivacySettings['profileVisibility'];
  restrictedByPrivacy: boolean;
  posts: CommunityPost[];
  stats?: {
    totalViews: number;
    totalLikes: number;
    totalSaves: number;
    totalPosts: number;
  };
}

export type ReportTargetType = 'publication' | 'comment' | 'profile' | 'plagiarism';

export type ReportReason =
  | 'explotacion_infantil'
  | 'grooming'
  | 'amenazas_acoso'
  | 'privacidad_terceros'
  | 'suplantacion_fraude'
  | 'plagio'
  | 'malware_enlaces'
  | 'incitacion_violencia'
  | 'contenido_sensible_sin_advertencia'
  | 'normas_convivencia'
  | 'otro';

export type ReportStatus = 'pendiente' | 'en_revision' | 'resuelta' | 'desestimada';

export interface ModerationReport {
  id: string;
  reporterUserId: string;
  reporterName?: string; // Only visible to moderators/admins; never exposed to reported user
  targetType: ReportTargetType;
  targetId: string;
  targetUserId: string;
  targetUserName: string;
  targetSnippet: string;
  reason: ReportReason;
  description: string;
  plagiarismReferenceUrl?: string;
  priority: 'normal' | 'urgente';
  status: ReportStatus;
  resolutionNote?: string | null;
  resolvedByUserId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SanctionLevel = 1 | 2 | 3 | 4;

export interface ModerationSanction {
  id: string;
  targetUserId: string;
  targetUserName: string;
  level: SanctionLevel;
  levelLabel: string;
  ruleViolated: string;
  reason: string;
  correctionGuidance: string;
  involvedContentTitle: string;
  involvedContentId?: string | null;
  involvedContentType?: 'publication' | 'comment' | 'profile';
  durationHours?: number | null;
  expiresAt?: string | null;
  appealable: boolean;
  status: 'activa' | 'cumplida' | 'revocada';
  issuedByUserId: string;
  issuedByRole: UserRole;
  reportId?: string | null;
  createdAt: string;
}

export type AppealStatus = 'pendiente' | 'en_revision' | 'aceptada' | 'rechazada';

export interface ModerationAppeal {
  id: string;
  sanctionId: string;
  userId: string;
  userName: string;
  explanation: string;
  status: AppealStatus;
  resolutionNote?: string | null;
  reviewedByUserId?: string | null;
  reviewedByRole?: UserRole | null;
  createdAt: string;
  resolvedAt?: string | null;
}

export type DeliveryStatus =
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'not_configured'
  | 'not_subscribed'
  | 'skipped';

export interface UserNotification {
  id: string;
  userId: string;
  category: 'moderation' | 'legal' | 'security' | 'community';
  title: string;
  message: string;
  dedupeKey: string;
  read: boolean;
  createdAt: string;
  // Mandatory structured infraction details (Section 10)
  moderationDetails?: {
    sanctionId: string;
    involvedContent: string;
    ruleViolated: string;
    reason: string;
    measureTaken: string;
    decisionAt: string;
    durationText?: string | null;
    appealable: boolean;
  };
  channels: {
    inApp: {status: DeliveryStatus; at: string};
    email: {status: DeliveryStatus; detail: string; at: string; messageId?: string};
    push: {status: DeliveryStatus; detail: string; at: string};
  };
}

export interface PrivacyArCoRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  requestType: 'acceso' | 'rectificacion' | 'actualizacion' | 'eliminacion';
  details: string;
  status: 'pendiente' | 'en_revision' | 'completada' | 'rechazada';
  adminNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditEntry {
  id: string;
  actorUserId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}
