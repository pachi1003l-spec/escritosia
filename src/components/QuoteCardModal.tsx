import {Download, FileText, Quote, X} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {LibraryImage, LiteraryDocument} from '../types/escritosia';

interface QuoteCardModalProps {
  document: LiteraryDocument;
  images: LibraryImage[];
  initialImage?: LibraryImage | null;
  authorName?: string;
  onClose: () => void;
}

const MAX_SHORT_WORK_CHARS = 1600;

const SHORT_WORK_COLOR_PRESETS = [
  {id: 'pergamino', label: 'Pergamino', hex: '#F2E9D8', swatchClass: 'bg-[#F2E9D8]'},
  {id: 'marfil', label: 'Marfil', hex: '#FAF4E8', swatchClass: 'bg-[#FAF4E8]'},
  {id: 'arena', label: 'Arena', hex: '#E8DCC6', swatchClass: 'bg-[#E8DCC6]'},
  {id: 'tinta', label: 'Tinta noche', hex: '#18181B', swatchClass: 'bg-[#18181B]'},
  {id: 'cobalto', label: 'Azul profundo', hex: '#1E3A8A', swatchClass: 'bg-[#1E3A8A]'},
  {id: 'cedro', label: 'Cedro oscuro', hex: '#292524', swatchClass: 'bg-[#292524]'},
  {id: 'bosque', label: 'Bosque nocturno', hex: '#142921', swatchClass: 'bg-[#142921]'},
] as const;

function computeContrastPalette(bgHex: string): {
  isDark: boolean;
  primaryText: string;
  secondaryText: string;
  borderColor: string;
} {
  const cleaned = /^#?[0-9a-f]{6}$/i.test(bgHex.trim())
    ? bgHex.trim().replace('#', '')
    : 'F2E9D8';
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  const isDark = luminance < 0.36;

  return isDark
    ? {
        isDark: true,
        primaryText: '#FAF4E8',
        secondaryText: 'rgba(250, 244, 232, 0.76)',
        borderColor: 'rgba(250, 244, 232, 0.24)',
      }
    : {
        isDark: false,
        primaryText: '#18181B',
        secondaryText: 'rgba(24, 24, 27, 0.72)',
        borderColor: 'rgba(24, 24, 27, 0.2)',
      };
}

function wrapTextLinesPreservingBreaks(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): Array<{text: string; isEmpty: boolean}> {
  const rawParagraphs = text.replace(/\r\n/g, '\n').split('\n');
  const wrapped: Array<{text: string; isEmpty: boolean}> = [];

  for (const rawLine of rawParagraphs) {
    const trimmedRight = rawLine.replace(/\s+$/g, '');
    if (trimmedRight.trim() === '') {
      wrapped.push({text: '', isEmpty: true});
      continue;
    }

    const words = trimmedRight.split(/\s+/);
    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && currentLine) {
        wrapped.push({text: currentLine, isEmpty: false});
        currentLine = word;
      } else if (ctx.measureText(word).width > maxWidth && !currentLine) {
        // Long unbroken word fallback
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            wrapped.push({text: chunk, isEmpty: false});
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        currentLine = chunk;
      } else {
        currentLine = candidate;
      }
    }
    if (currentLine) {
      wrapped.push({text: currentLine, isEmpty: false});
    }
  }

  return wrapped;
}

function renderShortWorkToCanvas(
  canvas: HTMLCanvasElement,
  params: {
    title: string;
    body: string;
    signature: string;
    bgColor: string;
  }
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = 1080;
  const minHeight = 1350;
  const maxHeight = 2040;
  const marginX = 104;
  const marginTop = 108;
  const marginBottom = 104;
  const contentWidth = width - marginX * 2;
  const palette = computeContrastPalette(params.bgColor);

  const cleanTitle = params.title.trim() || 'Sin título';
  const cleanBody = params.body.trim() || '';
  const cleanSignature = params.signature.trim() || 'Autoría privada';

  // Compute wrapped title lines
  const titleFontSize = cleanTitle.length > 42 ? 40 : 48;
  const titleLineHeight = Math.round(titleFontSize * 1.24);
  ctx.font = `600 ${titleFontSize}px Georgia, "Times New Roman", serif`;
  const titleLines = wrapTextLinesPreservingBreaks(ctx, cleanTitle, contentWidth);

  const headerHeight = titleLines.length * titleLineHeight + 48;
  const footerHeight = 96;

  // Choose optimal body font size and line spacing based on length & preserved line breaks
  const bodySizeCandidates = [34, 30, 27, 24, 21];
  let chosenFontSize = 24;
  let chosenLineHeight = 36;
  let chosenEmptyGap = 20;
  let chosenBodyLines: Array<{text: string; isEmpty: boolean}> = [];
  let targetHeight = minHeight;

  for (const size of bodySizeCandidates) {
    const lh = Math.round(size * 1.56);
    const gap = Math.round(size * 0.85);
    ctx.font = `400 ${size}px Georgia, "Times New Roman", serif`;
    const wrapped = wrapTextLinesPreservingBreaks(ctx, cleanBody, contentWidth);
    const bodyBlockHeight = wrapped.reduce(
      (acc, l) => acc + (l.isEmpty ? gap : lh),
      0
    );
    const needed = marginTop + headerHeight + bodyBlockHeight + footerHeight + marginBottom;

    chosenFontSize = size;
    chosenLineHeight = lh;
    chosenEmptyGap = gap;
    chosenBodyLines = wrapped;

    if (needed <= minHeight) {
      targetHeight = minHeight;
      break;
    }
    if (needed <= 1680 || size === bodySizeCandidates[bodySizeCandidates.length - 1]) {
      targetHeight = Math.min(maxHeight, Math.max(minHeight, Math.ceil(needed)));
      break;
    }
  }

  canvas.width = width;
  canvas.height = targetHeight;

  // Background
  ctx.fillStyle = params.bgColor;
  ctx.fillRect(0, 0, width, targetHeight);

  // Subtle editorial border frame
  ctx.strokeStyle = palette.borderColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, width - 92, targetHeight - 92);

  // Title
  let cursorY = marginTop + titleFontSize;
  ctx.fillStyle = palette.primaryText;
  ctx.font = `600 ${titleFontSize}px Georgia, "Times New Roman", serif`;
  for (const line of titleLines) {
    ctx.fillText(line.text, marginX, cursorY);
    cursorY += titleLineHeight;
  }

  // Divider line under title
  const ruleY = cursorY - Math.round(titleLineHeight * 0.35);
  ctx.strokeStyle = palette.borderColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(marginX, ruleY);
  ctx.lineTo(marginX + 120, ruleY);
  ctx.stroke();

  cursorY = ruleY + Math.round(chosenLineHeight * 1.15);

  // Body lines preserving stanzas & line breaks
  ctx.fillStyle = palette.primaryText;
  ctx.font = `400 ${chosenFontSize}px Georgia, "Times New Roman", serif`;
  const bodyMaxY = targetHeight - marginBottom - footerHeight + 16;

  for (const line of chosenBodyLines) {
    if (cursorY > bodyMaxY) break;
    if (line.isEmpty) {
      cursorY += chosenEmptyGap;
    } else {
      ctx.fillText(line.text, marginX, cursorY);
      cursorY += chosenLineHeight;
    }
  }

  // Footer rule + author signature & ESCRITOSIA mark
  const footerRuleY = targetHeight - marginBottom - 46;
  ctx.strokeStyle = palette.borderColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(marginX, footerRuleY);
  ctx.lineTo(width - marginX, footerRuleY);
  ctx.stroke();

  const footerTextY = targetHeight - marginBottom - 8;
  ctx.fillStyle = palette.secondaryText;
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(cleanSignature.slice(0, 48), marginX, footerTextY);

  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  const brandText = 'ESCRITOSIA';
  const brandWidth = ctx.measureText(brandText).width;
  ctx.fillText(brandText, width - marginX - brandWidth, footerTextY);
}

export const QuoteCardModal: React.FC<QuoteCardModalProps> = ({
  document,
  images,
  initialImage,
  authorName,
  onClose,
}) => {
  const [exportMode, setExportMode] = useState<'quote' | 'short-work'>('quote');

  // Quote Card state (preserved untouched)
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

  // Full Short-Work Image state (local preview only, does not mutate document)
  const [shortTitle, setShortTitle] = useState(document.title || 'Sin título');
  const [shortSignature, setShortSignature] = useState(
    authorName || document.ownerAuthorName || 'Autoría privada'
  );
  const [shortBgColor, setShortBgColor] = useState<string>('#F2E9D8');
  const shortPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedImage = images.find((img) => img.id === selectedImageId) ?? null;

  const trimmedShortContent = document.content.trim();
  const shortCharCount = trimmedShortContent.length;
  const shortWithinLimit = shortCharCount > 0 && shortCharCount <= MAX_SHORT_WORK_CHARS;
  const shortExceedsLimit = shortCharCount > MAX_SHORT_WORK_CHARS;

  useEffect(() => {
    if (exportMode !== 'short-work') return;
    const canvas = shortPreviewCanvasRef.current;
    if (!canvas) return;
    renderShortWorkToCanvas(canvas, {
      title: shortTitle,
      body: trimmedShortContent,
      signature: shortSignature,
      bgColor: shortBgColor,
    });
  }, [exportMode, shortTitle, trimmedShortContent, shortSignature, shortBgColor]);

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

  const handleDownloadShortWork = () => {
    if (!shortWithinLimit) return;
    const exportCanvas = window.document.createElement('canvas');
    renderShortWorkToCanvas(exportCanvas, {
      title: shortTitle,
      body: trimmedShortContent,
      signature: shortSignature,
      bgColor: shortBgColor,
    });
    const link = window.document.createElement('a');
    const safeSlug = (shortTitle || document.title || 'escrito')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/(^-|-$)/g, '');
    link.download = `${safeSlug || 'escrito'}-completo.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-xl bg-[#F2E9D8] dark:bg-zinc-900 border border-[#D6C8AF] dark:border-zinc-800 p-6 shadow-2xl my-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D6C8AF] dark:border-zinc-800 pb-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#18181B] dark:text-zinc-100">
              {exportMode === 'quote'
                ? 'Tarjeta de cita literaria'
                : 'Descargar escrito corto como imagen'}
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {exportMode === 'quote'
                ? 'Combina un fragmento de tu escrito con una ilustración para compartir o publicar.'
                : 'Exporta tu poema, microrrelato o escrito corto completo en formato PNG vertical respetando saltos de línea y estrofas.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-[#E8DCC6] dark:bg-zinc-950 p-1 border border-[#C9B99C] dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setExportMode('quote')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                  exportMode === 'quote'
                    ? 'bg-[#FAF4E8] dark:bg-zinc-800 text-[#18181B] dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                <Quote className="w-3.5 h-3.5" />
                <span>Tarjeta de cita</span>
              </button>
              <button
                type="button"
                onClick={() => setExportMode('short-work')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition whitespace-nowrap ${
                  exportMode === 'short-work'
                    ? 'bg-[#FAF4E8] dark:bg-zinc-800 text-[#18181B] dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-[#18181B] dark:hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Escrito completo</span>
              </button>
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
        </div>

        {exportMode === 'quote' ? (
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
        ) : (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="space-y-4">
              <div className="rounded-lg border border-[#D6C8AF] dark:border-zinc-800 bg-[#FAF4E8] dark:bg-zinc-950 p-3 flex items-center justify-between text-xs">
                <span className="text-zinc-600 dark:text-zinc-400">
                  Extensión del escrito completo
                </span>
                <span
                  className={`font-metrics font-medium ${
                    shortExceedsLimit
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-[#18181B] dark:text-zinc-100'
                  }`}
                >
                  {shortCharCount} / {MAX_SHORT_WORK_CHARS.toLocaleString('es-AR')} caracteres
                </span>
              </div>

              {shortCharCount === 0 && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                  El escrito está vacío. Escribe tu texto en el editor antes de descargarlo como imagen.
                </div>
              )}

              {shortExceedsLimit && (
                <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                  Este escrito supera el límite máximo de {MAX_SHORT_WORK_CHARS.toLocaleString('es-AR')} caracteres ({shortCharCount.toLocaleString('es-AR')} caracteres) para exportarse completo en una sola imagen legible. Recórtalo o utiliza «Tarjeta de cita» para exportar un fragmento.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Título en la imagen
                </label>
                <input
                  type="text"
                  value={shortTitle}
                  onChange={(e) => setShortTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Autor o firma al pie
                </label>
                <input
                  type="text"
                  value={shortSignature}
                  onChange={(e) => setShortSignature(e.target.value)}
                  className="w-full rounded-lg border border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 px-3 py-2 text-sm text-[#18181B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Color de fondo (contraste de texto automático)
                </label>
                <div className="flex flex-wrap gap-2">
                  {SHORT_WORK_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setShortBgColor(preset.hex)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                        shortBgColor.toLowerCase() === preset.hex.toLowerCase()
                          ? 'border-[#1E40AF] ring-1 ring-[#1E40AF] bg-[#FAF4E8] dark:bg-zinc-800 text-[#18181B] dark:text-white'
                          : 'border-[#C9B99C] dark:border-zinc-700 bg-[#FAF4E8] dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full border border-black/15 shrink-0 ${preset.swatchClass}`}
                      />
                      <span>{preset.label}</span>
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 flex items-center gap-2.5 text-xs">
                  <label className="text-zinc-600 dark:text-zinc-400">Color personalizado:</label>
                  <input
                    type="color"
                    value={shortBgColor}
                    onChange={(e) => setShortBgColor(e.target.value)}
                    aria-label="Seleccionar color de fondo personalizado"
                    className="h-7 w-10 rounded border border-[#C9B99C] dark:border-zinc-700 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-zinc-600 dark:text-zinc-400 uppercase">
                    {shortBgColor}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                La descarga genera una imagen PNG de alta resolución sin alterar el texto guardado en tu bóveda privada.
              </p>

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
                  disabled={!shortWithinLimit}
                  onClick={handleDownloadShortWork}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#18181B] dark:bg-zinc-100 dark:text-zinc-900 rounded-lg hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar escrito en PNG</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-center bg-[#E8DCC6] dark:bg-zinc-950 rounded-xl p-5 max-h-[540px] overflow-y-auto">
              <canvas
                ref={shortPreviewCanvasRef}
                className="w-full max-w-[340px] h-auto rounded-lg shadow-lg border border-black/10"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
