import {
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Moon,
  Sun,
  Trash2,
  WifiOff,
} from 'lucide-react';
import React, {useState} from 'react';
import type {Folder, LibraryImage, LiteraryDocument} from '../types/escritosia';
import {SyncStatusLabel} from './SyncStatusLabel';

interface FoldersViewProps {
  folders: Folder[];
  documents: LiteraryDocument[];
  images: LibraryImage[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onCreateFolder: (name: string, description: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onToggleFolderOffline: (folderId: string) => Promise<void>;
  onOpenFolderInEditor: (docId: string) => void;
  onOpenAIForFolder: (folder: Folder) => void;
  onAssignFolderCoverFromLibrary: (folderId: string, imageId: string) => Promise<void>;
}

export const FoldersView: React.FC<FoldersViewProps> = ({
  folders,
  documents,
  images,
  darkMode,
  onToggleDarkMode,
  onCreateFolder,
  onDeleteFolder,
  onToggleFolderOffline,
  onOpenFolderInEditor,
  onOpenAIForFolder,
  onAssignFolderCoverFromLibrary,
}) => {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [pickingCoverFolderId, setPickingCoverFolderId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await onCreateFolder(newName.trim(), newDesc.trim());
    setNewName('');
    setNewDesc('');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#D6C8AF] dark:border-zinc-800 pb-6">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#18181B] dark:text-zinc-100">
            Carpetas y colecciones
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Organiza tus obras privadas, asigna portadas propias o generadas con IA y elige qué colecciones permanecen descargadas sin conexión.
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-900 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 shrink-0"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{darkMode ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-4">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
            Nueva carpeta o colección
          </label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Ej.: Novela de invierno"
            className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
          />
        </div>
        <div className="md:col-span-5">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
            Nota breve (opcional)
          </label>
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Capítulos iniciales, bocetos y notas"
            className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#F2E9D8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
          />
        </div>
        <div className="md:col-span-3">
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Crear carpeta</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {folders.map((folder) => {
          const folderDocs = documents.filter((d) => d.folderId === folder.id);
          const cover = images.find((img) => img.id === folder.coverImageId) ?? null;

          return (
            <div
              key={folder.id}
              className="rounded-xl border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-900 overflow-hidden flex flex-col"
            >
              <div className="relative h-44 bg-[#E8DCC6] dark:bg-zinc-950 overflow-hidden">
                {cover ? (
                  <img
                    src={cover.url}
                    alt={folder.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-400 dark:text-zinc-600">
                    <ImageIcon className="w-8 h-8" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4 text-white">
                  <h2 className="font-editorial text-2xl font-semibold leading-tight">
                    {folder.name}
                  </h2>
                  <p className="text-xs text-zinc-200 line-clamp-1 mt-0.5">
                    {folder.description || 'Colección literaria'}
                  </p>
                </div>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <span className="font-metrics">{folderDocs.length} escritos</span>
                    <span aria-hidden="true">·</span>
                    <SyncStatusLabel status={folder.syncStatus} compact />
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      {folder.downloadedOffline ? (
                        <>
                          <HardDrive className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          <span>Disponible sin conexión</span>
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3.5 h-3.5" />
                          <span>Solo en línea</span>
                        </>
                      )}
                    </span>
                  </div>

                  {folderDocs.length > 0 ? (
                    <ul className="divide-y divide-[#D6C8AF] dark:divide-zinc-800 border-t border-b border-[#D6C8AF] dark:border-zinc-800">
                      {folderDocs.slice(0, 4).map((doc) => (
                        <li key={doc.id}>
                          <button
                            type="button"
                            onClick={() => onOpenFolderInEditor(doc.id)}
                            className="w-full py-2 text-left flex items-center justify-between gap-3 text-[#18181B] dark:text-zinc-100 hover:text-[#1E40AF] dark:hover:text-blue-400 transition"
                          >
                            <span className="text-sm truncate font-medium">
                              {doc.title || 'Sin título'}
                            </span>
                            <span className="text-[11px] font-metrics text-zinc-500 dark:text-zinc-400 shrink-0">
                              {doc.downloadedOffline ? 'Local' : 'En línea'}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                      Aún no hay escritos asignados a esta carpeta.
                    </p>
                  )}

                  {pickingCoverFolderId === folder.id && (
                    <div className="pt-2 space-y-2">
                      <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Elegir portada desde tu biblioteca:
                      </p>
                      <div className="grid grid-cols-5 gap-2">
                        {images.map((img) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={async () => {
                              await onAssignFolderCoverFromLibrary(folder.id, img.id);
                              setPickingCoverFolderId(null);
                            }}
                            className="aspect-square rounded-md overflow-hidden border border-[#C9B99C] dark:border-zinc-700 hover:border-[#1E40AF]"
                          >
                            <img
                              src={img.url}
                              alt={img.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAIForFolder(folder)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E40AF] rounded-lg hover:opacity-90 whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Generar imagen con IA</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPickingCoverFolderId((curr) => (curr === folder.id ? null : folder.id))
                      }
                      className="px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      Elegir portada
                    </button>
                    <button
                      type="button"
                      onClick={() => void onToggleFolderOffline(folder.id)}
                      className="px-3 py-1.5 text-xs font-medium border border-[#C9B99C] dark:border-zinc-700 text-[#18181B] dark:text-zinc-100 rounded-lg hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      {folder.downloadedOffline ? 'Quitar de offline' : 'Descargar offline'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void onDeleteFolder(folder.id)}
                    className="p-2 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg"
                    title="Eliminar carpeta"
                    aria-label="Eliminar carpeta"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
