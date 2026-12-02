import {Check, ChevronDown, Scale, ShieldAlert, WifiOff} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {AccountSafetyHubView, type SafetySubTab} from './components/AccountSafetyHubView';
import {AIImageStudioModal} from './components/AIImageStudioModal';
import {AuthGate} from './components/AuthGate';
import {AppIcon} from './components/BrandAssets';
import {CommunityHubView} from './components/CommunityHubView';
import {ConflictResolverModal} from './components/ConflictResolverModal';
import {EditorWorkspace} from './components/EditorWorkspace';
import {ExplorePublicView} from './components/ExplorePublicView';
import {FoldersView} from './components/FoldersView';
import {LibraryView} from './components/LibraryView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {QuoteCardModal} from './components/QuoteCardModal';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {localDb} from './services/localDb';
import {
  getActiveSupabaseSession,
  signOutFromSupabase,
} from './services/authService';
import {getSupabaseClient, isSupabaseConfigured} from './services/supabaseClient';
import {
  removePublicAssetFromSharedCloud,
  removePublicFolderFromSharedCloud,
  removePublishedDocFromSharedCloud,
  setFolderVisibilityShared,
  setLibraryImageVisibilityShared,
  syncEditedPublishedDocInBrowserCache,
} from './services/sharedCloudService';
import {fetchInitialState, runSynchronization} from './services/syncEngine';
import {isBackendAvailable, safeFetchJson} from './utils/apiClient';
import type {
  AccountProfile,
  AuthUser,
  DocumentVersion,
  Folder,
  LibraryImage,
  LiteraryDocument,
} from './types/escritosia';

type AppTab = 'editor' | 'explore' | 'community' | 'folders' | 'library' | 'sync';

function getInitialDeepLinkPostId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('escrito');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function getInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem('escritosia_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function getInitialAuthSession(): {token: string; user: AuthUser} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem('escritosia_sesion') ||
      window.localStorage.getItem('escritosia_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.token === 'string' &&
      parsed.user &&
      typeof parsed.user.id === 'string'
    ) {
      return parsed;
    }
  } catch {
    // Ignore invalid JSON in localStorage
  }
  return null;
}

export default function App() {
  const browserOnline = useOnlineStatus();
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const effectivelyOnline = browserOnline && !simulatedOffline;

  // Authenticated session restored automatically from localStorage upon page load
  const [authSession, setAuthSession] = useState<{token: string; user: AuthUser} | null>(
    getInitialAuthSession
  );

  const [exploreDeepLinkPostId, setExploreDeepLinkPostId] = useState<string | null>(
    getInitialDeepLinkPostId
  );
  const [guestExploreMode, setGuestExploreMode] = useState<boolean>(() =>
    Boolean(getInitialDeepLinkPostId())
  );

  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    getInitialDeepLinkPostId() ? 'explore' : 'editor'
  );
  const [safetySubTab, setSafetySubTab] = useState<SafetySubTab>('sync');
  const [darkMode, setDarkMode] = useState<boolean>(getInitialDarkMode);
  const [loading, setLoading] = useState(false);

  const clearExploreDeepLink = useCallback(() => {
    setExploreDeepLinkPostId(null);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('escrito')) {
          url.searchParams.delete('escrito');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {
        // Ignore history errors
      }
    }
  }, []);

  const [account, setAccount] = useState<AccountProfile>({
    authorName: '',
    email: '',
    planLabel: 'Cuenta privada ESCRITOSIA',
    lastSyncAt: null,
  });
  const [deviceId, setDeviceId] = useState('dev-local');
  const [deviceName, setDeviceName] = useState('Taller principal');

  const [documents, setDocuments] = useState<LiteraryDocument[]>([]);
  const [sharedDocs, setSharedDocs] = useState<LiteraryDocument[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [images, setImages] = useState<LibraryImage[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncNotice, setLastSyncNotice] = useState<string | null>(null);

  const [aiModalContext, setAiModalContext] = useState<{
    mode: 'editor' | 'folder';
    folder?: Folder | null;
  } | null>(null);
  const [quoteModalState, setQuoteModalState] = useState<{
    doc: LiteraryDocument;
    initialImage?: LibraryImage | null;
  } | null>(null);
  const [versionModalState, setVersionModalState] = useState<{
    doc: LiteraryDocument;
    tab: 'conflict' | 'history';
  } | null>(null);

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasOnlineRef = useRef<boolean>(effectivelyOnline);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (mobileNavRef.current && !mobileNavRef.current.contains(e.target as Node)) {
        setMobileNavOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', darkMode ? '#111214' : '#F2E9D8');
    }
    try {
      window.localStorage.setItem('escritosia_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [darkMode]);

  // Restore and keep Supabase cloud auth session synchronized (including OAuth redirects)
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let mounted = true;
    void getActiveSupabaseSession().then((active) => {
      if (!mounted || !active) return;
      setGuestExploreMode(false);
      setAuthSession((prev) => {
        if (prev && prev.user.id === active.user.id && prev.token === active.token) {
          return prev;
        }
        return active;
      });
    });

    const {data: authSub} = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        setAuthSession(null);
        return;
      }
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session) {
        void getActiveSupabaseSession().then((active) => {
          if (!mounted || !active) return;
          setGuestExploreMode(false);
          setAuthSession(active);
        });
      }
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, []);

  // Keep active user session mirrored in localStorage
  useEffect(() => {
    if (authSession) {
      try {
        window.localStorage.setItem('escritosia_sesion', JSON.stringify(authSession));
        window.localStorage.setItem('escritosia_session', JSON.stringify(authSession));
      } catch {
        // Ignore quota failures
      }
    }
  }, [authSession]);

  // Keep the actively open document remembered so page refresh/swipe restores it directly
  useEffect(() => {
    if (activeDocId && authSession?.user.id) {
      try {
        window.localStorage.setItem(`escritosia_last_doc_${authSession.user.id}`, activeDocId);
      } catch {
        // Ignore
      }
    }
  }, [activeDocId, authSession?.user.id]);

  const refreshPendingCount = useCallback(async () => {
    const q = await localDb.getSyncQueue();
    setPendingCount(q.length);
  }, []);

  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const resyncRequestedRef = useRef(false);

  const performSync = useCallback(
    async (explicitToken?: string, explicitDeviceId?: string, explicitDeviceName?: string) => {
      const token = explicitToken ?? authSession?.token;
      if (!token || !effectivelyOnline) return;

      if (syncInFlightRef.current) {
        resyncRequestedRef.current = true;
        await syncInFlightRef.current;
        return;
      }

      const runPass = async () => {
        if (syncTimerRef.current) {
          clearTimeout(syncTimerRef.current);
          syncTimerRef.current = null;
        }
        setSyncing(true);
        try {
          do {
            resyncRequestedRef.current = false;
            setDocuments((prev) =>
              prev.map((d) =>
                d.syncStatus === 'pending-sync' || d.syncStatus === 'local-saved' || d.syncStatus === 'sync-error'
                  ? {...d, syncStatus: 'syncing'}
                  : d
              )
            );
            setFolders((prev) =>
              prev.map((f) =>
                f.syncStatus === 'pending-sync' || f.syncStatus === 'local-saved' || f.syncStatus === 'sync-error'
                  ? {...f, syncStatus: 'syncing'}
                  : f
              )
            );
            setImages((prev) =>
              prev.map((img) =>
                img.syncStatus === 'pending-sync' || img.syncStatus === 'local-saved' || img.syncStatus === 'sync-error'
                  ? {...img, syncStatus: 'syncing'}
                  : img
              )
            );

            const result = await runSynchronization({
              token,
              deviceId: explicitDeviceId ?? deviceId,
              deviceName: explicitDeviceName ?? deviceName,
            });

            setDocuments(result.documents);
            setFolders(result.folders);
            setImages(result.images);
            if (result.account) setAccount(result.account);
            await refreshPendingCount();

            if (result.conflictCount > 0) {
              setLastSyncNotice(
                `Sincronización pausada en ${result.conflictCount} escrito(s) con conflicto de versiones. Elige qué versión conservar.`
              );
            } else if (result.ok) {
              setLastSyncNotice(
                `Sincronización completada a las ${new Date(result.syncedAt ?? Date.now()).toLocaleTimeString('es-ES')}.`
              );
            } else if (result.error) {
              setLastSyncNotice(`No se pudo completar la sincronización: ${result.error}`);
            }
          } while (resyncRequestedRef.current);
        } finally {
          setSyncing(false);
          syncInFlightRef.current = null;
        }
      };

      const promise = runPass();
      syncInFlightRef.current = promise;
      await promise;
    },
    [authSession, effectivelyOnline, deviceId, deviceName, refreshPendingCount]
  );

  const refreshRemoteAccountAndShared = useCallback(
    async (explicitToken?: string) => {
      const token = explicitToken ?? authSession?.token;
      if (!token || !effectivelyOnline) return;
      if (!(await isBackendAvailable())) return;
      try {
        const [meRes, sharedRes] = await Promise.all([
          safeFetchJson<{user?: AuthUser}>('/api/auth/me', {
            headers: {Authorization: `Bearer ${token}`},
          }),
          safeFetchJson<{documents?: LiteraryDocument[]}>('/api/collaborative/docs', {
            headers: {Authorization: `Bearer ${token}`},
          }),
        ]);
        if (meRes.ok && meRes.data?.user) {
          setAuthSession((prev) => (prev ? {...prev, user: meRes.data!.user!} : prev));
        }
        if (sharedRes.ok && Array.isArray(sharedRes.data?.documents)) {
          setSharedDocs(sharedRes.data.documents);
        }
      } catch {
        // Ignore network errors while offline/reconnecting
      }
    },
    [authSession?.token, effectivelyOnline]
  );

  // Keep latest values in refs so workspace bootstrap does not cancel itself mid-load
  const authSessionRef = useRef(authSession);
  authSessionRef.current = authSession;
  const effectivelyOnlineRef = useRef(effectivelyOnline);
  effectivelyOnlineRef.current = effectivelyOnline;
  const performSyncRef = useRef(performSync);
  performSyncRef.current = performSync;
  const refreshRemoteRef = useRef(refreshRemoteAccountAndShared);
  refreshRemoteRef.current = refreshRemoteAccountAndShared;

  // Load private per-user workspace strictly after authentication
  const activeUserId = authSession?.user.id ?? null;
  useEffect(() => {
    const session = authSessionRef.current;
    if (!activeUserId || !session) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    localDb.setActiveUserScope(activeUserId);

    (async () => {
      const fallbackAccount: AccountProfile = {
        authorName: session.user.authorName,
        email: session.user.email,
        planLabel: 'Cuenta privada ESCRITOSIA',
        lastSyncAt: null,
      };

      try {
        let identity = {deviceId: 'dev-local', deviceName: 'Taller principal'};
        try {
          identity = await localDb.getOrCreateDeviceIdentity();
        } catch {
          // Fallback to in-memory device identity if IndexedDB is restricted
        }
        if (cancelled) return;
        setDeviceId(identity.deviceId);
        setDeviceName(identity.deviceName);

        const isOnlineNow = effectivelyOnlineRef.current;
        const initial = await fetchInitialState({
          isEffectivelyOnline: isOnlineNow,
          token: session.token,
          fallbackAccount,
        });
        if (cancelled) return;

        setAccount(initial.account);
        setDocuments(initial.documents);
        setFolders(initial.folders);
        setImages(initial.images);

        // Restore the specific active document that was open before reload/swipe, or default to first
        const savedLastDocId = window.localStorage.getItem(`escritosia_last_doc_${session.user.id}`);
        const foundSavedDoc = savedLastDocId
          ? initial.documents.find((d) => d.id === savedLastDocId)
          : null;
        setActiveDocId(foundSavedDoc ? foundSavedDoc.id : (initial.documents[0]?.id ?? null));

        try {
          await refreshPendingCount();
        } catch {
          // Ignore pending queue read failure
        }

        if (cancelled) return;
        setLoading(false);

        void refreshRemoteRef.current(session.token);

        try {
          const q = await localDb.getSyncQueue();
          if (effectivelyOnlineRef.current && q.length > 0) {
            void performSyncRef.current(session.token, identity.deviceId, identity.deviceName);
          }
        } catch {
          // Ignore queue check failure
        }
      } catch {
        if (!cancelled) {
          setAccount(fallbackAccount);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeUserId, refreshPendingCount]);

  // Auto-sync when connectivity returns
  useEffect(() => {
    if (authSession && !loading && effectivelyOnline && !wasOnlineRef.current) {
      void performSync();
      void refreshRemoteAccountAndShared();
    }
    wasOnlineRef.current = effectivelyOnline;
  }, [authSession, effectivelyOnline, loading, performSync, refreshRemoteAccountAndShared]);

  const scheduleAutoSync = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    if (!effectivelyOnline || !authSession) return;
    const delayMs = isSupabaseConfigured() ? 550 : 1200;
    syncTimerRef.current = setTimeout(() => {
      void performSync();
    }, delayMs);
  }, [effectivelyOnline, authSession, performSync]);

  const handleSignOut = async (purgeLocal: boolean) => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    await signOutFromSupabase();
    if (purgeLocal) {
      await localDb.purgePrivateLocalVault();
    }
    try {
      window.localStorage.removeItem('escritosia_sesion');
      window.localStorage.removeItem('escritosia_session');
      if (authSession?.user.id) {
        window.localStorage.removeItem(`escritosia_last_doc_${authSession.user.id}`);
      }
    } catch {
      // Ignore
    }
    localDb.clearActiveUserScope();
    setLoading(false);
    setAuthSession(null);
    setDocuments([]);
    setSharedDocs([]);
    setFolders([]);
    setImages([]);
    setActiveDocId(null);
    setPendingCount(0);
    setLastSyncNotice(null);
    setAiModalContext(null);
    setQuoteModalState(null);
    setVersionModalState(null);
    setSimulatedOffline(false);
    setActiveTab('editor');
    setSafetySubTab('sync');
  };

  if (!authSession) {
    if (guestExploreMode) {
      return (
        <ExplorePublicView
          currentUser={null}
          isOnline={effectivelyOnline}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          initialPostId={exploreDeepLinkPostId}
          onClearInitialPostId={clearExploreDeepLink}
          onBackToAuth={() => {
            clearExploreDeepLink();
            setGuestExploreMode(false);
          }}
        />
      );
    }

    return (
      <AuthGate
        isOnline={browserOnline}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={(session) => {
          setGuestExploreMode(false);
          setAuthSession(session);
        }}
        onOpenExplore={() => setGuestExploreMode(true)}
      />
    );
  }

  const handleCreateDoc = async (folderId: string | null = null) => {
    const now = new Date().toISOString();
    const newDoc: LiteraryDocument = {
      id: `doc-${crypto.randomUUID().slice(0, 8)}`,
      title: 'Nuevo escrito sin título',
      content: '',
      folderId,
      formatting: {
        fontFamily: 'serif',
        fontSize: 19,
        lineHeight: 1.75,
        measure: 'standard',
      },
      coverImageId: null,
      backgroundImageId: null,
      embeddedImages: [],
      downloadedOffline: true,
      cloudOnly: false,
      version: 0,
      baseVersion: 0,
      localUpdatedAt: now,
      serverUpdatedAt: null,
      lastEditedDevice: deviceName,
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
      history: [],
    };

    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocId(newDoc.id);
    setActiveTab('editor');
    await localDb.saveDocument(newDoc);
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'document',
      action: 'upsert',
      entityId: newDoc.id,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleUpdateDoc = (docId: string, patch: Partial<LiteraryDocument>) => {
    const targetDoc = documents.find((d) => d.id === docId);
    if (!targetDoc) return;

    const now = new Date().toISOString();
    const updatedDoc: LiteraryDocument = {
      ...targetDoc,
      ...patch,
      localUpdatedAt: now,
      lastEditedDevice: deviceName,
      syncStatus: targetDoc.conflictRemote
        ? 'conflict'
        : effectivelyOnline
          ? 'pending-sync'
          : 'local-saved',
    };

    setDocuments((prev) => prev.map((doc) => (doc.id === docId ? updatedDoc : doc)));

    void localDb.saveDocument(updatedDoc);
    const resolvedCoverUrl = updatedDoc.coverImageId
      ? images.find((img) => img.id === updatedDoc.coverImageId)?.url ?? null
      : null;
    syncEditedPublishedDocInBrowserCache(updatedDoc, authSession.user, resolvedCoverUrl);
    void localDb
      .enqueueMutation({
        mutationId: crypto.randomUUID(),
        entityType: 'document',
        action: 'upsert',
        entityId: docId,
        payload: null,
        queuedAt: now,
      })
      .then(refreshPendingCount);
    scheduleAutoSync();
  };

  const handleDeleteDoc = async (docId: string) => {
    const now = new Date().toISOString();
    const target = documents.find((d) => d.id === docId);
    setDocuments((prev) => {
      const remaining = prev.filter((d) => d.id !== docId);
      if (activeDocId === docId) {
        setActiveDocId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
    await localDb.deleteDocument(docId);
    if (
      target &&
      (target.publishedPostId || (target.publishDestination && target.publishDestination !== 'none'))
    ) {
      void removePublishedDocFromSharedCloud({
        docId,
        publishedPostId: target.publishedPostId,
        isOnline: effectivelyOnline,
      });
    }
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'document',
      action: 'delete',
      entityId: docId,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleToggleDocOffline = async (docId: string) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    const nextOffline = !target.downloadedOffline;

    const updated: LiteraryDocument = {
      ...target,
      downloadedOffline: nextOffline,
      cloudOnly: !nextOffline && target.cloudOnly,
    };

    setDocuments((prev) => prev.map((d) => (d.id === docId ? updated : d)));
    await localDb.saveDocument(updated);

    if (nextOffline && target.coverImageId) {
      const cover = images.find((i) => i.id === target.coverImageId);
      if (cover?.url) void localDb.cacheMediaUrl(cover.url);
    }
  };

  const handleCreateFolder = async (name: string, description: string) => {
    const now = new Date().toISOString();
    const newFolder: Folder = {
      id: `folder-${crypto.randomUUID().slice(0, 8)}`,
      name,
      description,
      coverImageId: null,
      downloadedOffline: true,
      version: 0,
      baseVersion: 0,
      updatedAt: now,
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
    };
    setFolders((prev) => [...prev, newFolder]);
    await localDb.saveFolder(newFolder);
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'folder',
      action: 'upsert',
      entityId: newFolder.id,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleDeleteFolder = async (folderId: string) => {
    const now = new Date().toISOString();
    const target = folders.find((f) => f.id === folderId);
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    setDocuments((prev) =>
      prev.map((d) => (d.folderId === folderId ? {...d, folderId: null} : d))
    );
    await localDb.deleteFolder(folderId);
    if (target?.visibility === 'public') {
      void removePublicFolderFromSharedCloud({
        folderId,
        isOnline: effectivelyOnline,
      });
    }
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'folder',
      action: 'delete',
      entityId: folderId,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleToggleFolderOffline = async (folderId: string) => {
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    const nextVal = !target.downloadedOffline;
    const updated: Folder = {...target, downloadedOffline: nextVal};
    setFolders((prev) => prev.map((f) => (f.id === folderId ? updated : f)));
    await localDb.saveFolder(updated);

    const affectedDocs = documents.filter((d) => d.folderId === folderId);
    for (const d of affectedDocs) {
      const updatedDoc: LiteraryDocument = {
        ...d,
        downloadedOffline: nextVal,
        cloudOnly: !nextVal && d.cloudOnly,
      };
      setDocuments((prev) => prev.map((item) => (item.id === d.id ? updatedDoc : item)));
      await localDb.saveDocument(updatedDoc);
    }
  };

  const handleAssignFolderCover = async (folderId: string, imageId: string) => {
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    const now = new Date().toISOString();
    const updated: Folder = {
      ...target,
      coverImageId: imageId,
      updatedAt: now,
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
    };
    setFolders((prev) => prev.map((f) => (f.id === folderId ? updated : f)));
    await localDb.saveFolder(updated);
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'folder',
      action: 'upsert',
      entityId: folderId,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleSaveImageToLibrary = async (img: LibraryImage) => {
    const now = new Date().toISOString();
    const toSave: LibraryImage = {
      ...img,
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
    };
    setImages((prev) => {
      const exists = prev.some((i) => i.id === toSave.id);
      return exists ? prev.map((i) => (i.id === toSave.id ? toSave : i)) : [toSave, ...prev];
    });
    await localDb.saveImage(toSave);
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'image',
      action: 'upsert',
      entityId: toSave.id,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleUploadImage = async (file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      reader.readAsDataURL(file);
    });

    const newImg: LibraryImage = {
      id: `img-up-${Date.now()}`,
      title: file.name.replace(/\.[^.]+$/, ''),
      url: dataUrl,
      source: 'upload',
      aspectRatio: '4:3',
      aiGenerated: false,
      providerLabel: 'Archivo propio del autor',
      downloadedOffline: true,
      associatedDocIds: activeDocId ? [activeDocId] : [],
      createdAt: new Date().toISOString(),
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
    };
    await handleSaveImageToLibrary(newImg);
  };

  const handleInsertImageIntoDoc = async (docId: string, img: LibraryImage) => {
    const doc = documents.find((d) => d.id === docId);
    if (!doc) return;
    const nextEmbedded = [
      ...doc.embeddedImages,
      {
        id: `emb-${Date.now()}`,
        imageId: img.id,
        url: img.url,
        title: img.title,
        caption: img.prompt ? img.prompt.slice(0, 90) : img.title,
        size: 'medium' as const,
        align: 'center' as const,
        aiGenerated: img.aiGenerated,
      },
    ];
    handleUpdateDoc(docId, {embeddedImages: nextEmbedded});

    if (!img.associatedDocIds.includes(docId)) {
      await handleSaveImageToLibrary({
        ...img,
        associatedDocIds: [...img.associatedDocIds, docId],
      });
    }
  };

  const handleDeleteImage = async (imgId: string) => {
    const now = new Date().toISOString();
    const target = images.find((i) => i.id === imgId);
    setImages((prev) => prev.filter((i) => i.id !== imgId));
    await localDb.deleteImage(imgId);
    if (target?.visibility === 'public') {
      void removePublicAssetFromSharedCloud({
        imageId: imgId,
        isOnline: effectivelyOnline,
      });
    }
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'image',
      action: 'delete',
      entityId: imgId,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    scheduleAutoSync();
  };

  const handleToggleImageOffline = async (imgId: string) => {
    const img = images.find((i) => i.id === imgId);
    if (!img) return;
    const next = !img.downloadedOffline;
    const updated = {...img, downloadedOffline: next};
    setImages((prev) => prev.map((i) => (i.id === imgId ? updated : i)));
    await localDb.saveImage(updated);
    if (next) void localDb.cacheMediaUrl(img.url);
    else void localDb.removeMediaUrlFromCache(img.url);
  };

  const handleToggleFolderVisibility = async (
    folderId: string,
    visibility: 'private' | 'public'
  ) => {
    const folder = folders.find((f) => f.id === folderId);
    if (!folder) return;
    const now = new Date().toISOString();
    const optimistic: Folder = {
      ...folder,
      visibility,
      updatedAt: now,
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
    };
    setFolders((prev) => prev.map((f) => (f.id === folderId ? optimistic : f)));
    await localDb.saveFolder(optimistic);
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'folder',
      action: 'upsert',
      entityId: folderId,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    if (effectivelyOnline) {
      await performSync();
    }
    const res = await setFolderVisibilityShared({
      authToken: authSession.token,
      currentUser: authSession.user,
      folder: optimistic,
      visibility,
      documents,
      images,
      isOnline: effectivelyOnline,
    });
    if (!res.error) {
      setFolders((prev) => prev.map((f) => (f.id === folderId ? res.folder : f)));
      await localDb.saveFolder(res.folder);
      if (res.syncedToCloud) {
        const q = await localDb.getSyncQueue();
        const clearIds = q
          .filter((m) => m.entityType === 'folder' && m.entityId === folderId)
          .map((m) => m.mutationId);
        if (clearIds.length > 0) await localDb.clearSyncQueueIds(clearIds);
      }
      await refreshPendingCount();
    } else {
      setFolders((prev) => prev.map((f) => (f.id === folderId ? folder : f)));
      await localDb.saveFolder(folder);
      await refreshPendingCount();
    }
  };

  const handleToggleImageVisibility = async (
    imageId: string,
    visibility: 'private' | 'public'
  ) => {
    const image = images.find((i) => i.id === imageId);
    if (!image) return;
    const now = new Date().toISOString();
    const optimistic: LibraryImage = {
      ...image,
      visibility,
      syncStatus: effectivelyOnline ? 'pending-sync' : 'local-saved',
    };
    setImages((prev) => prev.map((i) => (i.id === imageId ? optimistic : i)));
    await localDb.saveImage(optimistic);
    await localDb.enqueueMutation({
      mutationId: crypto.randomUUID(),
      entityType: 'image',
      action: 'upsert',
      entityId: imageId,
      payload: null,
      queuedAt: now,
    });
    await refreshPendingCount();
    if (effectivelyOnline) {
      await performSync();
    }
    const res = await setLibraryImageVisibilityShared({
      authToken: authSession.token,
      currentUser: authSession.user,
      image: optimistic,
      visibility,
      isOnline: effectivelyOnline,
    });
    if (!res.error) {
      setImages((prev) => prev.map((i) => (i.id === imageId ? res.image : i)));
      await localDb.saveImage(res.image);
      if (res.syncedToCloud) {
        const q = await localDb.getSyncQueue();
        const clearIds = q
          .filter((m) => m.entityType === 'image' && m.entityId === imageId)
          .map((m) => m.mutationId);
        if (clearIds.length > 0) await localDb.clearSyncQueueIds(clearIds);
      }
      await refreshPendingCount();
    } else {
      setImages((prev) => prev.map((i) => (i.id === imageId ? image : i)));
      await localDb.saveImage(image);
      await refreshPendingCount();
    }
  };

  const handleResolveConflict = async (params: {
    docId: string;
    resolution: 'keep-local' | 'keep-remote' | 'merge' | 'keep-both';
    mergedTitle?: string;
    mergedContent?: string;
  }) => {
    const localDoc = documents.find((d) => d.id === params.docId);
    if (!localDoc) return;

    let serverStateResult: {
      account: AccountProfile;
      documents: LiteraryDocument[];
      folders: Folder[];
      images: LibraryImage[];
    } | null = null;

    if (effectivelyOnline) {
      try {
        const result = await safeFetchJson<{
          serverState: {
            account: AccountProfile;
            documents: LiteraryDocument[];
            folders: Folder[];
            images: LibraryImage[];
          };
        }>('/api/sync/resolve', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authSession.token}`,
          },
          body: JSON.stringify({
            ...params,
            deviceName,
            localDoc,
          }),
        });
        if (result.ok && result.data?.serverState) {
          serverStateResult = result.data.serverState;
        }
      } catch {
        // Fall back to resolving locally in IndexedDB
      }
    }

    let updatedDocs: LiteraryDocument[] = [];
    if (serverStateResult) {
      updatedDocs = serverStateResult.documents.map((d) => ({
        ...d,
        syncStatus: 'synced' as const,
        conflictRemote: null,
        syncError: null,
      }));
      setAccount(serverStateResult.account);
    } else {
      // Local fallback conflict resolution: apply user's decision directly to local vault
      const now = new Date().toISOString();
      const remote = localDoc.conflictRemote;
      let finalTitle = localDoc.title;
      let finalContent = localDoc.content;

      if (params.resolution === 'keep-remote' && remote) {
        finalTitle = remote.title;
        finalContent = remote.content;
      } else if (params.resolution === 'merge' && params.mergedContent) {
        finalTitle = params.mergedTitle || localDoc.title;
        finalContent = params.mergedContent;
      }

      const resolvedLocal: LiteraryDocument = {
        ...localDoc,
        title: finalTitle,
        content: finalContent,
        localUpdatedAt: now,
        syncStatus: 'local-saved',
        conflictRemote: null,
        syncError: null,
      };

      updatedDocs = documents.map((d) => (d.id === localDoc.id ? resolvedLocal : d));

      if (params.resolution === 'keep-both' && remote) {
        const forkedDoc: LiteraryDocument = {
          id: `doc-${crypto.randomUUID().slice(0, 8)}`,
          title: `${remote.title} (Copia de ${remote.deviceName})`,
          content: remote.content,
          folderId: localDoc.folderId,
          formatting: localDoc.formatting,
          embeddedImages: localDoc.embeddedImages,
          coverImageId: null,
          backgroundImageId: null,
          downloadedOffline: true,
          version: 1,
          baseVersion: 0,
          localUpdatedAt: now,
          serverUpdatedAt: null,
          lastEditedDevice: remote.deviceName,
          syncStatus: 'local-saved',
          conflictRemote: null,
          syncError: null,
          history: [],
        };
        updatedDocs.push(forkedDoc);
      }
    }

    const q = await localDb.getSyncQueue();
    const clearIds = q
      .filter((m) => m.entityType === 'document' && m.entityId === params.docId)
      .map((m) => m.mutationId);
    await localDb.clearSyncQueueIds(clearIds);

    setDocuments(updatedDocs);
    await localDb.replaceDocuments(updatedDocs);
    await refreshPendingCount();
    setLastSyncNotice('Conflicto resuelto y versiones conservadas correctamente en tu bóveda.');
  };

  const handleRestoreVersion = (docId: string, snap: DocumentVersion) => {
    handleUpdateDoc(docId, {
      title: snap.title,
      content: snap.content,
      formatting: snap.formatting,
    });
  };

  const handleSimulateRemoteEdit = async (
    docId: string,
    remoteDeviceLabel: string,
    paragraph: string
  ) => {
    try {
      await safeFetchJson('/api/sync/simulate-remote-edit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({
          docId,
          remoteDeviceName: remoteDeviceLabel,
          appendedParagraph: paragraph,
        }),
      });
    } catch {
      // Ignore
    }
  };

  const handleApplyServerDoc = async (serverDoc: LiteraryDocument) => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const synced: LiteraryDocument = {
      ...serverDoc,
      syncStatus:
        serverDoc.syncStatus === 'local-saved' && !(isSupabaseConfigured() && effectivelyOnline)
          ? 'local-saved'
          : 'synced',
      conflictRemote: null,
      syncError: null,
    };
    setDocuments((prev) => prev.map((d) => (d.id === synced.id ? synced : d)));
    await localDb.saveDocument(synced);
    const q = await localDb.getSyncQueue();
    const clearIds = q
      .filter((m) => m.entityType === 'document' && m.entityId === synced.id)
      .map((m) => m.mutationId);
    if (clearIds.length > 0) {
      await localDb.clearSyncQueueIds(clearIds);
    }
    await refreshPendingCount();
  };

  const handleUpdateSharedDoc = async (
    ownerUserId: string,
    docId: string,
    title: string,
    content: string
  ) => {
    try {
      const result = await safeFetchJson<{document?: LiteraryDocument}>(
        `/api/collaborative/docs/${ownerUserId}/${docId}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authSession.token}`,
          },
          body: JSON.stringify({title, content}),
        }
      );
      if (result.ok && result.data?.document) {
        const doc = result.data.document;
        setSharedDocs((prev) =>
          prev.map((d) =>
            d.ownerUserId === ownerUserId && d.id === docId
              ? {...doc, ownerUserId, ownerAuthorName: d.ownerAuthorName}
              : d
          )
        );
        return {ok: true, document: doc};
      }
      // Local fallback for collaborative docs
      setSharedDocs((prev) =>
        prev.map((d) =>
          d.ownerUserId === ownerUserId && d.id === docId
            ? {...d, title, content, localUpdatedAt: new Date().toISOString()}
            : d
        )
      );
      return {ok: true};
    } catch {
      return {ok: false, error: 'Error al guardar la edición colaborativa.'};
    }
  };

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null;
  const unreadCount = authSession.user.unreadNotificationsCount ?? 0;
  const pendingPoliciesCount = authSession.user.pendingPolicyUpdates?.length ?? 0;
  const navItems = [
    {id: 'editor', label: 'Escritos'},
    {id: 'explore', label: 'Explorar / Lecturas Públicas'},
    {id: 'community', label: 'Muro'},
    {id: 'folders', label: 'Carpetas'},
    {id: 'library', label: 'Biblioteca'},
    {
      id: 'sync',
      label: unreadCount > 0 ? `Cuenta y Seguridad (${unreadCount})` : 'Cuenta y Seguridad',
    },
  ] as const;
  const activeNavItem = navItems.find((item) => item.id === activeTab) ?? navItems[0];

  return (
    <div className="min-h-screen flex flex-col bg-[#F2E9D8] dark:bg-[#111214] text-[#18181B] dark:text-[#F4F3EE]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-16 border-b border-[#D6C8AF] dark:border-zinc-800 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8 bg-[#F2E9D8] dark:bg-[#111214] shrink-0 relative z-30">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => {
            setActiveTab('editor');
            setMobileNavOpen(false);
          }}
          className="flex items-center gap-1.5 sm:gap-2.5 font-editorial text-lg sm:text-2xl font-bold tracking-tight text-[#18181B] dark:text-[#F4F3EE] whitespace-nowrap shrink-0"
        >
          <AppIcon className="w-6 h-6 sm:w-7 sm:h-7 rounded-md shadow-sm" />
          <span>ESCRITOSIA</span>
        </button>

        {/* Zone 2 (Mobile / Tablet): Compact section dropdown selector */}
        <div ref={mobileNavRef} className="lg:hidden relative flex-1 min-w-0 flex justify-center">
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-expanded={mobileNavOpen}
            aria-haspopup="menu"
            aria-label="Seleccionar sección"
            className="inline-flex items-center justify-between gap-1.5 w-full max-w-[190px] px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-[#F4F3EE] hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 transition"
          >
            <span className="truncate">{activeNavItem.label}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400 transition-transform ${
                mobileNavOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {mobileNavOpen && (
            <div
              role="menu"
              aria-label="Secciones principales"
              className="fixed left-3 right-3 top-[4.25rem] sm:absolute sm:left-1/2 sm:-translate-x-1/2 sm:right-auto sm:top-full sm:mt-2 sm:w-64 z-50 rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 shadow-lg py-1.5"
            >
              {navItems.map((nav) => {
                const isActive = activeTab === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (nav.id === 'sync' && activeTab !== 'sync') {
                        setSafetySubTab('sync');
                      }
                      setActiveTab(nav.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 transition ${
                      isActive
                        ? 'bg-[#E8DCC6]/80 dark:bg-zinc-800 text-[#1E40AF] dark:text-blue-400 font-semibold'
                        : 'text-[#18181B] dark:text-zinc-200 hover:bg-[#E8DCC6]/50 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <span>{nav.label}</span>
                    {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Zone 2 (Desktop): Single-line text navigation links */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-6 text-xs xl:text-sm font-medium text-zinc-600 dark:text-zinc-400 overflow-x-auto">
          {navItems.map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => {
                if (nav.id === 'sync' && activeTab !== 'sync') {
                  setSafetySubTab('sync');
                }
                setActiveTab(nav.id);
              }}
              className={`py-1 whitespace-nowrap shrink-0 transition border-b-2 ${
                activeTab === nav.id
                  ? 'border-[#1E40AF] dark:border-blue-400 text-[#18181B] dark:text-white font-semibold'
                  : 'border-transparent hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              {nav.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary CTA button */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              void handleCreateDoc(null);
            }}
            className="px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 transition whitespace-nowrap shrink-0"
          >
            Nuevo escrito
          </button>
        </div>
      </header>

      {/* Clear Offline Indicator Bar */}
      {!effectivelyOnline && (
        <div className="bg-amber-100 dark:bg-amber-950/60 border-b border-amber-300 dark:border-amber-900 px-4 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-100">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              <strong>Funcionando sin conexión</strong> — Puedes crear, editar y organizar escritos descargados. Los cambios se sincronizarán automáticamente al volver a conectarte.
            </span>
          </div>
          {simulatedOffline && (
            <button
              type="button"
              onClick={() => setSimulatedOffline(false)}
              className="px-3 py-1 text-xs font-medium rounded-md bg-amber-900 text-white dark:bg-amber-200 dark:text-amber-950 whitespace-nowrap"
            >
              Reconectar ahora
            </button>
          )}
        </div>
      )}

      {/* Account Suspension Notice Banner */}
      {authSession.user.accountStatus !== 'active' && (
        <div className="bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-900 px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900 dark:text-rose-100">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              <strong>
                {authSession.user.accountStatus === 'permanently_suspended'
                  ? 'Cuenta con suspensión definitiva'
                  : 'Cuenta con suspensión temporal'}
              </strong>
              {authSession.user.suspendedUntil
                ? ` hasta el ${new Date(authSession.user.suspendedUntil).toLocaleString('es-AR')}.`
                : '.'}{' '}
              {authSession.user.suspensionReason || 'Revisa tus notificaciones y presenta una apelación si corresponde.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSafetySubTab('notifications');
              setActiveTab('sync');
            }}
            className="px-3 py-1 text-xs font-medium rounded-md bg-rose-700 text-white whitespace-nowrap"
          >
            Ver notificación y apelar
          </button>
        </div>
      )}

      {/* Policy Re-acceptance Banner */}
      {pendingPoliciesCount > 0 && (
        <div className="bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-900 px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-blue-950 dark:text-blue-100">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 shrink-0" />
            <span>
              Actualizamos {pendingPoliciesCount} documento(s) del Centro legal y de seguridad. Revisa los cambios y confirma tu aceptación.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSafetySubTab('legal');
              setActiveTab('sync');
            }}
            className="px-3 py-1 text-xs font-medium rounded-md bg-[#1E40AF] text-white whitespace-nowrap"
          >
            Revisar y aceptar
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-zinc-500 dark:text-zinc-400">
          Abriendo tu taller privado...
        </div>
      ) : (
        <div className="flex-1 flex flex-col">
          {activeTab === 'editor' && (
            <EditorWorkspace
              authToken={authSession.token}
              currentUser={authSession.user}
              authorName={account.authorName || authSession.user.authorName}
              documents={documents}
              sharedDocs={sharedDocs}
              folders={folders}
              images={images}
              activeDocId={activeDoc?.id ?? null}
              isOnline={effectivelyOnline}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onSelectDoc={(id) => setActiveDocId(id)}
              onCreateDoc={handleCreateDoc}
              onUpdateDoc={handleUpdateDoc}
              onApplyServerDoc={handleApplyServerDoc}
              onUpdateSharedDoc={handleUpdateSharedDoc}
              onDeleteDoc={handleDeleteDoc}
              onToggleDocOffline={handleToggleDocOffline}
              onOpenAIStudio={() => setAiModalContext({mode: 'editor', folder: null})}
              onOpenQuoteCard={() => {
                if (activeDoc) setQuoteModalState({doc: activeDoc});
              }}
              onOpenVersionHistory={(tab) => {
                if (activeDoc) setVersionModalState({doc: activeDoc, tab});
              }}
              onRetrySync={() => performSync()}
              onSignOut={() => handleSignOut(false)}
            />
          )}

          {activeTab === 'explore' && (
            <ExplorePublicView
              authToken={authSession.token}
              currentUser={authSession.user}
              isOnline={effectivelyOnline}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              initialPostId={exploreDeepLinkPostId}
              onClearInitialPostId={clearExploreDeepLink}
            />
          )}

          {activeTab === 'community' && (
            <CommunityHubView
              authToken={authSession.token}
              currentUser={authSession.user}
              documents={documents}
              isOnline={effectivelyOnline}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
            />
          )}

          {activeTab === 'folders' && (
            <FoldersView
              authToken={authSession.token}
              currentUser={authSession.user}
              isOnline={effectivelyOnline}
              folders={folders}
              documents={documents}
              images={images}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onCreateFolder={handleCreateFolder}
              onDeleteFolder={handleDeleteFolder}
              onToggleFolderOffline={handleToggleFolderOffline}
              onToggleFolderVisibility={handleToggleFolderVisibility}
              onOpenFolderInEditor={(docId) => {
                setActiveDocId(docId);
                setActiveTab('editor');
              }}
              onOpenAIForFolder={(folder) => setAiModalContext({mode: 'folder', folder})}
              onAssignFolderCoverFromLibrary={handleAssignFolderCover}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              authToken={authSession.token}
              currentUser={authSession.user}
              isOnline={effectivelyOnline}
              images={images}
              documents={documents}
              activeDocument={activeDoc}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onUploadImage={handleUploadImage}
              onOpenAIStudio={() => setAiModalContext({mode: 'editor', folder: null})}
              onToggleImageOffline={handleToggleImageOffline}
              onToggleImageVisibility={handleToggleImageVisibility}
              onAssociateDoc={async (imageId, docId) => {
                const img = images.find((i) => i.id === imageId);
                if (!img || img.associatedDocIds.includes(docId)) return;
                await handleSaveImageToLibrary({
                  ...img,
                  associatedDocIds: [...img.associatedDocIds, docId],
                });
              }}
              onInsertIntoActiveDoc={async (img) => {
                if (!activeDoc) return;
                await handleInsertImageIntoDoc(activeDoc.id, img);
                setActiveTab('editor');
              }}
              onSetCoverOnActiveDoc={async (img) => {
                if (!activeDoc) return;
                handleUpdateDoc(activeDoc.id, {coverImageId: img.id});
                setActiveTab('editor');
              }}
              onDeleteImage={handleDeleteImage}
            />
          )}

          {activeTab === 'sync' && (
            <AccountSafetyHubView
              initialSubTab={safetySubTab}
              authToken={authSession.token}
              currentUser={authSession.user}
              onUserUpdated={(updatedUser, newToken) => {
                setAuthSession((prev) =>
                  prev
                    ? {
                        token: newToken ?? prev.token,
                        user: updatedUser,
                      }
                    : prev
                );
              }}
              account={account}
              documents={documents}
              deviceId={deviceId}
              deviceName={deviceName}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onChangeDeviceName={async (name) => {
                const trimmed = name.trim() || 'Dispositivo actual';
                setDeviceName(trimmed);
                await localDb.setMeta('deviceName', trimmed);
              }}
              browserOnline={browserOnline}
              simulatedOffline={simulatedOffline}
              onToggleSimulatedOffline={() => setSimulatedOffline((v) => !v)}
              pendingCount={pendingCount}
              syncing={syncing}
              lastSyncNotice={lastSyncNotice}
              onSyncNow={() => performSync()}
              onSimulateRemoteEdit={handleSimulateRemoteEdit}
              onOpenConflictModal={(doc) => setVersionModalState({doc, tab: 'conflict'})}
              onToggleDocOffline={handleToggleDocOffline}
              onPurgeLocalVault={async () => {
                await localDb.purgePrivateLocalVault();
                setDocuments([]);
                setFolders([]);
                setImages([]);
                setPendingCount(0);
                setLastSyncNotice(
                  'Copias locales eliminadas de este dispositivo. Recarga conectado para restaurar desde el servidor.'
                );
              }}
              onSignOut={handleSignOut}
            />
          )}
        </div>
      )}

      <footer className="border-t border-[#D6C8AF] dark:border-zinc-800 px-4 sm:px-8 py-2.5 bg-[#F2E9D8] dark:bg-[#111214] flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-600 dark:text-zinc-400 shrink-0">
        <span>ESCRITOSIA · Un espacio para escribir despacio</span>
        <PWAInstallButton variant="footer" />
      </footer>

      {/* AI Image Studio Modal */}
      {aiModalContext && (
        <AIImageStudioModal
          authToken={authSession.token}
          isOnline={effectivelyOnline}
          contextMode={aiModalContext.mode}
          activeDocument={activeDoc}
          activeFolder={aiModalContext.folder ?? null}
          onSaveToLibrary={handleSaveImageToLibrary}
          onInsertIntoDocument={handleInsertImageIntoDoc}
          onSetDocumentCover={async (docId, img) => {
            handleUpdateDoc(docId, {coverImageId: img.id});
          }}
          onSetDocumentBackground={async (docId, img) => {
            handleUpdateDoc(docId, {backgroundImageId: img.id});
          }}
          onSetFolderCover={async (folderId, img) => {
            await handleAssignFolderCover(folderId, img.id);
          }}
          onOpenQuoteCard={(img) => {
            setAiModalContext(null);
            if (activeDoc) {
              setQuoteModalState({doc: activeDoc, initialImage: img});
            }
          }}
          onDeleteImage={handleDeleteImage}
          onClose={() => setAiModalContext(null)}
        />
      )}

      {/* Quote Card Modal */}
      {quoteModalState && (
        <QuoteCardModal
          document={quoteModalState.doc}
          images={images}
          initialImage={quoteModalState.initialImage}
          authorName={account.authorName || authSession.user.authorName}
          onClose={() => setQuoteModalState(null)}
        />
      )}

      {/* Conflict & Version History Modal */}
      {versionModalState && (
        <ConflictResolverModal
          document={versionModalState.doc}
          initialTab={versionModalState.tab}
          onResolveConflict={handleResolveConflict}
          onRestoreVersion={handleRestoreVersion}
          onClose={() => setVersionModalState(null)}
        />
      )}
    </div>
  );
}
