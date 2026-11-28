import {AlertTriangle, Check, GitMerge, History, RotateCcw, X} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import type {DocumentVersion, LiteraryDocument} from '../types/escritosia';

interface ConflictResolverModalProps {
  document: LiteraryDocument;
  initialTab?: 'conflict' | 'history';
  onResolveConflict: (params: {
    docId: string;
    resolution: 'keep-local' | 'keep-remote' | 'merge' | 'keep-both';
    mergedTitle?: string;
    mergedContent?: string;
  }) => Promise<void>;
  onRestoreVersion: (docId: string, version: DocumentVersion) => void;
  onClose: () => void;
}

function computeParagraphDiff(localText: string, remoteText: string) {
  const localParas = localText.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const remoteParas = remoteText.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const remoteSet = new Set(remoteParas);
  const localSet = new Set(localParas);

  return {
    localOnly: localParas.filter((p) => !remoteSet.has(p)),
    remoteOnly: remoteParas.filter((p) => !localSet.has(p)),
    sharedCount: localParas.filter((p) => remoteSet.has(p)).length,
  };
}

export const ConflictResolverModal: React.FC<ConflictResolverModalProps> = ({
  document,
  initialTab = document.conflictRemote ? 'conflict' : 'history',
  onResolveConflict,
  onRestoreVersion,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'conflict' | 'history'>(initialTab);
  const [resolving, setResolving] = useState(false);

  const conflict = document.conflictRemote;
  const diff = useMemo(() => {
    if (!conflict) return null;
    return computeParagraphDiff(document.content, conflict.content);
  }, [document.content, conflict]);

  const defaultMergedText = useMemo(() => {
    if (!conflict || !diff) return document.content;
    const baseParas = document.content.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const additions = diff.remoteOnly;
    if (additions.length === 0) return document.content;
    return [...baseParas, ...additions].join('\n\n');
  }, [document.content, conflict, diff]);

  const [mergeMode, setMergeMode] = useState(false);
  const [mergedTitle, setMergedTitle] = useState(document.title);
  const [mergedContent, setMergedContent] = useState(defaultMergedText);

  const handleAction = async (
    resolution: 'keep-local' | 'keep-remote' | 'merge' | 'keep-both'
  ) => {
    setResolving(true);
    try {
      await onResolveConflict({
        docId: document.id,
        resolution,
        mergedTitle: resolution === 'merge' ? mergedTitle : undefined,
        mergedContent: resolution === 'merge' ? mergedContent : undefined,
      });
      onClose();
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 text-[#18181B] dark:text-zinc-100 p-6 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4 shrink-0">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Control de versiones y conflictos
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              {document.title || 'Sin título'} · Ninguna versión se sobrescribe automáticamente.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {conflict && (
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E8DCC6] dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('conflict')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    activeTab === 'conflict'
                      ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Resolver conflicto
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    activeTab === 'history'
                      ? 'bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Historial ({document.history.length})
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              aria-label="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="mt-5 overflow-y-auto flex-1 pr-1">
          {activeTab === 'conflict' && conflict ? (
            <div className="space-y-5">
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-rose-950 dark:text-rose-200">
                      Se detectaron modificaciones simultáneas en dos dispositivos
                    </p>
                    <p className="text-xs text-rose-800 dark:text-rose-300 mt-0.5">
                      Párrafos exclusivos en este dispositivo: {diff?.localOnly.length ?? 0} · En{' '}
                      {conflict.deviceName}: {diff?.remoteOnly.length ?? 0} · Coincidentes:{' '}
                      {diff?.sharedCount ?? 0}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMergeMode((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 hover:bg-rose-100/60 dark:hover:bg-rose-900/40 whitespace-nowrap"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>{mergeMode ? 'Ver comparación lado a lado' : 'Combinar ambas versiones'}</span>
                </button>
              </div>

              {mergeMode ? (
                <div className="space-y-4 rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-5">
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Título combinado
                    </label>
                    <input
                      type="text"
                      value={mergedTitle}
                      onChange={(e) => setMergedTitle(e.target.value)}
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 px-3 py-2 text-base font-editorial font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Texto combinado (incluye los párrafos nuevos de ambos dispositivos; edita libremente)
                    </label>
                    <textarea
                      rows={11}
                      value={mergedContent}
                      onChange={(e) => setMergedContent(e.target.value)}
                      className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 p-4 text-sm leading-relaxed font-editorial"
                    />
                  </div>
                  <div className="flex justify-end gap-3">
                    <button
                      type="button"
                      disabled={resolving}
                      onClick={() => void handleAction('merge')}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Guardar versión combinada</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 pb-3 border-b border-[#D6C8AF] dark:border-zinc-800">
                        <span className="font-semibold text-[#18181B] dark:text-zinc-100">
                          Tu versión local ({document.lastEditedDevice})
                        </span>
                        <span className="font-metrics">
                          {new Date(document.localUpdatedAt).toLocaleString('es-ES')}
                        </span>
                      </div>
                      <h3 className="mt-3 font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                        {document.title}
                      </h3>
                      <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                        {document.content.split(/\n+/).map((p, idx) => {
                          const isAdded = diff?.localOnly.includes(p.trim());
                          return (
                            <p
                              key={idx}
                              className={
                                isAdded
                                  ? 'rounded-md bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-[#18181B] dark:text-blue-100'
                                  : ''
                              }
                            >
                              {isAdded && (
                                <span className="block text-[11px] font-medium text-[#1E40AF] dark:text-blue-300 mb-0.5">
                                  Modificación local
                                </span>
                              )}
                              {p}
                            </p>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={resolving}
                      onClick={() => void handleAction('keep-local')}
                      className="mt-5 w-full px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 disabled:opacity-50"
                    >
                      Conservar mi versión local
                    </button>
                  </div>

                  <div className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 pb-3 border-b border-[#D6C8AF] dark:border-zinc-800">
                        <span className="font-semibold text-[#18181B] dark:text-zinc-100">
                          Versión del servidor ({conflict.deviceName})
                        </span>
                        <span className="font-metrics">
                          v{conflict.serverVersion} ·{' '}
                          {new Date(conflict.updatedAt).toLocaleString('es-ES')}
                        </span>
                      </div>
                      <h3 className="mt-3 font-editorial text-xl font-semibold text-[#18181B] dark:text-zinc-100">
                        {conflict.title}
                      </h3>
                      <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                        {conflict.content.split(/\n+/).map((p, idx) => {
                          const isAdded = diff?.remoteOnly.includes(p.trim());
                          return (
                            <p
                              key={idx}
                              className={
                                isAdded
                                  ? 'rounded-md bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[#18181B] dark:text-amber-100'
                                  : ''
                              }
                            >
                              {isAdded && (
                                <span className="block text-[11px] font-medium text-amber-800 dark:text-amber-300 mb-0.5">
                                  Modificación remota
                                </span>
                              )}
                              {p}
                            </p>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={resolving}
                      onClick={() => void handleAction('keep-remote')}
                      className="mt-5 w-full px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 disabled:opacity-50"
                    >
                      Conservar versión del servidor
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#D6C8AF] dark:border-zinc-800">
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  ¿Prefieres no descartar ningún borrador? Puedes conservar ambos como documentos separados.
                </p>
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => void handleAction('keep-both')}
                  className="px-4 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap disabled:opacity-50"
                >
                  Conservar ambas versiones por separado
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {document.history.length === 0 ? (
                <p className="text-sm text-zinc-500 dark:text-zinc-400 py-8 text-center">
                  Todavía no hay instantáneas anteriores registradas para este escrito.
                </p>
              ) : (
                [...document.history].reverse().map((snap, idx) => (
                  <div
                    key={`${snap.version}-${idx}`}
                    className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <History className="w-3.5 h-3.5" />
                        <span className="font-metrics font-medium text-[#18181B] dark:text-zinc-100">
                          Versión {snap.version}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{snap.deviceName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-metrics">
                          {new Date(snap.savedAt).toLocaleString('es-ES')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{snap.note}</span>
                      </div>
                      <h4 className="font-editorial text-lg font-semibold text-[#18181B] dark:text-zinc-100">
                        {snap.title}
                      </h4>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-3 whitespace-pre-line">
                        {snap.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreVersion(document.id, snap);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Recuperar esta versión</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
