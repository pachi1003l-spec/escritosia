import {
  Bell,
  BellOff,
  Check,
  Download,
  Gavel,
  HardDrive,
  Lock,
  Mail,
  RefreshCw,
  Scale,
  Shield,
  Smartphone,
  Trash2,
  UserX,
  VolumeX,
} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import type {
  AccountProfile,
  AuthUser,
  LegalDocumentId,
  LiteraryDocument,
  ModerationAppeal,
  ModerationSanction,
  NotificationPreferences,
  PrivacyArCoRequest,
  PrivacySettings,
  UserNotification,
} from '../types/escritosia';
import {AdminModerationPanel} from './AdminModerationPanel';
import {LegalCenterView} from './LegalCenterView';
import {SyncAndDevicesView} from './SyncAndDevicesView';
import {
  isFounderEmail,
  isGoogleClientConfigured,
  linkGoogleToCurrentAccount,
  obtainGoogleCredentialFromGIS,
  setAccountPassword,
  unlinkGoogleFromCurrentAccount,
} from '../services/authService';
import {safeFetchJson} from '../utils/apiClient';

export type SafetySubTab = 'sync' | 'privacy' | 'notifications' | 'legal' | 'admin';

interface AccountSafetyHubViewProps {
  initialSubTab?: SafetySubTab;
  authToken: string;
  currentUser: AuthUser;
  onUserUpdated: (user: AuthUser, newToken?: string) => void;
  account: AccountProfile;
  documents: LiteraryDocument[];
  deviceId: string;
  deviceName: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onChangeDeviceName: (name: string) => Promise<void>;
  browserOnline: boolean;
  simulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  pendingCount: number;
  syncing: boolean;
  lastSyncNotice: string | null;
  onSyncNow: () => Promise<void>;
  onSimulateRemoteEdit: (docId: string, deviceLabel: string, paragraph: string) => Promise<void>;
  onOpenConflictModal: (doc: LiteraryDocument) => void;
  onToggleDocOffline: (docId: string) => Promise<void>;
  onPurgeLocalVault: () => Promise<void>;
  onSignOut: (purgeLocal: boolean) => Promise<void>;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const AccountSafetyHubView: React.FC<AccountSafetyHubViewProps> = ({
  initialSubTab = 'sync',
  authToken,
  currentUser,
  onUserUpdated,
  ...syncProps
}) => {
  const [subTab, setSubTab] = useState<SafetySubTab>(initialSubTab);

  // Sync subTab if parent explicitly navigates to notifications/legal/admin
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Privacy & ARCO state
  const [bio, setBio] = useState(currentUser.bio ?? '');
  const [privacy, setPrivacy] = useState<PrivacySettings>(currentUser.privacySettings);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyMsg, setPrivacyMsg] = useState<string | null>(null);
  const [blockedMuted, setBlockedMuted] = useState<{
    blocked: Array<{id: string; authorName: string}>;
    muted: Array<{id: string; authorName: string}>;
  }>({blocked: [], muted: []});
  const [arcoRequests, setArcoRequests] = useState<PrivacyArCoRequest[]>([]);
  const [arcoType, setArcoType] = useState<PrivacyArCoRequest['requestType']>('rectificacion');
  const [arcoDetails, setArcoDetails] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Google account linking state
  const [googleActionLoading, setGoogleActionLoading] = useState(false);
  const [googleLinkMsg, setGoogleLinkMsg] = useState<string | null>(null);
  const [googleLinkError, setGoogleLinkError] = useState<string | null>(null);
  const [showLinkGoogleModal, setShowLinkGoogleModal] = useState(false);
  const [linkGoogleEmailInput, setLinkGoogleEmailInput] = useState('');
  const [showSetPasswordForm, setShowSetPasswordForm] = useState(false);
  const [newAccountPassword, setNewAccountPassword] = useState('');
  const [confirmAccountPassword, setConfirmAccountPassword] = useState('');

  // Notifications, Sanctions, Appeals & Web Push state
  const [inbox, setInbox] = useState<{
    notifications: UserNotification[];
    sanctions: ModerationSanction[];
    appeals: ModerationAppeal[];
  }>({notifications: [], sanctions: [], appeals: []});
  const [prefs, setPrefs] = useState<NotificationPreferences>(currentUser.notificationPreferences);
  const [appealingSanctionId, setAppealingSanctionId] = useState<string | null>(null);
  const [appealExplanation, setAppealExplanation] = useState('');
  const [appealFeedback, setAppealFeedback] = useState<string | null>(null);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [pushEnabledInBrowser, setPushEnabledInBrowser] = useState(false);

  const effectivelyOnline = syncProps.browserOnline && !syncProps.simulatedOffline;
  const isFounderAccount = Boolean(
    currentUser.isFounder ||
      isFounderEmail(currentUser.email) ||
      isFounderEmail(currentUser.googleEmail)
  );
  const isAdminOrFounder = currentUser.role === 'admin' || isFounderAccount;
  const canAccessAdminTab = true;

  const loadPrivacyExtras = useCallback(async () => {
    if (!effectivelyOnline) return;
    const [bmRes, arcoRes] = await Promise.all([
      safeFetchJson<{
        blocked: Array<{id: string; authorName: string}>;
        muted: Array<{id: string; authorName: string}>;
      }>('/api/safety/blocked-muted', {headers: {Authorization: `Bearer ${authToken}`}}),
      safeFetchJson<{requests: PrivacyArCoRequest[]}>('/api/account/privacy-requests', {
        headers: {Authorization: `Bearer ${authToken}`},
      }),
    ]);
    if (bmRes.ok && bmRes.data) {
      setBlockedMuted(bmRes.data);
    }
    if (arcoRes.ok && arcoRes.data?.requests) {
      setArcoRequests(arcoRes.data.requests);
    }
  }, [authToken, effectivelyOnline]);

  const loadInbox = useCallback(async () => {
    if (!effectivelyOnline) return;
    const res = await safeFetchJson<{
      notifications: UserNotification[];
      sanctions: ModerationSanction[];
      appeals: ModerationAppeal[];
    }>('/api/notifications/inbox', {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    if (res.ok && res.data) {
      setInbox(res.data);
    }
  }, [authToken, effectivelyOnline]);

  useEffect(() => {
    if (subTab === 'privacy') void loadPrivacyExtras();
    if (subTab === 'notifications') void loadInbox();
  }, [subTab, loadPrivacyExtras, loadInbox]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setPushEnabledInBrowser(Boolean(sub)))
        .catch(() => setPushEnabledInBrowser(false));
    }
  }, []);

  const handleSavePrivacy = async () => {
    setSavingPrivacy(true);
    setPrivacyMsg(null);
    try {
      const updatedLocalUser: AuthUser = {
        ...currentUser,
        bio,
        privacySettings: privacy,
      };
      onUserUpdated(updatedLocalUser);

      const result = await safeFetchJson<{error?: string; user?: AuthUser}>(
        '/api/account/privacy',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({bio, privacySettings: privacy}),
        }
      );
      if (result.ok && result.data?.user) {
        setPrivacy(result.data.user.privacySettings);
        onUserUpdated(result.data.user);
      } else if (!result.isHtmlFallback && result.error && result.status >= 400 && result.status !== 404) {
        throw new Error(result.error);
      }
      setPrivacyMsg('Configuración de privacidad guardada.');
    } catch (err) {
      setPrivacyMsg(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleExportArcoData = async () => {
    const result = await safeFetchJson<unknown>('/api/account/export', {
      headers: {Authorization: `Bearer ${authToken}`},
    });
    const payload =
      result.ok && result.data
        ? result.data
        : {
            user: currentUser,
            documents: syncProps.documents,
            exportedAt: new Date().toISOString(),
            source: 'local-vault',
          };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `escritosia-datos-${currentUser.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitArcoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!arcoDetails.trim()) return;
    const result = await safeFetchJson('/api/account/privacy-requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({requestType: arcoType, details: arcoDetails}),
    });
    if (result.ok || result.isHtmlFallback) {
      setArcoDetails('');
      await loadPrivacyExtras();
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    if (deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR') {
      setDeleteError('Escribe ELIMINAR en el campo de confirmación para continuar.');
      return;
    }
    const result = await safeFetchJson<{error?: string; deleted?: boolean}>('/api/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({password: deletePassword}),
    });
    if (!result.ok && !result.isHtmlFallback && result.status !== 404) {
      setDeleteError(result.error || 'No se pudo eliminar la cuenta.');
      return;
    }
    if (result.isHtmlFallback || result.status === 404) {
      // Remove from local registered users if present
      try {
        const raw = window.localStorage.getItem('escritosia_local_users');
        if (raw) {
          const users: Array<{email: string; password: string; user: AuthUser}> = JSON.parse(raw);
          const remaining = users.filter(
            (u) => u.email.toLowerCase() !== currentUser.email.toLowerCase()
          );
          window.localStorage.setItem('escritosia_local_users', JSON.stringify(remaining));
        }
      } catch {
        // Ignore
      }
    }
    await syncProps.onSignOut(true);
  };

  const handleLinkGoogleClick = async () => {
    setGoogleLinkMsg(null);
    setGoogleLinkError(null);

    if (!isGoogleClientConfigured()) {
      setLinkGoogleEmailInput('');
      setShowLinkGoogleModal(true);
      return;
    }

    setGoogleActionLoading(true);
    try {
      const credential = await obtainGoogleCredentialFromGIS();
      const updatedUser = await linkGoogleToCurrentAccount({
        currentUser,
        authToken,
        credential,
      });
      onUserUpdated(updatedUser);
      setGoogleLinkMsg(
        `Cuenta vinculada correctamente con Google (${updatedUser.googleEmail ?? credential.email}).`
      );
    } catch (err) {
      setGoogleLinkError(
        err instanceof Error ? err.message : 'No se pudo vincular tu cuenta de Google.'
      );
    } finally {
      setGoogleActionLoading(false);
    }
  };

  const handleConfirmPreviewGoogleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoogleLinkError(null);
    setGoogleLinkMsg(null);
    const cleaned = linkGoogleEmailInput.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setGoogleLinkError('Ingresa un correo electrónico válido de Google.');
      return;
    }
    setGoogleActionLoading(true);
    try {
      const updatedUser = await linkGoogleToCurrentAccount({
        currentUser,
        authToken,
        credential: {
          email: cleaned,
          authorName: currentUser.authorName,
          googleId: `google-local-${cleaned}`,
        },
      });
      onUserUpdated(updatedUser);
      setShowLinkGoogleModal(false);
      setGoogleLinkMsg(`Cuenta vinculada correctamente con Google (${cleaned}).`);
    } catch (err) {
      setGoogleLinkError(
        err instanceof Error ? err.message : 'No se pudo vincular tu cuenta de Google.'
      );
    } finally {
      setGoogleActionLoading(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setGoogleLinkMsg(null);
    setGoogleLinkError(null);
    setGoogleActionLoading(true);
    try {
      const updatedUser = await unlinkGoogleFromCurrentAccount({
        currentUser,
        authToken,
      });
      onUserUpdated(updatedUser);
      setGoogleLinkMsg('Se desvinculó tu cuenta de Google.');
    } catch (err) {
      setGoogleLinkError(
        err instanceof Error ? err.message : 'No se pudo desvincular tu cuenta de Google.'
      );
    } finally {
      setGoogleActionLoading(false);
    }
  };

  const handleSetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoogleLinkError(null);
    setGoogleLinkMsg(null);
    if (newAccountPassword.length < 8) {
      setGoogleLinkError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newAccountPassword !== confirmAccountPassword) {
      setGoogleLinkError('Las contraseñas no coinciden.');
      return;
    }
    setGoogleActionLoading(true);
    try {
      const updatedUser = await setAccountPassword({
        currentUser,
        authToken,
        newPassword: newAccountPassword,
      });
      onUserUpdated(updatedUser);
      setNewAccountPassword('');
      setConfirmAccountPassword('');
      setShowSetPasswordForm(false);
      setGoogleLinkMsg(
        'Contraseña configurada correctamente. Ahora puedes iniciar sesión con correo o desvincular Google cuando quieras.'
      );
    } catch (err) {
      setGoogleLinkError(
        err instanceof Error ? err.message : 'No se pudo guardar la contraseña.'
      );
    } finally {
      setGoogleActionLoading(false);
    }
  };

  const handleSaveNotifPrefs = async (next: NotificationPreferences) => {
    setPrefs(next);
    onUserUpdated({...currentUser, notificationPreferences: next});
    const result = await safeFetchJson<{user?: AuthUser}>('/api/account/notification-preferences', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(next),
    });
    if (result.ok && result.data?.user) {
      onUserUpdated(result.data.user);
    }
  };

  const handleToggleBrowserPush = async () => {
    setPushStatusMsg(null);
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushStatusMsg('Este navegador o plataforma no admite notificaciones push web.');
      return;
    }

    if (pushEnabledInBrowser) {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await safeFetchJson('/api/notifications/push-unsubscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({endpoint: sub.endpoint}),
        });
        await sub.unsubscribe();
      }
      setPushEnabledInBrowser(false);
      setPushStatusMsg('Notificaciones push desactivadas en este dispositivo.');
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setPushStatusMsg('Permiso de notificaciones denegado por el navegador.');
      return;
    }

    try {
      const keyRes = await safeFetchJson<{publicKey?: string}>('/api/notifications/vapid-public-key', {
        headers: {Authorization: `Bearer ${authToken}`},
      });
      if (!keyRes.ok || !keyRes.data?.publicKey) {
        throw new Error('Servicio de notificaciones push no configurado en este servidor.');
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.data.publicKey) as unknown as BufferSource,
      });
      const jsonSub = sub.toJSON();
      await safeFetchJson('/api/notifications/push-subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          endpoint: jsonSub.endpoint,
          keys: jsonSub.keys,
        }),
      });
      setPushEnabledInBrowser(true);
      setPushStatusMsg('Notificaciones push activadas con éxito (sin datos sensibles en la carga push).');
    } catch (err) {
      setPushStatusMsg(
        err instanceof Error ? err.message : 'No se pudo suscribir el servicio push.'
      );
    }
  };

  const handleSubmitAppeal = async (sanctionId: string) => {
    setAppealFeedback(null);
    const result = await safeFetchJson<{error?: string}>('/api/appeals', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({sanctionId, explanation: appealExplanation}),
    });
    if (!result.ok && !result.isHtmlFallback && result.status !== 404) {
      setAppealFeedback(result.error || 'No se pudo presentar la apelación.');
      return;
    }
    setAppealingSanctionId(null);
    setAppealExplanation('');
    setAppealFeedback('Tu apelación fue presentada y será evaluada por una persona autorizada.');
    await loadInbox();
  };

  const handleAcceptPolicies = async (docIds: LegalDocumentId[]) => {
    const result = await safeFetchJson<{user?: AuthUser}>('/api/legal/accept', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({docIds}),
    });
    if (result.ok && result.data?.user) {
      onUserUpdated(result.data.user);
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      {/* Sub-navigation bar */}
      <div className="border-b border-[#D6C8AF] dark:border-zinc-800 bg-[#E8DCC6] dark:bg-zinc-950 px-4 sm:px-8 py-2.5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center gap-1.5">
          {(
            [
              {id: 'sync', label: 'Sincronización y dispositivos', icon: HardDrive},
              {id: 'privacy', label: 'Privacidad y cuenta', icon: Lock},
              {
                id: 'notifications',
                label: `Notificaciones y seguridad${
                  (currentUser.unreadNotificationsCount ?? 0) > 0
                    ? ` (${currentUser.unreadNotificationsCount})`
                    : ''
                }`,
                icon: Bell,
              },
              {id: 'legal', label: 'Centro legal y ayuda', icon: Scale},
              ...(canAccessAdminTab
                ? [
                    {
                      id: 'admin' as const,
                      label: isFounderAccount
                        ? 'Fundador / Administrador'
                        : isAdminOrFounder
                          ? 'Administración (Denuncias y Sanciones)'
                          : 'Activar Administrador',
                      icon: Shield,
                    },
                  ]
                : []),
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition whitespace-nowrap ${
                subTab === item.id
                  ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white border border-[#C9B99C] dark:border-zinc-700 shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              <item.icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {subTab === 'sync' && <SyncAndDevicesView authToken={authToken} {...syncProps} />}

      {subTab === 'privacy' && (
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-8 space-y-8">
          <div className="border-b border-[#D6C8AF] dark:border-zinc-800 pb-5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
              Privacidad, bloqueos y control de datos
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Configura quién puede ver tu perfil, comentar en tus obras o invitarte a colaborar, gestiona usuarios bloqueados/silenciados y ejerce tus derechos ARCO (Ley 25.326).
            </p>
          </div>

          <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                  Cuenta vinculada y métodos de acceso
                </h2>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  Correo principal: <span className="font-medium text-[#18181B] dark:text-zinc-200">{currentUser.email}</span>
                  {isFounderAccount && (
                    <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-[#1E40AF]/10 dark:bg-blue-950/60 text-[#1E40AF] dark:text-blue-300 border border-[#1E40AF]/25 dark:border-blue-800 text-[11px] font-medium">
                      Fundador / Administrador
                    </span>
                  )}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
                  currentUser.googleLinked
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-[#F2E9D8] dark:bg-zinc-950 text-zinc-600 dark:text-zinc-400 border border-[#D6C8AF] dark:border-zinc-800'
                }`}
              >
                {currentUser.googleLinked
                  ? `Conectado con Google: ${currentUser.googleEmail || currentUser.email}`
                  : 'Google no vinculado'}
              </span>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Al vincular tu cuenta de Google mantienes intactos tu perfil, tus borradores privados, tus publicaciones y tus permisos actuales.
            </p>

            {googleLinkMsg && (
              <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-900 dark:text-emerald-200">
                {googleLinkMsg}
              </div>
            )}

            {googleLinkError && (
              <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs text-rose-800 dark:text-rose-200">
                {googleLinkError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {currentUser.googleLinked ? (
                <button
                  type="button"
                  disabled={googleActionLoading}
                  onClick={() => void handleUnlinkGoogle()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 bg-[#F2E9D8] dark:bg-zinc-950 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <span>
                    {googleActionLoading ? 'Procesando...' : 'Desvincular cuenta de Google'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={googleActionLoading}
                  onClick={() => void handleLinkGoogleClick()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 disabled:opacity-50"
                >
                  <span>
                    {googleActionLoading ? 'Conectando...' : 'Vincular con cuenta de Google'}
                  </span>
                </button>
              )}

              {currentUser.hasPassword === false && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSetPasswordForm((v) => !v);
                    setGoogleLinkError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E40AF] dark:text-blue-400 border border-[#C9B99C] dark:border-zinc-700 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{showSetPasswordForm ? 'Ocultar formulario' : 'Definir contraseña de acceso'}</span>
                </button>
              )}
            </div>

            {currentUser.hasPassword === false && !showSetPasswordForm && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Esta cuenta ingresó con Google y aún no tiene contraseña propia. Para poder desvincular Google sin perder el acceso, define primero una contraseña.
              </p>
            )}

            {showSetPasswordForm && (
              <form
                onSubmit={(e) => void handleSetPasswordSubmit(e)}
                className="pt-3 border-t border-[#D6C8AF] dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end"
              >
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nueva contraseña (8+ caracteres)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newAccountPassword}
                    onChange={(e) => setNewAccountPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Confirmar contraseña
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmAccountPassword}
                    onChange={(e) => setConfirmAccountPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={googleActionLoading}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 disabled:opacity-50"
                >
                  Guardar contraseña
                </button>
              </form>
            )}

            {showLinkGoogleModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                <div className="w-full max-w-md rounded-2xl bg-[#FAF4E8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl text-[#18181B] dark:text-zinc-100 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#D6C8AF] dark:border-zinc-800 pb-3">
                    <h3 className="font-editorial text-xl font-semibold">
                      Vincular con cuenta de Google
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowLinkGoogleModal(false)}
                      className="text-zinc-500 hover:text-[#18181B] dark:hover:text-zinc-200"
                    >
                      ✕
                    </button>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Ingresa el correo de la cuenta de Google que deseas vincular con tu perfil actual ({currentUser.email}).
                  </p>
                  <form onSubmit={(e) => void handleConfirmPreviewGoogleLink(e)} className="space-y-3">
                    <input
                      type="email"
                      required
                      value={linkGoogleEmailInput}
                      onChange={(e) => setLinkGoogleEmailInput(e.target.value)}
                      placeholder="tu.nombre@gmail.com"
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100"
                    />
                    {googleLinkError && (
                      <p className="text-xs text-rose-700 dark:text-rose-400">{googleLinkError}</p>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowLinkGoogleModal(false)}
                        className="flex-1 py-2 px-3 rounded-lg border border-[#C9B99C] dark:border-zinc-700 text-xs font-medium"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={googleActionLoading}
                        className="flex-1 py-2 px-3 rounded-lg bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] text-white text-xs font-medium disabled:opacity-50"
                      >
                        {googleActionLoading ? 'Vinculando...' : 'Vincular cuenta'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                Visibilidad y permisos por defecto
              </h2>

              {currentUser.isMinor && (
                <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-3 text-xs text-blue-900 dark:text-blue-200">
                  Protección especial de menores activa: el servidor impide configuraciones públicas abiertas sin resguardo.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Biografía literaria (visible según visibilidad del perfil)
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Cuéntale a la comunidad qué te gusta escribir..."
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Visibilidad del perfil
                  </label>
                  <select
                    value={privacy.profileVisibility}
                    onChange={(e) =>
                      setPrivacy((p) => ({
                        ...p,
                        profileVisibility: e.target.value as PrivacySettings['profileVisibility'],
                      }))
                    }
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  >
                    {!currentUser.isMinor && <option value="public">Público</option>}
                    <option value="community">Solo comunidad registrada</option>
                    <option value="private">Privado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Quién puede comentar mis obras
                  </label>
                  <select
                    value={privacy.allowCommentsFrom}
                    onChange={(e) =>
                      setPrivacy((p) => ({
                        ...p,
                        allowCommentsFrom: e.target.value as PrivacySettings['allowCommentsFrom'],
                      }))
                    }
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  >
                    {!currentUser.isMinor && <option value="everyone">Cualquier lector</option>}
                    <option value="followers">Solo seguidores</option>
                    <option value="none">Comentarios desactivados</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-1 text-xs text-zinc-700 dark:text-zinc-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={privacy.allowCollaboratorInvites}
                    onChange={(e) =>
                      setPrivacy((p) => ({...p, allowCollaboratorInvites: e.target.checked}))
                    }
                  />
                  <span>Permitir invitaciones a escritos colaborativos</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={privacy.showStatsPublicly}
                    onChange={(e) =>
                      setPrivacy((p) => ({...p, showStatsPublicly: e.target.checked}))
                    }
                  />
                  <span>Mostrar estadísticas agregadas en mi perfil</span>
                </label>
              </div>

              {privacyMsg && (
                <p className="text-xs text-[#1E40AF] dark:text-blue-400">{privacyMsg}</p>
              )}

              <button
                type="button"
                disabled={savingPrivacy}
                onClick={() => void handleSavePrivacy()}
                className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
              >
                {savingPrivacy ? 'Guardando...' : 'Guardar configuración de privacidad'}
              </button>
            </section>

            <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                Usuarios bloqueados y silenciados
              </h2>

              <div className="space-y-3 text-xs">
                <div>
                  <p className="font-medium text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5">
                    <UserX className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    Bloqueados ({blockedMuted.blocked.length})
                  </p>
                  {blockedMuted.blocked.length === 0 ? (
                    <p className="text-zinc-500 dark:text-zinc-400">Ningún usuario bloqueado.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {blockedMuted.blocked.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between rounded-lg border border-[#D6C8AF] dark:border-zinc-800 px-3 py-2"
                        >
                          <span className="text-[#18181B] dark:text-zinc-100">{u.authorName}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await safeFetchJson('/api/safety/block', {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                  Authorization: `Bearer ${authToken}`,
                                },
                                body: JSON.stringify({targetUserId: u.id, block: false}),
                              });
                              await loadPrivacyExtras();
                            }}
                            className="text-[#1E40AF] dark:text-blue-400 hover:underline"
                          >
                            Desbloquear
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                  <p className="font-medium text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5">
                    <VolumeX className="w-3.5 h-3.5" />
                    Silenciados ({blockedMuted.muted.length})
                  </p>
                  {blockedMuted.muted.length === 0 ? (
                    <p className="text-zinc-500 dark:text-zinc-400">Ningún usuario silenciado.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {blockedMuted.muted.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between rounded-lg border border-[#D6C8AF] dark:border-zinc-800 px-3 py-2"
                        >
                          <span className="text-[#18181B] dark:text-zinc-100">{u.authorName}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await safeFetchJson('/api/safety/mute', {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                  Authorization: `Bearer ${authToken}`,
                                },
                                body: JSON.stringify({targetUserId: u.id, mute: false}),
                              });
                              await loadPrivacyExtras();
                            }}
                            className="text-[#1E40AF] dark:text-blue-400 hover:underline"
                          >
                            Quitar silencio
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
              <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                Derechos de datos personales (Ley 25.326)
              </h2>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Puedes exportar una copia íntegra de tus datos o iniciar una solicitud formal de rectificación, actualización o supresión.
              </p>

              <button
                type="button"
                onClick={() => void handleExportArcoData()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar copia de mis datos (JSON)</span>
              </button>

              <form onSubmit={(e) => void handleSubmitArcoRequest(e)} className="space-y-3 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={arcoType}
                    onChange={(e) => setArcoType(e.target.value as PrivacyArCoRequest['requestType'])}
                    className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  >
                    <option value="rectificacion">Rectificación de datos</option>
                    <option value="actualizacion">Actualización de datos</option>
                    <option value="acceso">Acceso formal</option>
                    <option value="eliminacion">Supresión de información</option>
                  </select>
                  <button
                    type="submit"
                    className="px-3 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg"
                  >
                    Enviar solicitud ARCO
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={arcoDetails}
                  onChange={(e) => setArcoDetails(e.target.value)}
                  placeholder="Detalla qué datos deseas rectificar, actualizar o suprimir..."
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </form>

              {arcoRequests.length > 0 && (
                <div className="space-y-1.5 text-xs pt-2">
                  {arcoRequests.map((r) => (
                    <div key={r.id} className="rounded-lg bg-[#F2E9D8] dark:bg-zinc-950 p-2.5 border border-[#D6C8AF] dark:border-zinc-800">
                      <span className="font-medium">{r.requestType}</span> ·{' '}
                      <span className="font-metrics text-[#1E40AF] dark:text-blue-400">{r.status}</span>
                      {r.adminNote && <p className="text-zinc-500 dark:text-zinc-400 mt-0.5">{r.adminNote}</p>}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
                <Trash2 className="w-5 h-5" />
                <h2 className="font-editorial text-2xl font-semibold">
                  Eliminar cuenta definitivamente
                </h2>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Esta acción elimina de forma irreversible tu cuenta, tus manuscritos privados, carpetas, publicaciones activas y tu bóveda local del dispositivo.
              </p>

              <form onSubmit={(e) => void handleDeleteAccount(e)} className="space-y-3">
                <input
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Tu contraseña actual"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
                <input
                  type="text"
                  required
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Escribe ELIMINAR para confirmar"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
                {deleteError && (
                  <p className="text-xs text-rose-700 dark:text-rose-400">{deleteError}</p>
                )}
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
                >
                  Eliminar mi cuenta y datos
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {subTab === 'notifications' && (
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-8 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-5">
            <div>
              <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
                Centro de notificaciones y seguridad
              </h1>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Consulta avisos de seguridad, advertencias, sanciones, resoluciones de apelaciones y configura tus canales de notificación.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleBrowserPush()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
            >
              {pushEnabledInBrowser ? (
                <>
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Desactivar Push en este dispositivo</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3.5 h-3.5 text-[#1E40AF] dark:text-blue-400" />
                  <span>Activar notificaciones Push reales</span>
                </>
              )}
            </button>
          </div>

          {pushStatusMsg && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200">
              {pushStatusMsg}
            </div>
          )}

          {/* Active & Historical Sanctions + Appeal Button */}
          {inbox.sanctions.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100 flex items-center gap-2">
                <Gavel className="w-5 h-5 text-rose-700 dark:text-rose-400" />
                Historial de advertencias, restricciones y sanciones
              </h2>

              {appealFeedback && (
                <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-900 dark:text-emerald-200">
                  {appealFeedback}
                </div>
              )}

              <div className="space-y-3">
                {inbox.sanctions.map((sanc) => {
                  const linkedAppeal = inbox.appeals.find((a) => a.sanctionId === sanc.id);
                  return (
                    <div
                      key={sanc.id}
                      className="rounded-xl border border-rose-200 dark:border-rose-900 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-rose-700 dark:text-rose-400">
                          {sanc.levelLabel} · Estado: {sanc.status}
                        </span>
                        <span className="font-metrics text-zinc-500 dark:text-zinc-400">
                          {new Date(sanc.createdAt).toLocaleString('es-AR')}
                        </span>
                      </div>
                      <div className="text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
                        <p>
                          <strong>Elemento afectado:</strong> {sanc.involvedContentTitle}
                        </p>
                        <p>
                          <strong>Norma incumplida:</strong> {sanc.ruleViolated}
                        </p>
                        <p>
                          <strong>Motivo:</strong> {sanc.reason}
                        </p>
                        <p>
                          <strong>Indicaciones:</strong> {sanc.correctionGuidance}
                        </p>
                        {sanc.expiresAt && (
                          <p>
                            <strong>Fin de suspensión temporal:</strong>{' '}
                            {new Date(sanc.expiresAt).toLocaleString('es-AR')}
                          </p>
                        )}
                      </div>

                      {linkedAppeal ? (
                        <div className="rounded-lg bg-[#F2E9D8] dark:bg-zinc-950 border border-[#D6C8AF] dark:border-zinc-800 p-3 text-xs space-y-1">
                          <p className="font-semibold text-[#1E40AF] dark:text-blue-400">
                            Apelación presentada · Estado: {linkedAppeal.status}
                          </p>
                          <p className="text-zinc-600 dark:text-zinc-300">{linkedAppeal.explanation}</p>
                          {linkedAppeal.resolutionNote && (
                            <p className="text-emerald-700 dark:text-emerald-400">
                              Resolución: {linkedAppeal.resolutionNote}
                            </p>
                          )}
                        </div>
                      ) : (
                        sanc.appealable &&
                        sanc.status === 'activa' && (
                          <div>
                            {appealingSanctionId === sanc.id ? (
                              <div className="space-y-2 pt-2">
                                <textarea
                                  rows={3}
                                  value={appealExplanation}
                                  onChange={(e) => setAppealExplanation(e.target.value)}
                                  placeholder="Explica por qué consideras que la decisión fue incorrecta o desproporcionada..."
                                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                                />
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleSubmitAppeal(sanc.id)}
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] rounded-lg"
                                  >
                                    Enviar apelación
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAppealingSanctionId(null)}
                                    className="px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 rounded-lg"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAppealingSanctionId(sanc.id);
                                  setAppealExplanation('');
                                }}
                                className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
                              >
                                Apelar decisión
                              </button>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-8 space-y-3">
              <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
                Historial de notificaciones ({inbox.notifications.length})
              </h2>

              {inbox.notifications.length === 0 ? (
                <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No tienes notificaciones registradas todavía.
                </div>
              ) : (
                <div className="space-y-3">
                  {inbox.notifications.map((n) => (
                    <article
                      key={n.id}
                      className={`rounded-xl border p-5 space-y-3 ${
                        n.read
                          ? 'border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900'
                          : 'border-[#1E40AF] bg-[#FAF4E8] dark:bg-zinc-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-metrics text-[#1E40AF] dark:text-blue-400 uppercase">
                            {n.category} · {new Date(n.createdAt).toLocaleString('es-AR')}
                          </span>
                          <h3 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                            {n.title}
                          </h3>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={async () => {
                              await safeFetchJson(`/api/notifications/${n.id}/read`, {
                                method: 'POST',
                                headers: {Authorization: `Bearer ${authToken}`},
                              });
                              await loadInbox();
                            }}
                            className="inline-flex items-center gap-1 text-xs text-[#1E40AF] dark:text-blue-400 hover:underline"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Marcar leída</span>
                          </button>
                        )}
                      </div>

                      <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {n.message}
                      </p>

                      {n.moderationDetails && (
                        <div className="rounded-lg bg-[#F2E9D8] dark:bg-zinc-950 border border-[#D6C8AF] dark:border-zinc-800 p-3 text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
                          <p>
                            <strong>Contenido involucrado:</strong>{' '}
                            {n.moderationDetails.involvedContent}
                          </p>
                          <p>
                            <strong>Norma incumplida:</strong> {n.moderationDetails.ruleViolated}
                          </p>
                          <p>
                            <strong>Motivo:</strong> {n.moderationDetails.reason}
                          </p>
                          <p>
                            <strong>Medida tomada:</strong> {n.moderationDetails.measureTaken}
                          </p>
                          {n.moderationDetails.durationText && (
                            <p>
                              <strong>Duración:</strong> {n.moderationDetails.durationText}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="pt-2 border-t border-[#D6C8AF] dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <Bell className="w-3 h-3" /> Interna: {n.channels.inApp.status}
                          </span>
                          <span className="inline-flex items-center gap-1" title={n.channels.email.detail}>
                            <Mail className="w-3 h-3" /> Correo: {n.channels.email.status}
                          </span>
                          <span className="inline-flex items-center gap-1" title={n.channels.push.detail}>
                            <Smartphone className="w-3 h-3" /> Push: {n.channels.push.status}
                          </span>
                        </div>

                        {(n.channels.email.status === 'failed' ||
                          n.channels.email.status === 'not_configured' ||
                          n.channels.push.status === 'failed') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await safeFetchJson(`/api/notifications/${n.id}/retry`, {
                                method: 'POST',
                                headers: {Authorization: `Bearer ${authToken}`},
                              });
                              await loadInbox();
                            }}
                            className="inline-flex items-center gap-1 text-[#1E40AF] dark:text-blue-400 hover:underline"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Reintentar envío</span>
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* General Notification Preferences (Section 13) */}
            <aside className="lg:col-span-4 rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-4 h-fit">
              <h2 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                Preferencias de notificación
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Los avisos obligatorios sobre infracciones, seguridad o cambios legales se envían siempre conforme a la ley.
              </p>

              <div className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                {(
                  [
                    {key: 'likes', label: 'Me gusta en mis obras'},
                    {key: 'comments', label: 'Nuevos comentarios'},
                    {key: 'newFollowers', label: 'Nuevos seguidores'},
                    {key: 'collabInvites', label: 'Invitaciones colaborativas'},
                    {key: 'workActivity', label: 'Actividad en obras'},
                    {key: 'platformUpdates', label: 'Novedades de ESCRITOSIA'},
                  ] as const
                ).map((item) => (
                  <label key={item.key} className="flex items-center justify-between gap-2 cursor-pointer">
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={prefs[item.key]}
                      onChange={(e) =>
                        void handleSaveNotifPrefs({...prefs, [item.key]: e.target.checked})
                      }
                    />
                  </label>
                ))}
              </div>

              <div className="pt-3 border-t border-[#D6C8AF] dark:border-zinc-800 space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                <p className="font-medium text-[#18181B] dark:text-zinc-100">
                  Canales para avisos generales
                </p>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Notificación interna</span>
                  <input
                    type="checkbox"
                    checked={prefs.channels.inApp}
                    onChange={(e) =>
                      void handleSaveNotifPrefs({
                        ...prefs,
                        channels: {...prefs.channels, inApp: e.target.checked},
                      })
                    }
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Correo electrónico</span>
                  <input
                    type="checkbox"
                    checked={prefs.channels.email}
                    onChange={(e) =>
                      void handleSaveNotifPrefs({
                        ...prefs,
                        channels: {...prefs.channels, email: e.target.checked},
                      })
                    }
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Notificación push</span>
                  <input
                    type="checkbox"
                    checked={prefs.channels.push}
                    onChange={(e) =>
                      void handleSaveNotifPrefs({
                        ...prefs,
                        channels: {...prefs.channels, push: e.target.checked},
                      })
                    }
                  />
                </label>
              </div>
            </aside>
          </div>
        </div>
      )}

      {subTab === 'legal' && (
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-8">
          <LegalCenterView
            acceptedPolicies={currentUser.acceptedPolicies}
            pendingPolicyUpdates={currentUser.pendingPolicyUpdates ?? []}
            onAcceptPolicy={handleAcceptPolicies}
          />
        </div>
      )}

      {subTab === 'admin' && (
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-8">
          {canAccessAdminTab ? (
            <AdminModerationPanel
              authToken={authToken}
              currentUser={currentUser}
              onUserUpdated={onUserUpdated}
            />
          ) : (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-[#FAF4E8] dark:bg-zinc-900 p-6 max-w-xl space-y-2">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
                <Lock className="w-5 h-5" />
                <h2 className="font-editorial text-2xl font-semibold">Acceso restringido</h2>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Esta vista está habilitada únicamente para usuarios con rol <strong>Administrador</strong>.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
