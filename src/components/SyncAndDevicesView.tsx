import {
  AlertTriangle,
  Check,
  HardDrive,
  Laptop,
  LogOut,
  Moon,
  RefreshCw,
  Shield,
  Sliders,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import type {
  AccountProfile,
  ImageGenerationConfig,
  ImageProviderInfo,
  LiteraryDocument,
} from '../types/escritosia';
import {PWAInstallButton} from './PWAInstallButton';
import {SyncStatusLabel} from './SyncStatusLabel';
import {safeFetchJson} from '../utils/apiClient';

interface SyncAndDevicesViewProps {
  authToken: string;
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

export const SyncAndDevicesView: React.FC<SyncAndDevicesViewProps> = ({
  authToken,
  account,
  documents,
  deviceId,
  deviceName,
  darkMode,
  onToggleDarkMode,
  onChangeDeviceName,
  browserOnline,
  simulatedOffline,
  onToggleSimulatedOffline,
  pendingCount,
  syncing,
  lastSyncNotice,
  onSyncNow,
  onSimulateRemoteEdit,
  onOpenConflictModal,
  onToggleDocOffline,
  onPurgeLocalVault,
  onSignOut,
}) => {
  const [editingDevice, setEditingDevice] = useState(deviceName);
  const [simDocId, setSimDocId] = useState(documents[0]?.id ?? '');
  const [simDevice, setSimDevice] = useState('iPad de viaje');
  const [simText, setSimText] = useState(
    'Párrafo añadido desde otro dispositivo mientras viajaba sin cobertura estable.'
  );
  const [simFeedback, setSimFeedback] = useState<string | null>(null);
  const [imgConfig, setImgConfig] = useState<ImageGenerationConfig | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const effectivelyOnline = browserOnline && !simulatedOffline;

  useEffect(() => {
    if (!simDocId && documents[0]?.id) {
      setSimDocId(documents[0].id);
    }
  }, [documents, simDocId]);

  useEffect(() => {
    if (!effectivelyOnline || !authToken) return;
    void safeFetchJson<ImageGenerationConfig>('/api/images/config', {
      headers: {Authorization: `Bearer ${authToken}`},
    }).then((result) => {
      if (result.ok && result.data) setImgConfig(result.data);
    });
  }, [effectivelyOnline, authToken]);

  const handleSaveConfig = async (
    activeProviderId: ImageProviderInfo['id'],
    dailyLimit: number
  ) => {
    setSavingConfig(true);
    try {
      const result = await safeFetchJson<ImageGenerationConfig>('/api/images/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({activeProviderId, dailyLimit}),
      });
      if (result.ok && result.data) {
        setImgConfig(result.data);
      } else {
        setImgConfig((prev) =>
          prev ? {...prev, activeProviderId, dailyLimit} : prev
        );
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const conflictedDocs = documents.filter((d) => d.syncStatus === 'conflict' || d.conflictRemote);
  const offlineReadyDocs = documents.filter((d) => d.downloadedOffline);
  const cloudOnlyDocs = documents.filter((d) => !d.downloadedOffline);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-6">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
            Sincronización, cuenta y dispositivos
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Sesión privada de {account.authorName} · {account.email} · {account.planLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkMode ? 'Modo claro' : 'Modo oscuro'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSimulatedOffline}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition whitespace-nowrap ${
              simulatedOffline
                ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                : 'border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800'
            }`}
          >
            {simulatedOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            <span>{simulatedOffline ? 'Reconectar ahora' : 'Simular desconexión'}</span>
          </button>

          <button
            type="button"
            disabled={!effectivelyOnline || syncing}
            onClick={() => void onSyncNow()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Sincronizando...' : 'Sincronizar manualmente'}</span>
          </button>
        </div>
      </div>

      {lastSyncNotice && (
        <div className="rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 px-4 py-3 text-xs text-zinc-700 dark:text-zinc-300 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>{lastSyncNotice}</span>
        </div>
      )}

      {conflictedDocs.length > 0 && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-5 space-y-3">
          <div className="flex items-center gap-2 text-rose-900 dark:text-rose-200 font-medium text-sm">
            <AlertTriangle className="w-4 h-4" />
            <span>
              {conflictedDocs.length} conflicto(s) pendiente(s) de revisión sin sobrescritura
            </span>
          </div>
          <div className="space-y-2">
            {conflictedDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FAF4E8] dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-[#18181B] dark:text-zinc-100">
                    {doc.title || 'Sin título'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Modificado localmente y también desde {doc.conflictRemote?.deviceName ?? 'otro dispositivo'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenConflictModal(doc)}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
                >
                  Comparar y resolver
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Estado de red</p>
          <p className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100 flex items-center gap-2">
            {effectivelyOnline ? (
              <>
                <Wifi className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                <span>Conectado</span>
              </>
            ) : (
              <>
                <WifiOff className="w-5 h-5 text-amber-700 dark:text-amber-400" />
                <span>Sin conexión</span>
              </>
            )}
          </p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            {effectivelyOnline
              ? 'La sincronización automática se activa al guardar cambios.'
              : 'Los cambios se almacenan de forma privada en este dispositivo.'}
          </p>
        </div>

        <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Cola de cambios locales</p>
          <p className="font-metrics text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
            {pendingCount}
          </p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Última sincronización:{' '}
            <span className="font-metrics">
              {account.lastSyncAt
                ? new Date(account.lastSyncAt).toLocaleTimeString('es-ES')
                : 'Pendiente'}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Este dispositivo ({deviceId})</p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={editingDevice}
              onChange={(e) => setEditingDevice(e.target.value)}
              className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => void onChangeDeviceName(editingDevice)}
              className="px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 shrink-0"
            >
              Guardar
            </button>
          </div>
          <div className="pt-1">
            <PWAInstallButton variant="panel" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Disponibilidad sin conexión
            </h2>
            <span className="text-xs font-metrics text-zinc-500 dark:text-zinc-400">
              {offlineReadyDocs.length} locales · {cloudOnlyDocs.length} solo en línea
            </span>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            ESCRITOSIA distingue con precisión qué obras fueron descargadas en este dispositivo y cuáles requieren conexión para consultarse.
          </p>

          <ul className="divide-y divide-[#D6C8AF] dark:divide-zinc-800">
            {documents.map((doc) => (
              <li key={doc.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#18181B] dark:text-zinc-100 truncate">
                    {doc.title || 'Sin título'}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <SyncStatusLabel status={doc.syncStatus} compact />
                    <span aria-hidden="true">·</span>
                    <span>
                      {doc.downloadedOffline
                        ? 'Descargado en dispositivo'
                        : 'Solo en servidor (requiere internet)'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onToggleDocOffline(doc.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>{doc.downloadedOffline ? 'Quitar local' : 'Descargar offline'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Laptop className="w-5 h-5 text-[#1E40AF] dark:text-blue-400" />
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Prueba de sincronización multidispositivo
            </h2>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Para comprobar la resolución de conflictos: 1) Activa <strong>Simular desconexión</strong>, 2) edita un escrito sin conexión y 3) registra aquí una edición remota (o hazla antes de desconectarte) para comparar ambas versiones al reconectar.
          </p>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Escrito destino en servidor
              </label>
              <select
                value={simDocId}
                onChange={(e) => setSimDocId(e.target.value)}
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 px-3 py-2 text-xs"
              >
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || 'Sin título'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Otro dispositivo emisor
              </label>
              <input
                type="text"
                value={simDevice}
                onChange={(e) => setSimDevice(e.target.value)}
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Párrafo editado remotamente
              </label>
              <textarea
                rows={2}
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 px-3 py-2 text-xs"
              />
            </div>

            {simFeedback && (
              <p className="text-xs text-[#1E40AF] dark:text-blue-400">{simFeedback}</p>
            )}

            <button
              type="button"
              disabled={!browserOnline || !simDocId}
              onClick={async () => {
                setSimFeedback(null);
                await onSimulateRemoteEdit(simDocId, simDevice, simText);
                setSimFeedback(
                  `El servidor registró una nueva versión desde «${simDevice}». Edita el mismo escrito localmente y sincroniza para ver la comparación de conflicto.`
                );
              }}
              className="px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50"
            >
              Registrar cambio remoto en servidor
            </button>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#1E40AF] dark:text-blue-400" />
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Proveedor de IA y control de consumo
            </h2>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Todas las claves y llamadas de IA se ejecutan exclusivamente en el servidor bajo tu cuenta autenticada.
          </p>

          {imgConfig ? (
            <div className="space-y-4">
              <div className="space-y-2">
                {imgConfig.providers.map((prov) => (
                  <label
                    key={prov.id}
                    className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition ${
                      imgConfig.activeProviderId === prov.id
                        ? 'border-[#1E40AF] bg-[#1E40AF]/5 dark:bg-blue-950/30'
                        : 'border-[#D6C8AF] dark:border-zinc-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="img-provider"
                      checked={imgConfig.activeProviderId === prov.id}
                      disabled={savingConfig}
                      onChange={() => void handleSaveConfig(prov.id, imgConfig.dailyLimit)}
                      className="mt-1"
                    />
                    <div className="text-xs">
                      <p className="font-medium text-[#18181B] dark:text-zinc-100">
                        {prov.name}
                      </p>
                      <p className="text-zinc-600 dark:text-zinc-400 mt-0.5">{prov.description}</p>
                      <p className="text-[11px] font-metrics text-zinc-500 dark:text-zinc-400 mt-1">
                        Costo: {prov.creditCostPerImage} crédito(s) ·{' '}
                        {prov.configured ? 'Configurado en servidor' : 'Requiere variable en servidor'}
                      </p>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                <div>
                  <label className="text-xs font-medium text-[#18181B] dark:text-zinc-100">
                    Límite diario de créditos ({imgConfig.usedToday} usados hoy)
                  </label>
                </div>
                <input
                  type="number"
                  min={1}
                  max={imgConfig.maxAllowedDailyLimit}
                  value={imgConfig.dailyLimit}
                  onChange={(e) =>
                    void handleSaveConfig(
                      imgConfig.activeProviderId,
                      Number(e.target.value) || 15
                    )
                  }
                  className="w-20 rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100 px-2.5 py-1.5 text-xs font-metrics text-right"
                />
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Conéctate para administrar el proveedor y los límites diarios del servidor.
            </p>
          )}
        </section>

        <section className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#1E40AF] dark:text-blue-400" />
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Privacidad de sesión y cierre seguro
            </h2>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Tu espacio local está aislado únicamente para tu cuenta. Si utilizas un equipo compartido, cierra sesión y limpia las copias locales para proteger tu privacidad.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => void onSignOut(false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar sesión</span>
            </button>

            <button
              type="button"
              onClick={() => void onSignOut(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Cerrar sesión y borrar datos locales</span>
            </button>

            <button
              type="button"
              onClick={() => void onPurgeLocalVault()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <span>Solo limpiar caché local</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
