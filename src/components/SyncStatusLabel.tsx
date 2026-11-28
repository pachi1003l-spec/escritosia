import {AlertTriangle, Check, CloudOff, Clock, RefreshCw, HardDrive} from 'lucide-react';
import React from 'react';
import type {SyncStatus} from '../types/escritosia';

interface SyncStatusLabelProps {
  status: SyncStatus;
  errorText?: string | null;
  compact?: boolean;
}

export const SyncStatusLabel: React.FC<SyncStatusLabelProps> = ({
  status,
  errorText,
  compact = false,
}) => {
  switch (status) {
    case 'synced':
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap"
          title="Sincronizado correctamente"
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{compact ? 'Sincronizado' : 'Sincronizado correctamente'}</span>
        </span>
      );
    case 'syncing':
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs text-[#1E40AF] dark:text-blue-400 whitespace-nowrap"
          title="Sincronizando cambios con el servidor"
        >
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
          <span>Sincronizando</span>
        </span>
      );
    case 'pending-sync':
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400 whitespace-nowrap"
          title="Pendiente de sincronización"
        >
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{compact ? 'Pendiente' : 'Pendiente de sincronización'}</span>
        </span>
      );
    case 'local-saved':
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap"
          title="Guardado localmente en el dispositivo"
        >
          <HardDrive className="w-3.5 h-3.5 shrink-0" />
          <span>Guardado localmente</span>
        </span>
      );
    case 'conflict':
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap"
          title="Conflicto entre versiones que requiere revisión"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Conflicto de versiones</span>
        </span>
      );
    case 'sync-error':
    default:
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap"
          title={errorText || 'Error de sincronización'}
        >
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
          <span>Error de sincronización</span>
        </span>
      );
  }
};
