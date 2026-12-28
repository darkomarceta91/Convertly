import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { DocumentBlock } from './types';

// A4 portrait in points (72 pt/in)
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 52;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 54;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const WIN_ANSI_SAFE_RE = /^[\u0009\u000A\u000D\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u2122]*$/;

function hasNonWinAnsiChars(blocks: DocumentBlock[]): boolean {
  for (const b of blocks) {
    if (b.text && !WIN_ANSI_SAFE_RE.test(b.text)) return true;
    if (b.cells && b.cells.some((c) => !WIN_ANSI_SAFE_RE.test(c))) return true;
  }
  return false;
}

function sanitizeForWinAnsi(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\t/g, '    ');
}

function wrapTextVector(
  text: string,
  maxWidth: number,
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  fontSize: number
): string[] {
  const safe = sanitizeForWinAnsi(text);
  if (!safe.trim()) return [''];
  const lines: string[] = [];

  for (const rawLine of safe.split('\n')) {
    if (!rawLine.trim()) {
      lines.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Break overly long single words safely
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const char of word) {
            const next = chunk + char;
            if (font.widthOfTextAtSize(next, fontSize) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

function wrapTextCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text.trim()) return [''];
  const lines: string[] = [];

  for (const rawLine of text.split('\n')) {
    if (!rawLine.trim()) {
      lines.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            const next = chunk + ch;
            if (ctx.measureText(next).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

export interface GeneratedPdfResult {
  bytes: Uint8Array;
  pageCount: number;
  usedUnicodeCanvas: boolean;
}

/**
 * Generates a real multi-page A4 PDF from semantic DocumentBlocks.
 * Uses crisp selectable vector text via pdf-lib for Latin/WinAnsi documents, and
 * automatically uses a 2x DPI Unicode Canvas renderer when extended characters
 * (e.g. Serbian Latin č/ć/đ/š/ž, Cyrillic, Greek, CJK) are detected so glyphs are never dropped.
 */
export async function generatePdfFromBlocks(
  blocks: DocumentBlock[],
  title?: string,
  onProgress?: (percent: number) => void
): Promise<GeneratedPdfResult> {
  if (typeof document !== 'undefined' && hasNonWinAnsiChars(blocks)) {
    return generateUnicodeCanvasPdf(blocks, title, onProgress);
  }

  const pdfDoc = await PDFDocument.create();
  if (title) pdfDoc.setTitle(sanitizeForWinAnsi(title));
  pdfDoc.setProducer('CONVERTLY');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN_TOP;
    }
  };

  const total = Math.max(1, blocks.length);
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (i % 15 === 0) onProgress?.(Math.round((i / total) * 85));

    if (block.type === 'hr') {
      ensureSpace(16);
      y -= 6;
      page.drawLine({
        start: { x: MARGIN_X, y },
        end: { x: PAGE_W - MARGIN_X, y },
        thickness: 0.75,
        color: rgb(0.82, 0.82, 0.85),
      });
      y -= 10;
      continue;
    }

    if (block.type === 'heading') {
      const level = block.level || 2;
      const size = level === 1 ? 18 : level === 2 ? 14.5 : level === 3 ? 12.5 : 11;
      const lineH = size * 1.32;
      const lines = wrapTextVector(block.text, CONTENT_W, fontBold, size);
      y -= level === 1 ? 6 : 8;
      ensureSpace(lineH * Math.min(lines.length, 2));
      for (const line of lines) {
        ensureSpace(lineH);
        page.drawText(line, {
          x: MARGIN_X,
          y: y - size,
          size,
          font: fontBold,
          color: rgb(0.07, 0.07, 0.08),
        });
        y -= lineH;
      }
      y -= 5;
      continue;
    }

    if (block.type === 'list-item') {
      const size = 10.5;
      const lineH = 15;
      const prefix = block.ordered ? `${block.index ?? 1}. ` : '• ';
      const indent = 14;
      const lines = wrapTextVector(block.text, CONTENT_W - indent, fontRegular, size);
      lines.forEach((line, idx) => {
        ensureSpace(lineH);
        if (idx === 0) {
          page.drawText(prefix, {
            x: MARGIN_X + 2,
            y: y - size,
            size,
            font: fontBold,
            color: rgb(0.25, 0.25, 0.3),
          });
        }
        page.drawText(line, {
          x: MARGIN_X + indent,
          y: y - size,
          size,
          font: fontRegular,
          color: rgb(0.12, 0.12, 0.14),
        });
        y -= lineH;
      });
      y -= 2.5;
      continue;
    }

    if (block.type === 'blockquote') {
      const size = 10.5;
      const lineH = 15;
      const indent = 16;
      const lines = wrapTextVector(block.text, CONTENT_W - indent, fontItalic, size);
      y -= 3;
      const blockTop = y;
      for (const line of lines) {
        ensureSpace(lineH);
        page.drawText(line, {
          x: MARGIN_X + indent,
          y: y - size,
          size,
          font: fontItalic,
          color: rgb(0.32, 0.32, 0.36),
        });
        y -= lineH;
      }
      if (y < blockTop) {
        page.drawLine({
          start: { x: MARGIN_X + 4, y: blockTop },
          end: { x: MARGIN_X + 4, y: y + 2 },
          thickness: 2,
          color: rgb(0, 0.34, 1),
        });
      }
      y -= 5;
      continue;
    }

    if (block.type === 'code') {
      const size = 9;
      const lineH = 12.5;
      const lines = wrapTextVector(block.text, CONTENT_W - 14, fontMono, size);
      y -= 3;
      for (const line of lines) {
        ensureSpace(lineH);
        page.drawRectangle({
          x: MARGIN_X,
          y: y - lineH + 1,
          width: CONTENT_W,
          height: lineH,
          color: rgb(0.95, 0.95, 0.94),
        });
        page.drawText(line, {
          x: MARGIN_X + 7,
          y: y - size - 1,
          size,
          font: fontMono,
          color: rgb(0.14, 0.14, 0.16),
        });
        y -= lineH;
      }
      y -= 6;
      continue;
    }

    if (block.type === 'table-row') {
      const size = 9.5;
      const lineH = 14;
      const cells = block.cells && block.cells.length > 0 ? block.cells : [block.text];
      const text = cells.join('  |  ');
      const lines = wrapTextVector(text, CONTENT_W - 8, fontRegular, size);
      ensureSpace(lineH * lines.length + 2);
      for (const line of lines) {
        ensureSpace(lineH);
        page.drawText(line, {
          x: MARGIN_X + 4,
          y: y - size,
          size,
          font: fontRegular,
          color: rgb(0.12, 0.12, 0.14),
        });
        y -= lineH;
      }
      page.drawLine({
        start: { x: MARGIN_X, y: y + 1 },
        end: { x: PAGE_W - MARGIN_X, y: y + 1 },
        thickness: 0.4,
        color: rgb(0.86, 0.86, 0.88),
      });
      y -= 3;
      continue;
    }

    // Standard paragraph (including intentional blank lines in TXT)
    const size = 10.5;
    const lineH = 15;
    const font = block.bold ? fontBold : block.italic ? fontItalic : fontRegular;
    if (!block.text.trim()) {
      ensureSpace(lineH * 0.7);
      y -= lineH * 0.7;
      continue;
    }
    const lines = wrapTextVector(block.text, CONTENT_W, font, size);
    for (const line of lines) {
      ensureSpace(lineH);
      if (line) {
        page.drawText(line, {
          x: MARGIN_X,
          y: y - size,
          size,
          font,
          color: rgb(0.1, 0.1, 0.12),
        });
      }
      y -= lineH;
    }
    y -= 4;
  }

  // Subtle footer page numbers when multi-page
  const pages = pdfDoc.getPages();
  if (pages.length > 1) {
    pages.forEach((p, idx) => {
      const label = `${idx + 1} / ${pages.length}`;
      const w = fontRegular.widthOfTextAtSize(label, 8.5);
      p.drawText(label, {
        x: (PAGE_W - w) / 2,
        y: 26,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.52, 0.52, 0.56),
      });
    });
  }

  onProgress?.(95);
  const bytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  return { bytes, pageCount: pages.length, usedUnicodeCanvas: false };
}

async function generateUnicodeCanvasPdf(
  blocks: DocumentBlock[],
  title?: string,
  onProgress?: (percent: number) => void
): Promise<GeneratedPdfResult> {
  const scale = 2; // crisp 144 DPI output
  const cw = Math.round(PAGE_W * scale);
  const ch = Math.round(PAGE_H * scale);
  const mx = MARGIN_X * scale;
  const mt = MARGIN_TOP * scale;
  const mb = MARGIN_BOTTOM * scale;
  const contentW = cw - mx * 2;

  const canvases: HTMLCanvasElement[] = [];

  const createPageCanvas = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create rendering context for PDF generation.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, ch);
    ctx.textBaseline = 'top';
    canvases.push(canvas);
    return [canvas, ctx];
  };

  let [, ctx] = createPageCanvas();
  let y = mt;

  const nextPage = () => {
    [, ctx] = createPageCanvas();
    y = mt;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > ch - mb) nextPage();
  };

  const total = Math.max(1, blocks.length);
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (i % 15 === 0) onProgress?.(Math.round((i / total) * 65));

    if (block.type === 'hr') {
      ensureSpace(16 * scale);
      y += 6 * scale;
      ctx.strokeStyle = '#d4d4d8';
      ctx.lineWidth = scale;
      ctx.beginPath();
      ctx.moveTo(mx, y);
      ctx.lineTo(cw - mx, y);
      ctx.stroke();
      y += 10 * scale;
      continue;
    }

    if (block.type === 'heading') {
      const level = block.level || 2;
      const size = (level === 1 ? 18 : level === 2 ? 14.5 : level === 3 ? 12.5 : 11) * scale;
      const lineH = size * 1.32;
      ctx.font = `700 ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = '#111113';
      const lines = wrapTextCanvas(ctx, block.text, contentW);
      y += 6 * scale;
      for (const line of lines) {
        ensureSpace(lineH);
        ctx.fillText(line, mx, y);
        y += lineH;
      }
      y += 5 * scale;
      continue;
    }

    if (block.type === 'list-item') {
      const size = 10.5 * scale;
      const lineH = 15 * scale;
      const indent = 14 * scale;
      const prefix = block.ordered ? `${block.index ?? 1}. ` : '• ';
      ctx.font = `400 ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = '#1e1e24';
      const lines = wrapTextCanvas(ctx, block.text, contentW - indent);
      lines.forEach((line, idx) => {
        ensureSpace(lineH);
        if (idx === 0) ctx.fillText(prefix, mx + 2 * scale, y);
        ctx.fillText(line, mx + indent, y);
        y += lineH;
      });
      y += 2.5 * scale;
      continue;
    }

    if (block.type === 'code') {
      const size = 9 * scale;
      const lineH = 12.5 * scale;
      ctx.font = `400 ${size}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
      const lines = wrapTextCanvas(ctx, block.text, contentW - 14 * scale);
      for (const line of lines) {
        ensureSpace(lineH);
        ctx.fillStyle = '#f3f2ef';
        ctx.fillRect(mx, y - scale, contentW, lineH + scale);
        ctx.fillStyle = '#222228';
        ctx.fillText(line, mx + 7 * scale, y + scale);
        y += lineH;
      }
      y += 6 * scale;
      continue;
    }

    if (block.type === 'table-row') {
      const size = 9.5 * scale;
      const lineH = 14 * scale;
      const padX = 6 * scale;
      const padY = 4 * scale;
      const cells = block.cells && block.cells.length > 0 ? block.cells : [block.text];
      const colCount = Math.max(1, cells.length);
      const colW = contentW / colCount;
      ctx.font = `400 ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const wrappedCols = cells.map((cell) => wrapTextCanvas(ctx, cell, colW - padX * 2));
      const maxLines = Math.max(1, ...wrappedCols.map((col) => col.length));
      const rowH = maxLines * lineH + padY * 2;
      ensureSpace(rowH);

      ctx.strokeStyle = '#d8d8dd';
      ctx.lineWidth = Math.max(1, 0.6 * scale);
      ctx.fillStyle = '#1e1e24';

      wrappedCols.forEach((lines, colIdx) => {
        const cellX = mx + colIdx * colW;
        if (colIdx > 0) {
          ctx.beginPath();
          ctx.moveTo(cellX, y);
          ctx.lineTo(cellX, y + rowH);
          ctx.stroke();
        }
        lines.forEach((line, lineIdx) => {
          ctx.fillText(line, cellX + padX, y + padY + lineIdx * lineH);
        });
      });

      y += rowH;
      ctx.beginPath();
      ctx.moveTo(mx, y);
      ctx.lineTo(cw - mx, y);
      ctx.stroke();
      continue;
    }

    const size = 10.5 * scale;
    const lineH = 15 * scale;
    if (!block.text.trim()) {
      ensureSpace(lineH * 0.7);
      y += lineH * 0.7;
      continue;
    }
    const weight = block.bold ? '700' : '400';
    const style = block.italic || block.type === 'blockquote' ? 'italic' : 'normal';
    ctx.font = `${style} ${weight} ${size}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillStyle = block.type === 'blockquote' ? '#52525b' : '#1a1a1f';
    const indent = block.type === 'blockquote' ? 14 * scale : 0;
    const lines = wrapTextCanvas(ctx, block.text, contentW - indent);
    for (const line of lines) {
      ensureSpace(lineH);
      if (block.type === 'blockquote') {
        ctx.fillStyle = '#0057FF';
        ctx.fillRect(mx + 4 * scale, y, 2 * scale, lineH);
        ctx.fillStyle = '#52525b';
      }
      ctx.fillText(line, mx + indent, y);
      y += lineH;
    }
    y += 4 * scale;
  }

  const pdfDoc = await PDFDocument.create();
  if (title) pdfDoc.setTitle(title.replace(/[^\x20-\x7E]/g, ''));
  pdfDoc.setProducer('CONVERTLY');

  try {
    for (let i = 0; i < canvases.length; i += 1) {
      onProgress?.(65 + Math.round((i / Math.max(1, canvases.length)) * 28));
      const c = canvases[i];
      if (canvases.length > 1) {
        const pCtx = c.getContext('2d');
        if (pCtx) {
          pCtx.font = `400 ${8.5 * scale}px "Plus Jakarta Sans", sans-serif`;
          pCtx.fillStyle = '#888891';
          const label = `${i + 1} / ${canvases.length}`;
          const tw = pCtx.measureText(label).width;
          pCtx.fillText(label, (cw - tw) / 2, ch - 30 * scale);
        }
      }
      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        c.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode PDF page image.'))),
          'image/jpeg',
          0.9
        );
      });
      const jpgBytes = await jpegBlob.arrayBuffer();
      const embedded = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      page.drawImage(embedded, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
    }
  } finally {
    canvases.forEach((c) => {
      c.width = 0;
      c.height = 0;
    });
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  return { bytes, pageCount: canvases.length, usedUnicodeCanvas: true };
}
