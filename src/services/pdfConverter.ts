import { PDFDocument, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ConversionResultArtifact,
  ImagesToPdfOptions,
  PdfPageItem,
  PdfToImagesOptions,
} from '../types/conversion';
import {
  buildOutputFilename,
  createId,
  parsePageRange,
  parseSplitGroups,
  sanitizeFilename,
} from '../utils/fileUtils';
import { decodeImageFile } from './imageConverter';

// Configure local bundled PDF.js worker so all PDF processing stays 100% in the browser
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

function normalizePdfError(err: unknown, filename?: string): Error {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  const prefix = filename ? `"${filename}": ` : '';

  if (
    name === 'PasswordException' ||
    /password/i.test(msg) ||
    /encrypted/i.test(msg)
  ) {
    return new Error(
      `${prefix}This PDF is password-protected or encrypted. Remove the password before converting it locally.`
    );
  }
  if (name === 'InvalidPDFException' || /invalid pdf/i.test(msg)) {
    return new Error(`${prefix}This file is not a valid or readable PDF document.`);
  }
  return new Error(`${prefix}${msg || 'Failed to process PDF document.'}`);
}

async function loadPdfJsDocument(file: File): Promise<{
  task: pdfjsLib.PDFDocumentLoadingTask;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
}> {
  const buffer = await file.arrayBuffer();
  try {
    const task = pdfjsLib.getDocument({
      data: new Uint8Array(buffer.slice(0)),
    });
    const pdfDoc = await task.promise;
    return { task, pdfDoc };
  } catch (err) {
    throw normalizePdfError(err, file.name);
  }
}

export async function getPdfMetadataAndThumbnails(
  file: File,
  thumbMaxWidth = 220,
  onProgress?: (percent: number) => void
): Promise<{ pageCount: number; pages: PdfPageItem[] }> {
  const { task, pdfDoc } = await loadPdfJsDocument(file);
  const pageCount = pdfDoc.numPages;
  const pages: PdfPageItem[] = [];

  try {
    for (let i = 1; i <= pageCount; i += 1) {
      const page = await pdfDoc.getPage(i);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(1.0, thumbMaxWidth / Math.max(baseViewport.width, 1));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Unable to create canvas context for PDF preview.');

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext: ctx,
          canvas,
          viewport,
        }).promise;

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Could not render PDF page preview.'))),
            'image/jpeg',
            0.78
          );
        });

        pages.push({
          id: createId('pg'),
          originalIndex: i - 1,
          pageNumber: i,
          rotation: 0,
          deleted: false,
          thumbnailUrl: URL.createObjectURL(blob),
          width: Math.round(baseViewport.width),
          height: Math.round(baseViewport.height),
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      onProgress?.(Math.round((i / pageCount) * 100));
    }
  } finally {
    await task.destroy();
  }

  return { pageCount, pages };
}

export async function getPdfPageCount(file: File): Promise<number> {
  try {
    const buffer = await file.arrayBuffer();
    const doc = await PDFDocument.load(buffer, { ignoreEncryption: false });
    return doc.getPageCount();
  } catch (err) {
    throw normalizePdfError(err, file.name);
  }
}

export async function pdfToImages(
  file: File,
  options: PdfToImagesOptions,
  onProgress?: (percent: number, detail?: string) => void
): Promise<ConversionResultArtifact[]> {
  const { task, pdfDoc } = await loadPdfJsDocument(file);
  const totalPages = pdfDoc.numPages;

  let selectedPages: number[];
  if (options.pageSelection === 'all') {
    selectedPages = Array.from({ length: totalPages }, (_, idx) => idx + 1);
  } else {
    const parsed = parsePageRange(options.pageRange, totalPages);
    if (parsed.error) {
      await task.destroy();
      throw new Error(parsed.error);
    }
    selectedPages = parsed.pages;
  }

  const artifacts: ConversionResultArtifact[] = [];
  const mimeType =
    options.outputFormat === 'jpeg'
      ? 'image/jpeg'
      : options.outputFormat === 'webp'
      ? 'image/webp'
      : 'image/png';
  const ext = options.outputFormat === 'jpeg' ? 'jpg' : options.outputFormat;

  try {
    for (let i = 0; i < selectedPages.length; i += 1) {
      const pageNum = selectedPages[i];
      onProgress?.(
        Math.round((i / selectedPages.length) * 100),
        `Rendering page ${pageNum} of ${totalPages}`
      );
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: options.scale });

      const canvas = document.createElement('canvas');
      const renderW = Math.max(1, Math.floor(viewport.width));
      const renderH = Math.max(1, Math.floor(viewport.height));
      canvas.width = renderW;
      canvas.height = renderH;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Unable to create rendering context.');

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, renderW, renderH);

        await page.render({
          canvasContext: ctx,
          canvas,
          viewport,
        }).promise;

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (!b) {
                reject(new Error(`Failed to encode page ${pageNum}.`));
                return;
              }
              if (b.type && b.type !== mimeType) {
                reject(
                  new Error(
                    `Your browser does not natively encode ${ext.toUpperCase()} images from PDF pages. Please choose PNG or JPG.`
                  )
                );
                return;
              }
              resolve(b);
            },
            mimeType,
            options.outputFormat === 'png' ? undefined : options.quality
          );
        });

        const filename = buildOutputFilename(file.name, ext, `_page_${String(pageNum).padStart(2, '0')}`);
        artifacts.push({
          id: createId('pdfimg'),
          filename,
          blob,
          url: URL.createObjectURL(blob),
          size: blob.size,
          mimeType,
          format: ext.toUpperCase(),
          width: renderW,
          height: renderH,
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    onProgress?.(100, 'Completed');
  } finally {
    await task.destroy();
  }

  return artifacts;
}

const PAGE_DIMENSIONS: Record<'a4' | 'letter', [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export async function imagesToPdf(
  files: File[],
  options: ImagesToPdfOptions,
  outputFilename = 'converted_images.pdf',
  onProgress?: (percent: number, detail?: string) => void
): Promise<ConversionResultArtifact> {
  if (files.length === 0) {
    throw new Error('Add at least one image to create a PDF.');
  }

  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    onProgress?.(Math.round((i / files.length) * 90), `Embedding ${file.name}`);

    const decoded = await decodeImageFile(file);
    const rawBytes = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    const isRealJpeg =
      rawBytes.length >= 3 &&
      rawBytes[0] === 0xff &&
      rawBytes[1] === 0xd8 &&
      rawBytes[2] === 0xff;

    let embeddedImage;
    try {
      if (isRealJpeg && !decoded.hasTransparency) {
        const jpgBytes = await file.arrayBuffer();
        embeddedImage = await pdfDoc.embedJpg(jpgBytes);
      } else {
        const pngBlob = await new Promise<Blob>((resolve, reject) => {
          decoded.canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error(`Failed to prepare "${file.name}" for PDF.`))),
            'image/png'
          );
        });
        const pngBytes = await pngBlob.arrayBuffer();
        embeddedImage = await pdfDoc.embedPng(pngBytes);
      }
    } finally {
      decoded.canvas.width = 0;
      decoded.canvas.height = 0;
    }

    const imgW = embeddedImage.width;
    const imgH = embeddedImage.height;

    let pageW: number;
    let pageH: number;

    if (options.pageSize === 'original') {
      pageW = imgW + options.margin * 2;
      pageH = imgH + options.margin * 2;
    } else {
      const [baseW, baseH] = PAGE_DIMENSIONS[options.pageSize];
      const useLandscape =
        options.orientation === 'landscape' ||
        (options.orientation === 'auto' && imgW > imgH);
      pageW = useLandscape ? baseH : baseW;
      pageH = useLandscape ? baseW : baseH;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const availW = Math.max(10, pageW - options.margin * 2);
    const availH = Math.max(10, pageH - options.margin * 2);

    let drawW = availW;
    let drawH = availH;
    let drawX = options.margin;
    let drawY = options.margin;

    if (options.fit === 'contain') {
      const scale = Math.min(availW / imgW, availH / imgH);
      drawW = imgW * scale;
      drawH = imgH * scale;
      drawX = (pageW - drawW) / 2;
      drawY = (pageH - drawH) / 2;
    } else if (options.fit === 'cover') {
      const scale = Math.max(availW / imgW, availH / imgH);
      drawW = imgW * scale;
      drawH = imgH * scale;
      drawX = (pageW - drawW) / 2;
      drawY = (pageH - drawH) / 2;
    }

    page.drawImage(embeddedImage, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });
  }

  onProgress?.(95, 'Saving PDF document');
  const bytes = await pdfDoc.save({ useObjectStreams: true });
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
  const cleanOutput = sanitizeFilename(outputFilename);
  const safeName = cleanOutput.toLowerCase().endsWith('.pdf')
    ? cleanOutput
    : `${cleanOutput}.pdf`;

  onProgress?.(100, 'Completed');
  return {
    id: createId('imgpdf'),
    filename: safeName,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: 'application/pdf',
    format: 'PDF',
  };
}

export async function mergePdfs(
  files: File[],
  outputFilename = 'merged_document.pdf',
  onProgress?: (percent: number, detail?: string) => void
): Promise<ConversionResultArtifact> {
  if (files.length < 2) {
    throw new Error('Select at least two PDF files to merge.');
  }

  const mergedPdf = await PDFDocument.create();

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    onProgress?.(Math.round((i / files.length) * 90), `Merging ${file.name}`);
    let srcPdf: PDFDocument;
    try {
      const buffer = await file.arrayBuffer();
      srcPdf = await PDFDocument.load(buffer, { ignoreEncryption: false });
    } catch (err) {
      throw normalizePdfError(err, file.name);
    }

    const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
    for (const page of copiedPages) {
      mergedPdf.addPage(page);
    }
  }

  onProgress?.(95, 'Finalizing merged PDF');
  const bytes = await mergedPdf.save({ useObjectStreams: true });
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
  const cleanOutput = sanitizeFilename(outputFilename);
  const safeName = cleanOutput.toLowerCase().endsWith('.pdf')
    ? cleanOutput
    : `${cleanOutput}.pdf`;

  onProgress?.(100, 'Completed');
  return {
    id: createId('mergepdf'),
    filename: safeName,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: 'application/pdf',
    format: 'PDF',
  };
}

export async function splitPdf(
  file: File,
  mode: 'every-page' | 'ranges' | 'extract-single',
  rangeInput: string,
  onProgress?: (percent: number, detail?: string) => void
): Promise<ConversionResultArtifact[]> {
  let srcPdf: PDFDocument;
  try {
    const buffer = await file.arrayBuffer();
    srcPdf = await PDFDocument.load(buffer, { ignoreEncryption: false });
  } catch (err) {
    throw normalizePdfError(err, file.name);
  }

  const totalPages = srcPdf.getPageCount();
  let groups: number[][];

  if (mode === 'every-page') {
    groups = Array.from({ length: totalPages }, (_, idx) => [idx + 1]);
  } else if (mode === 'extract-single') {
    const parsed = parsePageRange(rangeInput, totalPages);
    if (parsed.error) throw new Error(parsed.error);
    groups = [parsed.pages];
  } else {
    const parsed = parseSplitGroups(rangeInput, totalPages);
    if (parsed.error) throw new Error(parsed.error);
    groups = parsed.groups;
  }

  const artifacts: ConversionResultArtifact[] = [];

  for (let i = 0; i < groups.length; i += 1) {
    const pageNums = groups[i];
    onProgress?.(
      Math.round((i / groups.length) * 95),
      `Creating part ${i + 1} of ${groups.length}`
    );

    const outDoc = await PDFDocument.create();
    const zeroBased = pageNums.map((p) => p - 1);
    const copied = await outDoc.copyPages(srcPdf, zeroBased);
    for (const p of copied) {
      outDoc.addPage(p);
    }

    const bytes = await outDoc.save({ useObjectStreams: true });
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: 'application/pdf',
    });

    const suffix =
      mode === 'every-page'
        ? `_page_${String(pageNums[0]).padStart(2, '0')}`
        : mode === 'extract-single'
        ? '_extracted'
        : `_part_${i + 1}_p${pageNums[0]}-${pageNums[pageNums.length - 1]}`;

    artifacts.push({
      id: createId('splitpdf'),
      filename: buildOutputFilename(file.name, 'pdf', suffix),
      blob,
      url: URL.createObjectURL(blob),
      size: blob.size,
      mimeType: 'application/pdf',
      format: 'PDF',
    });
  }

  onProgress?.(100, 'Completed');
  return artifacts;
}

export async function organizePdf(
  file: File,
  pages: PdfPageItem[],
  outputFilename?: string,
  onProgress?: (percent: number) => void
): Promise<ConversionResultArtifact> {
  const activePages = pages.filter((p) => !p.deleted);
  if (activePages.length === 0) {
    throw new Error('Cannot export an empty PDF. Keep at least one page.');
  }

  onProgress?.(20);
  let srcPdf: PDFDocument;
  try {
    const buffer = await file.arrayBuffer();
    srcPdf = await PDFDocument.load(buffer, { ignoreEncryption: false });
  } catch (err) {
    throw normalizePdfError(err, file.name);
  }

  onProgress?.(45);
  const outDoc = await PDFDocument.create();
  const indices = activePages.map((p) => p.originalIndex);
  const copiedPages = await outDoc.copyPages(srcPdf, indices);

  copiedPages.forEach((copied, i) => {
    const addedRotation = activePages[i].rotation;
    if (addedRotation !== 0) {
      const current = copied.getRotation().angle;
      copied.setRotation(degrees((current + addedRotation) % 360));
    }
    outDoc.addPage(copied);
  });

  onProgress?.(85);
  const bytes = await outDoc.save({ useObjectStreams: true });
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });

  const cleanCustom = outputFilename ? sanitizeFilename(outputFilename) : '';
  const filename = cleanCustom
    ? cleanCustom.toLowerCase().endsWith('.pdf')
      ? cleanCustom
      : `${cleanCustom}.pdf`
    : buildOutputFilename(file.name, 'pdf', '_organized');

  onProgress?.(100);
  return {
    id: createId('orgpdf'),
    filename,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: 'application/pdf',
    format: 'PDF',
  };
}

export interface PdfOptimizeResult {
  artifact?: ConversionResultArtifact;
  originalSize: number;
  optimizedSize: number;
  wasReduced: boolean;
  explanation: string;
}

/**
 * Honest PDF structural optimization using pdf-lib.
 * Strips redundant document metadata and enables object-stream compression.
 * Never claims compression when the resulting file is larger or unchanged.
 */
export async function optimizePdf(
  file: File,
  stripMetadata: boolean,
  onProgress?: (percent: number) => void
): Promise<PdfOptimizeResult> {
  onProgress?.(20);
  let srcPdf: PDFDocument;
  try {
    const buffer = await file.arrayBuffer();
    srcPdf = await PDFDocument.load(buffer, { ignoreEncryption: false });
  } catch (err) {
    throw normalizePdfError(err, file.name);
  }

  onProgress?.(50);
  // Clone pages into a fresh PDFDocument to discard orphaned/incremental update objects
  const cleanDoc = await PDFDocument.create();
  const copied = await cleanDoc.copyPages(srcPdf, srcPdf.getPageIndices());
  for (const p of copied) {
    cleanDoc.addPage(p);
  }

  if (stripMetadata) {
    cleanDoc.setTitle('');
    cleanDoc.setAuthor('');
    cleanDoc.setSubject('');
    cleanDoc.setKeywords([]);
    cleanDoc.setCreator('');
    cleanDoc.setProducer('CONVERTLY');
  }

  onProgress?.(80);
  const bytes = await cleanDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
  });

  const optimizedSize = bytes.byteLength;
  const originalSize = file.size;
  const wasReduced = optimizedSize < originalSize;

  onProgress?.(100);

  if (!wasReduced) {
    return {
      originalSize,
      optimizedSize,
      wasReduced: false,
      explanation:
        `Structural optimization produced ${(optimizedSize / 1024).toFixed(1)} KB versus the original ${(originalSize / 1024).toFixed(1)} KB. ` +
        `This PDF is already tightly packed. Meaningful further reduction requires recompressing embedded raster images or lowering their resolution (for example, exporting pages to compressed JPG and rebuilding the PDF).`,
    };
  }

  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });

  const savedBytes = originalSize - optimizedSize;
  const savedPct = ((savedBytes / originalSize) * 100).toFixed(1);

  return {
    artifact: {
      id: createId('optpdf'),
      filename: buildOutputFilename(file.name, 'pdf', '_optimized'),
      blob,
      url: URL.createObjectURL(blob),
      size: blob.size,
      mimeType: 'application/pdf',
      format: 'PDF',
    },
    originalSize,
    optimizedSize,
    wasReduced: true,
    explanation: `Removed unused incremental objects${stripMetadata ? ' and optional metadata' : ''}, saving ${savedPct}% without reducing image or text sharpness.`,
  };
}
