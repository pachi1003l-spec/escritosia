import {Download, X} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import type {LibraryImage, LiteraryDocument} from '../types/escritosia';

interface QuoteCardModalProps {
  document: LiteraryDocument;
  images: LibraryImage[];
  initialImage?: LibraryImage | null;
  onClose: () => void;
}

export const QuoteCardModal: React.FC<QuoteCardModalProps> = ({
  document,
  images,
  initialImage,
  onClose,
}) => {
  const defaultExcerpt = useMemo(() => {
    const firstParagraph = document.content
      .split(/\n+/)
      .map((s) => s.trim())
      .find((s) => s.length > 20);
    return (firstParagraph ?? document.content).slice(0, 220);
  }, [document.content]);

  const [quoteText, setQuoteText] = useState(defaultExcerpt);
  const [authorLine, setAuthorLine] = useState(document.title || 'Fragmento literario');
  const [selectedImageId, setSelectedImageId] = useState<string>(
    initialImage?.id ?? document.coverImageId ?? images[0]?.id ?? ''
  );
  const [theme, setTheme] = useState<'archival' | 'nocturne' | 'scrim'>('scrim');

  const selectedImage = images.find((img) => img.id === selectedImageId) ?? null;

  const handleDownloadCard = () => {
    const canvas = window.document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawTypography = () => {
      if (theme === 'scrim' && selectedImage) {
        const grad = ctx.createLinearGradient(0, 200, 0, 1350);
        grad.addColorStop(0, 'rgba(15,17,21,0.18)');
        grad.addColorStop(0.55, 'rgba(15,17,21,0.68)');
        grad.addColorStop(1, 'rgba(15,17,21,0.92)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } else if (theme === 'nocturne') {
        ctx.fillStyle = '#141518';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } else {
        ctx.fillStyle = '#F2E9D8';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      const textColor = theme === 'archival' ? '#18181B' : '#F2E9D8';
      const mutedColor = theme === 'archival' ? '#52525B' : '#D4D4D8';

      ctx.strokeStyle = theme === 'archival' ? '#D6C8AF' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(56, 56, canvas.width - 112, canvas.height - 112);

      ctx.fillStyle = textColor;
      ctx.font = 'italic 44px Georgia, serif';

      const words = `«${quoteText.trim()}»`.split(/\s+/);
      const lines: string[] = [];
      let currentLine = '';
      const maxWidth = canvas.width - 180;
      for (const word of words) {
        const test = currentLine ? `${currentLine} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          currentLine = test;
        }
      }
      if (currentLine) lines.push(currentLine);

      const lineHeight = 64;
      const startY = Math.max(300, canvas.height - 260 - lines.length * lineHeight);
      lines.slice(0, 11).forEach((line, i) => {
        ctx.fillText(line, 90, startY + i * lineHeight);
      });

      ctx.fillStyle = mutedColor;
      ctx.font = '500 24px sans-serif';
      ctx.fillText(authorLine.toUpperCase().slice(0, 48), 90, canvas.height - 140);

      ctx.font = '400 20px sans-serif';
      ctx.fillText(
        selectedImage?.aiGenerated ? 'ESCRITOSIA · Ilustración generada con IA' : 'ESCRITOSIA',
        90,
        canvas.height - 96
      );

      const link = window.document.createElement('a');
      link.download = `${(document.title || 'cita').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-tarjeta.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };

    if (selectedImage && theme === 'scrim') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        drawTypography();
      };
      img.onerror = drawTypography;
      img.src = selectedImage.url;
    } else {
      drawTypography();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              Tarjeta de cita literaria
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Combina un fragmento de tu escrito con una ilustración para compartir o publicar.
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

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Fragmento del escrito
              </label>
              <textarea
                rows={4}
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Título de obra o firma
              </label>
              <input
                type="text"
                value={authorLine}
                onChange={(e) => setAuthorLine(e.target.value)}
                className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Estilo visual de la tarjeta
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {id: 'scrim', label: 'Sobre imagen'},
                    {id: 'archival', label: 'Papel marfil'},
                    {id: 'nocturne', label: 'Tinta oscura'},
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTheme(item.id)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border transition whitespace-nowrap ${
                      theme === item.id
                        ? 'border-[#1E40AF] bg-[#1E40AF]/10 text-[#1E40AF] dark:text-blue-300'
                        : 'border-[#D6C8AF] dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Ilustración de fondo
              </label>
              <div className="grid grid-cols-4 gap-2 max-h-36 overflow-y-auto pr-1">
                {images.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedImageId(img.id)}
                    className={`relative aspect-square rounded-lg overflow-hidden border-2 transition ${
                      selectedImageId === img.id
                        ? 'border-[#1E40AF]'
                        : 'border-transparent hover:border-zinc-300'
                    }`}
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

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-[#E8DCC6] dark:hover:bg-zinc-800 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDownloadCard}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar tarjeta PNG</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-center bg-[#E8DCC6] dark:bg-zinc-950 rounded-xl p-5">
            <div
              className={`relative w-full max-w-[320px] aspect-[4/5] rounded-lg overflow-hidden shadow-lg flex flex-col justify-end p-6 border ${
                theme === 'archival'
                  ? 'bg-[#F2E9D8] text-[#18181B] border-[#D6C8AF]'
                  : theme === 'nocturne'
                    ? 'bg-[#141518] text-[#F2E9D8] border-zinc-800'
                    : 'bg-zinc-900 text-white border-zinc-800'
              }`}
            >
              {theme === 'scrim' && selectedImage && (
                <>
                  <img
                    src={selectedImage.url}
                    alt={selectedImage.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />
                </>
              )}
              <div className="relative z-10 space-y-4">
                <p className="font-editorial italic text-xl leading-snug">
                  «{quoteText || 'Escribe un fragmento para previsualizar la cita.'}»
                </p>
                <div className="pt-3 border-t border-current/20 flex items-center justify-between gap-2 text-[11px] opacity-80">
                  <span className="truncate font-medium">{authorLine}</span>
                  <span className="shrink-0">
                    {selectedImage?.aiGenerated ? 'ESCRITOSIA · IA' : 'ESCRITOSIA'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
