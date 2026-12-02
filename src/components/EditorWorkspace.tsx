import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Download,
  EyeOff,
  Globe,
  HardDrive,
  History,
  ImagePlus,
  Lock,
  LogOut,
  Menu,
  Moon,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Send,
  Share2,
  Sun,
  Trash2,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import type {
  AgeRating,
  AuthUser,
  CommentPolicy,
  ContentWarningTag,
  DocumentFormatting,
  DocumentVisibility,
  EmbeddedImage,
  Folder,
  LibraryImage,
  LiteraryCategory,
  LiteraryDocument,
  PublishDestination,
} from '../types/escritosia';
import {PWAInstallButton} from './PWAInstallButton';
import {SyncStatusLabel} from './SyncStatusLabel';
import {
  getPostShareUrl,
  publishDocumentToSharedCloud,
  updatePublishedPostInSharedCloud,
} from '../services/sharedCloudService';
import {isBackendAvailable, safeFetchJson} from '../utils/apiClient';

const CONTENT_WARNING_OPTIONS: ContentWarningTag[] = [
  'Violencia',
  'Lenguaje explícito',
  'Contenido sexual adulto',
  'Abuso y maltrato',
  'Autolesiones',
  'Suicidio',
  'Drogas y alcohol',
  'Discriminación',
  'Muerte y duelo',
  'Terror y situaciones perturbadoras',
];

const LITERARY_CATEGORY_OPTIONS: LiteraryCategory[] = [
  'Escrito',
  'Poema',
  'Reflexión',
  'Cuento',
  'Ensayo',
  'Novela',
  'Carta',
];

interface EditorWorkspaceProps {
  authToken: string;
  currentUser: AuthUser;
  authorName: string;
  documents: LiteraryDocument[];
  sharedDocs: LiteraryDocument[];
  folders: Folder[];
  images: LibraryImage[];
  activeDocId: string | null;
  isOnline: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSelectDoc: (docId: string) => void;
  onCreateDoc: (folderId?: string | null) => Promise<void>;
  onUpdateDoc: (
    docId: string,
    patch: Partial<
      Pick<
        LiteraryDocument,
        | 'title'
        | 'content'
        | 'folderId'
        | 'formatting'
        | 'embeddedImages'
        | 'coverImageId'
        | 'backgroundImageId'
        | 'visibility'
        | 'publishDestination'
        | 'literaryCategory'
        | 'commentPolicy'
        | 'ageRating'
        | 'contentWarnings'
        | 'archived'
      >
    >
  ) => void;
  onApplyServerDoc: (doc: LiteraryDocument) => Promise<void>;
  onUpdateSharedDoc: (
    ownerUserId: string,
    docId: string,
    title: string,
    content: string
  ) => Promise<{ok: boolean; error?: string; document?: LiteraryDocument}>;
  onDeleteDoc: (docId: string) => Promise<void>;
  onToggleDocOffline: (docId: string) => Promise<void>;
  onOpenAIStudio: () => void;
  onOpenQuoteCard: () => void;
  onOpenVersionHistory: (tab: 'conflict' | 'history') => void;
  onRetrySync: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  authToken,
  currentUser,
  authorName,
  documents,
  sharedDocs,
  folders,
  images,
  activeDocId,
  isOnline,
  darkMode,
  onToggleDarkMode,
  onSelectDoc,
  onCreateDoc,
  onUpdateDoc,
  onApplyServerDoc,
  onUpdateSharedDoc,
  onDeleteDoc,
  onToggleDocOffline,
  onOpenAIStudio,
  onOpenQuoteCard,
  onOpenVersionHistory,
  onRetrySync,
  onSignOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Collaborative selection state
  const [selectedSharedKey, setSelectedSharedKey] = useState<{
    ownerUserId: string;
    docId: string;
  } | null>(null);
  const [sharedDraftTitle, setSharedDraftTitle] = useState('');
  const [sharedDraftContent, setSharedDraftContent] = useState('');
  const [savingShared, setSavingShared] = useState(false);
  const [sharedMsg, setSharedMsg] = useState<string | null>(null);

  // Publish, Privacy & Collaborators drawer state
  const [showPublishPanel, setShowPublishPanel] = useState(false);
  const [pubDestination, setPubDestination] = useState<PublishDestination>('none');
  const [pubCategory, setPubCategory] = useState<LiteraryCategory>('Escrito');
  const [pubVisibility, setPubVisibility] = useState<DocumentVisibility>('private');
  const [pubCommentPolicy, setPubCommentPolicy] = useState<CommentPolicy>('everyone');
  const [pubAgeRating, setPubAgeRating] = useState<AgeRating>('ATP');
  const [pubWarnings, setPubWarnings] = useState<ContentWarningTag[]>([]);
  const [pubArchived, setPubArchived] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<string | null>(null);
  const [showQuickPublishMenu, setShowQuickPublishMenu] = useState(false);
  const [confirmDeleteInMenu, setConfirmDeleteInMenu] = useState(false);
  const [quickShareFeedback, setQuickShareFeedback] = useState<string | null>(null);

  const [collabEmail, setCollabEmail] = useState('');
  const [collabRole, setCollabRole] = useState<'editor' | 'lector'>('editor');
  const [collabFeedback, setCollabFeedback] = useState<string | null>(null);

  const activeSharedDoc = useMemo(() => {
    if (!selectedSharedKey) return null;
    return (
      sharedDocs.find(
        (d) => d.ownerUserId === selectedSharedKey.ownerUserId && d.id === selectedSharedKey.docId
      ) ?? null
    );
  }, [sharedDocs, selectedSharedKey]);

  const ownActiveDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null,
    [documents, activeDocId]
  );

  const activeDoc = activeSharedDoc ?? ownActiveDoc;

  useEffect(() => {
    if (activeSharedDoc) {
      setSharedDraftTitle(activeSharedDoc.title);
      setSharedDraftContent(activeSharedDoc.content);
      setSharedMsg(null);
      setShowPublishPanel(false);
      setShowQuickPublishMenu(false);
    }
  }, [activeSharedDoc]);

  useEffect(() => {
    if (!ownActiveDoc || activeSharedDoc) return;
    setPubDestination(ownActiveDoc.publishDestination ?? 'none');
    setPubCategory(ownActiveDoc.literaryCategory ?? 'Escrito');
    setPubVisibility(
      ownActiveDoc.visibility ?? currentUser.privacySettings.defaultPostVisibility ?? 'private'
    );
    setPubCommentPolicy(
      ownActiveDoc.commentPolicy ?? currentUser.privacySettings.allowCommentsFrom ?? 'everyone'
    );
    setPubAgeRating(ownActiveDoc.ageRating ?? 'ATP');
    setPubWarnings(ownActiveDoc.contentWarnings ?? []);
    setPubArchived(Boolean(ownActiveDoc.archived));
    setPublishFeedback(null);
    setCollabFeedback(null);
    setShowQuickPublishMenu(false);
    setConfirmDeleteInMenu(false);
    setQuickShareFeedback(null);
  }, [ownActiveDoc?.id, activeSharedDoc, currentUser.privacySettings]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (folderFilter !== 'all' && doc.folderId !== folderFilter) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) || doc.content.toLowerCase().includes(q)
      );
    });
  }, [documents, folderFilter, searchQuery]);

  const coverImage = activeDoc?.coverImageId
    ? images.find((img) => img.id === activeDoc.coverImageId) ?? null
    : null;
  const backgroundImage = activeDoc?.backgroundImageId
    ? images.find((img) => img.id === activeDoc.backgroundImageId) ?? null
    : null;

  const stats = useMemo(() => {
    if (!activeDoc) return {words: 0, chars: 0, minutes: 0};
    const text = activeSharedDoc ? sharedDraftContent : activeDoc.content;
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = text.length;
    const minutes = Math.max(1, Math.ceil(words / 200));
    return {words, chars, minutes};
  }, [activeDoc, activeSharedDoc, sharedDraftContent]);

  const mySharedRole = useMemo(() => {
    if (!activeSharedDoc) return null;
    return (
      activeSharedDoc.collaborators?.find((c) => c.userId === currentUser.id)?.role ?? 'lector'
    );
  }, [activeSharedDoc, currentUser.id]);

  const isActivelyPublished = Boolean(
    ownActiveDoc &&
      !ownActiveDoc.archived &&
      ownActiveDoc.publishDestination &&
      ownActiveDoc.publishDestination !== 'none' &&
      (ownActiveDoc.visibility === 'public' || ownActiveDoc.visibility === 'followers')
  );

  const resolvedPublishedPostId = ownActiveDoc
    ? ownActiveDoc.publishedPostId || `post-shared-${ownActiveDoc.id}`
    : null;

  const showTempQuickFeedback = (msg: string) => {
    setQuickShareFeedback(msg);
    window.setTimeout(() => {
      setQuickShareFeedback((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  const handleQuickPublish = async () => {
    if (!ownActiveDoc) return;
    setPublishing(true);
    setPublishFeedback(null);
    try {
      const targetDest: PublishDestination =
        ownActiveDoc.publishDestination && ownActiveDoc.publishDestination !== 'none'
          ? ownActiveDoc.publishDestination
          : pubDestination !== 'none'
            ? pubDestination
            : 'muro';
      const targetVisibility: DocumentVisibility =
        currentUser.ageBracket === 'under-13' ? 'followers' : 'public';
      const targetCategory: LiteraryCategory = pubCategory || ownActiveDoc.literaryCategory || 'Escrito';
      const targetCommentPolicy: CommentPolicy =
        ownActiveDoc.commentPolicy ?? currentUser.privacySettings.allowCommentsFrom ?? 'everyone';
      const targetAgeRating: AgeRating = ownActiveDoc.ageRating ?? 'ATP';
      const targetWarnings: ContentWarningTag[] = ownActiveDoc.contentWarnings ?? [];

      if (isOnline && (await isBackendAvailable())) {
        await onRetrySync().catch(() => {});
      }

      const resolvedCoverUrl = ownActiveDoc.coverImageId
        ? images.find((img) => img.id === ownActiveDoc.coverImageId)?.url ?? null
        : null;

      const docSnapshot: LiteraryDocument = {
        ...ownActiveDoc,
        publishDestination: targetDest,
        literaryCategory: targetCategory,
        visibility: targetVisibility,
        commentPolicy: targetCommentPolicy,
        ageRating: targetAgeRating,
        contentWarnings: targetWarnings,
        archived: false,
        localUpdatedAt: new Date().toISOString(),
      };

      const pubRes = await publishDocumentToSharedCloud({
        authToken,
        currentUser,
        doc: docSnapshot,
        coverImageUrl: resolvedCoverUrl,
        destination: targetDest,
        literaryCategory: targetCategory,
        visibility: targetVisibility,
        commentPolicy: targetCommentPolicy,
        ageRating: targetAgeRating,
        contentWarnings: targetWarnings,
        archived: false,
        isOnline,
      });

      if (!pubRes.ok) {
        showTempQuickFeedback(pubRes.error || 'No se pudo publicar el escrito.');
        return;
      }

      if (pubRes.document) {
        await onApplyServerDoc({
          ...pubRes.document,
          syncStatus: pubRes.source === 'local' ? 'local-saved' : 'synced',
        });
      }

      setPubDestination(targetDest);
      setPubVisibility(targetVisibility);
      setPubCategory(targetCategory);
      setPubArchived(false);
      setShowQuickPublishMenu(false);
      showTempQuickFeedback('✓ Publicado en Explorar y Muro');
    } catch (err) {
      showTempQuickFeedback(err instanceof Error ? err.message : 'Error al publicar.');
    } finally {
      setPublishing(false);
    }
  };

  const handleQuickUnpublish = async () => {
    if (!ownActiveDoc) return;
    setPublishing(true);
    try {
      const resolvedCoverUrl = ownActiveDoc.coverImageId
        ? images.find((img) => img.id === ownActiveDoc.coverImageId)?.url ?? null
        : null;

      const pubRes = await publishDocumentToSharedCloud({
        authToken,
        currentUser,
        doc: {
          ...ownActiveDoc,
          publishDestination: 'none',
          visibility: 'private',
          archived: false,
          localUpdatedAt: new Date().toISOString(),
        },
        coverImageUrl: resolvedCoverUrl,
        destination: 'none',
        literaryCategory: pubCategory,
        visibility: 'private',
        commentPolicy: pubCommentPolicy,
        ageRating: pubAgeRating,
        contentWarnings: pubWarnings,
        archived: false,
        isOnline,
      });

      if (pubRes.ok && pubRes.document) {
        await onApplyServerDoc({
          ...pubRes.document,
          syncStatus: pubRes.source === 'local' ? 'local-saved' : 'synced',
        });
        setPubDestination('none');
        setPubVisibility('private');
        setPubArchived(false);
        setShowQuickPublishMenu(false);
        setConfirmDeleteInMenu(false);
        setPublishFeedback('Obra despublicada. Ahora es un borrador privado en tu bóveda.');
        showTempQuickFeedback('✓ Pasado a privado');
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyPublishedLink = async () => {
    if (!resolvedPublishedPostId) return;
    const url = getPostShareUrl(resolvedPublishedPostId);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setShowQuickPublishMenu(false);
      showTempQuickFeedback('✓ Enlace copiado');
    } catch {
      setShowQuickPublishMenu(false);
      showTempQuickFeedback(url);
    }
  };

  const handlePublishSettingsSave = async () => {
    if (!ownActiveDoc) return;
    setPublishing(true);
    setPublishFeedback(null);
    try {
      // 1. Flush pending draft changes only if Express backend is available
      if (isOnline && (await isBackendAvailable())) {
        onUpdateDoc(ownActiveDoc.id, {
          publishDestination: pubDestination,
          literaryCategory: pubCategory,
          visibility: pubVisibility,
          commentPolicy: pubCommentPolicy,
          ageRating: pubAgeRating,
          contentWarnings: pubWarnings,
          archived: pubArchived,
        });
        await onRetrySync().catch(() => {});
      }

      const resolvedCoverUrl = ownActiveDoc.coverImageId
        ? images.find((img) => img.id === ownActiveDoc.coverImageId)?.url ?? null
        : null;

      const docSnapshot: LiteraryDocument = {
        ...ownActiveDoc,
        publishDestination: pubDestination,
        literaryCategory: pubCategory,
        visibility: pubVisibility,
        commentPolicy: pubCommentPolicy,
        ageRating: pubAgeRating,
        contentWarnings: pubWarnings,
        archived: pubArchived,
        localUpdatedAt: new Date().toISOString(),
      };

      // 2. Publish or unpublish across unified shared persistence (Express API -> Cloud DB -> Browser IndexedDB/localStorage)
      const pubRes = await publishDocumentToSharedCloud({
        authToken,
        currentUser,
        doc: docSnapshot,
        coverImageUrl: resolvedCoverUrl,
        destination: pubDestination,
        literaryCategory: pubCategory,
        visibility: pubVisibility,
        commentPolicy: pubCommentPolicy,
        ageRating: pubAgeRating,
        contentWarnings: pubWarnings,
        archived: pubArchived,
        isOnline,
      });

      if (!pubRes.ok) {
        setPublishFeedback(pubRes.error || 'No se pudo aplicar la configuración de publicación.');
        return;
      }

      if (pubRes.document) {
        await onApplyServerDoc({
          ...pubRes.document,
          syncStatus: pubRes.source === 'local' ? 'local-saved' : 'synced',
        });
      }

      const isShared =
        pubDestination !== 'none' &&
        (pubVisibility === 'public' || pubVisibility === 'followers') &&
        !pubArchived;

      if (!isShared) {
        setPublishFeedback('Configuración de visibilidad y privacidad guardada en tu bóveda.');
      } else if (pubRes.source === 'cloud' || pubRes.source === 'server') {
        setPublishFeedback(
          `Publicado como ${pubCategory} en ${pubDestination === 'muro' ? 'Muro' : 'Rincón'} y «Explorar / Lecturas Públicas» (${pubAgeRating}). Sincronizado en la nube para todos los lectores.`
        );
      } else {
        setPublishFeedback(
          `Publicado como ${pubCategory} en ${pubDestination === 'muro' ? 'Muro' : 'Rincón'} y en «Explorar / Lecturas Públicas». Guardado temporalmente hasta recuperar conexión.`
        );
      }
    } catch (err) {
      setPublishFeedback(err instanceof Error ? err.message : 'Error al guardar publicación.');
    } finally {
      setPublishing(false);
    }
  };

  const handleCollaboratorAction = async (
    email: string,
    role: 'editor' | 'lector',
    action: 'add' | 'remove'
  ) => {
    if (!ownActiveDoc) return;
    setCollabFeedback(null);
    try {
      // 1. Update collaborators in local memory & vault immediately
      const existing = ownActiveDoc.collaborators ?? [];
      const normalized = email.trim().toLowerCase();
      let nextCollabs: NonNullable<LiteraryDocument['collaborators']> = [];

      if (action === 'add') {
        nextCollabs = existing.filter((c) => (c.email || '').toLowerCase() !== normalized);
        nextCollabs.push({
          userId: `collab-${crypto.randomUUID().slice(0, 8)}`,
          authorName: email.split('@')[0] || email,
          email: normalized,
          role,
          addedAt: new Date().toISOString(),
        });
      } else {
        nextCollabs = existing.filter((c) => (c.email || '').toLowerCase() !== normalized);
      }

      const locallyUpdatedDoc: LiteraryDocument = {
        ...ownActiveDoc,
        collaborators: nextCollabs,
        localUpdatedAt: new Date().toISOString(),
      };
      await onApplyServerDoc(locallyUpdatedDoc);

      // 2. Sync collaborators to Supabase / Express backend
      if (isOnline) {
        try {
          await onRetrySync().catch(() => {});
          if (
            !locallyUpdatedDoc.archived &&
            locallyUpdatedDoc.publishDestination &&
            locallyUpdatedDoc.publishDestination !== 'none' &&
            (locallyUpdatedDoc.visibility === 'public' ||
              locallyUpdatedDoc.visibility === 'followers')
          ) {
            const coverUrl = locallyUpdatedDoc.coverImageId
              ? images.find((img) => img.id === locallyUpdatedDoc.coverImageId)?.url ?? null
              : null;
            await updatePublishedPostInSharedCloud({
              authToken,
              currentUser,
              doc: locallyUpdatedDoc,
              coverImageUrl: coverUrl,
              isOnline,
            });
          }
          if (await isBackendAvailable()) {
            const result = await safeFetchJson<{document?: LiteraryDocument}>(
              `/api/documents/${ownActiveDoc.id}/collaborators`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${authToken}`,
                },
                body: JSON.stringify({targetEmail: email, role, action}),
              }
            );
            if (result.ok && result.data?.document) {
              await onApplyServerDoc(result.data.document);
            }
          }
        } catch {
          // Retain saved collaborator state
        }
      }

      if (action === 'add') {
        setCollabEmail('');
        setCollabFeedback('Colaborador registrado y coautoría guardada.');
      } else {
        setCollabFeedback('Acceso de colaborador revocado.');
      }
    } catch (err) {
      setCollabFeedback(err instanceof Error ? err.message : 'Error con colaboradores.');
    }
  };

  const updateFormatting = (patch: Partial<DocumentFormatting>) => {
    if (!activeDoc) return;
    onUpdateDoc(activeDoc.id, {
      formatting: {...activeDoc.formatting, ...patch},
    });
  };

  const updateEmbeddedImage = (
    embId: string,
    patch: Partial<Pick<EmbeddedImage, 'size' | 'align' | 'caption'>>
  ) => {
    if (!activeDoc) return;
    const next = activeDoc.embeddedImages.map((item) =>
      item.id === embId ? {...item, ...patch} : item
    );
    onUpdateDoc(activeDoc.id, {embeddedImages: next});
  };

  const removeEmbeddedImage = (embId: string) => {
    if (!activeDoc) return;
    onUpdateDoc(activeDoc.id, {
      embeddedImages: activeDoc.embeddedImages.filter((item) => item.id !== embId),
    });
  };

  const isLockedCloudOnly = Boolean(activeDoc?.cloudOnly && !activeDoc?.downloadedOffline);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-[#D6C8AF] dark:border-zinc-800 space-y-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar escritos..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
          />
        </div>

        <select
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value)}
          aria-label="Filtrar por carpeta"
          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100"
        >
          <option value="all">Todas las carpetas ({documents.length})</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#D6C8AF]/70 dark:divide-zinc-800/70">
        {filteredDocs.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
            No se encontraron escritos con ese filtro.
          </div>
        ) : (
          filteredDocs.map((doc) => {
            const isSelected = activeDoc?.id === doc.id;
            const folderName = folders.find((f) => f.id === doc.folderId)?.name ?? 'Sin carpeta';
            const wc = doc.content.trim() ? doc.content.trim().split(/\s+/).length : 0;

            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => {
                  setSelectedSharedKey(null);
                  onSelectDoc(doc.id);
                  setMobileSidebarOpen(false);
                }}
                className={`w-full text-left px-4 py-3.5 transition ${
                  isSelected && !activeSharedDoc
                    ? 'bg-[#FAF4E8] dark:bg-zinc-900'
                    : 'hover:bg-[#E8DCC6]/60 dark:hover:bg-zinc-900/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3
                    className={`font-editorial text-lg leading-snug line-clamp-1 ${
                      isSelected && !activeSharedDoc
                        ? 'font-semibold text-[#1E40AF] dark:text-blue-400'
                        : 'font-medium text-[#18181B] dark:text-zinc-100'
                    }`}
                  >
                    {doc.title || 'Sin título'}
                  </h3>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="truncate max-w-[110px]">{folderName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-metrics">{wc} pal.</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {doc.publishDestination && doc.publishDestination !== 'none' && !doc.archived
                      ? doc.publishDestination === 'muro'
                        ? 'Muro'
                        : 'Rincón'
                      : doc.syncStatus === 'synced'
                        ? doc.downloadedOffline
                          ? 'Nube y local'
                          : 'En la nube'
                        : doc.downloadedOffline
                          ? 'Local'
                          : 'Solo red'}
                  </span>
                </div>
                <div className="mt-1.5">
                  <SyncStatusLabel status={doc.syncStatus} compact />
                </div>
              </button>
            );
          })
        )}

        {sharedDocs.length > 0 && (
          <div className="pt-2">
            <div className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 bg-[#E8DCC6]/80 dark:bg-zinc-900/80 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>Escritos colaborativos ({sharedDocs.length})</span>
            </div>
            {sharedDocs.map((sdoc) => {
              const isSharedSelected =
                activeSharedDoc?.ownerUserId === sdoc.ownerUserId && activeSharedDoc?.id === sdoc.id;
              const role =
                sdoc.collaborators?.find((c) => c.userId === currentUser.id)?.role ?? 'lector';
              return (
                <button
                  key={`${sdoc.ownerUserId}:${sdoc.id}`}
                  type="button"
                  onClick={() => {
                    if (sdoc.ownerUserId) {
                      setSelectedSharedKey({ownerUserId: sdoc.ownerUserId, docId: sdoc.id});
                      setMobileSidebarOpen(false);
                    }
                  }}
                  className={`w-full text-left px-4 py-3 transition border-t border-[#D6C8AF]/60 dark:border-zinc-800/60 ${
                    isSharedSelected
                      ? 'bg-[#FAF4E8] dark:bg-zinc-900'
                      : 'hover:bg-[#E8DCC6]/60 dark:hover:bg-zinc-900/50'
                  }`}
                >
                  <h4
                    className={`font-editorial text-base line-clamp-1 ${
                      isSharedSelected
                        ? 'font-semibold text-[#1E40AF] dark:text-blue-400'
                        : 'font-medium text-[#18181B] dark:text-zinc-100'
                    }`}
                  >
                    {sdoc.title || 'Sin título'}
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    De {sdoc.ownerAuthorName ?? 'Autor'} · {role === 'editor' ? 'Editor' : 'Lector'}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-[#D6C8AF] dark:border-zinc-800 space-y-2.5 bg-[#E8DCC6]/50 dark:bg-zinc-950/80">
        <button
          type="button"
          onClick={() => void onCreateDoc(folderFilter === 'all' ? null : folderFilter)}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nuevo borrador</span>
        </button>
        <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 pt-1">
          <span className="truncate">{authorName}</span>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
          >
            <LogOut className="w-3 h-3" />
            <span>Salir</span>
          </button>
        </div>
        <div className="flex items-center justify-center">
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-1 min-h-[calc(100vh-4rem)] relative">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-76 shrink-0 flex-col border-r border-[#D6C8AF] dark:border-zinc-800 bg-[#E8DCC6] dark:bg-zinc-950">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-76 max-w-[85vw] bg-[#E8DCC6] dark:bg-zinc-950 h-full border-r border-[#D6C8AF] dark:border-zinc-800 flex flex-col">
            <div className="px-4 py-3 border-b border-[#D6C8AF] dark:border-zinc-800 flex items-center justify-between">
              <span className="font-editorial text-lg font-semibold text-[#18181B] dark:text-zinc-100">
                Tus escritos
              </span>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300"
                aria-label="Cerrar lista"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{sidebarContent}</div>
          </div>
          <button
            type="button"
            aria-label="Cerrar fondo"
            onClick={() => setMobileSidebarOpen(false)}
            className="flex-1 bg-black/40"
          />
        </div>
      )}

      {/* Main Editor Canvas */}
      <main className="flex-1 relative flex flex-col overflow-y-auto bg-[#F2E9D8] dark:bg-[#111214]">
        {backgroundImage && (
          <div className="pointer-events-none fixed inset-0 z-0 opacity-20 dark:opacity-15">
            <img
              src={backgroundImage.url}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {activeDoc ? (
          <div className="relative z-10 flex-1 flex flex-col">
            {/* Compact Editor Toolbar */}
            <div className="border-b border-[#D6C8AF] dark:border-zinc-800 bg-[#F2E9D8]/95 dark:bg-[#111214]/95 backdrop-blur-sm px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg"
                >
                  <Menu className="w-3.5 h-3.5" />
                  <span>Escritos</span>
                </button>

                <select
                  value={activeDoc.folderId ?? ''}
                  onChange={(e) =>
                    onUpdateDoc(activeDoc.id, {
                      folderId: e.target.value || null,
                    })
                  }
                  aria-label="Carpeta del escrito"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 max-w-[160px]"
                >
                  <option value="">Sin carpeta</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
                  <button
                    type="button"
                    onClick={() => updateFormatting({fontFamily: 'serif'})}
                    className={`px-2.5 py-1 text-xs rounded-md transition whitespace-nowrap ${
                      activeDoc.formatting.fontFamily === 'serif'
                        ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm font-medium'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    Literaria
                  </button>
                  <button
                    type="button"
                    onClick={() => updateFormatting({fontFamily: 'sans'})}
                    className={`px-2.5 py-1 text-xs rounded-md transition whitespace-nowrap ${
                      activeDoc.formatting.fontFamily === 'sans'
                        ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm font-medium'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    Moderna
                  </button>
                </div>

                <div className="hidden sm:flex items-center gap-1 border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg px-2 py-1 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      updateFormatting({
                        fontSize: Math.max(15, activeDoc.formatting.fontSize - 1),
                      })
                    }
                    className="px-1.5 hover:text-[#1E40AF] dark:hover:text-blue-400"
                    title="Reducir tamaño"
                  >
                    A-
                  </button>
                  <span className="font-metrics text-[11px] text-zinc-500 dark:text-zinc-400">
                    {activeDoc.formatting.fontSize}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateFormatting({
                        fontSize: Math.min(24, activeDoc.formatting.fontSize + 1),
                      })
                    }
                    className="px-1.5 hover:text-[#1E40AF] dark:hover:text-blue-400"
                    title="Aumentar tamaño"
                  >
                    A+
                  </button>
                </div>

                <select
                  value={String(activeDoc.formatting.lineHeight)}
                  onChange={(e) => updateFormatting({lineHeight: Number(e.target.value)})}
                  aria-label="Interlineado"
                  className="hidden md:block px-2 py-1.5 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 font-metrics"
                >
                  <option value="1.5">Interlineado 1.5</option>
                  <option value="1.75">Interlineado 1.75</option>
                  <option value="2">Interlineado 2.0</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!activeSharedDoc && (
                  <>
                    {/* Quick 1-click Publish / ✓ Published control */}
                    <div className="relative">
                      {!isActivelyPublished ? (
                        <button
                          type="button"
                          disabled={publishing}
                          onClick={() => void handleQuickPublish()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 disabled:opacity-50 transition whitespace-nowrap"
                          title="Publicar escrito directamente en Lecturas Públicas y Muro"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{publishing ? 'Publicando...' : 'Publicar'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={publishing}
                          onClick={() => {
                            setShowQuickPublishMenu((v) => !v);
                            setConfirmDeleteInMenu(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-lg hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 transition whitespace-nowrap"
                          title="Obra publicada · Opciones para compartir enlace, despublicar o eliminar"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>✓ Publicado</span>
                          <ChevronDown className="w-3 h-3" />
                        </button>
                      )}

                      {isActivelyPublished && showQuickPublishMenu && (
                        <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[#D6C8AF] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 shadow-lg py-1.5 z-30 text-xs">
                          <button
                            type="button"
                            onClick={() => void handleCopyPublishedLink()}
                            className="w-full text-left px-3.5 py-2 flex items-center gap-2 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                          >
                            <Share2 className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
                            <span>Compartir enlace del escrito</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowQuickPublishMenu(false);
                              setShowPublishPanel(true);
                            }}
                            className="w-full text-left px-3.5 py-2 flex items-center gap-2 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                          >
                            <Globe className="w-3.5 h-3.5" />
                            <span>Categoría y privacidad</span>
                          </button>

                          <button
                            type="button"
                            disabled={publishing}
                            onClick={() => void handleQuickUnpublish()}
                            className="w-full text-left px-3.5 py-2 flex items-center gap-2 text-amber-800 dark:text-amber-300 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Despublicar (pasar a privado)</span>
                          </button>

                          <div className="my-1 border-t border-[#D6C8AF] dark:border-zinc-800" />

                          {!confirmDeleteInMenu ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteInMenu(true)}
                              className="w-full text-left px-3.5 py-2 flex items-center gap-2 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Eliminar escrito</span>
                            </button>
                          ) : (
                            <div className="px-3.5 py-2 space-y-2 bg-rose-50/70 dark:bg-rose-950/30">
                              <p className="text-[11px] text-rose-800 dark:text-rose-200">
                                ¿Eliminar definitivamente este escrito?
                              </p>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowQuickPublishMenu(false);
                                    setConfirmDeleteInMenu(false);
                                    void onDeleteDoc(activeDoc.id);
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-medium bg-rose-700 text-white rounded"
                                >
                                  Sí, eliminar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteInMenu(false)}
                                  className="px-2.5 py-1 text-[11px] border border-[#C9B99C] dark:border-zinc-700 rounded"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {quickShareFeedback && (
                      <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 px-2 py-1 rounded bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 max-w-[200px] truncate">
                        {quickShareFeedback}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowPublishPanel((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg transition whitespace-nowrap ${
                        showPublishPanel || (activeDoc.publishDestination && activeDoc.publishDestination !== 'none')
                          ? 'border-[#1E40AF] text-[#1E40AF] dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/30 font-medium'
                          : 'border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800'
                      }`}
                    >
                      {activeDoc.visibility === 'public' || activeDoc.visibility === 'followers' ? (
                        <Globe className="w-3.5 h-3.5" />
                      ) : (
                        <Lock className="w-3.5 h-3.5" />
                      )}
                      <span>Publicar y privacidad</span>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenAIStudio}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Generar imagen con IA</span>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenQuoteCard}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <Quote className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Tarjeta de cita</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenVersionHistory(activeDoc.conflictRemote ? 'conflict' : 'history')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Versiones</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void onToggleDocOffline(activeDoc.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-lg transition whitespace-nowrap ${
                        activeDoc.downloadedOffline
                          ? 'border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                      }`}
                      title="Disponibilidad sin conexión"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">
                        {activeDoc.downloadedOffline ? 'Sin conexión' : 'Solo en línea'}
                      </span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                  aria-label="Cambiar modo oscuro o claro"
                  title={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                </button>

                {!activeSharedDoc && (
                  <button
                    type="button"
                    onClick={() => void onDeleteDoc(activeDoc.id)}
                    className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg"
                    aria-label="Eliminar escrito"
                    title="Eliminar escrito"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Publish, Privacy, Age Classification & Collaborators Drawer */}
            {!activeSharedDoc && showPublishPanel && (
              <div className="border-b border-[#D6C8AF] dark:border-zinc-800 bg-[#E8DCC6] dark:bg-zinc-950 px-4 sm:px-8 py-5">
                <div className="max-w-4xl mx-auto space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                        Publicación, clasificación por edad y coautoría
                      </h3>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        © {authorName} · Ley 11.723 — Conservás el 100 % de tus derechos de propiedad intelectual y podés editar, archivar o retirar tu obra en cualquier momento.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPublishPanel(false)}
                      className="text-xs text-zinc-500 hover:text-[#18181B] dark:hover:text-white"
                    >
                      Cerrar
                    </button>
                  </div>

                  {!isOnline && (
                    <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                      Estás sin conexión: tus escritos y publicaciones se guardan directamente en el almacenamiento compartido de tu navegador y se sincronizarán al reconectar.
                    </div>
                  )}

                  {activeDoc.moderationStatus && activeDoc.moderationStatus !== 'ok' && (
                    <div className="rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-900 dark:text-rose-200">
                      Estado de moderación de esta obra: <strong>{activeDoc.moderationStatus}</strong>.{' '}
                      {activeDoc.moderationNote || 'Revisa tus notificaciones y sanciones para más información o para apelar.'}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Categoría literaria
                      </label>
                      <select
                        value={pubCategory}
                        onChange={(e) => setPubCategory(e.target.value as LiteraryCategory)}
                        className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1.5 text-[#18181B] dark:text-zinc-100"
                      >
                        {LITERARY_CATEGORY_OPTIONS.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Destino
                      </label>
                      <select
                        value={pubDestination}
                        onChange={(e) => setPubDestination(e.target.value as PublishDestination)}
                        className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1.5 text-[#18181B] dark:text-zinc-100"
                      >
                        <option value="none">Solo borrador privado</option>
                        <option value="muro">Publicar en el Muro</option>
                        <option value="rincon">Publicar en el Rincón</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Visibilidad
                      </label>
                      <select
                        value={pubVisibility}
                        onChange={(e) => setPubVisibility(e.target.value as DocumentVisibility)}
                        className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1.5 text-[#18181B] dark:text-zinc-100"
                      >
                        <option value="private">Privado</option>
                        <option value="collaborators">Solo colaboradores</option>
                        <option value="followers">Solo seguidores</option>
                        {currentUser.ageBracket !== 'under-13' && (
                          <option value="public">Comunidad pública</option>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Comentarios
                      </label>
                      <select
                        value={pubCommentPolicy}
                        onChange={(e) => setPubCommentPolicy(e.target.value as CommentPolicy)}
                        className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1.5 text-[#18181B] dark:text-zinc-100"
                      >
                        {!currentUser.isMinor && <option value="everyone">Todos los lectores</option>}
                        <option value="followers">Solo seguidores</option>
                        <option value="none">Desactivados</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                        Clasificación por edad
                      </label>
                      <select
                        value={pubAgeRating}
                        onChange={(e) => setPubAgeRating(e.target.value as AgeRating)}
                        className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1.5 text-[#18181B] dark:text-zinc-100"
                      >
                        <option value="ATP">ATP (Todo público)</option>
                        <option value="13+">13+</option>
                        <option value="16+">16+</option>
                        {!currentUser.isMinor && <option value="18+">18+</option>}
                      </select>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Advertencias de contenido sensible (la clasificación es declarada por el autor como guía orientativa, no constituye verificación de identidad):
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-[11px] text-zinc-700 dark:text-zinc-300">
                      {CONTENT_WARNING_OPTIONS.map((tag) => {
                        const checked = pubWarnings.includes(tag);
                        return (
                          <label key={tag} className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setPubWarnings((prev) =>
                                  e.target.checked ? [...prev, tag] : prev.filter((item) => item !== tag)
                                )
                              }
                            />
                            <span>{tag}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pubArchived}
                        onChange={(e) => setPubArchived(e.target.checked)}
                      />
                      <span>Archivar obra (ocultar de los feeds públicos sin eliminar el manuscrito)</span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      {isActivelyPublished && (
                        <button
                          type="button"
                          disabled={publishing}
                          onClick={() => void handleQuickUnpublish()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Despublicar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={publishing}
                        onClick={() => void handlePublishSettingsSave()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{publishing ? 'Guardando...' : 'Aplicar configuración de publicación'}</span>
                      </button>
                    </div>
                  </div>

                  {publishFeedback && (
                    <p className="text-xs text-[#1E40AF] dark:text-blue-400">{publishFeedback}</p>
                  )}

                  {/* Collaborators */}
                  <div className="pt-4 border-t border-[#D6C8AF] dark:border-zinc-800 space-y-2.5">
                    <p className="text-xs font-semibold text-[#18181B] dark:text-zinc-100 flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Colaboradores y coautoría</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <input
                        type="email"
                        value={collabEmail}
                        onChange={(e) => setCollabEmail(e.target.value)}
                        placeholder="correo@autor.com"
                        className="flex-1 min-w-[200px] rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-3 py-1.5 text-[#18181B] dark:text-zinc-100"
                      />
                      <select
                        value={collabRole}
                        onChange={(e) => setCollabRole(e.target.value as 'editor' | 'lector')}
                        className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1.5 text-[#18181B] dark:text-zinc-100"
                      >
                        <option value="editor">Editor (puede escribir)</option>
                        <option value="lector">Lector (solo lectura)</option>
                      </select>
                      <button
                        type="button"
                        disabled={!collabEmail.trim()}
                        onClick={() => void handleCollaboratorAction(collabEmail, collabRole, 'add')}
                        className="px-3 py-1.5 font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg disabled:opacity-50"
                      >
                        Invitar
                      </button>
                    </div>

                    {collabFeedback && (
                      <p className="text-xs text-[#1E40AF] dark:text-blue-400">{collabFeedback}</p>
                    )}

                    {(ownActiveDoc?.collaborators?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {ownActiveDoc!.collaborators!.map((c) => (
                          <div
                            key={c.userId}
                            className="inline-flex items-center gap-2 rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 px-2.5 py-1 text-[11px]"
                          >
                            <span className="font-medium text-[#18181B] dark:text-zinc-100">
                              {c.authorName}
                            </span>
                            <span className="text-zinc-500 dark:text-zinc-400">({c.role})</span>
                            <button
                              type="button"
                              onClick={() => void handleCollaboratorAction(c.email, c.role, 'remove')}
                              className="text-rose-600 dark:text-rose-400 hover:underline"
                            >
                              Quitar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Shared Collaborative Doc Banner */}
            {activeSharedDoc && (
              <div className="bg-blue-50/80 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-900 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-blue-950 dark:text-blue-100">
                <div>
                  Escrito colaborativo de <strong>{activeSharedDoc.ownerAuthorName}</strong> · Tu permiso:{' '}
                  <strong>{mySharedRole === 'editor' ? 'Editor' : 'Lector (solo lectura)'}</strong>
                  {sharedMsg && <span className="ml-3 font-medium">· {sharedMsg}</span>}
                </div>
                <div className="flex items-center gap-2">
                  {mySharedRole === 'editor' && (
                    <button
                      type="button"
                      disabled={!isOnline || savingShared}
                      onClick={async () => {
                        if (!activeSharedDoc.ownerUserId) return;
                        setSavingShared(true);
                        setSharedMsg(null);
                        const result = await onUpdateSharedDoc(
                          activeSharedDoc.ownerUserId,
                          activeSharedDoc.id,
                          sharedDraftTitle,
                          sharedDraftContent
                        );
                        setSavingShared(false);
                        setSharedMsg(
                          result.ok
                            ? 'Cambios colaborativos guardados.'
                            : result.error || 'No se pudo guardar.'
                        );
                      }}
                      className="px-3 py-1 font-medium text-white bg-[#1E40AF] rounded-md disabled:opacity-50"
                    >
                      {savingShared ? 'Guardando...' : 'Guardar edición colaborativa'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedSharedKey(null)}
                    className="px-2.5 py-1 border border-blue-300 dark:border-blue-800 rounded-md"
                  >
                    Volver a mis escritos
                  </button>
                </div>
              </div>
            )}

            {/* Conflict Alert Banner */}
            {!activeSharedDoc && activeDoc.conflictRemote && (
              <div className="bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-rose-900 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Se detectó un conflicto entre tu borrador local y la versión guardada desde{' '}
                    <strong>{activeDoc.conflictRemote.deviceName}</strong>. Tus cambios siguen intactos.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenVersionHistory('conflict')}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800 whitespace-nowrap"
                >
                  Comparar y resolver
                </button>
              </div>
            )}

            {/* Manuscript Body */}
            <div className="flex-1 px-4 sm:px-10 py-8 sm:py-12">
              <div
                className={`mx-auto transition-all ${
                  activeDoc.formatting.measure === 'wide'
                    ? 'max-w-4xl'
                    : activeDoc.formatting.measure === 'narrow'
                      ? 'max-w-xl'
                      : 'max-w-2xl'
                } bg-[#FAF4E8]/95 dark:bg-zinc-900/95 rounded-2xl p-6 sm:p-10 border border-[#D6C8AF] dark:border-zinc-800 shadow-sm`}
              >
                {isLockedCloudOnly ? (
                  <div className="py-12 text-center space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-full bg-[#E8DCC6] dark:bg-zinc-800 flex items-center justify-center text-zinc-500 dark:text-zinc-400">
                      {isOnline ? <Download className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
                    </div>
                    <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                      {activeDoc.title}
                    </h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                      {isOnline
                        ? 'Este escrito reside únicamente en el servidor y aún no fue descargado para uso sin conexión.'
                        : 'Este escrito no fue descargado previamente en este dispositivo. Conéctate a internet para abrirlo o descargarlo.'}
                    </p>
                    {isOnline && (
                      <button
                        type="button"
                        onClick={() => void onToggleDocOffline(activeDoc.id)}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar para usar sin conexión</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-6">
                    {coverImage && (
                      <div className="flex flex-col sm:flex-row items-start sm:items-end gap-5 pb-6 border-b border-[#D6C8AF] dark:border-zinc-800">
                        <img
                          src={coverImage.url}
                          alt={`Portada de ${activeDoc.title}`}
                          referrerPolicy="no-referrer"
                          className="w-28 aspect-[3/4] object-cover rounded-lg border border-[#D6C8AF] dark:border-zinc-800 shadow-sm shrink-0"
                        />
                        <div className="space-y-1.5">
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Portada de la obra {coverImage.aiGenerated ? '· Generada con IA' : ''}
                          </span>
                          <p className="text-xs text-zinc-600 dark:text-zinc-300">
                            {coverImage.title}
                          </p>
                          <div className="flex items-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => onUpdateDoc(activeDoc.id, {coverImageId: null})}
                              className="text-xs text-rose-700 dark:text-rose-400 hover:underline"
                            >
                              Quitar portada
                            </button>
                            {backgroundImage && (
                              <button
                                type="button"
                                onClick={() => onUpdateDoc(activeDoc.id, {backgroundImageId: null})}
                                className="text-xs text-zinc-600 dark:text-zinc-400 hover:underline"
                              >
                                Quitar fondo
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {!coverImage && backgroundImage && (
                      <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 pb-2 border-b border-[#D6C8AF] dark:border-zinc-800">
                        <span>Fondo activo: {backgroundImage.title}</span>
                        <button
                          type="button"
                          onClick={() => onUpdateDoc(activeDoc.id, {backgroundImageId: null})}
                          className="text-rose-700 dark:text-rose-400 hover:underline"
                        >
                          Quitar fondo
                        </button>
                      </div>
                    )}

                    <input
                      type="text"
                      value={activeSharedDoc ? sharedDraftTitle : activeDoc.title}
                      readOnly={Boolean(activeSharedDoc && mySharedRole !== 'editor')}
                      onChange={(e) => {
                        if (activeSharedDoc) setSharedDraftTitle(e.target.value);
                        else onUpdateDoc(activeDoc.id, {title: e.target.value});
                      }}
                      placeholder="Título del escrito..."
                      className="w-full bg-transparent font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                    />

                    <textarea
                      value={activeSharedDoc ? sharedDraftContent : activeDoc.content}
                      readOnly={Boolean(activeSharedDoc && mySharedRole !== 'editor')}
                      onChange={(e) => {
                        if (activeSharedDoc) setSharedDraftContent(e.target.value);
                        else onUpdateDoc(activeDoc.id, {content: e.target.value});
                      }}
                      placeholder="Empieza a escribir despacio. Cada palabra se conserva primero en tu dispositivo..."
                      rows={14}
                      style={{
                        fontFamily:
                          activeDoc.formatting.fontFamily === 'serif'
                            ? 'var(--font-serif)'
                            : 'var(--font-sans)',
                        fontSize: `${activeDoc.formatting.fontSize}px`,
                        lineHeight: activeDoc.formatting.lineHeight,
                      }}
                      className="w-full bg-transparent text-[#18181B] dark:text-zinc-200 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none resize-y min-h-[320px]"
                    />

                    {activeDoc.embeddedImages.length > 0 && (
                      <div className="pt-6 border-t border-[#D6C8AF] dark:border-zinc-800 space-y-6">
                        <h3 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                          Ilustraciones insertadas en el escrito ({activeDoc.embeddedImages.length})
                        </h3>

                        <div className="space-y-6">
                          {activeDoc.embeddedImages.map((fig) => {
                            const widthClass =
                              fig.size === 'small'
                                ? 'max-w-[240px]'
                                : fig.size === 'medium'
                                  ? 'max-w-md'
                                  : 'w-full';
                            const alignClass =
                              fig.align === 'left'
                                ? 'mr-auto'
                                : fig.align === 'right'
                                  ? 'ml-auto'
                                  : 'mx-auto';

                            return (
                              <figure
                                key={fig.id}
                                className={`${widthClass} ${alignClass} rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#F2E9D8] dark:bg-zinc-950 p-3 space-y-2.5`}
                              >
                                <img
                                  src={fig.url}
                                  alt={fig.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full rounded-lg object-cover max-h-96"
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                  <span>
                                    {fig.aiGenerated ? 'Ilustración generada con IA' : 'Imagen del autor'}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <select
                                      value={fig.size}
                                      onChange={(e) =>
                                        updateEmbeddedImage(fig.id, {
                                          size: e.target.value as EmbeddedImage['size'],
                                        })
                                      }
                                      aria-label="Tamaño de ilustración"
                                      className="rounded border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 px-1.5 py-0.5 text-[11px]"
                                    >
                                      <option value="small">Pequeña</option>
                                      <option value="medium">Mediana</option>
                                      <option value="full">Completa</option>
                                    </select>
                                    <select
                                      value={fig.align}
                                      onChange={(e) =>
                                        updateEmbeddedImage(fig.id, {
                                          align: e.target.value as EmbeddedImage['align'],
                                        })
                                      }
                                      aria-label="Posición de ilustración"
                                      className="rounded border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 px-1.5 py-0.5 text-[11px]"
                                    >
                                      <option value="left">Izquierda</option>
                                      <option value="center">Centro</option>
                                      <option value="right">Derecha</option>
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => removeEmbeddedImage(fig.id)}
                                      className="px-1.5 py-0.5 text-rose-600 dark:text-rose-400 hover:underline"
                                    >
                                      Quitar
                                    </button>
                                  </div>
                                </div>
                                <input
                                  type="text"
                                  value={fig.caption}
                                  onChange={(e) =>
                                    updateEmbeddedImage(fig.id, {caption: e.target.value})
                                  }
                                  placeholder="Pie de ilustración opcional..."
                                  className="w-full text-xs text-zinc-600 dark:text-zinc-300 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 bg-transparent border-t border-[#D6C8AF]/60 dark:border-zinc-800 pt-2 focus:outline-none"
                                />
                              </figure>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Quiet Status Footer */}
            <footer className="border-t border-[#D6C8AF] dark:border-zinc-800 bg-[#F2E9D8]/95 dark:bg-[#111214]/95 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
              <div className="flex flex-wrap items-center gap-3 font-metrics">
                <span>{stats.words} palabras</span>
                <span aria-hidden="true">·</span>
                <span>{stats.chars} caracteres</span>
                <span aria-hidden="true">·</span>
                <span>{stats.minutes} min lectura</span>
              </div>

              <div className="flex items-center gap-3">
                <SyncStatusLabel
                  status={activeDoc.syncStatus}
                  errorText={activeDoc.syncError}
                />
                {activeDoc.syncStatus === 'sync-error' && (
                  <button
                    type="button"
                    onClick={() => void onRetrySync()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1E40AF] dark:text-blue-400 hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reintentar</span>
                  </button>
                )}
              </div>
            </footer>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <BookOpen className="w-10 h-10 text-zinc-400 dark:text-zinc-600" />
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Tu mesa de escritura está lista
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md">
              Crea un nuevo escrito para empezar a redactar con guardado automático local incluso sin conexión.
            </p>
            <button
              type="button"
              onClick={() => void onCreateDoc(null)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
            >
              Crear primer escrito
            </button>
          </div>
        )}
      </main>
    </div>
  );
};
