import crypto from 'crypto';
import type {
  AdminAuditEntry,
  AdminServerCodeRecord,
  AdminServerCodeStatus,
  AgeRating,
  AppealStatus,
  CommentPolicy,
  CommunityComment,
  CommunityPost,
  ContentWarningTag,
  DocumentVisibility,
  LegalDocumentId,
  LegalDocumentRecord,
  LiteraryCategory,
  LiteraryDocument,
  ModerationAppeal,
  ModerationReport,
  ModerationSanction,
  NotificationPreferences,
  PrivacyArCoRequest,
  PrivacySettings,
  PublicAuthorProfile,
  PublicFolderCollection,
  PublicLibraryAsset,
  ReportReason,
  ReportStatus,
  ReportTargetType,
  SanctionLevel,
  UserNotification,
  UserRole,
} from '../src/types/escritosia.ts';
import {verifyPassword} from './auth.ts';
import {checkContentSafety} from './legalDefaults.ts';
import {
  buildModerationEmailText,
  dispatchRealEmail,
  dispatchRealWebPush,
  makeNotificationId,
  type StoredPushSubscription,
} from './notifications.ts';
import {
  isFounderUser,
  loadDb,
  normalizeUserRecord,
  requireUserWorkspace,
  saveDb,
  toPublicAuthUser,
  type ServerDatabase,
  type StoredAdminServerCode,
  type StoredCommunityPost,
  type StoredUser,
} from './syncStore.ts';

function appendAudit(
  db: ServerDatabase,
  actor: StoredUser,
  action: string,
  targetType: string,
  targetId: string,
  details: string
): void {
  const entry: AdminAuditEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 10)}`,
    actorUserId: actor.id,
    actorName: actor.authorName,
    actorRole: actor.role,
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  db.auditLogs = db.auditLogs.slice(0, 500);
}

function getEffectiveUser(db: ServerDatabase, userId: string): StoredUser {
  const idx = db.users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    throw new Error('Cuenta no encontrada o eliminada.');
  }
  const normalized = normalizeUserRecord(db.users[idx]);
  db.users[idx] = normalized;
  return normalized;
}

export function assertAccountCanMutate(userId: string): StoredUser {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  if (user.accountStatus === 'permanently_suspended') {
    throw new Error(
      'Tu cuenta se encuentra suspendida de forma definitiva. Puedes consultar el detalle y estado en tu Centro de notificaciones y seguridad.'
    );
  }
  if (user.accountStatus === 'temporarily_suspended') {
    const untilText = user.suspendedUntil
      ? ` hasta el ${new Date(user.suspendedUntil).toLocaleString('es-AR')}`
      : '';
    throw new Error(
      `Tu cuenta tiene una suspensión temporal activa${untilText}. Puedes revisar tus notificaciones o presentar una apelación.`
    );
  }
  return user;
}

function isBlockedBetween(a: StoredUser, b: StoredUser): boolean {
  return a.blockedUserIds.includes(b.id) || b.blockedUserIds.includes(a.id);
}

function viewerCanSeeAgeRating(viewer: StoredUser, rating: AgeRating): boolean {
  if (viewer.ageBracket === 'adult') return true;
  if (viewer.ageBracket === 'teen-16-17') return rating !== '18+';
  if (viewer.ageBracket === 'minor-13-15') return rating === 'ATP' || rating === '13+';
  return rating === 'ATP';
}

function formatPostForViewer(
  db: ServerDatabase,
  post: StoredCommunityPost,
  viewer: StoredUser
): CommunityPost {
  const restricted = !viewerCanSeeAgeRating(viewer, post.ageRating);
  const commentsCount = db.comments.filter(
    (c) => c.postId === post.id && c.moderationStatus === 'ok'
  ).length;
  return {
    id: post.id,
    docId: post.docId,
    authorUserId: post.authorUserId,
    authorName: post.authorName,
    collaborators: post.collaborators,
    title: post.title,
    excerpt: restricted
      ? 'Obra restringida por clasificación de edad según la configuración protectora de tu cuenta.'
      : post.excerpt,
    content: restricted ? '' : post.content,
    coverImageUrl: post.coverImageUrl,
    destination: post.destination,
    literaryCategory: post.literaryCategory ?? 'Escrito',
    visibility: post.visibility,
    commentPolicy: post.commentPolicy,
    ageRating: post.ageRating,
    contentWarnings: post.contentWarnings,
    contentCategory: post.contentCategory,
    likesCount: post.likedByUserIds.length,
    likedByMe: post.likedByUserIds.includes(viewer.id),
    savedByMe: viewer.savedPostIds.includes(post.id),
    savesCount: post.savedByUserIds.length,
    viewsCount: post.viewedByKeys.length,
    commentsCount,
    archived: post.archived,
    moderationStatus: post.moderationStatus,
    moderationReason: post.moderationReason ?? null,
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    ageRestrictedForViewer: restricted,
  };
}

// ---------- Notification Dispatcher (Internal + Real SMTP + Real Push) ----------

export async function dispatchNotificationToUser(params: {
  db: ServerDatabase;
  targetUser: StoredUser;
  category: UserNotification['category'];
  title: string;
  message: string;
  dedupeKey: string;
  moderationDetails?: UserNotification['moderationDetails'];
  mandatory?: boolean;
}): Promise<UserNotification> {
  const {db, targetUser, category, title, message, dedupeKey, moderationDetails, mandatory} = params;

  const existing = db.notifications.find(
    (n) => n.userId === targetUser.id && n.dedupeKey === dedupeKey
  );
  if (existing) return existing;

  const now = new Date().toISOString();
  const prefs = targetUser.notificationPreferences;
  const allowEmail = mandatory || prefs.channels.email;
  const allowPush = mandatory || prefs.channels.push;

  const notif: UserNotification = {
    id: makeNotificationId(),
    userId: targetUser.id,
    category,
    title,
    message,
    dedupeKey,
    read: false,
    createdAt: now,
    moderationDetails,
    channels: {
      inApp: {status: 'delivered', at: now},
      email: {
        status: allowEmail ? 'not_configured' : 'skipped',
        detail: allowEmail ? 'Pendiente de envío' : 'Desactivado por preferencias del usuario',
        at: now,
      },
      push: {
        status: allowPush ? 'not_subscribed' : 'skipped',
        detail: allowPush ? 'Pendiente de envío' : 'Desactivado por preferencias del usuario',
        at: now,
      },
    },
  };

  if (allowEmail) {
    const emailRes = await dispatchRealEmail({
      toEmail: targetUser.email,
      subject: title,
      textBody: buildModerationEmailText(notif),
    });
    notif.channels.email = {
      status: emailRes.status,
      detail: emailRes.detail,
      at: new Date().toISOString(),
      messageId: emailRes.messageId,
    };
  }

  if (allowPush) {
    const pushRes = await dispatchRealWebPush({
      subscriptions: targetUser.pushSubscriptions,
      category,
    });
    if (pushRes.expiredEndpoints.length > 0) {
      targetUser.pushSubscriptions = targetUser.pushSubscriptions.filter(
        (s) => !pushRes.expiredEndpoints.includes(s.endpoint)
      );
    }
    notif.channels.push = {
      status: pushRes.status,
      detail: pushRes.detail,
      at: new Date().toISOString(),
    };
  }

  db.notifications.unshift(notif);
  db.notifications = db.notifications.slice(0, 1000);
  return notif;
}

// ---------- Legal Documents & Consent ----------

export function listLegalDocuments(): LegalDocumentRecord[] {
  const db = loadDb();
  return db.legalDocuments;
}

export function acceptPoliciesForUser(userId: string, docIds: LegalDocumentId[]) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const now = new Date().toISOString();

  for (const docId of docIds) {
    const doc = db.legalDocuments.find((d) => d.id === docId);
    if (!doc) continue;
    const idx = user.acceptedPolicies.findIndex((p) => p.docId === docId);
    const rec = {docId, version: doc.version, acceptedAt: now};
    if (idx === -1) user.acceptedPolicies.push(rec);
    else user.acceptedPolicies[idx] = rec;
  }

  saveDb(db);
  return toPublicAuthUser(db, user);
}

export async function updateLegalDocumentByAdmin(params: {
  adminUserId: string;
  docId: LegalDocumentId;
  version: string;
  summary: string;
  sections: Array<{heading: string; body: string}>;
  requiresReacceptance: boolean;
}) {
  const db = loadDb();
  const admin = getEffectiveUser(db, params.adminUserId);
  if (admin.role !== 'admin') {
    throw new Error('Solo un Administrador puede modificar los documentos legales.');
  }
  const idx = db.legalDocuments.findIndex((d) => d.id === params.docId);
  if (idx === -1) {
    throw new Error('Documento legal no encontrado.');
  }

  const now = new Date().toISOString();
  db.legalDocuments[idx] = {
    ...db.legalDocuments[idx],
    version: params.version.trim(),
    effectiveDate: now.slice(0, 10),
    summary: params.summary.trim(),
    sections: params.sections,
    requiresReacceptance: params.requiresReacceptance,
    updatedBy: admin.authorName,
  };

  appendAudit(
    db,
    admin,
    'actualizar_documento_legal',
    'legal_document',
    params.docId,
    `Versión ${params.version.trim()} (reaceptación obligatoria: ${params.requiresReacceptance ? 'sí' : 'no'})`
  );

  // Notify users about important policy changes
  if (params.requiresReacceptance) {
    for (const u of db.users) {
      await dispatchNotificationToUser({
        db,
        targetUser: u,
        category: 'legal',
        title: `ESCRITOSIA – Actualización de ${db.legalDocuments[idx].title}`,
        message: `Se publicó la versión ${params.version.trim()} de «${db.legalDocuments[idx].title}» (vigente desde ${now.slice(0, 10)}). Revisa los cambios y confirma tu aceptación en el Centro legal y de seguridad.`,
        dedupeKey: `legal:${params.docId}:${params.version.trim()}:${u.id}`,
        mandatory: true,
      });
    }
  }

  saveDb(db);
  return db.legalDocuments[idx];
}

// ---------- Privacy, Account Control, Block/Mute & ARCO ----------

export function updatePrivacyAndBio(
  userId: string,
  patch: {bio?: string; privacySettings?: Partial<PrivacySettings>}
) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);

  if (typeof patch.bio === 'string') {
    const safety = checkContentSafety(patch.bio);
    if (!safety.ok) throw new Error(safety.reason);
    user.bio = patch.bio.trim().slice(0, 320);
  }
  if (patch.privacySettings) {
    const next: PrivacySettings = {
      ...user.privacySettings,
      ...patch.privacySettings,
    };
    // Enforce minor protection safeguard even if client attempts loosening
    if (user.isMinor) {
      if (next.profileVisibility === 'public') next.profileVisibility = 'community';
      if (next.defaultPostVisibility === 'public') next.defaultPostVisibility = 'followers';
      if (next.allowCommentsFrom === 'everyone') next.allowCommentsFrom = 'followers';
    }
    user.privacySettings = next;
  }

  saveDb(db);
  return toPublicAuthUser(db, user);
}

export function updateNotificationPreferencesForUser(
  userId: string,
  prefs: Partial<NotificationPreferences>
) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  user.notificationPreferences = {
    ...user.notificationPreferences,
    ...prefs,
    channels: {
      ...user.notificationPreferences.channels,
      ...(prefs.channels ?? {}),
    },
  };
  saveDb(db);
  return toPublicAuthUser(db, user);
}

export function toggleBlockUser(userId: string, targetUserId: string, block: boolean) {
  if (userId === targetUserId) throw new Error('No puedes bloquearte a ti mismo.');
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  getEffectiveUser(db, targetUserId);

  if (block) {
    if (!user.blockedUserIds.includes(targetUserId)) {
      user.blockedUserIds.push(targetUserId);
    }
    user.followingUserIds = user.followingUserIds.filter((id) => id !== targetUserId);
  } else {
    user.blockedUserIds = user.blockedUserIds.filter((id) => id !== targetUserId);
  }
  saveDb(db);
  return getBlockedAndMutedList(userId);
}

export function toggleMuteUser(userId: string, targetUserId: string, mute: boolean) {
  if (userId === targetUserId) throw new Error('No puedes silenciarte a ti mismo.');
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  getEffectiveUser(db, targetUserId);

  if (mute) {
    if (!user.mutedUserIds.includes(targetUserId)) {
      user.mutedUserIds.push(targetUserId);
    }
  } else {
    user.mutedUserIds = user.mutedUserIds.filter((id) => id !== targetUserId);
  }
  saveDb(db);
  return getBlockedAndMutedList(userId);
}

export function getBlockedAndMutedList(userId: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  return {
    blocked: user.blockedUserIds
      .map((id) => db.users.find((u) => u.id === id))
      .filter((u): u is StoredUser => Boolean(u))
      .map((u) => ({id: u.id, authorName: u.authorName})),
    muted: user.mutedUserIds
      .map((id) => db.users.find((u) => u.id === id))
      .filter((u): u is StoredUser => Boolean(u))
      .map((u) => ({id: u.id, authorName: u.authorName})),
  };
}

export function exportUserPersonalData(userId: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const ws = requireUserWorkspace(db, userId);
  return {
    exportedAt: new Date().toISOString(),
    legalBasis: 'Ley 25.326 — Derecho de acceso a datos personales',
    user: toPublicAuthUser(db, user),
    workspace: {
      documents: ws.documents,
      folders: ws.folders,
      imagesCount: ws.images.length,
    },
    publications: db.publications.filter((p) => p.authorUserId === userId),
    comments: db.comments.filter((c) => c.authorUserId === userId),
    notifications: db.notifications.filter((n) => n.userId === userId),
    sanctions: db.sanctions.filter((s) => s.targetUserId === userId),
    appeals: db.appeals.filter((a) => a.userId === userId),
    privacyRequests: db.privacyRequests.filter((r) => r.userId === userId),
  };
}

export function createPrivacyArCoRequest(params: {
  userId: string;
  requestType: PrivacyArCoRequest['requestType'];
  details: string;
}) {
  const db = loadDb();
  const user = getEffectiveUser(db, params.userId);
  const now = new Date().toISOString();
  const reqItem: PrivacyArCoRequest = {
    id: `arco-${crypto.randomUUID().slice(0, 10)}`,
    userId: user.id,
    userName: user.authorName,
    userEmail: user.email,
    requestType: params.requestType,
    details: params.details.trim(),
    status: 'pendiente',
    adminNote: null,
    createdAt: now,
    updatedAt: now,
  };
  db.privacyRequests.unshift(reqItem);
  saveDb(db);
  return reqItem;
}

export function getUserPrivacyRequests(userId: string): PrivacyArCoRequest[] {
  const db = loadDb();
  return db.privacyRequests.filter((r) => r.userId === userId);
}

export function deleteUserAccount(userId: string, currentPassword: string): void {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  if (!verifyPassword(currentPassword, user.passwordHash)) {
    throw new Error('La contraseña actual no es correcta.');
  }

  // Delete personal workspace, publications, comments, push subscriptions, and user record
  delete db.workspaces[userId];
  db.publications = db.publications.filter((p) => p.authorUserId !== userId);
  db.comments = db.comments.filter((c) => c.authorUserId !== userId);
  db.notifications = db.notifications.filter((n) => n.userId !== userId);
  for (const other of db.users) {
    other.blockedUserIds = other.blockedUserIds.filter((id) => id !== userId);
    other.mutedUserIds = other.mutedUserIds.filter((id) => id !== userId);
    other.followingUserIds = other.followingUserIds.filter((id) => id !== userId);
  }
  db.users = db.users.filter((u) => u.id !== userId);
  saveDb(db);
}

// ---------- Collaborators & Shared Documents ----------

export function manageDocumentCollaborator(params: {
  ownerUserId: string;
  docId: string;
  targetEmail: string;
  role: 'editor' | 'lector';
  action: 'add' | 'remove';
}) {
  assertAccountCanMutate(params.ownerUserId);
  const db = loadDb();
  const owner = getEffectiveUser(db, params.ownerUserId);
  const ws = requireUserWorkspace(db, params.ownerUserId);
  const docIdx = ws.documents.findIndex((d) => d.id === params.docId);
  if (docIdx === -1) {
    throw new Error('No se encontró el escrito en tu taller.');
  }

  const normalizedEmail = params.targetEmail.trim().toLowerCase();
  const targetUser = db.users.find((u) => u.email === normalizedEmail);
  if (!targetUser) {
    throw new Error('No existe ninguna cuenta registrada con ese correo.');
  }
  if (targetUser.id === owner.id) {
    throw new Error('Eres el autor principal de esta obra.');
  }
  if (isBlockedBetween(owner, targetUser)) {
    throw new Error('No es posible colaborar porque existe un bloqueo entre ambas cuentas.');
  }
  if (params.action === 'add' && !targetUser.privacySettings.allowCollaboratorInvites) {
    throw new Error('Este usuario tiene deshabilitadas las invitaciones colaborativas en su privacidad.');
  }

  const doc = ws.documents[docIdx];
  const existing = doc.collaborators ?? [];

  if (params.action === 'remove') {
    doc.collaborators = existing.filter((c) => c.userId !== targetUser.id);
  } else {
    const idx = existing.findIndex((c) => c.userId === targetUser.id);
    const entry = {
      userId: targetUser.id,
      authorName: targetUser.authorName,
      email: targetUser.email,
      role: params.role,
      addedAt: new Date().toISOString(),
    };
    if (idx === -1) doc.collaborators = [...existing, entry];
    else {
      const next = [...existing];
      next[idx] = entry;
      doc.collaborators = next;
    }
    if (doc.visibility === 'private' || !doc.visibility) {
      doc.visibility = 'collaborators';
    }
  }

  if (doc.publishedPostId) {
    const post = db.publications.find((p) => p.id === doc.publishedPostId);
    if (post) {
      post.collaborators = (doc.collaborators ?? []).map((c) => ({
        userId: c.userId,
        authorName: c.authorName,
        role: c.role,
      }));
    }
  }

  ws.documents[docIdx] = doc;
  saveDb(db);
  return doc;
}

export function getCollaborativeDocsForUser(userId: string): LiteraryDocument[] {
  const db = loadDb();
  const viewer = getEffectiveUser(db, userId);
  const shared: LiteraryDocument[] = [];

  for (const ownerId of Object.keys(db.workspaces)) {
    if (ownerId === userId) continue;
    const owner = db.users.find((u) => u.id === ownerId);
    if (!owner || isBlockedBetween(viewer, owner)) continue;
    const ws = db.workspaces[ownerId];
    for (const doc of ws.documents) {
      if ((doc.collaborators ?? []).some((c) => c.userId === userId)) {
        shared.push({
          ...doc,
          ownerUserId: owner.id,
          ownerAuthorName: owner.authorName,
        });
      }
    }
  }
  return shared;
}

export function updateCollaborativeDoc(params: {
  actorUserId: string;
  ownerUserId: string;
  docId: string;
  title: string;
  content: string;
}) {
  assertAccountCanMutate(params.actorUserId);
  const db = loadDb();
  const actor = getEffectiveUser(db, params.actorUserId);
  const owner = getEffectiveUser(db, params.ownerUserId);
  if (isBlockedBetween(actor, owner)) {
    throw new Error('Acceso denegado por configuración de bloqueo.');
  }

  const ws = requireUserWorkspace(db, params.ownerUserId);
  const idx = ws.documents.findIndex((d) => d.id === params.docId);
  if (idx === -1) throw new Error('Escrito colaborativo no encontrado.');

  const doc = ws.documents[idx];
  const collab = (doc.collaborators ?? []).find((c) => c.userId === actor.id);
  if (!collab || collab.role !== 'editor') {
    throw new Error('Solo cuentas con permiso de editor pueden modificar este manuscrito colaborativo.');
  }

  const safety = checkContentSafety(`${params.title}\n${params.content}`);
  if (!safety.ok) throw new Error(safety.reason);

  const now = new Date().toISOString();
  const nextVersion = doc.version + 1;
  ws.documents[idx] = {
    ...doc,
    title: params.title,
    content: params.content,
    version: nextVersion,
    baseVersion: nextVersion,
    localUpdatedAt: now,
    serverUpdatedAt: now,
    lastEditedDevice: `Colaboración (${actor.authorName})`,
    history: [
      ...doc.history.slice(-14),
      {
        version: nextVersion,
        title: params.title,
        content: params.content,
        formatting: doc.formatting,
        savedAt: now,
        deviceName: actor.authorName,
        note: `Edición colaborativa de ${actor.authorName}`,
      },
    ],
  };

  if (doc.publishedPostId) {
    const post = db.publications.find((p) => p.id === doc.publishedPostId);
    if (post && post.moderationStatus === 'ok') {
      post.title = params.title || 'Sin título';
      post.content = params.content;
      post.excerpt = params.content.slice(0, 260);
      post.updatedAt = now;
    }
  }

  saveDb(db);
  return ws.documents[idx];
}

// ---------- Community: Muro, Rincón, Guardados, Perfiles, Comentarios, Stats ----------

export function publishDocumentToCommunity(params: {
  userId: string;
  docId: string;
  destination: 'muro' | 'rincon' | 'none';
  literaryCategory?: LiteraryCategory;
  visibility: DocumentVisibility;
  commentPolicy: CommentPolicy;
  ageRating: AgeRating;
  contentWarnings: ContentWarningTag[];
  archived?: boolean;
}) {
  const user = assertAccountCanMutate(params.userId);
  const db = loadDb();
  const ws = requireUserWorkspace(db, params.userId);
  const docIdx = ws.documents.findIndex((d) => d.id === params.docId);
  if (docIdx === -1) {
    throw new Error('No se encontró el escrito en tu taller.');
  }

  const doc = ws.documents[docIdx];
  if (doc.moderationStatus === 'removed') {
    throw new Error('Esta obra fue retirada por moderación. Consulta o apela la decisión desde tu Centro de notificaciones.');
  }

  // Minor safeguard: accounts under 18 cannot publish 18+ or public uncontrolled content if under 13
  let effectiveVisibility = params.visibility;
  let effectiveDestination = params.destination;
  if (user.isMinor) {
    if (params.ageRating === '18+') {
      throw new Error('Las cuentas declaradas como menores de edad no pueden publicar contenido clasificado como 18+.');
    }
    if (user.ageBracket === 'under-13' && effectiveVisibility === 'public') {
      effectiveVisibility = 'followers';
    }
  }

  const safety = checkContentSafety(`${doc.title}\n${doc.content}`);
  if (!safety.ok) {
    throw new Error(safety.reason);
  }

  const now = new Date().toISOString();
  const hasSensitiveWarnings = params.contentWarnings.length > 0 || params.ageRating === '16+' || params.ageRating === '18+';
  const contentCategory = hasSensitiveWarnings ? 'restringido' : 'permitido';

  if (
    effectiveDestination === 'none' ||
    effectiveVisibility === 'private' ||
    effectiveVisibility === 'collaborators'
  ) {
    // Unpublish from community while preserving private draft & collaborators
    if (doc.publishedPostId) {
      db.publications = db.publications.filter((p) => p.id !== doc.publishedPostId);
    }
    ws.documents[docIdx] = {
      ...doc,
      visibility: effectiveVisibility,
      publishDestination: 'none',
      commentPolicy: params.commentPolicy,
      ageRating: params.ageRating,
      contentWarnings: params.contentWarnings,
      contentCategory,
      archived: Boolean(params.archived),
      publishedPostId: null,
    };
    saveDb(db);
    return {document: ws.documents[docIdx], post: null};
  }

  const cover = doc.coverImageId ? ws.images.find((i) => i.id === doc.coverImageId) : null;
  const postVisibility: 'public' | 'followers' =
    effectiveVisibility === 'followers' ? 'followers' : 'public';

  const existingPostIdx = doc.publishedPostId
    ? db.publications.findIndex((p) => p.id === doc.publishedPostId)
    : -1;

  const literaryCategory: LiteraryCategory = params.literaryCategory ?? doc.literaryCategory ?? 'Escrito';

  if (existingPostIdx === -1) {
    const newPostId = `post-${crypto.randomUUID().slice(0, 10)}`;
    const newPost: StoredCommunityPost = {
      id: newPostId,
      docId: doc.id,
      authorUserId: user.id,
      authorName: user.authorName,
      collaborators: (doc.collaborators ?? []).map((c) => ({
        userId: c.userId,
        authorName: c.authorName,
        role: c.role,
      })),
      title: doc.title || 'Sin título',
      excerpt: doc.content.trim().slice(0, 280),
      content: doc.content,
      coverImageUrl: cover?.url ?? null,
      destination: effectiveDestination,
      literaryCategory,
      visibility: postVisibility,
      commentPolicy: params.commentPolicy,
      ageRating: params.ageRating,
      contentWarnings: params.contentWarnings,
      contentCategory,
      likedByUserIds: [],
      savedByUserIds: [],
      viewedByKeys: [],
      viewsCount: 0,
      archived: Boolean(params.archived),
      moderationStatus: doc.moderationStatus ?? 'ok',
      moderationReason: doc.moderationNote ?? null,
      publishedAt: now,
      updatedAt: now,
    };
    db.publications.unshift(newPost);
    ws.documents[docIdx] = {
      ...doc,
      ownerUserId: user.id,
      ownerAuthorName: user.authorName,
      visibility: effectiveVisibility,
      publishDestination: effectiveDestination,
      literaryCategory,
      commentPolicy: params.commentPolicy,
      ageRating: params.ageRating,
      contentWarnings: params.contentWarnings,
      contentCategory,
      archived: Boolean(params.archived),
      publishedPostId: newPostId,
    };
    saveDb(db);
    return {
      document: ws.documents[docIdx],
      post: formatPostForViewer(db, newPost, user),
    };
  } else {
    const current = db.publications[existingPostIdx];
    const updatedPost: StoredCommunityPost = {
      ...current,
      authorName: user.authorName,
      collaborators: (doc.collaborators ?? []).map((c) => ({
        userId: c.userId,
        authorName: c.authorName,
        role: c.role,
      })),
      title: doc.title || 'Sin título',
      excerpt: doc.content.trim().slice(0, 280),
      content: doc.content,
      coverImageUrl: cover?.url ?? null,
      destination: effectiveDestination,
      literaryCategory,
      visibility: postVisibility,
      commentPolicy: params.commentPolicy,
      ageRating: params.ageRating,
      contentWarnings: params.contentWarnings,
      contentCategory,
      archived: Boolean(params.archived),
      updatedAt: now,
    };
    db.publications[existingPostIdx] = updatedPost;
    ws.documents[docIdx] = {
      ...doc,
      visibility: effectiveVisibility,
      publishDestination: effectiveDestination,
      literaryCategory,
      commentPolicy: params.commentPolicy,
      ageRating: params.ageRating,
      contentWarnings: params.contentWarnings,
      contentCategory,
      archived: Boolean(params.archived),
    };
    saveDb(db);
    return {
      document: ws.documents[docIdx],
      post: formatPostForViewer(db, updatedPost, user),
    };
  }
}

export function getCommunityFeed(params: {
  viewerUserId: string;
  section?: 'all' | 'muro' | 'rincon' | 'saved' | 'following';
  query?: string;
}): CommunityPost[] {
  const db = loadDb();
  const viewer = getEffectiveUser(db, params.viewerUserId);
  const q = (params.query ?? '').trim().toLowerCase();

  return db.publications
    .filter((post) => {
      if (post.archived) return false;
      if (post.moderationStatus !== 'ok') return false;

      const author = db.users.find((u) => u.id === post.authorUserId);
      if (!author || author.accountStatus === 'permanently_suspended') return false;
      if (isBlockedBetween(viewer, author)) return false;
      if (viewer.mutedUserIds.includes(author.id)) return false;

      if (post.visibility === 'followers' && post.authorUserId !== viewer.id) {
        if (!viewer.followingUserIds.includes(post.authorUserId)) return false;
      }

      if (params.section === 'muro' && post.destination !== 'muro') return false;
      if (params.section === 'rincon' && post.destination !== 'rincon') return false;
      if (params.section === 'saved' && !viewer.savedPostIds.includes(post.id)) return false;
      if (
        params.section === 'following' &&
        post.authorUserId !== viewer.id &&
        !viewer.followingUserIds.includes(post.authorUserId)
      ) {
        return false;
      }

      if (q) {
        const hay = `${post.title} ${post.authorName} ${post.excerpt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => formatPostForViewer(db, p, viewer));
}

export function getCommunityPostDetail(viewerUserId: string, postId: string) {
  const db = loadDb();
  const viewer = getEffectiveUser(db, viewerUserId);
  const post = db.publications.find((p) => p.id === postId);
  if (!post) throw new Error('Publicación no encontrada.');

  const author = db.users.find((u) => u.id === post.authorUserId);
  if (!author) throw new Error('Autor no disponible.');
  if (isBlockedBetween(viewer, author)) {
    throw new Error('No tienes acceso a esta publicación por configuración de privacidad o bloqueo.');
  }
  if (
    post.moderationStatus !== 'ok' &&
    viewer.id !== post.authorUserId &&
    viewer.role === 'user'
  ) {
    throw new Error('Esta publicación no está disponible actualmente.');
  }
  if (post.visibility === 'followers' && post.authorUserId !== viewer.id) {
    if (!viewer.followingUserIds.includes(post.authorUserId) && viewer.role === 'user') {
      throw new Error('Esta obra está reservada para seguidores del autor.');
    }
  }
  if (!viewerCanSeeAgeRating(viewer, post.ageRating) && viewer.role === 'user') {
    throw new Error('Contenido restringido por edad para tu cuenta.');
  }

  if (!post.viewedByKeys.includes(viewer.id)) {
    post.viewedByKeys.push(viewer.id);
    saveDb(db);
  }

  const comments = db.comments.filter((c) => {
    if (c.postId !== post.id || c.moderationStatus !== 'ok') return false;
    const cAuthor = db.users.find((u) => u.id === c.authorUserId);
    if (!cAuthor) return false;
    if (isBlockedBetween(viewer, cAuthor)) return false;
    if (viewer.mutedUserIds.includes(cAuthor.id)) return false;
    return true;
  });

  return {
    post: formatPostForViewer(db, post, viewer),
    comments,
  };
}

export async function toggleLikeOnPost(userId: string, postId: string) {
  const user = assertAccountCanMutate(userId);
  const db = loadDb();
  const post = db.publications.find((p) => p.id === postId);
  if (!post || post.moderationStatus !== 'ok') throw new Error('Publicación no disponible.');
  const author = getEffectiveUser(db, post.authorUserId);
  if (isBlockedBetween(user, author)) throw new Error('Interacción no permitida.');

  const idx = post.likedByUserIds.indexOf(user.id);
  const liked = idx === -1;
  if (liked) {
    post.likedByUserIds.push(user.id);
    if (author.id !== user.id && author.notificationPreferences.likes) {
      await dispatchNotificationToUser({
        db,
        targetUser: author,
        category: 'community',
        title: 'Nuevo «Me gusta» en tu obra',
        message: `${user.authorName} apreció tu publicación «${post.title}».`,
        dedupeKey: `like:${post.id}:${user.id}`,
      });
    }
  } else {
    post.likedByUserIds.splice(idx, 1);
  }
  saveDb(db);
  return formatPostForViewer(db, post, user);
}

export function toggleSaveOnPost(userId: string, postId: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const post = db.publications.find((p) => p.id === postId);
  if (!post || post.moderationStatus !== 'ok') throw new Error('Publicación no disponible.');

  const uIdx = user.savedPostIds.indexOf(postId);
  const saved = uIdx === -1;
  if (saved) {
    user.savedPostIds.unshift(postId);
    if (!post.savedByUserIds.includes(userId)) post.savedByUserIds.push(userId);
  } else {
    user.savedPostIds.splice(uIdx, 1);
    post.savedByUserIds = post.savedByUserIds.filter((id) => id !== userId);
  }
  saveDb(db);
  return formatPostForViewer(db, post, user);
}

export async function addCommentToPost(userId: string, postId: string, content: string) {
  const user = assertAccountCanMutate(userId);
  const trimmed = content.trim();
  if (trimmed.length < 2 || trimmed.length > 1500) {
    throw new Error('El comentario debe tener entre 2 y 1500 caracteres.');
  }
  const safety = checkContentSafety(trimmed);
  if (!safety.ok) throw new Error(safety.reason);

  const db = loadDb();
  const post = db.publications.find((p) => p.id === postId);
  if (!post || post.moderationStatus !== 'ok') throw new Error('Publicación no disponible.');
  const author = getEffectiveUser(db, post.authorUserId);
  if (isBlockedBetween(user, author)) throw new Error('No puedes comentar en obras de este usuario.');

  // Enforce author's comment policy & account-level privacy
  const policy = post.commentPolicy;
  if (policy === 'none' || author.privacySettings.allowCommentsFrom === 'none') {
    throw new Error('El autor desactivó los comentarios en esta publicación.');
  }
  if (
    (policy === 'followers' || author.privacySettings.allowCommentsFrom === 'followers') &&
    user.id !== author.id &&
    !user.followingUserIds.includes(author.id)
  ) {
    throw new Error('Solo seguidores pueden comentar en esta obra.');
  }

  const comment: CommunityComment = {
    id: `cmt-${crypto.randomUUID().slice(0, 10)}`,
    postId: post.id,
    authorUserId: user.id,
    authorName: user.authorName,
    content: trimmed,
    createdAt: new Date().toISOString(),
    moderationStatus: 'ok',
  };
  db.comments.push(comment);

  if (author.id !== user.id && author.notificationPreferences.comments) {
    await dispatchNotificationToUser({
      db,
      targetUser: author,
      category: 'community',
      title: 'Nuevo comentario en tu publicación',
      message: `${user.authorName} comentó en «${post.title}».`,
      dedupeKey: `comment:${comment.id}`,
    });
  }

  saveDb(db);
  return comment;
}

export function getPublicAuthorProfile(viewerUserId: string, targetUserId: string): PublicAuthorProfile {
  const db = loadDb();
  const viewer = getEffectiveUser(db, viewerUserId);
  const target = getEffectiveUser(db, targetUserId);

  const blocked = isBlockedBetween(viewer, target);
  const isMuted = viewer.mutedUserIds.includes(target.id);
  const isFollowing = viewer.followingUserIds.includes(target.id);
  const followersCount = db.users.filter((u) => u.followingUserIds.includes(target.id)).length;

  const restrictedByPrivacy =
    blocked ||
    (target.privacySettings.profileVisibility === 'private' && viewer.id !== target.id && viewer.role === 'user');

  const posts = restrictedByPrivacy
    ? []
    : db.publications
        .filter((p) => {
          if (p.authorUserId !== target.id || p.archived || p.moderationStatus !== 'ok') return false;
          if (p.visibility === 'followers' && viewer.id !== target.id && !isFollowing) return false;
          return true;
        })
        .map((p) => formatPostForViewer(db, p, viewer));

  const showStats = target.privacySettings.showStatsPublicly || viewer.id === target.id;

  return {
    id: target.id,
    authorName: target.authorName,
    bio: restrictedByPrivacy ? '' : target.bio,
    isMinor: target.isMinor,
    followersCount,
    followingCount: target.followingUserIds.length,
    isFollowing,
    isBlocked: viewer.blockedUserIds.includes(target.id),
    isMuted,
    profileVisibility: target.privacySettings.profileVisibility,
    restrictedByPrivacy,
    posts,
    stats: showStats
      ? {
          totalViews: posts.reduce((acc, p) => acc + p.viewsCount, 0),
          totalLikes: posts.reduce((acc, p) => acc + p.likesCount, 0),
          totalSaves: posts.reduce((acc, p) => acc + p.savesCount, 0),
          totalPosts: posts.length,
        }
      : undefined,
  };
}

export async function toggleFollowAuthor(userId: string, targetUserId: string) {
  if (userId === targetUserId) throw new Error('No puedes seguirte a ti mismo.');
  const user = assertAccountCanMutate(userId);
  const db = loadDb();
  const target = getEffectiveUser(db, targetUserId);
  if (isBlockedBetween(user, target)) {
    throw new Error('No puedes seguir a este usuario debido a un bloqueo.');
  }

  const idx = user.followingUserIds.indexOf(targetUserId);
  const nowFollowing = idx === -1;
  if (nowFollowing) {
    user.followingUserIds.push(targetUserId);
    if (target.notificationPreferences.newFollowers) {
      await dispatchNotificationToUser({
        db,
        targetUser: target,
        category: 'community',
        title: 'Nuevo seguidor en ESCRITOSIA',
        message: `${user.authorName} comenzó a seguir tus publicaciones.`,
        dedupeKey: `follow:${user.id}:${target.id}`,
      });
    }
  } else {
    user.followingUserIds.splice(idx, 1);
  }
  saveDb(db);
  return {isFollowing: nowFollowing};
}

export function getAuthorPersonalStats(userId: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const ws = requireUserWorkspace(db, userId);
  const ownPosts = db.publications.filter((p) => p.authorUserId === userId);
  const totalWords = ws.documents.reduce(
    (sum, d) => sum + (d.content.trim() ? d.content.trim().split(/\s+/).length : 0),
    0
  );
  return {
    totalDocuments: ws.documents.length,
    offlineDocuments: ws.documents.filter((d) => d.downloadedOffline).length,
    collaborativeDocuments:
      ws.documents.filter((d) => (d.collaborators ?? []).length > 0).length +
      getCollaborativeDocsForUser(userId).length,
    totalWords,
    publishedCount: ownPosts.filter((p) => !p.archived && p.moderationStatus === 'ok').length,
    totalViews: ownPosts.reduce((sum, p) => sum + p.viewedByKeys.length, 0),
    totalLikes: ownPosts.reduce((sum, p) => sum + p.likedByUserIds.length, 0),
    totalSaves: ownPosts.reduce((sum, p) => sum + p.savedByUserIds.length, 0),
    totalComments: db.comments.filter(
      (c) => ownPosts.some((p) => p.id === c.postId) && c.moderationStatus === 'ok'
    ).length,
    followersCount: db.users.filter((u) => u.followingUserIds.includes(user.id)).length,
  };
}

// ---------- Public Folders / Collections & Shared Public Library (Strict Private Isolation) ----------

export function setFolderVisibility(
  userId: string,
  folderId: string,
  visibility: 'private' | 'public'
) {
  assertAccountCanMutate(userId);
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const ws = requireUserWorkspace(db, userId);
  const idx = ws.folders.findIndex((f) => f.id === folderId);
  if (idx === -1) {
    throw new Error('Carpeta no encontrada en tu taller.');
  }
  const nextVisibility: 'private' | 'public' = visibility === 'public' ? 'public' : 'private';
  if (nextVisibility === 'public') {
    const safety = checkContentSafety(`${ws.folders[idx].name}\n${ws.folders[idx].description}`);
    if (!safety.ok) throw new Error(safety.reason);
  }
  const now = new Date().toISOString();
  ws.folders[idx] = {
    ...ws.folders[idx],
    visibility: nextVisibility,
    ownerUserId: user.id,
    ownerAuthorName: user.authorName,
    updatedAt: now,
    version: ws.folders[idx].version + 1,
    baseVersion: ws.folders[idx].version + 1,
    syncStatus: 'synced',
  };
  saveDb(db);
  return ws.folders[idx];
}

export function getPublicFolders(viewerUserId: string, query?: string): PublicFolderCollection[] {
  const db = loadDb();
  const viewer = getEffectiveUser(db, viewerUserId);
  const q = (query ?? '').trim().toLowerCase();
  const collections: PublicFolderCollection[] = [];

  for (const ownerId of Object.keys(db.workspaces)) {
    const owner = db.users.find((u) => u.id === ownerId);
    if (!owner || owner.accountStatus === 'permanently_suspended') continue;
    if (isBlockedBetween(viewer, owner)) continue;
    if (viewer.mutedUserIds.includes(owner.id)) continue;

    const ws = db.workspaces[ownerId];
    for (const folder of ws.folders) {
      // Strictly isolate private folders
      if (folder.visibility !== 'public') continue;

      const coverImg = folder.coverImageId
        ? ws.images.find((img) => img.id === folder.coverImageId)
        : null;

      // Only include works inside this folder that are explicitly published & visible to viewer
      const publicDocsInFolder = ws.documents.filter((d) => d.folderId === folder.id && d.publishedPostId);
      const visiblePosts: CommunityPost[] = [];
      for (const doc of publicDocsInFolder) {
        const post = db.publications.find(
          (p) => p.id === doc.publishedPostId && p.authorUserId === ownerId
        );
        if (!post || post.archived || post.moderationStatus !== 'ok') continue;
        if (post.visibility === 'followers' && post.authorUserId !== viewer.id) {
          if (!viewer.followingUserIds.includes(post.authorUserId)) continue;
        }
        visiblePosts.push(formatPostForViewer(db, post, viewer));
      }

      if (q) {
        const hay = `${folder.name} ${folder.description} ${owner.authorName} ${visiblePosts
          .map((p) => p.title)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      collections.push({
        id: folder.id,
        ownerUserId: owner.id,
        ownerAuthorName: owner.authorName,
        name: folder.name,
        description: folder.description,
        coverImageUrl: coverImg?.url ?? null,
        publicDocsCount: visiblePosts.length,
        publicPosts: visiblePosts,
        updatedAt: folder.updatedAt,
      });
    }
  }

  return collections.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function setLibraryImageVisibility(
  userId: string,
  imageId: string,
  visibility: 'private' | 'public'
) {
  assertAccountCanMutate(userId);
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const ws = requireUserWorkspace(db, userId);
  const idx = ws.images.findIndex((img) => img.id === imageId);
  if (idx === -1) {
    throw new Error('Imagen no encontrada en tu biblioteca personal.');
  }
  const nextVisibility: 'private' | 'public' = visibility === 'public' ? 'public' : 'private';
  if (nextVisibility === 'public') {
    const safety = checkContentSafety(`${ws.images[idx].title}\n${ws.images[idx].prompt ?? ''}`);
    if (!safety.ok) throw new Error(safety.reason);
  }
  ws.images[idx] = {
    ...ws.images[idx],
    visibility: nextVisibility,
    ownerUserId: user.id,
    ownerAuthorName: user.authorName,
    syncStatus: 'synced',
  };
  saveDb(db);
  return ws.images[idx];
}

export function getPublicLibraryAssets(viewerUserId: string): PublicLibraryAsset[] {
  const db = loadDb();
  const viewer = getEffectiveUser(db, viewerUserId);
  const assets: PublicLibraryAsset[] = [];

  for (const ownerId of Object.keys(db.workspaces)) {
    const owner = db.users.find((u) => u.id === ownerId);
    if (!owner || owner.accountStatus === 'permanently_suspended') continue;
    if (isBlockedBetween(viewer, owner)) continue;
    if (viewer.mutedUserIds.includes(owner.id)) continue;

    const ws = db.workspaces[ownerId];
    for (const img of ws.images) {
      // Strictly isolate private images
      if (img.visibility !== 'public') continue;
      assets.push({
        id: img.id,
        ownerUserId: owner.id,
        ownerAuthorName: owner.authorName,
        title: img.title,
        url: img.url,
        source: img.source,
        prompt: img.prompt,
        aspectRatio: img.aspectRatio,
        aiGenerated: img.aiGenerated,
        providerLabel: img.providerLabel,
        createdAt: img.createdAt,
      });
    }
  }

  return assets.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---------- Reports, Moderation, Sanctions & Appeals ----------

export function createModerationReport(params: {
  reporterUserId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  description: string;
  plagiarismReferenceUrl?: string;
}): ModerationReport {
  const db = loadDb();
  const reporter = getEffectiveUser(db, params.reporterUserId);

  let targetUserId = '';
  let targetUserName = 'Usuario';
  let targetSnippet = '';

  if (params.targetType === 'publication' || params.targetType === 'plagiarism') {
    const post = db.publications.find((p) => p.id === params.targetId);
    if (!post) throw new Error('La publicación reportada no existe.');
    targetUserId = post.authorUserId;
    targetUserName = post.authorName;
    targetSnippet = `Publicación «${post.title}»`;
  } else if (params.targetType === 'comment') {
    const comment = db.comments.find((c) => c.id === params.targetId);
    if (!comment) throw new Error('El comentario reportado no existe.');
    targetUserId = comment.authorUserId;
    targetUserName = comment.authorName;
    targetSnippet = `Comentario: "${comment.content.slice(0, 120)}"`;
  } else if (params.targetType === 'profile') {
    const targetUser = db.users.find((u) => u.id === params.targetId);
    if (!targetUser) throw new Error('El perfil reportado no existe.');
    targetUserId = targetUser.id;
    targetUserName = targetUser.authorName;
    targetSnippet = `Perfil de ${targetUser.authorName}`;
  }

  if (targetUserId === reporter.id) {
    throw new Error('No puedes denunciar tu propio perfil o publicación.');
  }

  const urgentReasons: ReportReason[] = [
    'explotacion_infantil',
    'grooming',
    'amenazas_acoso',
    'incitacion_violencia',
    'malware_enlaces',
  ];
  const targetUser = db.users.find((u) => u.id === targetUserId);
  const priority: 'normal' | 'urgente' =
    urgentReasons.includes(params.reason) || Boolean(targetUser?.isMinor) ? 'urgente' : 'normal';

  const now = new Date().toISOString();
  const report: ModerationReport = {
    id: `rep-${crypto.randomUUID().slice(0, 10)}`,
    reporterUserId: reporter.id,
    reporterName: reporter.authorName,
    targetType: params.targetType,
    targetId: params.targetId,
    targetUserId,
    targetUserName,
    targetSnippet,
    reason: params.reason,
    description: params.description.trim().slice(0, 1500),
    plagiarismReferenceUrl: params.plagiarismReferenceUrl?.trim().slice(0, 400),
    priority,
    status: 'pendiente',
    resolutionNote: null,
    resolvedByUserId: null,
    createdAt: now,
    updatedAt: now,
  };

  db.reports.unshift(report);
  saveDb(db);

  // Strip reporter identity in response returned to client
  return {
    ...report,
    reporterName: undefined,
  };
}

function levelLabelFor(level: SanctionLevel): string {
  switch (level) {
    case 1:
      return 'Nivel 1 – Advertencia formal';
    case 2:
      return 'Nivel 2 – Restricción o retirada de contenido';
    case 3:
      return 'Nivel 3 – Suspensión temporal';
    case 4:
      return 'Nivel 4 – Suspensión definitiva';
  }
}

export async function processModerationAction(params: {
  moderatorUserId: string;
  reportId?: string;
  targetUserId: string;
  action:
    | 'mark_reviewing'
    | 'dismiss'
    | 'temp_hide_content'
    | 'restore_content'
    | 'sanction';
  targetContentType?: 'publication' | 'comment' | 'profile';
  targetContentId?: string;
  sanctionLevel?: SanctionLevel;
  ruleViolated?: string;
  reason?: string;
  correctionGuidance?: string;
  durationHours?: number;
  resolutionNote?: string;
}) {
  const db = loadDb();
  const mod = getEffectiveUser(db, params.moderatorUserId);
  if (mod.role !== 'admin' && mod.role !== 'moderator') {
    throw new Error('Acceso denegado: se requiere rol de Moderador o Administrador.');
  }

  const targetUser = getEffectiveUser(db, params.targetUserId);
  const now = new Date().toISOString();

  if (params.reportId) {
    const rep = db.reports.find((r) => r.id === params.reportId);
    if (!rep) throw new Error('Denuncia no encontrada.');

    if (params.action === 'mark_reviewing') {
      rep.status = 'en_revision';
      rep.updatedAt = now;
      appendAudit(db, mod, 'denuncia_en_revision', 'report', rep.id, 'Caso tomado en revisión');
      saveDb(db);
      return {report: rep};
    }

    if (params.action === 'dismiss') {
      rep.status = 'desestimada';
      rep.resolutionNote = params.resolutionNote?.trim() || 'No se constató incumplimiento tras revisión contextual.';
      rep.resolvedByUserId = mod.id;
      rep.updatedAt = now;
      appendAudit(db, mod, 'desestimar_denuncia', 'report', rep.id, rep.resolutionNote);
      saveDb(db);
      return {report: rep};
    }
  }

  if (params.action === 'temp_hide_content' && params.targetContentId) {
    if (params.targetContentType === 'comment') {
      const c = db.comments.find((item) => item.id === params.targetContentId);
      if (c) c.moderationStatus = 'temp_hidden';
    } else {
      const p = db.publications.find((item) => item.id === params.targetContentId);
      if (p) {
        p.moderationStatus = 'temp_hidden';
        p.moderationReason = params.reason || 'Ocultamiento preventivo durante evaluación';
      }
    }
    appendAudit(
      db,
      mod,
      'ocultamiento_preventivo',
      params.targetContentType || 'publication',
      params.targetContentId,
      params.reason || 'Medida preventiva urgente'
    );
    saveDb(db);
    return {ok: true};
  }

  if (params.action === 'restore_content' && params.targetContentId) {
    if (params.targetContentType === 'comment') {
      const c = db.comments.find((item) => item.id === params.targetContentId);
      if (c) c.moderationStatus = 'ok';
    } else {
      const p = db.publications.find((item) => item.id === params.targetContentId);
      if (p) {
        p.moderationStatus = 'ok';
        p.moderationReason = null;
        const ownerWs = db.workspaces[p.authorUserId];
        const doc = ownerWs?.documents.find((d) => d.id === p.docId);
        if (doc) {
          doc.moderationStatus = 'ok';
          doc.moderationNote = null;
        }
      }
    }
    appendAudit(
      db,
      mod,
      'restaurar_contenido',
      params.targetContentType || 'publication',
      params.targetContentId,
      'Contenido restaurado tras evaluación'
    );
    saveDb(db);
    return {ok: true};
  }

  if (params.action === 'sanction') {
    const level: SanctionLevel = params.sanctionLevel ?? 1;
    const ruleViolated = (params.ruleViolated ?? '').trim() || 'Normas de convivencia y seguridad';
    const reason = (params.reason ?? '').trim();
    if (!reason) {
      throw new Error('Debes indicar el motivo concreto y fundamentado de la medida.');
    }
    const correctionGuidance =
      (params.correctionGuidance ?? '').trim() ||
      'Revisa las normas correspondientes en el Centro legal y de seguridad antes de volver a publicar.';

    let involvedTitle = `Cuenta de ${targetUser.authorName}`;
    if (params.targetContentType === 'publication' && params.targetContentId) {
      const p = db.publications.find((item) => item.id === params.targetContentId);
      if (p) {
        involvedTitle = `Publicación «${p.title}»`;
        if (level >= 2) {
          p.moderationStatus = 'removed';
          p.moderationReason = reason;
          const ownerWs = db.workspaces[p.authorUserId];
          const doc = ownerWs?.documents.find((d) => d.id === p.docId);
          if (doc) {
            doc.moderationStatus = 'removed';
            doc.moderationNote = reason;
          }
        }
      }
    } else if (params.targetContentType === 'comment' && params.targetContentId) {
      const c = db.comments.find((item) => item.id === params.targetContentId);
      if (c) {
        involvedTitle = `Comentario "${c.content.slice(0, 80)}"`;
        if (level >= 2) c.moderationStatus = 'removed';
      }
    }

    let expiresAt: string | null = null;
    let durationText: string | null = null;
    if (level === 3) {
      const hours = Math.max(1, Math.min(24 * 90, Number(params.durationHours) || 72));
      expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
      durationText = hours >= 24 ? `${Math.round(hours / 24)} día(s) (${hours} h)` : `${hours} hora(s)`;
      targetUser.accountStatus = 'temporarily_suspended';
      targetUser.suspendedUntil = expiresAt;
      targetUser.suspensionReason = reason;
    } else if (level === 4) {
      durationText = 'Permanente';
      targetUser.accountStatus = 'permanently_suspended';
      targetUser.suspendedUntil = null;
      targetUser.suspensionReason = reason;
    }

    const sanction: ModerationSanction = {
      id: `sanc-${crypto.randomUUID().slice(0, 10)}`,
      targetUserId: targetUser.id,
      targetUserName: targetUser.authorName,
      level,
      levelLabel: levelLabelFor(level),
      ruleViolated,
      reason,
      correctionGuidance,
      involvedContentTitle: involvedTitle,
      involvedContentId: params.targetContentId ?? null,
      involvedContentType: params.targetContentType ?? 'profile',
      durationHours: level === 3 ? Math.max(1, Number(params.durationHours) || 72) : null,
      expiresAt,
      appealable: true,
      status: 'activa',
      issuedByUserId: mod.id,
      issuedByRole: mod.role,
      reportId: params.reportId ?? null,
      createdAt: now,
    };

    db.sanctions.unshift(sanction);

    if (params.reportId) {
      const rep = db.reports.find((r) => r.id === params.reportId);
      if (rep) {
        rep.status = 'resuelta';
        rep.resolutionNote = `${sanction.levelLabel}: ${reason}`;
        rep.resolvedByUserId = mod.id;
        rep.updatedAt = now;
      }
    }

    appendAudit(
      db,
      mod,
      `sancion_nivel_${level}`,
      'user',
      targetUser.id,
      `${sanction.levelLabel} · Norma: ${ruleViolated} · Motivo: ${reason}`
    );

    const measureTaken =
      level === 1
        ? 'Advertencia formal registrada'
        : level === 2
          ? 'Publicación o comentario retirado'
          : level === 3
            ? `Suspensión temporal (${durationText})`
            : 'Suspensión definitiva de la cuenta';

    await dispatchNotificationToUser({
      db,
      targetUser,
      category: 'moderation',
      title: 'ESCRITOSIA – Aviso de moderación',
      message: `Hola ${targetUser.authorName}. Durante una revisión determinamos que uno de tus elementos incumple nuestras normas. ${correctionGuidance}`,
      dedupeKey: `sanction:${sanction.id}`,
      mandatory: true,
      moderationDetails: {
        sanctionId: sanction.id,
        involvedContent: involvedTitle,
        ruleViolated,
        reason,
        measureTaken,
        decisionAt: now,
        durationText,
        appealable: true,
      },
    });

    saveDb(db);
    return {sanction};
  }

  throw new Error('Acción de moderación no reconocida.');
}

// ---------- Appeals ----------

export function submitAppeal(userId: string, sanctionId: string, explanation: string): ModerationAppeal {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const sanction = db.sanctions.find((s) => s.id === sanctionId && s.targetUserId === user.id);
  if (!sanction) throw new Error('Sanción no encontrada.');
  if (!sanction.appealable) throw new Error('Esta medida no admite apelación.');
  if (sanction.status === 'revocada') throw new Error('Esta sanción ya fue revocada.');

  const existingOpen = db.appeals.find(
    (a) => a.sanctionId === sanctionId && (a.status === 'pendiente' || a.status === 'en_revision')
  );
  if (existingOpen) {
    throw new Error('Ya tienes una solicitud de apelación abierta para esta sanción.');
  }

  const trimmed = explanation.trim();
  if (trimmed.length < 10) {
    throw new Error('Explica brevemente tus motivos (mínimo 10 caracteres).');
  }

  const appeal: ModerationAppeal = {
    id: `apl-${crypto.randomUUID().slice(0, 10)}`,
    sanctionId,
    userId: user.id,
    userName: user.authorName,
    explanation: trimmed.slice(0, 2000),
    status: 'pendiente',
    resolutionNote: null,
    reviewedByUserId: null,
    reviewedByRole: null,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };

  db.appeals.unshift(appeal);
  saveDb(db);
  return appeal;
}

export async function resolveAppealByModerator(params: {
  reviewerUserId: string;
  appealId: string;
  decision: Extract<AppealStatus, 'aceptada' | 'rechazada' | 'en_revision'>;
  resolutionNote: string;
}) {
  const db = loadDb();
  const reviewer = getEffectiveUser(db, params.reviewerUserId);
  if (reviewer.role !== 'admin' && reviewer.role !== 'moderator') {
    throw new Error('Acceso denegado: se requiere rol de Moderador o Administrador.');
  }

  const appeal = db.appeals.find((a) => a.id === params.appealId);
  if (!appeal) throw new Error('Apelación no encontrada.');
  const sanction = db.sanctions.find((s) => s.id === appeal.sanctionId);
  if (!sanction) throw new Error('Sanción asociada no encontrada.');

  // Prefer independent reviewer whenever another staff member exists
  const otherStaffExists = db.users.some(
    (u) => (u.role === 'admin' || u.role === 'moderator') && u.id !== sanction.issuedByUserId
  );
  if (otherStaffExists && reviewer.id === sanction.issuedByUserId) {
    throw new Error(
      'Esta apelación debe ser revisada por un moderador o administrador distinto de quien aplicó la sanción inicial.'
    );
  }

  const now = new Date().toISOString();
  appeal.status = params.decision;
  appeal.reviewedByUserId = reviewer.id;
  appeal.reviewedByRole = reviewer.role;

  if (params.decision === 'en_revision') {
    appeal.resolutionNote = params.resolutionNote.trim() || 'Apelación en revisión.';
    appendAudit(db, reviewer, 'apelacion_en_revision', 'appeal', appeal.id, appeal.resolutionNote);
    saveDb(db);
    return appeal;
  }

  appeal.resolutionNote = params.resolutionNote.trim();
  appeal.resolvedAt = now;

  const targetUser = getEffectiveUser(db, appeal.userId);

  if (params.decision === 'aceptada') {
    sanction.status = 'revocada';
    // Restore affected content or account access
    if (sanction.level === 3 || sanction.level === 4) {
      targetUser.accountStatus = 'active';
      targetUser.suspendedUntil = null;
      targetUser.suspensionReason = null;
    }
    if (sanction.involvedContentType === 'publication' && sanction.involvedContentId) {
      const p = db.publications.find((item) => item.id === sanction.involvedContentId);
      if (p) {
        p.moderationStatus = 'ok';
        p.moderationReason = null;
        const ownerWs = db.workspaces[p.authorUserId];
        const doc = ownerWs?.documents.find((d) => d.id === p.docId);
        if (doc) {
          doc.moderationStatus = 'ok';
          doc.moderationNote = null;
        }
      }
    } else if (sanction.involvedContentType === 'comment' && sanction.involvedContentId) {
      const c = db.comments.find((item) => item.id === sanction.involvedContentId);
      if (c) c.moderationStatus = 'ok';
    }
  }

  appendAudit(
    db,
    reviewer,
    `apelacion_${params.decision}`,
    'appeal',
    appeal.id,
    `${appeal.resolutionNote} (sanción ${sanction.id})`
  );

  await dispatchNotificationToUser({
    db,
    targetUser,
    category: 'moderation',
    title:
      params.decision === 'aceptada'
        ? 'ESCRITOSIA – Apelación aceptada'
        : 'ESCRITOSIA – Resolución de apelación',
    message:
      params.decision === 'aceptada'
        ? `Tu apelación respecto a «${sanction.involvedContentTitle}» fue aceptada. La medida fue revocada y los permisos o contenidos afectados fueron restaurados. Motivo: ${appeal.resolutionNote}`
        : `Tu apelación respecto a «${sanction.involvedContentTitle}» fue revisada y rechazada. Fundamento: ${appeal.resolutionNote}`,
    dedupeKey: `appeal:${appeal.id}:${params.decision}`,
    mandatory: true,
  });

  saveDb(db);
  return appeal;
}

// ---------- User Notifications & Push ----------

export function getUserSafetyInbox(userId: string) {
  const db = loadDb();
  getEffectiveUser(db, userId);
  return {
    notifications: db.notifications.filter((n) => n.userId === userId),
    sanctions: db.sanctions.filter((s) => s.targetUserId === userId),
    appeals: db.appeals.filter((a) => a.userId === userId),
  };
}

export function markNotificationAsRead(userId: string, notificationId: string) {
  const db = loadDb();
  const n = db.notifications.find((item) => item.id === notificationId && item.userId === userId);
  if (!n) throw new Error('Notificación no encontrada.');
  n.read = true;
  saveDb(db);
  return n;
}

export async function retryNotificationDelivery(userId: string, notificationId: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const n = db.notifications.find((item) => item.id === notificationId && item.userId === userId);
  if (!n) throw new Error('Notificación no encontrada.');

  if (n.channels.email.status === 'failed' || n.channels.email.status === 'not_configured') {
    const emailRes = await dispatchRealEmail({
      toEmail: user.email,
      subject: n.title,
      textBody: buildModerationEmailText(n),
    });
    n.channels.email = {
      status: emailRes.status,
      detail: emailRes.detail,
      at: new Date().toISOString(),
      messageId: emailRes.messageId,
    };
  }

  if (
    user.pushSubscriptions.length > 0 &&
    (n.channels.push.status === 'failed' || n.channels.push.status === 'not_subscribed')
  ) {
    const pushRes = await dispatchRealWebPush({
      subscriptions: user.pushSubscriptions,
      category: n.category,
    });
    n.channels.push = {
      status: pushRes.status,
      detail: pushRes.detail,
      at: new Date().toISOString(),
    };
  }

  saveDb(db);
  return n;
}

export function registerPushSubscription(
  userId: string,
  sub: {endpoint: string; keys: {p256dh: string; auth: string}}
) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  const exists = user.pushSubscriptions.some((s) => s.endpoint === sub.endpoint);
  if (!exists) {
    user.pushSubscriptions.push({
      endpoint: sub.endpoint,
      keys: sub.keys,
      createdAt: new Date().toISOString(),
    });
    saveDb(db);
  }
  return {subscribed: true, count: user.pushSubscriptions.length};
}

export function removePushSubscription(userId: string, endpoint?: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);
  user.pushSubscriptions = endpoint
    ? user.pushSubscriptions.filter((s) => s.endpoint !== endpoint)
    : [];
  saveDb(db);
  return {subscribed: false, count: user.pushSubscriptions.length};
}

// ---------- Dynamic Founder Server Admin Codes & Security Dashboard ----------

function normalizeAdminCodeInput(rawCode: string): string {
  return rawCode
    .trim()
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/[\u200B-\u200D\uFEFF\s]+/g, '')
    .toUpperCase();
}

function hashAdminServerCode(rawCode: string): string {
  return crypto.createHash('sha256').update(normalizeAdminCodeInput(rawCode)).digest('hex');
}

function toAdminCodeRecord(entry: StoredAdminServerCode): AdminServerCodeRecord {
  const nowIso = new Date().toISOString();
  const expired = Boolean(entry.expiresAt && entry.expiresAt <= nowIso);
  const status: AdminServerCodeStatus = entry.revokedAt
    ? 'revocado'
    : entry.singleUse && entry.usedAt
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

function assertFounderActor(db: ServerDatabase, actorUserId: string): StoredUser {
  const actor = getEffectiveUser(db, actorUserId);
  if (actor.role !== 'admin' || !isFounderUser(actor)) {
    throw new Error(
      'Acceso denegado: esta función es exclusiva de la cuenta Fundador / Administrador.'
    );
  }
  return actor;
}

function consumeValidAdminServerCode(
  db: ServerDatabase,
  targetUser: StoredUser,
  actor: StoredUser,
  rawCode: string
): StoredAdminServerCode {
  const trimmed = rawCode.trim();
  const normalized = normalizeAdminCodeInput(trimmed);
  if (!normalized || normalized.length < 8) {
    throw new Error('Ingresa un código válido de administrador de servidor generado por el Fundador.');
  }

  const codes = Array.isArray(db.adminCodes) ? db.adminCodes : [];
  const candidateHash = hashAdminServerCode(normalized);
  const entry = codes.find((c) => c.codeHash === candidateHash);
  if (!entry) {
    throw new Error('El código de administrador no es válido o no existe en este servidor.');
  }

  const record = toAdminCodeRecord(entry);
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

  const nowIso = new Date().toISOString();
  entry.usedCount = (entry.usedCount ?? 0) + 1;
  entry.usedAt = nowIso;
  entry.usedByUserId = targetUser.id;
  entry.usedByEmail = targetUser.email;

  appendAudit(
    db,
    actor,
    'validar_codigo_admin',
    'admin_code',
    entry.id,
    `Código ${entry.codePreview} validado para otorgar rol Administrador a ${targetUser.email}`
  );

  return entry;
}

export function getAdminBootstrapStatus() {
  const db = loadDb();
  const hasAdmin = db.users.some((u) => u.role === 'admin' || isFounderUser(u));
  return {
    adminClaimed: hasAdmin || db.securityConfig.adminClaimed,
    dynamicCodeSystem: true,
  };
}

export function listAdminServerCodes(actorUserId: string): AdminServerCodeRecord[] {
  const db = loadDb();
  assertFounderActor(db, actorUserId);
  const codes = Array.isArray(db.adminCodes) ? db.adminCodes : [];
  return codes.map(toAdminCodeRecord);
}

export function generateAdminServerCode(
  actorUserId: string,
  params: {
    label?: string;
    singleUse?: boolean;
    expiresInHours?: number | null;
  }
): {record: AdminServerCodeRecord; plainCode: string} {
  const db = loadDb();
  const founder = assertFounderActor(db, actorUserId);
  const rawHex = crypto.randomBytes(6).toString('hex').toUpperCase();
  const plainCode = `ESC-ADM-${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}-${rawHex.slice(8, 12)}`;
  const codePreview = `ESC-ADM-••••-${rawHex.slice(8, 12)}`;
  const nowIso = new Date().toISOString();

  const singleUse = params.singleUse !== false;
  const hours =
    typeof params.expiresInHours === 'number' && Number.isFinite(params.expiresInHours) && params.expiresInHours > 0
      ? Math.min(24 * 365, Math.max(1, Math.round(params.expiresInHours)))
      : null;
  const expiresAt = hours ? new Date(Date.now() + hours * 3600_000).toISOString() : null;
  const label = (params.label ?? '').trim().slice(0, 80) || 'Código de administrador de servidor';

  const entry: StoredAdminServerCode = {
    id: `admcode-${crypto.randomUUID().slice(0, 10)}`,
    label,
    codeHash: hashAdminServerCode(plainCode),
    codePreview,
    singleUse,
    expiresAt,
    createdAt: nowIso,
    createdByUserId: founder.id,
    createdByName: founder.authorName,
    usedCount: 0,
    usedAt: null,
    usedByUserId: null,
    usedByEmail: null,
    revokedAt: null,
  };

  db.adminCodes = [entry, ...(Array.isArray(db.adminCodes) ? db.adminCodes : [])];
  appendAudit(
    db,
    founder,
    'generar_codigo_admin',
    'admin_code',
    entry.id,
    `${entry.codePreview} (${singleUse ? 'un solo uso' : 'multiuso'}${expiresAt ? `, expira ${expiresAt}` : ', sin expiración'})`
  );
  saveDb(db);

  return {
    record: toAdminCodeRecord(entry),
    plainCode,
  };
}

export function revokeAdminServerCode(actorUserId: string, codeId: string): AdminServerCodeRecord {
  const db = loadDb();
  const founder = assertFounderActor(db, actorUserId);
  const codes = Array.isArray(db.adminCodes) ? db.adminCodes : [];
  const entry = codes.find((c) => c.id === codeId);
  if (!entry) {
    throw new Error('Código de administrador no encontrado.');
  }
  if (entry.revokedAt) {
    throw new Error('Este código ya fue revocado.');
  }

  entry.revokedAt = new Date().toISOString();
  appendAudit(
    db,
    founder,
    'revocar_codigo_admin',
    'admin_code',
    entry.id,
    `Código revocado: ${entry.codePreview}`
  );
  saveDb(db);
  return toAdminCodeRecord(entry);
}

export function claimAdminRoleWithServerCode(userId: string, passcode: string) {
  const db = loadDb();
  const user = getEffectiveUser(db, userId);

  if (isFounderUser(user)) {
    user.role = 'admin';
    db.securityConfig.adminClaimed = true;
    saveDb(db);
    return toPublicAuthUser(db, user);
  }

  consumeValidAdminServerCode(db, user, user, passcode);
  user.role = 'admin';
  db.securityConfig.adminClaimed = true;
  appendAudit(
    db,
    user,
    'activar_admin_con_codigo',
    'user',
    user.id,
    'Rol Administrador activado mediante código dinámico emitido por el Fundador'
  );
  saveDb(db);
  return toPublicAuthUser(db, user);
}

export function getModerationDashboardData(actorUserId: string) {
  const db = loadDb();
  const actor = getEffectiveUser(db, actorUserId);
  if (actor.role !== 'admin' && actor.role !== 'moderator') {
    throw new Error('Acceso denegado: se requiere rol de Moderador o Administrador.');
  }

  const usersSummary =
    actor.role === 'admin'
      ? db.users.map((u) => ({
          id: u.id,
          authorName: u.authorName,
          email: u.email,
          role: isFounderUser(u) ? ('admin' as UserRole) : u.role,
          isFounder: isFounderUser(u),
          isMinor: u.isMinor,
          accountStatus: u.accountStatus,
          createdAt: u.createdAt,
        }))
      : [];

  return {
    stats: {
      totalReports: db.reports.length,
      pendingReports: db.reports.filter((r) => r.status === 'pendiente' || r.status === 'en_revision').length,
      urgentReports: db.reports.filter(
        (r) => r.priority === 'urgente' && (r.status === 'pendiente' || r.status === 'en_revision')
      ).length,
      activeSanctions: db.sanctions.filter((s) => s.status === 'activa').length,
      pendingAppeals: db.appeals.filter((a) => a.status === 'pendiente' || a.status === 'en_revision').length,
      pendingPrivacyRequests: db.privacyRequests.filter(
        (r) => r.status === 'pendiente' || r.status === 'en_revision'
      ).length,
    },
    reports: db.reports,
    sanctions: db.sanctions,
    appeals: db.appeals,
    privacyRequests: db.privacyRequests,
    auditLogs: db.auditLogs.slice(0, 120),
    users: usersSummary,
    legalDocuments: db.legalDocuments,
  };
}

export function getAdminRestrictedDashboardData(adminUserId: string) {
  const db = loadDb();
  const actor = getEffectiveUser(db, adminUserId);
  if (actor.role !== 'admin') {
    throw new Error('Acceso denegado: esta vista está restringida exclusivamente al rol Administrador.');
  }
  return getModerationDashboardData(adminUserId);
}

export async function revokeSanctionByAdmin(params: {
  adminUserId: string;
  sanctionId: string;
  resolutionNote?: string;
}) {
  const db = loadDb();
  const admin = getEffectiveUser(db, params.adminUserId);
  if (admin.role !== 'admin') {
    throw new Error('Solo un Administrador puede revocar sanciones.');
  }

  const sanction = db.sanctions.find((s) => s.id === params.sanctionId);
  if (!sanction) throw new Error('Sanción no encontrada.');
  if (sanction.status === 'revocada') {
    throw new Error('Esta sanción ya fue revocada anteriormente.');
  }

  sanction.status = 'revocada';
  const note = (params.resolutionNote ?? '').trim() || 'Sanción revocada por el Administrador.';

  const targetUser = getEffectiveUser(db, sanction.targetUserId);

  // Restore account access if no other active level 3/4 sanctions remain
  const stillSuspended = db.sanctions.some(
    (s) =>
      s.id !== sanction.id &&
      s.targetUserId === targetUser.id &&
      s.status === 'activa' &&
      (s.level === 3 || s.level === 4)
  );
  if (!stillSuspended && (sanction.level === 3 || sanction.level === 4)) {
    targetUser.accountStatus = 'active';
    targetUser.suspendedUntil = null;
    targetUser.suspensionReason = null;
  }

  // Restore affected publication or comment if no other active level >= 2 sanction targets it
  if (sanction.involvedContentType === 'publication' && sanction.involvedContentId) {
    const p = db.publications.find((item) => item.id === sanction.involvedContentId);
    if (p) {
      p.moderationStatus = 'ok';
      p.moderationReason = null;
      const ownerWs = db.workspaces[p.authorUserId];
      const doc = ownerWs?.documents.find((d) => d.id === p.docId);
      if (doc) {
        doc.moderationStatus = 'ok';
        doc.moderationNote = null;
      }
    }
  } else if (sanction.involvedContentType === 'comment' && sanction.involvedContentId) {
    const c = db.comments.find((item) => item.id === sanction.involvedContentId);
    if (c) c.moderationStatus = 'ok';
  }

  appendAudit(
    db,
    admin,
    'revocar_sancion_admin',
    'sanction',
    sanction.id,
    `Usuario ${targetUser.authorName}: ${note}`
  );

  await dispatchNotificationToUser({
    db,
    targetUser,
    category: 'moderation',
    title: 'ESCRITOSIA – Sanción revocada por Administración',
    message: `Hola ${targetUser.authorName}. Un Administrador revocó la medida sobre «${sanction.involvedContentTitle}». Motivo: ${note}`,
    dedupeKey: `revoke:${sanction.id}:${Date.now()}`,
    mandatory: true,
  });

  saveDb(db);
  return {sanction};
}

export async function updateSanctionByAdmin(params: {
  adminUserId: string;
  sanctionId: string;
  level: SanctionLevel;
  durationHours?: number;
  ruleViolated: string;
  reason: string;
  correctionGuidance: string;
}) {
  const db = loadDb();
  const admin = getEffectiveUser(db, params.adminUserId);
  if (admin.role !== 'admin') {
    throw new Error('Solo un Administrador puede modificar sanciones.');
  }

  const sanction = db.sanctions.find((s) => s.id === params.sanctionId);
  if (!sanction) throw new Error('Sanción no encontrada.');

  const trimmedReason = params.reason.trim();
  if (!trimmedReason) {
    throw new Error('Debes indicar el motivo actualizado de la sanción.');
  }

  const targetUser = getEffectiveUser(db, sanction.targetUserId);
  const now = new Date().toISOString();

  sanction.level = params.level;
  sanction.levelLabel = levelLabelFor(params.level);
  sanction.ruleViolated = params.ruleViolated.trim() || sanction.ruleViolated;
  sanction.reason = trimmedReason;
  sanction.correctionGuidance =
    params.correctionGuidance.trim() || sanction.correctionGuidance;
  sanction.status = 'activa';

  let durationText: string | null = null;
  if (params.level === 3) {
    const hours = Math.max(1, Math.min(24 * 90, Number(params.durationHours) || 72));
    sanction.durationHours = hours;
    sanction.expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
    durationText = hours >= 24 ? `${Math.round(hours / 24)} día(s) (${hours} h)` : `${hours} hora(s)`;
    targetUser.accountStatus = 'temporarily_suspended';
    targetUser.suspendedUntil = sanction.expiresAt;
    targetUser.suspensionReason = trimmedReason;
  } else if (params.level === 4) {
    sanction.durationHours = null;
    sanction.expiresAt = null;
    durationText = 'Permanente';
    targetUser.accountStatus = 'permanently_suspended';
    targetUser.suspendedUntil = null;
    targetUser.suspensionReason = trimmedReason;
  } else {
    sanction.durationHours = null;
    sanction.expiresAt = null;
    const otherActiveSusp = db.sanctions.some(
      (s) =>
        s.id !== sanction.id &&
        s.targetUserId === targetUser.id &&
        s.status === 'activa' &&
        (s.level === 3 || s.level === 4)
    );
    if (!otherActiveSusp) {
      targetUser.accountStatus = 'active';
      targetUser.suspendedUntil = null;
      targetUser.suspensionReason = null;
    }
  }

  // Sync content status with new level
  if (sanction.involvedContentType === 'publication' && sanction.involvedContentId) {
    const p = db.publications.find((item) => item.id === sanction.involvedContentId);
    if (p) {
      p.moderationStatus = params.level >= 2 ? 'removed' : 'ok';
      p.moderationReason = params.level >= 2 ? trimmedReason : null;
      const ownerWs = db.workspaces[p.authorUserId];
      const doc = ownerWs?.documents.find((d) => d.id === p.docId);
      if (doc) {
        doc.moderationStatus = params.level >= 2 ? 'removed' : 'ok';
        doc.moderationNote = params.level >= 2 ? trimmedReason : null;
      }
    }
  } else if (sanction.involvedContentType === 'comment' && sanction.involvedContentId) {
    const c = db.comments.find((item) => item.id === sanction.involvedContentId);
    if (c) c.moderationStatus = params.level >= 2 ? 'removed' : 'ok';
  }

  appendAudit(
    db,
    admin,
    `modificar_sancion_nivel_${params.level}`,
    'sanction',
    sanction.id,
    `${sanction.levelLabel} · Norma: ${sanction.ruleViolated} · Motivo: ${trimmedReason}`
  );

  await dispatchNotificationToUser({
    db,
    targetUser,
    category: 'moderation',
    title: 'ESCRITOSIA – Actualización de medida de moderación',
    message: `Hola ${targetUser.authorName}. Un Administrador actualizó la resolución correspondiente a «${sanction.involvedContentTitle}». ${sanction.correctionGuidance}`,
    dedupeKey: `update-sanction:${sanction.id}:${now}`,
    mandatory: true,
    moderationDetails: {
      sanctionId: sanction.id,
      involvedContent: sanction.involvedContentTitle,
      ruleViolated: sanction.ruleViolated,
      reason: trimmedReason,
      measureTaken: sanction.levelLabel,
      decisionAt: now,
      durationText,
      appealable: sanction.appealable,
    },
  });

  saveDb(db);
  return {sanction};
}

export async function resolvePrivacyRequestByStaff(params: {
  staffUserId: string;
  requestId: string;
  status: PrivacyArCoRequest['status'];
  adminNote: string;
}) {
  const db = loadDb();
  const staff = getEffectiveUser(db, params.staffUserId);
  if (staff.role !== 'admin' && staff.role !== 'moderator') {
    throw new Error('Acceso denegado.');
  }
  const reqItem = db.privacyRequests.find((r) => r.id === params.requestId);
  if (!reqItem) throw new Error('Solicitud de privacidad no encontrada.');

  reqItem.status = params.status;
  reqItem.adminNote = params.adminNote.trim();
  reqItem.updatedAt = new Date().toISOString();

  appendAudit(
    db,
    staff,
    `solicitud_arco_${params.status}`,
    'privacy_request',
    reqItem.id,
    `${reqItem.requestType}: ${reqItem.adminNote}`
  );

  const targetUser = db.users.find((u) => u.id === reqItem.userId);
  if (targetUser) {
    await dispatchNotificationToUser({
      db,
      targetUser,
      category: 'security',
      title: 'ESCRITOSIA – Actualización sobre tu solicitud de datos (Ley 25.326)',
      message: `Tu solicitud de ${reqItem.requestType} cambió a estado «${params.status}». Nota: ${reqItem.adminNote || 'Sin observaciones adicionales.'}`,
      dedupeKey: `arco:${reqItem.id}:${params.status}:${reqItem.updatedAt}`,
      mandatory: true,
    });
  }

  saveDb(db);
  return reqItem;
}

export async function changeUserRoleByAdmin(params: {
  adminUserId: string;
  targetUserId: string;
  newRole: UserRole;
  adminCode?: string;
}) {
  const db = loadDb();
  const admin = getEffectiveUser(db, params.adminUserId);
  if (admin.role !== 'admin') {
    throw new Error('Solo un Administrador puede gestionar roles administrativos.');
  }
  if (admin.id === params.targetUserId && params.newRole !== 'admin') {
    throw new Error('No puedes quitarte el rol de Administrador a ti mismo.');
  }
  const target = getEffectiveUser(db, params.targetUserId);
  if (isFounderUser(target) && params.newRole !== 'admin') {
    throw new Error('No se puede modificar ni degradar el rol de la cuenta Fundador / Administrador.');
  }
  if (params.newRole === 'admin' && target.role !== 'admin' && !isFounderUser(admin)) {
    consumeValidAdminServerCode(db, target, admin, params.adminCode ?? '');
  }
  target.role = params.newRole;

  appendAudit(
    db,
    admin,
    'cambiar_rol',
    'user',
    target.id,
    `Rol asignado: ${params.newRole}`
  );

  await dispatchNotificationToUser({
    db,
    targetUser: target,
    category: 'security',
    title: 'ESCRITOSIA – Actualización de permisos en tu cuenta',
    message: `Un administrador actualizó tu nivel de acceso en la plataforma a: ${params.newRole}.`,
    dedupeKey: `role:${target.id}:${params.newRole}:${Date.now()}`,
    mandatory: true,
  });

  saveDb(db);
  return toPublicAuthUser(db, target);
}
