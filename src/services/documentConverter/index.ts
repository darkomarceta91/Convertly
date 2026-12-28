import { buildOutputFilename, createId, getBaseName } from '../../utils/fileUtils';
import { pdfToImages } from '../pdfConverter';
import {
  DocumentBlock,
  DocumentConversionOptions,
  DocumentConversionResult,
  DocumentInputFormat,
  detectDocumentInputFormat,
  getSupportedDocumentTargets,
  isBinaryTextBuffer,
} from './types';
import {
  blocksToPlainText,
  parseHtmlToBlocks,
  plainTextToBlocks,
} from './htmlUtils';
import { generatePdfFromBlocks } from './pdfWriter';
import { parseRtf, wrapStandaloneHtml } from './rtfParser';

export * from './types';
export { sanitizeHtmlForPreview } from './htmlUtils';

function toBlobResult(
  blob: Blob,
  filename: string,
  format: string,
  notes: string[] = [],
  pageCount?: number
): DocumentConversionResult {
  return {
    filename,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: blob.type || 'application/octet-stream',
    format: format.toUpperCase(),
    pageCount,
    notes,
  };
}

function pdfBytesToBlob(bytes: Uint8Array): Blob {
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/pdf' }
  );
}

async function readUtf8TextStrict(file: File, formatLabel: string): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) {
    throw new Error('This file is empty (0 bytes).');
  }
  if (isBinaryTextBuffer(bytes)) {
    throw new Error(
      `This file appears to contain binary data rather than readable ${formatLabel} text.`
    );
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

async function verifyZipMagic(file: File): Promise<void> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip =
    head.length >= 4 &&
    head[0] === 0x50 &&
    head[1] === 0x4b &&
    (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07);
  if (!isZip) {
    throw new Error(
      'This file does not have a valid DOCX container signature. Older binary .doc files are not supported.'
    );
  }
}

async function readDocxWithMammoth(
  file: File,
  mode: 'html' | 'text'
): Promise<{
  html: string;
  text: string;
  warnings: string[];
}> {
  await verifyZipMagic(file);
  const buffer = await file.arrayBuffer();
  const mammoth = await import('mammoth');
  if (mode === 'text') {
    const textRes = await mammoth.extractRawText({ arrayBuffer: buffer });
    const warnings = textRes.messages
      .filter((m) => m.type === 'warning')
      .map((m) => m.message)
      .slice(0, 3);
    return { html: '', text: textRes.value, warnings };
  }
  const htmlRes = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const warnings = htmlRes.messages
    .filter((m) => m.type === 'warning')
    .map((m) => m.message)
    .slice(0, 3);
  return { html: htmlRes.value, text: '', warnings };
}

async function buildDocxFromText(text: string): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun } = await import('docx');
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const paragraphs = normalized.split('\n').map(
    (line) =>
      new Paragraph({
        children: [new TextRun({ text: line, font: 'Calibri', size: 22 })],
        spacing: { after: line.trim() ? 100 : 120 },
      })
  );
  const doc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });
  return Packer.toBlob(doc);
}

/**
 * Converts a document file locally in the browser using real parsing and generation engines.
 * Returns one or more results (PDF -> JPG/PNG can return multiple page files).
 */
export async function convertDocumentFile(
  file: File,
  options: DocumentConversionOptions
): Promise<DocumentConversionResult[]> {
  if (!file || file.size === 0) {
    throw new Error('The selected file is empty (0 bytes).');
  }

  const inputFmt = detectDocumentInputFormat(file.name, file.type);
  if (!inputFmt) {
    throw new Error('This document format is not supported.');
  }

  const allowedTargets = getSupportedDocumentTargets(inputFmt);
  if (!allowedTargets.includes(options.targetFormat)) {
    throw new Error(
      `Converting ${inputFmt.toUpperCase()} to ${options.targetFormat.toUpperCase()} is not supported locally.`
    );
  }

  const onProgress = options.onProgress;
  const target = options.targetFormat;
  const title = getBaseName(file.name);

  onProgress?.(10, 'Reading file');

  // ── PDF → JPG / PNG (reuses existing PDF.js engine) ──
  if (inputFmt === 'pdf' && (target === 'jpg' || target === 'png')) {
    const artifacts = await pdfToImages(
      file,
      {
        outputFormat: target === 'jpg' ? 'jpeg' : 'png',
        quality: options.pdfQuality ?? 0.9,
        scale: options.pdfScale ?? 2,
        pageSelection: 'all',
        pageRange: '',
      },
      (pct, detail) => onProgress?.(pct, detail || 'Rendering PDF pages')
    );
    if (artifacts.length === 0) {
      throw new Error('No pages could be rendered from this PDF.');
    }
    return artifacts.map((art) => ({
      filename: art.filename,
      blob: art.blob,
      url: art.url,
      size: art.size,
      mimeType: art.mimeType,
      format: art.format,
      pageCount: artifacts.length,
      notes: [],
    }));
  }

  // ── DOCX → TXT / HTML / PDF ──
  if (inputFmt === 'docx') {
    onProgress?.(30, 'Parsing DOCX structure');
    let parsed: { html: string; text: string; warnings: string[] };
    try {
      parsed = await readDocxWithMammoth(file, target === 'txt' ? 'text' : 'html');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read DOCX file.';
      throw new Error(
        /corrupted|zip|end of central/i.test(msg)
          ? 'The DOCX file appears to be damaged or unreadable.'
          : msg
      );
    }

    const notes: string[] = [];
    if (target === 'txt') {
      onProgress?.(85, 'Writing plain text');
      const blob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      onProgress?.(100, 'Completed');
      return [toBlobResult(blob, buildOutputFilename(file.name, 'txt'), 'TXT', notes)];
    }

    if (target === 'html') {
      onProgress?.(85, 'Building standalone HTML');
      const fullHtml = wrapStandaloneHtml(title, parsed.html);
      const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
      if (parsed.warnings.length > 0) {
        notes.push('Some complex Word styles were simplified for clean HTML output.');
      }
      onProgress?.(100, 'Completed');
      return [toBlobResult(blob, buildOutputFilename(file.name, 'html'), 'HTML', notes)];
    }

    if (target === 'pdf') {
      onProgress?.(55, 'Laying out PDF pages');
      const hasEmbeddedImages = /<img\b/i.test(parsed.html);
      const blocks: DocumentBlock[] = parseHtmlToBlocks(parsed.html);
      let finalBlocks = blocks;
      if (finalBlocks.length === 0) {
        const fallback = await readDocxWithMammoth(file, 'text');
        finalBlocks = plainTextToBlocks(fallback.text);
      }
      const pdf = await generatePdfFromBlocks(finalBlocks, title, (pct) =>
        onProgress?.(55 + Math.round(pct * 0.42), 'Generating PDF')
      );
      notes.push(
        'Browser DOCX-to-PDF preserves text, headings, lists, and basic tables; headers/footers, custom Word fonts, footnotes, and complex floating layouts may be simplified.'
      );
      if (hasEmbeddedImages) {
        notes.push(
          'Embedded images inside the DOCX were omitted in the browser-generated PDF layout. Export to HTML if you need to keep inline image data.'
        );
      }
      if (pdf.usedUnicodeCanvas) {
        notes.push(
          'Extended Unicode characters were detected, so pages were rendered at 2× DPI to preserve all glyphs accurately.'
        );
      }
      return [
        toBlobResult(
          pdfBytesToBlob(pdf.bytes),
          buildOutputFilename(file.name, 'pdf'),
          'PDF',
          notes,
          pdf.pageCount
        ),
      ];
    }
  }

  // ── TXT → PDF / DOCX ──
  if (inputFmt === 'txt') {
    const text = await readUtf8TextStrict(file, 'TXT');
    if (target === 'pdf') {
      onProgress?.(40, 'Typesetting PDF pages');
      const blocks = plainTextToBlocks(text);
      const pdf = await generatePdfFromBlocks(blocks, title, (pct) =>
        onProgress?.(40 + Math.round(pct * 0.58), 'Generating PDF')
      );
      const notes = pdf.usedUnicodeCanvas
        ? ['Extended Unicode characters were rendered at 2× DPI so every glyph displays accurately.']
        : [];
      return [
        toBlobResult(
          pdfBytesToBlob(pdf.bytes),
          buildOutputFilename(file.name, 'pdf'),
          'PDF',
          notes,
          pdf.pageCount
        ),
      ];
    }

    if (target === 'docx') {
      onProgress?.(45, 'Building DOCX document');
      const blob = await buildDocxFromText(text);
      onProgress?.(100, 'Completed');
      return [
        toBlobResult(
          blob,
          buildOutputFilename(file.name, 'docx'),
          'DOCX',
          ['Generated as a standard editable Word document preserving paragraphs and line breaks.']
        ),
      ];
    }
  }

  // ── HTML → PDF / TXT ──
  if (inputFmt === 'html') {
    const html = await readUtf8TextStrict(file, 'HTML');
    onProgress?.(35, 'Parsing HTML document');
    const blocks = parseHtmlToBlocks(html);

    if (target === 'txt') {
      const text = blocksToPlainText(blocks);
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      onProgress?.(100, 'Completed');
      return [toBlobResult(blob, buildOutputFilename(file.name, 'txt'), 'TXT')];
    }

    if (target === 'pdf') {
      onProgress?.(55, 'Laying out PDF pages');
      const pdf = await generatePdfFromBlocks(blocks, title, (pct) =>
        onProgress?.(55 + Math.round(pct * 0.43), 'Generating PDF')
      );
      const notes = [
        'HTML-to-PDF converts semantic document content (headings, paragraphs, lists, quotes, code, and basic tables); external CSS, images, and scripts are omitted for privacy.',
      ];
      if (pdf.usedUnicodeCanvas) {
        notes.push(
          'Extended Unicode characters were rendered at 2× DPI so every glyph displays accurately.'
        );
      }
      return [
        toBlobResult(
          pdfBytesToBlob(pdf.bytes),
          buildOutputFilename(file.name, 'pdf'),
          'PDF',
          notes,
          pdf.pageCount
        ),
      ];
    }
  }

  // ── RTF → TXT / HTML / PDF ──
  if (inputFmt === 'rtf') {
    const rawRtf = await readUtf8TextStrict(file, 'RTF');
    onProgress?.(35, 'Parsing RTF markup');
    const parsed = parseRtf(rawRtf);

    if (target === 'txt') {
      const blob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      onProgress?.(100, 'Completed');
      return [toBlobResult(blob, buildOutputFilename(file.name, 'txt'), 'TXT')];
    }

    if (target === 'html') {
      const blob = new Blob([parsed.html], { type: 'text/html;charset=utf-8' });
      onProgress?.(100, 'Completed');
      return [
        toBlobResult(
          blob,
          buildOutputFilename(file.name, 'html'),
          'HTML',
          ['Preserves paragraphs, bold, italic, and underline; embedded images and complex tables are simplified.']
        ),
      ];
    }

    if (target === 'pdf') {
      onProgress?.(55, 'Generating PDF');
      const pdf = await generatePdfFromBlocks(parsed.blocks, title, (pct) =>
        onProgress?.(55 + Math.round(pct * 0.43), 'Generating PDF')
      );
      const notes = [
        'RTF-to-PDF extracts text and basic heading emphasis; embedded objects and custom RTF layouts are simplified.',
      ];
      if (pdf.usedUnicodeCanvas) {
        notes.push(
          'Extended Unicode characters were rendered at 2× DPI so every glyph displays accurately.'
        );
      }
      return [
        toBlobResult(
          pdfBytesToBlob(pdf.bytes),
          buildOutputFilename(file.name, 'pdf'),
          'PDF',
          notes,
          pdf.pageCount
        ),
      ];
    }
  }

  throw new Error('Conversion could not be completed for this format combination.');
}

export async function inspectDocumentPreview(file: File): Promise<{
  format: DocumentInputFormat | null;
  pageCount?: number;
  snippet?: string;
  wordCount?: number;
  error?: string;
}> {
  const format = detectDocumentInputFormat(file.name, file.type);
  if (!format) return { format: null, error: 'Unsupported document format.' };

  try {
    if (format === 'pdf') {
      const { getPdfPageCount } = await import('../pdfConverter');
      const count = await getPdfPageCount(file);
      return { format, pageCount: count };
    }
    if (format === 'txt') {
      const text = await readUtf8TextStrict(file, 'TXT');
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      return { format, snippet: text.slice(0, 320), wordCount: words };
    }
    if (format === 'html') {
      const html = await readUtf8TextStrict(file, 'HTML');
      const blocks = parseHtmlToBlocks(html);
      const text = blocksToPlainText(blocks);
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      return { format, snippet: text.slice(0, 320), wordCount: words };
    }
    if (format === 'rtf') {
      const raw = await readUtf8TextStrict(file, 'RTF');
      const parsed = parseRtf(raw);
      const words = parsed.text.trim() ? parsed.text.trim().split(/\s+/).length : 0;
      return { format, snippet: parsed.text.slice(0, 320), wordCount: words };
    }
    if (format === 'docx') {
      await verifyZipMagic(file);
      const mammoth = await import('mammoth');
      const buf = await file.arrayBuffer();
      const raw = await mammoth.extractRawText({ arrayBuffer: buf });
      const text = raw.value.trim();
      const words = text ? text.split(/\s+/).length : 0;
      return { format, snippet: text.slice(0, 320), wordCount: words };
    }
  } catch (err) {
    return {
      format,
      error: err instanceof Error ? err.message : 'Unable to inspect document.',
    };
  }

  return { format };
}

export function getDocumentResultId(): string {
  return createId('doc');
}

export type { DocumentInputFormat };
