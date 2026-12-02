import {
  Ban,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  EyeOff,
  FileEdit,
  Gavel,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  UserCog,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  changeUserRoleWithOptionalCode,
  claimAdminWithServerCode,
  generateFounderAdminCode,
  isFounderEmail,
  listFounderAdminCodesWithScope,
  revokeFounderAdminCode,
} from '../services/authService';
import type {
  AdminAuditEntry,
  AdminServerCodeRecord,
  AuthUser,
  LegalDocumentRecord,
  ModerationAppeal,
  ModerationReport,
  ModerationSanction,
  PrivacyArCoRequest,
  SanctionLevel,
  UserRole,
} from '../types/escritosia';
import {safeFetchJson} from '../utils/apiClient';

interface AdminModerationPanelProps {
  authToken: string;
  currentUser: AuthUser;
  onUserUpdated: (user: AuthUser, newToken?: string) => void;
}

interface DashboardPayload {
  stats: {
    totalReports: number;
    pendingReports: number;
    urgentReports: number;
    activeSanctions: number;
    pendingAppeals: number;
    pendingPrivacyRequests: number;
  };
  reports: ModerationReport[];
  sanctions: ModerationSanction[];
  appeals: ModerationAppeal[];
  privacyRequests: PrivacyArCoRequest[];
  auditLogs: AdminAuditEntry[];
  users: Array<{
    id: string;
    authorName: string;
    email: string;
    role: UserRole;
    isFounder?: boolean;
    isMinor: boolean;
    accountStatus: string;
    createdAt: string;
  }>;
  legalDocuments: LegalDocumentRecord[];
}

export const AdminModerationPanel: React.FC<AdminModerationPanelProps> = ({
  authToken,
  currentUser,
  onUserUpdated,
}) => {
  const isFounder = Boolean(
    currentUser.isFounder ||
      isFounderEmail(currentUser.email) ||
      isFounderEmail(currentUser.googleEmail)
  );
  const isAdmin = currentUser.role === 'admin' || isFounder;

  const [claimPasscode, setClaimPasscode] = useState('');
  const [claimMsg, setClaimMsg] = useState<string | null>(null);
  const [claimingAdmin, setClaimingAdmin] = useState(false);

  const [tab, setTab] = useState<
    'reports' | 'sanctions' | 'appeals' | 'privacy' | 'legal' | 'roles' | 'codes' | 'audit'
  >(isFounder ? 'codes' : 'reports');
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Founder Server Admin Codes state
  const [adminCodes, setAdminCodes] = useState<AdminServerCodeRecord[]>([]);
  const [codesStorageScope, setCodesStorageScope] = useState<'server' | 'browser' | null>(null);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [codeLabel, setCodeLabel] = useState('');
  const [codeSingleUse, setCodeSingleUse] = useState(true);
  const [codeExpiresHours, setCodeExpiresHours] = useState<string>('168');
  const [generatingCode, setGeneratingCode] = useState(false);
  const [newlyGeneratedCode, setNewlyGeneratedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [codesError, setCodesError] = useState<string | null>(null);

  // Non-founder admin promotion code modal
  const [promoteAdminTarget, setPromoteAdminTarget] = useState<{
    userId: string;
    authorName: string;
  } | null>(null);
  const [promoteAdminCode, setPromoteAdminCode] = useState('');
  const [promoteAdminError, setPromoteAdminError] = useState<string | null>(null);

  // Report history filters
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatusFilter, setReportStatusFilter] = useState<'all' | ModerationReport['status']>('all');
  const [reportPriorityFilter, setReportPriorityFilter] = useState<'all' | 'urgente' | 'normal'>('all');

  // Sanction management filters & editor state
  const [sanctionSearch, setSanctionSearch] = useState('');
  const [sanctionStatusFilter, setSanctionStatusFilter] = useState<'all' | ModerationSanction['status']>('all');
  const [sanctionLevelFilter, setSanctionLevelFilter] = useState<'all' | '1' | '2' | '3' | '4'>('all');

  const [sanctionTarget, setSanctionTarget] = useState<ModerationReport | null>(null);
  const [directSanctionUserId, setDirectSanctionUserId] = useState<string | null>(null);
  const [editingSanction, setEditingSanction] = useState<ModerationSanction | null>(null);
  const [sanctionLevel, setSanctionLevel] = useState<SanctionLevel>(1);
  const [ruleViolated, setRuleViolated] = useState('Normas de convivencia');
  const [reasonText, setReasonText] = useState('');
  const [guidanceText, setGuidanceText] = useState('');
  const [durationHours, setDurationHours] = useState(72);

  // Legal editor state
  const [editingLegal, setEditingLegal] = useState<LegalDocumentRecord | null>(null);
  const [legalVersion, setLegalVersion] = useState('');
  const [legalSummary, setLegalSummary] = useState('');
  const [legalReaccept, setLegalReaccept] = useState(true);

  const loadDashboard = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const result = await safeFetchJson<DashboardPayload>('/api/admin/reports-sanctions', {
        headers: {Authorization: `Bearer ${authToken}`},
      });
      if (result.ok && result.data) {
        setDashboard(result.data);
      }
    } finally {
      setLoading(false);
    }
  }, [authToken, isAdmin]);

  const loadAdminCodes = useCallback(async () => {
    if (!isFounder || !isAdmin) return;
    setLoadingCodes(true);
    setCodesError(null);
    try {
      const {codes, storageScope} = await listFounderAdminCodesWithScope({
        currentUser,
        authToken,
      });
      setAdminCodes(codes);
      setCodesStorageScope(storageScope);
    } catch (err) {
      setCodesError(
        err instanceof Error ? err.message : 'No se pudieron cargar los códigos de administrador.'
      );
    } finally {
      setLoadingCodes(false);
    }
  }, [authToken, currentUser, isAdmin, isFounder]);

  useEffect(() => {
    if (isAdmin) void loadDashboard();
    if (isFounder && isAdmin) void loadAdminCodes();
  }, [isAdmin, isFounder, loadAdminCodes, loadDashboard]);

  const filteredReports = useMemo(() => {
    if (!dashboard) return [];
    const q = reportSearch.trim().toLowerCase();
    return dashboard.reports.filter((rep) => {
      if (reportStatusFilter !== 'all' && rep.status !== reportStatusFilter) return false;
      if (reportPriorityFilter !== 'all' && rep.priority !== reportPriorityFilter) return false;
      if (!q) return true;
      return (
        rep.targetUserName.toLowerCase().includes(q) ||
        (rep.reporterName ?? '').toLowerCase().includes(q) ||
        rep.targetSnippet.toLowerCase().includes(q) ||
        rep.reason.toLowerCase().includes(q) ||
        rep.description.toLowerCase().includes(q) ||
        rep.id.toLowerCase().includes(q)
      );
    });
  }, [dashboard, reportSearch, reportStatusFilter, reportPriorityFilter]);

  const filteredSanctions = useMemo(() => {
    if (!dashboard) return [];
    const q = sanctionSearch.trim().toLowerCase();
    return dashboard.sanctions.filter((s) => {
      if (sanctionStatusFilter !== 'all' && s.status !== sanctionStatusFilter) return false;
      if (sanctionLevelFilter !== 'all' && String(s.level) !== sanctionLevelFilter) return false;
      if (!q) return true;
      return (
        s.targetUserName.toLowerCase().includes(q) ||
        s.involvedContentTitle.toLowerCase().includes(q) ||
        s.ruleViolated.toLowerCase().includes(q) ||
        s.reason.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [dashboard, sanctionSearch, sanctionStatusFilter, sanctionLevelFilter]);

  const reportedUsersList = useMemo(() => {
    if (!dashboard) return [];
    const seen = new Map<string, {id: string; authorName: string; reportsCount: number}>();
    for (const r of dashboard.reports) {
      const prev = seen.get(r.targetUserId);
      if (prev) prev.reportsCount += 1;
      else seen.set(r.targetUserId, {id: r.targetUserId, authorName: r.targetUserName, reportsCount: 1});
    }
    return Array.from(seen.values());
  }, [dashboard]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimMsg(null);
    const trimmedCode = claimPasscode.trim();
    if (!trimmedCode) {
      setClaimMsg('Ingresa un código de administrador antes de intentar validarlo.');
      return;
    }
    setClaimingAdmin(true);
    try {
      const result = await claimAdminWithServerCode({
        currentUser,
        authToken,
        passcode: trimmedCode,
      });
      onUserUpdated(result.user, result.token);
      setClaimPasscode('');
    } catch (err) {
      setClaimMsg(
        err instanceof Error ? err.message : 'No se pudo validar el código de administrador.'
      );
    } finally {
      setClaimingAdmin(false);
    }
  };

  const handleGenerateAdminCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodesError(null);
    setGeneratingCode(true);
    setCopiedCode(false);
    try {
      const parsedHours = codeExpiresHours === 'none' ? null : Number(codeExpiresHours);
      const {record, plainCode, storageScope} = await generateFounderAdminCode({
        currentUser,
        authToken,
        label: codeLabel,
        singleUse: codeSingleUse,
        expiresInHours: parsedHours,
      });
      setNewlyGeneratedCode(plainCode);
      setCodesStorageScope(storageScope);
      setAdminCodes((prev) => [record, ...prev]);
      setCodeLabel('');
      setActionFeedback('Código único de administrador generado. Cópialo ahora para compartirlo.');
    } catch (err) {
      setCodesError(
        err instanceof Error ? err.message : 'No se pudo generar el código de administrador.'
      );
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleRevokeCode = async (codeId: string) => {
    setCodesError(null);
    try {
      const updated = await revokeFounderAdminCode({currentUser, authToken, codeId});
      setAdminCodes((prev) => prev.map((c) => (c.id === codeId ? updated : c)));
      setActionFeedback(`Código ${updated.codePreview} revocado correctamente.`);
    } catch (err) {
      setCodesError(err instanceof Error ? err.message : 'No se pudo revocar el código.');
    }
  };

  const handleCopyPlainCode = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setCodesError('No se pudo copiar automáticamente; selecciona el código manualmente.');
    }
  };

  const runModerationAction = async (payload: Record<string, unknown>) => {
    setActionFeedback(null);
    const result = await safeFetchJson<{error?: string}>('/api/moderation/action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!result.ok) {
      setActionFeedback(result.error || 'No se pudo completar la acción.');
      return false;
    }
    setActionFeedback('Acción registrada en el historial de auditoría.');
    await loadDashboard();
    return true;
  };

  const handleResolveAppeal = async (
    appealId: string,
    decision: 'aceptada' | 'rechazada' | 'en_revision',
    resolutionNote: string
  ) => {
    setActionFeedback(null);
    const result = await safeFetchJson<{error?: string}>(`/api/moderation/appeals/${appealId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({decision, resolutionNote}),
    });
    if (!result.ok) {
      setActionFeedback(result.error || 'No se pudo resolver la apelación.');
      return;
    }
    setActionFeedback(`Apelación actualizada a «${decision}» y usuario notificado.`);
    await loadDashboard();
  };

  const handleRevokeSanction = async (sanctionId: string) => {
    setActionFeedback(null);
    const result = await safeFetchJson<{error?: string}>(
      `/api/admin/sanctions/${sanctionId}/revoke`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          resolutionNote: 'Sanción revocada manualmente desde el panel de Administración.',
        }),
      }
    );
    if (!result.ok) {
      setActionFeedback(result.error || 'No se pudo revocar la sanción.');
      return;
    }
    setActionFeedback('Sanción revocada, permisos/contenidos restaurados y usuario notificado.');
    await loadDashboard();
  };

  const handleUpdateSanction = async (sanctionId: string) => {
    setActionFeedback(null);
    const result = await safeFetchJson<{error?: string}>(`/api/admin/sanctions/${sanctionId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        level: sanctionLevel,
        durationHours: sanctionLevel === 3 ? durationHours : undefined,
        ruleViolated,
        reason: reasonText,
        correctionGuidance: guidanceText,
      }),
    });
    if (!result.ok) {
      setActionFeedback(result.error || 'No se pudo actualizar la sanción.');
      return false;
    }
    setActionFeedback('Sanción actualizada en el historial y usuario notificado.');
    await loadDashboard();
    return true;
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-5 max-w-xl">
        <div className="flex items-center gap-2.5">
          <Shield className="w-5 h-5 text-[#1E40AF] dark:text-blue-400" />
          <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
            Activación de rol Administrador
          </h2>
        </div>

        <form onSubmit={(e) => void handleClaimAdmin(e)} className="space-y-4">
          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-4 text-xs text-blue-900 dark:text-blue-200 space-y-1">
            <p className="font-semibold">Código de servidor gestionado por el Fundador</p>
            <p>
              Para elevar los permisos de tu cuenta a Administrador, ingresa un código único emitido desde el panel de la cuenta Fundador / Administrador.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Código de administrador de servidor
            </label>
            <input
              type="text"
              required
              value={claimPasscode}
              onChange={(e) => setClaimPasscode(e.target.value)}
              placeholder="ESC-ADM-XXXX-XXXX-XXXX"
              className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm font-metrics uppercase text-[#18181B] dark:text-zinc-100"
            />
          </div>

          {claimMsg && (
            <p className="text-xs text-rose-700 dark:text-rose-400">{claimMsg}</p>
          )}

          <button
            type="submit"
            disabled={claimingAdmin}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{claimingAdmin ? 'Validando código...' : 'Validar código y activar Administrador'}</span>
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Administración: Historial de denuncias y sanciones
            </h2>
            {isFounder && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#1E40AF] text-white">
                <Shield className="w-3 h-3" />
                <span>Fundador / Administrador</span>
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            {isFounder
              ? 'Acceso exclusivo del Fundador / Administrador. Puedes gestionar moderación global y emitir o revocar códigos de administrador de servidor.'
              : 'Acceso exclusivo de Administrador. Todas las decisiones quedan registradas en auditoría y notifican formalmente al usuario afectado.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadDashboard();
            if (isFounder) void loadAdminCodes();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || loadingCodes ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      {dashboard && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[
            {label: 'Denuncias pendientes', val: dashboard.stats.pendingReports},
            {label: 'Prioridad urgente', val: dashboard.stats.urgentReports},
            {label: 'Sanciones activas', val: dashboard.stats.activeSanctions},
            {label: 'Apelaciones abiertas', val: dashboard.stats.pendingAppeals},
            {label: 'Solicitudes ARCO', val: dashboard.stats.pendingPrivacyRequests},
            {label: 'Total reportes', val: dashboard.stats.totalReports},
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-3.5"
            >
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{stat.label}</p>
              <p className="font-metrics text-xl font-semibold text-[#18181B] dark:text-zinc-100 mt-0.5">
                {stat.val}
              </p>
            </div>
          ))}
        </div>
      )}

      {actionFeedback && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionFeedback}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
        {(
          [
            ...(isFounder
              ? [{id: 'codes' as const, label: 'Códigos de Administrador', icon: KeyRound}]
              : []),
            {id: 'reports' as const, label: 'Historial de denuncias', icon: ShieldAlert},
            {id: 'sanctions' as const, label: 'Gestión de sanciones', icon: Gavel},
            {id: 'appeals' as const, label: 'Apelaciones', icon: RotateCcw},
            {id: 'privacy' as const, label: 'Privacidad ARCO', icon: Lock},
            {id: 'legal' as const, label: 'Políticas legales', icon: Scale},
            {id: 'roles' as const, label: 'Roles y usuarios', icon: UserCog},
            {id: 'audit' as const, label: 'Auditoría', icon: ClipboardList},
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
              tab === item.id
                ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {dashboard && tab === 'reports' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-4 text-xs">
            <div className="md:col-span-2 relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Buscar por usuario reportado, denunciante, motivo o contenido..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100"
              />
            </div>
            <select
              value={reportStatusFilter}
              onChange={(e) =>
                setReportStatusFilter(e.target.value as 'all' | ModerationReport['status'])
              }
              aria-label="Filtrar denuncias por estado"
              className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-[#18181B] dark:text-zinc-100"
            >
              <option value="all">Todos los estados ({dashboard.reports.length})</option>
              <option value="pendiente">Pendientes</option>
              <option value="en_revision">En revisión</option>
              <option value="resuelta">Resueltas</option>
              <option value="desestimada">Desestimadas</option>
            </select>
            <select
              value={reportPriorityFilter}
              onChange={(e) =>
                setReportPriorityFilter(e.target.value as 'all' | 'urgente' | 'normal')
              }
              aria-label="Filtrar denuncias por prioridad"
              className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-[#18181B] dark:text-zinc-100"
            >
              <option value="all">Todas las prioridades</option>
              <option value="urgente">Prioridad urgente</option>
              <option value="normal">Prioridad normal</option>
            </select>
          </div>

          {filteredReports.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              No hay denuncias que coincidan con el filtro seleccionado.
            </p>
          ) : (
            filteredReports.map((rep) => {
              const userActiveSanctions = dashboard.sanctions.filter(
                (s) => s.targetUserId === rep.targetUserId && s.status === 'activa'
              ).length;

              return (
                <div
                  key={rep.id}
                  className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          rep.priority === 'urgente'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-[#1E40AF] dark:text-blue-400'
                        }`}
                      >
                        {rep.priority === 'urgente' ? 'PRIORIDAD URGENTE' : 'Revisión normal'}
                      </span>
                      <span className="text-zinc-400">·</span>
                      <span className="font-metrics uppercase">{rep.status}</span>
                      <span className="text-zinc-400">·</span>
                      <span className="font-metrics text-zinc-500 dark:text-zinc-400">{rep.id}</span>
                      <span className="text-zinc-400">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {new Date(rep.createdAt).toLocaleString('es-AR')}
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Tipo: <strong>{rep.targetType}</strong> · Motivo: <strong>{rep.reason}</strong>
                    </span>
                  </div>

                  <div className="text-xs space-y-1">
                    <p className="text-[#18181B] dark:text-zinc-100 font-medium">
                      Usuario reportado: {rep.targetUserName}{' '}
                      {userActiveSanctions > 0 && (
                        <span className="text-rose-700 dark:text-rose-400 font-normal">
                          ({userActiveSanctions} sanción/es activa/s)
                        </span>
                      )}{' '}
                      · Elemento: {rep.targetSnippet}
                    </p>
                    {rep.reporterName && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Denunciante confidencial (solo visible para Administrador): {rep.reporterName}
                      </p>
                    )}
                    {rep.description && (
                      <p className="text-zinc-600 dark:text-zinc-300">{rep.description}</p>
                    )}
                    {rep.plagiarismReferenceUrl && (
                      <p className="text-[#1E40AF] dark:text-blue-400">
                        Referencia de plagio: {rep.plagiarismReferenceUrl}
                      </p>
                    )}
                    {rep.resolutionNote && (
                      <p className="text-emerald-700 dark:text-emerald-400">
                        Resolución: {rep.resolutionNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() =>
                        void runModerationAction({
                          reportId: rep.id,
                          targetUserId: rep.targetUserId,
                          action: 'mark_reviewing',
                        })
                      }
                      className="px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      En revisión
                    </button>

                    {(rep.targetType === 'publication' ||
                      rep.targetType === 'plagiarism' ||
                      rep.targetType === 'comment') && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void runModerationAction({
                              targetUserId: rep.targetUserId,
                              action: 'temp_hide_content',
                              targetContentType: rep.targetType === 'comment' ? 'comment' : 'publication',
                              targetContentId: rep.targetId,
                              reason: `Ocultamiento preventivo durante evaluación (${rep.reason})`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 rounded-lg"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Ocultar preventivamente</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runModerationAction({
                              targetUserId: rep.targetUserId,
                              action: 'restore_content',
                              targetContentType: rep.targetType === 'comment' ? 'comment' : 'publication',
                              targetContentId: rep.targetId,
                            })
                          }
                          className="px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg"
                        >
                          Restaurar contenido
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        void runModerationAction({
                          reportId: rep.id,
                          targetUserId: rep.targetUserId,
                          action: 'dismiss',
                          resolutionNote: 'Revisado contextualmente: no infringe las normas.',
                        })
                      }
                      className="px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 rounded-lg"
                    >
                      Desestimar
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingSanction(null);
                        setDirectSanctionUserId(null);
                        setSanctionTarget(rep);
                        setSanctionLevel(rep.targetType === 'plagiarism' ? 2 : 1);
                        setRuleViolated(
                          rep.targetType === 'plagiarism'
                            ? 'Propiedad intelectual (Ley 11.723)'
                            : 'Normas de convivencia y seguridad'
                        );
                        setReasonText('');
                        setGuidanceText('');
                      }}
                      className="ml-auto px-3 py-1.5 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
                    >
                      Aplicar medida / sanción
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {dashboard && tab === 'sanctions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-4 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sanctionSearch}
                  onChange={(e) => setSanctionSearch(e.target.value)}
                  placeholder="Buscar por usuario sancionado, norma o motivo..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 text-[#18181B] dark:text-zinc-100"
                />
              </div>

              <select
                value={sanctionStatusFilter}
                onChange={(e) =>
                  setSanctionStatusFilter(e.target.value as 'all' | ModerationSanction['status'])
                }
                aria-label="Filtrar sanciones por estado"
                className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-[#18181B] dark:text-zinc-100"
              >
                <option value="all">Todos los estados ({dashboard.sanctions.length})</option>
                <option value="activa">Activas</option>
                <option value="revocada">Revocadas</option>
                <option value="cumplida">Cumplidas</option>
              </select>

              <select
                value={sanctionLevelFilter}
                onChange={(e) =>
                  setSanctionLevelFilter(e.target.value as 'all' | '1' | '2' | '3' | '4')
                }
                aria-label="Filtrar sanciones por nivel"
                className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-[#18181B] dark:text-zinc-100"
              >
                <option value="all">Todos los niveles</option>
                <option value="1">Nivel 1 – Advertencia</option>
                <option value="2">Nivel 2 – Retirada de contenido</option>
                <option value="3">Nivel 3 – Suspensión temporal</option>
                <option value="4">Nivel 4 – Suspensión definitiva</option>
              </select>
            </div>

            {reportedUsersList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSanctionTarget(null);
                  setEditingSanction(null);
                  setDirectSanctionUserId(reportedUsersList[0].id);
                  setSanctionLevel(1);
                  setRuleViolated('Normas de convivencia y seguridad');
                  setReasonText('');
                  setGuidanceText('');
                  setDurationHours(72);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Sancionar usuario reportado</span>
              </button>
            )}
          </div>

          {filteredSanctions.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              No hay sanciones registradas con ese criterio.
            </p>
          ) : (
            filteredSanctions.map((sanc) => {
              const userRecord = dashboard.users.find((u) => u.id === sanc.targetUserId);
              return (
                <div
                  key={sanc.id}
                  className={`rounded-xl border bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-3 ${
                    sanc.status === 'activa'
                      ? 'border-rose-200 dark:border-rose-900/70'
                      : 'border-[#D6C8AF] dark:border-zinc-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          sanc.status === 'activa'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {sanc.levelLabel}
                      </span>
                      <span className="text-zinc-400">·</span>
                      <span className="font-metrics uppercase">{sanc.status}</span>
                      <span className="text-zinc-400">·</span>
                      <span className="font-metrics text-zinc-500 dark:text-zinc-400">{sanc.id}</span>
                    </div>
                    <span className="font-metrics text-[11px] text-zinc-500 dark:text-zinc-400">
                      {new Date(sanc.createdAt).toLocaleString('es-AR')}
                    </span>
                  </div>

                  <div className="text-xs space-y-1 text-zinc-700 dark:text-zinc-300">
                    <p className="text-[#18181B] dark:text-zinc-100 font-medium">
                      Usuario reportado: {sanc.targetUserName}
                      {userRecord && (
                        <span className="text-zinc-500 dark:text-zinc-400 font-normal">
                          {' '}
                          ({userRecord.email} · Cuenta: {userRecord.accountStatus})
                        </span>
                      )}
                    </p>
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
                        <strong>Vence el:</strong> {new Date(sanc.expiresAt).toLocaleString('es-AR')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        setSanctionTarget(null);
                        setDirectSanctionUserId(null);
                        setEditingSanction(sanc);
                        setSanctionLevel(sanc.level);
                        setRuleViolated(sanc.ruleViolated);
                        setReasonText(sanc.reason);
                        setGuidanceText(sanc.correctionGuidance);
                        setDurationHours(sanc.durationHours ?? 72);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Modificar sanción</span>
                    </button>

                    {sanc.status === 'activa' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeSanction(sanc.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Revocar sanción y restaurar</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Sanction Create / Direct / Edit Modal */}
      {(sanctionTarget || directSanctionUserId || editingSanction) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl space-y-4">
            <h3 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              {editingSanction
                ? `Modificar sanción de ${editingSanction.targetUserName}`
                : sanctionTarget
                  ? `Aplicar medida proporcional a ${sanctionTarget.targetUserName}`
                  : 'Aplicar sanción a usuario reportado'}
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Se enviará una notificación detallada obligatoria por canal interno, correo (si SMTP está configurado) y push.
            </p>

            <div className="space-y-3">
              {directSanctionUserId && !editingSanction && !sanctionTarget && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Usuario reportado
                  </label>
                  <select
                    value={directSanctionUserId}
                    onChange={(e) => setDirectSanctionUserId(e.target.value)}
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  >
                    {reportedUsersList.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.authorName} ({u.reportsCount} denuncia/s)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nivel de sanción
                </label>
                <select
                  value={sanctionLevel}
                  onChange={(e) => setSanctionLevel(Number(e.target.value) as SanctionLevel)}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                >
                  <option value={1}>Nivel 1 – Advertencia formal</option>
                  <option value={2}>Nivel 2 – Retirar o restringir publicación/comentario</option>
                  <option value={3}>Nivel 3 – Suspensión temporal de la cuenta</option>
                  <option value={4}>Nivel 4 – Suspensión definitiva</option>
                </select>
              </div>

              {sanctionLevel === 3 && (
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Duración de la suspensión (horas)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2160}
                    value={durationHours}
                    onChange={(e) => setDurationHours(Number(e.target.value) || 72)}
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Norma incumplida
                </label>
                <input
                  type="text"
                  value={ruleViolated}
                  onChange={(e) => setRuleViolated(e.target.value)}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Motivo concreto y fundamento
                </label>
                <textarea
                  rows={3}
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  placeholder="Ej.: Publicación de información privada de terceros sin consentimiento."
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Indicaciones para corregir o recuperar el acceso
                </label>
                <input
                  type="text"
                  value={guidanceText}
                  onChange={(e) => setGuidanceText(e.target.value)}
                  placeholder="Opcional: qué debe modificar el usuario"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSanctionTarget(null);
                  setDirectSanctionUserId(null);
                  setEditingSanction(null);
                }}
                className="px-4 py-2 text-xs border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (editingSanction) {
                    const ok = await handleUpdateSanction(editingSanction.id);
                    if (ok) setEditingSanction(null);
                    return;
                  }
                  if (sanctionTarget) {
                    const ok = await runModerationAction({
                      reportId: sanctionTarget.id,
                      targetUserId: sanctionTarget.targetUserId,
                      action: 'sanction',
                      targetContentType:
                        sanctionTarget.targetType === 'comment'
                          ? 'comment'
                          : sanctionTarget.targetType === 'profile'
                            ? 'profile'
                            : 'publication',
                      targetContentId: sanctionTarget.targetId,
                      sanctionLevel,
                      ruleViolated,
                      reason: reasonText,
                      correctionGuidance: guidanceText,
                      durationHours: sanctionLevel === 3 ? durationHours : undefined,
                    });
                    if (ok) setSanctionTarget(null);
                    return;
                  }
                  if (directSanctionUserId) {
                    const ok = await runModerationAction({
                      targetUserId: directSanctionUserId,
                      action: 'sanction',
                      targetContentType: 'profile',
                      sanctionLevel,
                      ruleViolated,
                      reason: reasonText,
                      correctionGuidance: guidanceText,
                      durationHours: sanctionLevel === 3 ? durationHours : undefined,
                    });
                    if (ok) setDirectSanctionUserId(null);
                  }
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
              >
                {editingSanction ? 'Guardar cambios en sanción' : 'Confirmar medida y notificar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {dashboard && tab === 'appeals' && (
        <div className="space-y-4">
          {dashboard.appeals.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              No hay apelaciones presentadas.
            </p>
          ) : (
            dashboard.appeals.map((apl) => (
              <div
                key={apl.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#18181B] dark:text-zinc-100">
                    {apl.userName} · Sanción {apl.sanctionId}
                  </span>
                  <span className="font-metrics text-[#1E40AF] dark:text-blue-400">{apl.status}</span>
                </div>
                <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                  Descargo del usuario: {apl.explanation}
                </p>
                {apl.resolutionNote && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Resolución: {apl.resolutionNote}
                  </p>
                )}
                {(apl.status === 'pendiente' || apl.status === 'en_revision') && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() =>
                        void handleResolveAppeal(
                          apl.id,
                          'aceptada',
                          'Apelación aceptada tras revisión contextual; contenido y permisos restaurados.'
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                    >
                      Aceptar apelación y restaurar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleResolveAppeal(
                          apl.id,
                          'rechazada',
                          'Se confirma la medida inicial tras revisión de antecedentes.'
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800"
                    >
                      Rechazar apelación
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {dashboard && tab === 'privacy' && (
        <div className="space-y-4">
          {dashboard.privacyRequests.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              No hay solicitudes de privacidad o derechos ARCO pendientes.
            </p>
          ) : (
            dashboard.privacyRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#18181B] dark:text-zinc-100">
                    {reqItem.userName} ({reqItem.userEmail}) — Solicitud de {reqItem.requestType}
                  </span>
                  <span className="font-metrics">{reqItem.status}</span>
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-300">{reqItem.details}</p>
                {reqItem.status !== 'completada' && (
                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await safeFetchJson(`/api/moderation/privacy-requests/${reqItem.id}`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${authToken}`,
                          },
                          body: JSON.stringify({
                            status: 'completada',
                            adminNote: 'Solicitud procesada conforme a la Ley 25.326.',
                          }),
                        });
                        await loadDashboard();
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
                    >
                      Marcar como completada y notificar
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {dashboard && tab === 'legal' && currentUser.role === 'admin' && (
        <div className="space-y-4">
          {dashboard.legalDocuments.map((doc) => (
            <div
              key={doc.id}
              className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <h3 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {doc.title}
                </h3>
                <p className="text-xs font-metrics text-zinc-500 dark:text-zinc-400">
                  Versión actual: {doc.version} · Vigencia: {doc.effectiveDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingLegal(doc);
                  setLegalVersion(doc.version);
                  setLegalSummary(doc.summary);
                  setLegalReaccept(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg"
              >
                <FileEdit className="w-3.5 h-3.5" />
                <span>Publicar nueva versión</span>
              </button>
            </div>
          ))}

          {editingLegal && (
            <div className="rounded-xl border border-[#1E40AF] bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-3">
              <h4 className="text-sm font-semibold text-[#18181B] dark:text-zinc-100">
                Actualizar «{editingLegal.title}»
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Nuevo número de versión
                  </label>
                  <input
                    type="text"
                    value={legalVersion}
                    onChange={(e) => setLegalVersion(e.target.value)}
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-xs text-[#18181B] dark:text-zinc-100"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 pt-5">
                  <input
                    type="checkbox"
                    checked={legalReaccept}
                    onChange={(e) => setLegalReaccept(e.target.checked)}
                  />
                  <span>Solicitar nueva aceptación expresa y notificar</span>
                </label>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Resumen de la versión
                </label>
                <textarea
                  rows={2}
                  value={legalSummary}
                  onChange={(e) => setLegalSummary(e.target.value)}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLegal(null)}
                  className="px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await safeFetchJson(`/api/admin/legal/${editingLegal.id}`, {
                      method: 'PUT',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${authToken}`,
                      },
                      body: JSON.stringify({
                        version: legalVersion,
                        summary: legalSummary,
                        sections: editingLegal.sections,
                        requiresReacceptance: legalReaccept,
                      }),
                    });
                    setEditingLegal(null);
                    setActionFeedback('Documento legal actualizado y versionado.');
                    await loadDashboard();
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] rounded-lg"
                >
                  Guardar y publicar versión
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'codes' && isFounder && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-5">
            <div className="border-b border-[#D6C8AF] dark:border-zinc-800 pb-3">
              <h3 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                Gestión de Códigos de Administrador
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                Genera códigos únicos en el servidor para habilitar nuevos administradores o elevar permisos de forma controlada. Los códigos se almacenan cifrados mediante hash y pueden revocarse en cualquier momento.
              </p>
            </div>

            {codesStorageScope === 'browser' && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>Modo estático sin servidor backend conectado:</strong> los códigos generados aquí se guardan únicamente en el almacenamiento local de este navegador. Si intentas canjear el código desde otro teléfono, app instalada o navegador distinto, no aparecerá registrado salvo que ambos usen ESCRITOSIA conectada a su servidor backend.
              </div>
            )}

            <form onSubmit={(e) => void handleGenerateAdminCode(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Descripción o destinatario (opcional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={codeLabel}
                  onChange={(e) => setCodeLabel(e.target.value)}
                  placeholder="Ej.: Moderador sénior / Revisor de comunidad"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Modalidad de uso
                </label>
                <select
                  value={codeSingleUse ? 'single' : 'multi'}
                  onChange={(e) => setCodeSingleUse(e.target.value === 'single')}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                >
                  <option value="single">Un solo uso</option>
                  <option value="multi">Reutilizable mientras esté activo</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Expiración
                </label>
                <select
                  value={codeExpiresHours}
                  onChange={(e) => setCodeExpiresHours(e.target.value)}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
                >
                  <option value="24">24 horas</option>
                  <option value="168">7 días</option>
                  <option value="720">30 días</option>
                  <option value="none">Sin expiración</option>
                </select>
              </div>

              <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-1">
                {codesError ? (
                  <p className="text-xs text-rose-700 dark:text-rose-400">{codesError}</p>
                ) : (
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Solo visible para la cuenta Fundador / Administrador ({currentUser.email}).
                  </span>
                )}
                <button
                  type="submit"
                  disabled={generatingCode}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-[#F4F3EE] dark:text-[#18181B] rounded-lg hover:opacity-90 disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {generatingCode ? 'Generando código...' : 'Generar código único de administrador'}
                  </span>
                </button>
              </div>
            </form>

            {newlyGeneratedCode && (
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                    Nuevo código generado (guárdalo o compártelo ahora)
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyPlainCode(newlyGeneratedCode)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 dark:text-emerald-100 bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-700 rounded-lg hover:bg-emerald-100 dark:hover:bg-zinc-800"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copiado' : 'Copiar código'}</span>
                  </button>
                </div>
                <p className="font-metrics text-base font-semibold tracking-wider text-[#18181B] dark:text-zinc-100 bg-white/80 dark:bg-zinc-950 px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900 select-all">
                  {newlyGeneratedCode}
                </p>
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                  Por seguridad, este valor completo se muestra una sola vez y no queda guardado en texto plano.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 divide-y divide-[#D6C8AF] dark:divide-zinc-800">
            <div className="px-5 py-3 flex items-center justify-between text-xs font-semibold text-[#18181B] dark:text-zinc-100">
              <span>Historial de códigos generados ({adminCodes.length})</span>
            </div>
            {adminCodes.length === 0 ? (
              <p className="p-6 text-xs text-zinc-500 dark:text-zinc-400 text-center">
                Aún no generaste códigos de administrador en este servidor.
              </p>
            ) : (
              adminCodes.map((codeItem) => {
                const effectiveStatusLabel =
                  codeItem.status === 'revocado'
                    ? 'revocado'
                    : codeItem.status === 'usado'
                      ? 'usado'
                      : codeItem.expired
                        ? 'expirado'
                        : 'activo';

                const badgeClasses =
                  effectiveStatusLabel === 'activo'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : effectiveStatusLabel === 'revocado'
                      ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';

                return (
                  <div
                    key={codeItem.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-metrics font-semibold text-[#18181B] dark:text-zinc-100">
                          {codeItem.codePreview}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium uppercase ${badgeClasses}`}
                        >
                          {effectiveStatusLabel}
                        </span>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {codeItem.singleUse ? 'Un solo uso' : `Multiuso (${codeItem.usedCount} uso/s)`}
                        </span>
                      </div>
                      <p className="text-zinc-700 dark:text-zinc-300">{codeItem.label}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Creado: {new Date(codeItem.createdAt).toLocaleString('es-AR')}
                        {codeItem.expiresAt
                          ? ` · Expira: ${new Date(codeItem.expiresAt).toLocaleString('es-AR')}`
                          : ' · Sin expiración'}
                        {codeItem.usedByEmail ? ` · Usado por: ${codeItem.usedByEmail}` : ''}
                      </p>
                    </div>

                    {effectiveStatusLabel === 'activo' && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeCode(codeItem.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Revocar</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {dashboard && tab === 'roles' && isAdmin && (
        <div className="space-y-3">
          {dashboard.users.map((u) => {
            const targetIsFounder = Boolean(u.isFounder || isFounderEmail(u.email));
            return (
              <div
                key={u.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-[#18181B] dark:text-zinc-100">
                      {u.authorName} · {u.email}
                    </p>
                    {targetIsFounder && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#1E40AF]/10 dark:bg-blue-950/60 text-[#1E40AF] dark:text-blue-300 border border-[#1E40AF]/25 dark:border-blue-800 text-[11px] font-medium">
                        Fundador / Administrador
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Estado: {u.accountStatus} {u.isMinor ? '· Cuenta menor protegida' : ''}
                  </p>
                </div>

                <select
                  value={u.role}
                  disabled={u.id === currentUser.id || targetIsFounder}
                  onChange={async (e) => {
                    const nextRole = e.target.value as UserRole;
                    if (nextRole === 'admin' && u.role !== 'admin' && !isFounder) {
                      setPromoteAdminTarget({userId: u.id, authorName: u.authorName});
                      setPromoteAdminCode('');
                      setPromoteAdminError(null);
                      return;
                    }
                    try {
                      await changeUserRoleWithOptionalCode({
                        authToken,
                        targetUserId: u.id,
                        role: nextRole,
                      });
                      setActionFeedback(`Permisos de ${u.authorName} actualizados a ${nextRole}.`);
                      await loadDashboard();
                    } catch (err) {
                      setActionFeedback(
                        err instanceof Error ? err.message : 'No se pudo actualizar el rol.'
                      );
                    }
                  }}
                  className="rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-1.5 text-xs text-[#18181B] dark:text-zinc-100 disabled:opacity-60"
                >
                  <option value="user">Usuario estándar</option>
                  <option value="moderator">Moderador</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
            );
          })}

          {promoteAdminTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
              <div className="w-full max-w-md rounded-2xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 shadow-2xl space-y-4">
                <h4 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                  Validar código de administrador
                </h4>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Para elevar a <strong>{promoteAdminTarget.authorName}</strong> al rol de Administrador, ingresa un código único vigente emitido por la cuenta Fundador / Administrador.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPromoteAdminError(null);
                    try {
                      await changeUserRoleWithOptionalCode({
                        authToken,
                        targetUserId: promoteAdminTarget.userId,
                        role: 'admin',
                        adminCode: promoteAdminCode,
                      });
                      setActionFeedback(
                        `Permisos de ${promoteAdminTarget.authorName} actualizados a Administrador.`
                      );
                      setPromoteAdminTarget(null);
                      setPromoteAdminCode('');
                      await loadDashboard();
                    } catch (err) {
                      setPromoteAdminError(
                        err instanceof Error ? err.message : 'Código inválido o expirado.'
                      );
                    }
                  }}
                  className="space-y-3"
                >
                  <input
                    type="text"
                    required
                    value={promoteAdminCode}
                    onChange={(e) => setPromoteAdminCode(e.target.value)}
                    placeholder="ESC-ADM-XXXX-XXXX-XXXX"
                    className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm font-metrics uppercase text-[#18181B] dark:text-zinc-100"
                  />
                  {promoteAdminError && (
                    <p className="text-xs text-rose-700 dark:text-rose-400">{promoteAdminError}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPromoteAdminTarget(null)}
                      className="px-3 py-1.5 text-xs border border-[#C9B99C] dark:border-zinc-700 rounded-lg text-[#18181B] dark:text-zinc-100"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
                    >
                      Validar y otorgar rol
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {dashboard && tab === 'audit' && (
        <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 divide-y divide-[#D6C8AF] dark:divide-zinc-800">
          {dashboard.auditLogs.length === 0 ? (
            <p className="p-6 text-xs text-zinc-500 dark:text-zinc-400 text-center">
              Sin acciones registradas todavía.
            </p>
          ) : (
            dashboard.auditLogs.map((entry) => (
              <div key={entry.id} className="p-4 text-xs flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-[#18181B] dark:text-zinc-100">
                    [{entry.actorRole}] {entry.actorName} → {entry.action} ({entry.targetType}: {entry.targetId})
                  </p>
                  <p className="text-zinc-600 dark:text-zinc-400 mt-0.5">{entry.details}</p>
                </div>
                <span className="font-metrics text-[11px] text-zinc-500 dark:text-zinc-400">
                  {new Date(entry.createdAt).toLocaleString('es-AR')}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
