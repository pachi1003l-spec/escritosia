import {BookOpen, CheckCircle2, FileText, HelpCircle, Scale, Search, ShieldCheck, X} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import type {LegalDocumentId, LegalDocumentRecord, PolicyConsentRecord} from '../types/escritosia';
import {createInitialLegalDocuments} from '../data/legalDefaults';
import {safeFetchJson} from '../utils/apiClient';

const HELP_ARTICLES = [
  {
    id: 'privacidad-borradores',
    category: 'Privacidad y datos',
    title: '¿Cómo protege ESCRITOSIA mis borradores privados?',
    body: 'Cada cuenta posee su propio espacio privado en el servidor y una bóveda local IndexedDB aislada por usuario. Los borradores en visibilidad «Privado» nunca aparecen en el Muro ni en el Rincón, y el backend verifica tu identidad y permisos en cada operación.',
  },
  {
    id: 'menores-grooming',
    category: 'Protección de menores',
    title: 'Medidas especiales para menores de edad y prevención de grooming',
    body: 'Las cuentas declaradas menores de 18 años tienen privacidad reforzada por defecto (perfil y publicaciones restringidos, bloqueo de obras 18+ y límites en comentarios). Toda denuncia vinculada a menores, explotación o grooming recibe prioridad urgente.',
  },
  {
    id: 'derechos-autor-plagio',
    category: 'Propiedad intelectual',
    title: 'Mis derechos de autor y cómo denunciar un plagio',
    body: 'Conservas todos los derechos sobre tus textos (Ley 11.723). Si detectas una reproducción no autorizada, abre la publicación o perfil correspondiente, elige «Denunciar plagio», incluye el enlace o referencia a tu obra original y nuestro equipo revisará la solicitud de retirada.',
  },
  {
    id: 'bloquear-silenciar',
    category: 'Seguridad de usuario',
    title: 'Diferencia entre Bloquear y Silenciar a un usuario',
    body: 'Silenciar oculta las publicaciones y comentarios de esa persona de tu Muro sin notificarle. Bloquear además le impide ver tu perfil, comentar en tus publicaciones o agregarte a escritos colaborativos.',
  },
  {
    id: 'apelaciones',
    category: 'Moderación y apelaciones',
    title: '¿Cómo apelar una advertencia o sanción?',
    body: 'Ingresa en Cuenta y Seguridad > Notificaciones y seguridad. Allí verás el detalle completo de la decisión y el botón «Apelar decisión» para enviar tu descargo. Si la apelación es aceptada, se revoca la sanción y se restauran los contenidos o permisos afectados.',
  },
  {
    id: 'arco-eliminacion',
    category: 'Privacidad y datos',
    title: '¿Cómo descargar mis datos o eliminar mi cuenta (Ley 25.326)?',
    body: 'En Cuenta y Seguridad > Privacidad y cuenta puedes descargar una copia en JSON de toda tu información personal y tus escritos, presentar solicitudes de rectificación o eliminar definitivamente tu cuenta confirmando tu contraseña.',
  },
];

interface LegalCenterViewProps {
  initialSection?: 'legal' | 'help';
  initialDocId?: LegalDocumentId;
  acceptedPolicies?: PolicyConsentRecord[];
  pendingPolicyUpdates?: LegalDocumentId[];
  onAcceptPolicy?: (docIds: LegalDocumentId[]) => Promise<void>;
  onCloseModal?: () => void;
}

export const LegalCenterView: React.FC<LegalCenterViewProps> = ({
  initialSection = 'legal',
  initialDocId = 'terms',
  acceptedPolicies = [],
  pendingPolicyUpdates = [],
  onAcceptPolicy,
  onCloseModal,
}) => {
  const [section, setSection] = useState<'legal' | 'help'>(initialSection);
  const [documents, setDocuments] = useState<LegalDocumentRecord[]>(() => createInitialLegalDocuments());
  const [selectedDocId, setSelectedDocId] = useState<LegalDocumentId>(initialDocId);
  const [helpQuery, setHelpQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    let active = true;
    void safeFetchJson<{documents?: LegalDocumentRecord[]}>('/api/legal/documents')
      .then((res) => {
        if (active && res.ok && res.data?.documents && res.data.documents.length > 0) {
          setDocuments(res.data.documents);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeDoc = documents.find((d) => d.id === selectedDocId) ?? documents[0] ?? null;
  const acceptedRecord = activeDoc
    ? acceptedPolicies.find((p) => p.docId === activeDoc.id)
    : undefined;
  const needsReaccept = activeDoc ? pendingPolicyUpdates.includes(activeDoc.id) : false;

  const filteredHelp = HELP_ARTICLES.filter((a) => {
    const q = helpQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      a.title.toLowerCase().includes(q) ||
      a.body.toLowerCase().includes(q) ||
      a.category.toLowerCase().includes(q)
    );
  });

  const content = (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
        <div>
          <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#18181B] dark:text-zinc-100">
            {section === 'legal' ? 'Centro legal y de seguridad' : 'Centro de ayuda'}
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
            Marco normativo argentino (Leyes 11.723, 25.326, 26.061, 26.904, 23.592 y 24.240) y guías prácticas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
            <button
              type="button"
              onClick={() => setSection('legal')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition ${
                section === 'legal'
                  ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Documentos legales</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('help')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition ${
                section === 'help'
                  ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Centro de ayuda</span>
            </button>
          </div>
          {onCloseModal && (
            <button
              type="button"
              onClick={onCloseModal}
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              aria-label="Cerrar centro legal"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {section === 'legal' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <aside className="lg:col-span-4 space-y-2">
            {loading ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Cargando documentos...</p>
            ) : (
              documents.map((doc) => {
                const isSelected = activeDoc?.id === doc.id;
                const isPending = pendingPolicyUpdates.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition ${
                      isSelected
                        ? 'border-[#1E40AF] bg-[#1E40AF]/5 dark:bg-blue-950/30'
                        : 'border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 hover:bg-[#E8DCC6]/70 dark:hover:bg-zinc-800/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-[#18181B] dark:text-zinc-100">
                        {doc.title}
                      </span>
                      {isPending && (
                        <span className="text-[10px] font-medium text-amber-800 dark:text-amber-300 shrink-0">
                          Actualizada
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-metrics text-zinc-500 dark:text-zinc-400 mt-1">
                      Versión {doc.version} · Vigencia {doc.effectiveDate}
                    </p>
                  </button>
                );
              })
            )}
          </aside>

          <section className="lg:col-span-8 rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-6 space-y-5">
            {activeDoc ? (
              <>
                <div className="border-b border-[#D6C8AF] dark:border-zinc-800 pb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#1E40AF] dark:text-blue-400 font-metrics">
                      <FileText className="w-3.5 h-3.5" />
                      <span>
                        v{activeDoc.version} · Vigente desde {activeDoc.effectiveDate}
                      </span>
                    </div>
                    <h3 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100 mt-1">
                      {activeDoc.title}
                    </h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                      {activeDoc.summary}
                    </p>
                  </div>

                  {acceptedRecord && !needsReaccept && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        Aceptada (v{acceptedRecord.version}) el{' '}
                        {new Date(acceptedRecord.acceptedAt).toLocaleDateString('es-AR')}
                      </span>
                    </span>
                  )}
                </div>

                {needsReaccept && onAcceptPolicy && (
                  <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-amber-900 dark:text-amber-200">
                      Este documento fue actualizado a la versión <strong>{activeDoc.version}</strong> y requiere tu confirmación expresa.
                    </p>
                    <button
                      type="button"
                      disabled={accepting}
                      onClick={async () => {
                        setAccepting(true);
                        try {
                          await onAcceptPolicy([activeDoc.id]);
                        } finally {
                          setAccepting(false);
                        }
                      }}
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90"
                    >
                      {accepting ? 'Registrando...' : 'Aceptar esta versión'}
                    </button>
                  </div>
                )}

                <div className="space-y-4">
                  {activeDoc.sections.map((sec, idx) => (
                    <div key={idx} className="space-y-1.5">
                      <h4 className="text-sm font-semibold text-[#18181B] dark:text-zinc-100">
                        {sec.heading}
                      </h4>
                      <p className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                        {sec.body}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#F2E9D8] dark:bg-zinc-950 p-4 flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                  <ShieldCheck className="w-4 h-4 text-[#1E40AF] dark:text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    Estos documentos legales están redactados como base operativa conforme a la normativa argentina y preparados para revisión profesional por un especialista en derecho digital, propiedad intelectual y protección de datos personales antes del lanzamiento público.
                  </span>
                </div>
              </>
            ) : (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Selecciona un documento del menú lateral.
              </p>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={helpQuery}
              onChange={(e) => setHelpQuery(e.target.value)}
              placeholder="Buscar sobre privacidad, plagio, bloqueos, menores..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredHelp.map((art) => (
              <article
                key={art.id}
                className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 space-y-2"
              >
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] dark:text-blue-400">
                  <BookOpen className="w-3 h-3" />
                  {art.category}
                </span>
                <h3 className="font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                  {art.title}
                </h3>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {art.body}
                </p>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  if (onCloseModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
        <div className="w-full max-w-5xl rounded-2xl bg-[#F2E9D8] dark:bg-[#111214] border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
          {content}
        </div>
      </div>
    );
  }

  return content;
};
