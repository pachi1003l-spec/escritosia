import {AlertTriangle, CheckCircle2, Lock, ShieldAlert, X} from 'lucide-react';
import React, {useState} from 'react';
import type {ReportReason, ReportTargetType} from '../types/escritosia';
import {safeFetchJson} from '../utils/apiClient';

interface ReportModalProps {
  authToken: string;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
  defaultReason?: ReportReason;
  onClose: () => void;
}

const REPORT_REASONS: Array<{value: ReportReason; label: string; urgent?: boolean}> = [
  {value: 'plagio', label: 'Plagio o uso no autorizado de obra protegida (Ley 11.723)'},
  {value: 'explotacion_infantil', label: 'Explotación o abuso infantil / menores en riesgo', urgent: true},
  {value: 'grooming', label: 'Grooming o captación de menores (Ley 26.904)', urgent: true},
  {value: 'amenazas_acoso', label: 'Amenazas reales, extorsión u hostigamiento', urgent: true},
  {value: 'privacidad_terceros', label: 'Exposición no consentida de datos o imágenes privadas'},
  {value: 'suplantacion_fraude', label: 'Suplantación de identidad o fraude'},
  {value: 'malware_enlaces', label: 'Enlaces maliciosos o intentos de phishing', urgent: true},
  {value: 'incitacion_violencia', label: 'Incitación directa a delitos o violencia', urgent: true},
  {value: 'contenido_sensible_sin_advertencia', label: 'Tema sensible publicado sin clasificación ni advertencias'},
  {value: 'normas_convivencia', label: 'Incumplimiento de normas de convivencia o discriminación'},
  {value: 'otro', label: 'Otro motivo que requiere revisión'},
];

export const ReportModal: React.FC<ReportModalProps> = ({
  authToken,
  targetType,
  targetId,
  targetLabel,
  defaultReason,
  onClose,
}) => {
  const [reason, setReason] = useState<ReportReason>(
    defaultReason ?? (targetType === 'plagiarism' ? 'plagio' : 'normas_convivencia')
  );
  const [description, setDescription] = useState('');
  const [plagiarismUrl, setPlagiarismUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedPriority, setSubmittedPriority] = useState<'normal' | 'urgente' | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await safeFetchJson<{error?: string; report?: {priority: 'normal' | 'urgente'}}>(
        '/api/reports',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            targetType,
            targetId,
            reason,
            description,
            plagiarismReferenceUrl:
              reason === 'plagio' || targetType === 'plagiarism' ? plagiarismUrl : undefined,
          }),
        }
      );
      if (!result.ok && !result.isHtmlFallback) {
        throw new Error(result.error || 'No se pudo enviar la denuncia.');
      }
      setSubmittedPriority(result.data?.report?.priority ?? 'normal');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al enviar el reporte.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              {targetType === 'plagiarism' || reason === 'plagio'
                ? 'Denunciar plagio y reclamar autoría'
                : targetType === 'profile'
                  ? 'Denunciar perfil'
                  : targetType === 'comment'
                    ? 'Denunciar comentario'
                    : 'Denunciar publicación'}
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 line-clamp-1">
              Elemento: {targetLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {submittedPriority ? (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-950 dark:text-emerald-200 space-y-1">
                <p className="font-semibold text-sm">Denuncia registrada de forma confidencial</p>
                <p>
                  Prioridad asignada:{' '}
                  <strong>{submittedPriority === 'urgente' ? 'Urgente (revisión prioritaria)' : 'Estándar'}</strong>.
                </p>
                <p>
                  Tu identidad como denunciante no será revelada al usuario reportado. Nuestro equipo evaluará el contexto antes de aplicar cualquier medida.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-3 flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400">
              <Lock className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                Tu denuncia es confidencial. Nunca aplicamos sanciones automáticas solo por acumulación de reportes; cada caso se revisa con criterio contextual.
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Motivo del reporte
              </label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReason)}
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100"
              >
                {REPORT_REASONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.urgent ? '⚠ ' : ''}
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {(reason === 'plagio' || targetType === 'plagiarism') && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Referencia o enlace de la obra original (opcional)
                </label>
                <input
                  type="text"
                  value={plagiarismUrl}
                  onChange={(e) => setPlagiarismUrl(e.target.value)}
                  placeholder="Título original, fecha de registro o enlace verificable"
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Descripción adicional para el equipo de moderación (opcional)
              </label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explica brevemente qué sucede o qué fragmentos revisar..."
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-xs text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
              />
            </div>

            {(reason === 'explotacion_infantil' || reason === 'grooming') && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Este reporte será marcado automáticamente con prioridad urgente conforme a las Leyes 26.061 y 26.904.
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800 disabled:opacity-50"
              >
                {submitting ? 'Enviando...' : 'Enviar denuncia confidencial'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
