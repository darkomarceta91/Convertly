import {
  formatBytes,
} from '../../utils/fileUtils';
import { inspectZipArchive } from '../archiveConverter';
import { parseRtf } from '../documentConverter/rtfParser';
import { probeAudioNative, probeVideoNative } from '../mediaEngine/mediaProbe';
import { probeFileWithFFmpeg } from '../mediaEngine/ffmpegService';
import {
  checkIsoBmffMoovAtom,
  formatAspectRatio,
  getChannelLayoutLabel,
  getResolutionLabel,
  parseBmpMetadata,
  parseFlacMetadata,
  parseGifMetadata,
  parseJpegMetadata,
  parseMp3Metadata,
  parseOggMetadata,
  parsePngMetadata,
  parseWavMetadata,
  parseWebpMetadata,
  quickScanPdfStructure,
} from './binaryParsers';
import { detectFileUniversally } from './fileDetector';
import { computeSha256 } from './sha256';
import {
  AudioAnalysis,
  DocumentAnalysis,
  ImageAnalysis,
  IntegrityFinding,
  IntegrityStatus,
  PdfAnalysis,
  PdfPageDimSummary,
  SmartInspectorAction,
  UniversalDetectionResult,
  UniversalInspectionReport,
  VideoAnalysis,
} from './types';

export * from './types';
export { detectFileUniversally } from './fileDetector';
export { computeSha256, MAX_SHA256_BYTES } from './sha256';

const MAX_DOC_TEXT_READ_BYTES = 10 * 1024 * 1024; // 10 MB text/HTML/RTF preview safety limit
const MAX_DOCX_INSPECT_BYTES = 80 * 1024 * 1024;
const MAX_PDF_INSPECT_BYTES = 150 * 1024 * 1024;
const MAX_IMAGE_PIXEL_CHECK_BYTES = 60 * 1024 * 1024;

function formatPdfDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  // Standard PDF date: D:YYYYMMDDHHmmSSOHH'mm'
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(raw);
  if (!m) return raw;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00'] = m;
  return `${y}-${mo}-${d} ${h}:${mi}:${s}`;
}

function formatXmlTagText(xml: string, tagName: string): string | undefined {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`, 'i');
  const m = re.exec(xml);
  if (!m) return undefined;
  return m[1]
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim() || undefined;
}

function countTextStats(text: string): {
  characterCount: number;
  wordCount: number;
  lineCount: number;
  lineEndings: string;
} {
  const hasCrlf = text.includes('\r\n');
  const normalized = text.replace(/\r\n/g, '\n');
  const hasLf = /\n/.test(text.replace(/\r\n/g, ''));
  const hasCr = /\r/.test(text.replace(/\r\n/g, ''));
  const lineEndings =
    hasCrlf && hasLf
      ? 'Mixed (CRLF + LF)'
      : hasCrlf
      ? 'CRLF (Windows)'
      : hasLf
      ? 'LF (Unix/macOS)'
      : hasCr
      ? 'CR (Legacy)'
      : 'Single line';

  const trimmed = normalized.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const lineCount = normalized.length === 0 ? 0 : normalized.split('\n').length;

  return {
    characterCount: text.length,
    wordCount,
    lineCount,
    lineEndings,
  };
}

function loadImageDimensions(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function sampleTransparencyFromImageUrl(url: string): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(undefined);
      return;
    }
    const img = new Image();
    const timer = window.setTimeout(() => resolve(undefined), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 256 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 250) {
            resolve(true);
            return;
          }
        }
        resolve(false);
      } catch {
        resolve(undefined);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(undefined);
    };
    img.src = url;
  });
}

// ── Category Inspectors ──────────────────────────────────────────────────────

async function inspectImage(
  file: File,
  detection: UniversalDetectionResult,
  findings: IntegrityFinding[],
  previewUrls: string[],
  signal?: AbortSignal
): Promise<ImageAnalysis> {
  const analysis: ImageAnalysis = { exifAvailable: false, notes: [] };
  const fmt = detection.detectedFormat;

  if (fmt === 'PNG') {
    const p = await parsePngMetadata(file);
    analysis.width = p.width;
    analysis.height = p.height;
    analysis.bitDepth = p.bitDepth;
    analysis.colorSpace = p.colorSpace;
    analysis.hasTransparency = p.hasTransparency;
    analysis.isAnimated = p.isAnimated ?? false;
    analysis.frameCount = p.frameCount ?? 1;
    analysis.dpi = p.dpi;
    analysis.iccProfileName = p.iccProfileName;
    if (!p.width || !p.height) {
      findings.push({
        level: 'error',
        title: 'Missing PNG IHDR dimensions',
        detail: 'Could not read valid width and height from the PNG header chunk.',
      });
    }
  } else if (fmt === 'JPEG') {
    const j = await parseJpegMetadata(file);
    analysis.width = j.width;
    analysis.height = j.height;
    analysis.colorSpace = j.exif?.colorSpace || j.colorSpace;
    analysis.hasTransparency = false;
    analysis.isAnimated = false;
    analysis.frameCount = 1;
    if (j.exif) {
      analysis.exif = j.exif;
      analysis.exifAvailable = true;
    } else {
      analysis.notes.push('No EXIF metadata block found in this JPEG.');
    }
  } else if (fmt === 'GIF') {
    const g = await parseGifMetadata(file);
    analysis.width = g.width;
    analysis.height = g.height;
    analysis.hasTransparency = g.hasTransparency;
    analysis.isAnimated = g.isAnimated;
    analysis.frameCount = g.frameCount || 1;
    analysis.colorSpace = 'Indexed 256-color palette';
  } else if (fmt === 'WEBP') {
    const w = await parseWebpMetadata(file);
    analysis.width = w.width;
    analysis.height = w.height;
    analysis.hasTransparency = w.hasTransparency;
    analysis.isAnimated = w.isAnimated;
    analysis.frameCount = w.frameCount ?? (w.isAnimated ? undefined : 1);
  } else if (fmt === 'BMP') {
    const b = await parseBmpMetadata(file);
    analysis.width = b.width;
    analysis.height = b.height;
    analysis.bitDepth = b.bitDepth;
    analysis.hasTransparency = b.bitDepth === 32 ? undefined : false;
    analysis.isAnimated = false;
    analysis.frameCount = 1;
  }

  if (signal?.aborted) return analysis;

  // Browser preview & pixel verification (lazy-load UTIF/heic only if needed)
  if (fmt === 'SVG') {
    analysis.notes.push('SVG vector preview is disabled for safety (avoids rendering untrusted SVG scripts).');
    return analysis;
  }

  if (fmt === 'PSD') {
    analysis.notes.push('Adobe Photoshop (PSD) files are identified by header only and cannot be previewed or converted locally.');
    return analysis;
  }

  if (file.size <= MAX_IMAGE_PIXEL_CHECK_BYTES && typeof URL !== 'undefined') {
    if (fmt === 'TIFF' || fmt === 'HEIC' || fmt === 'HEIF') {
      try {
        const { createImagePreviewUrl, decodeImageFile } = await import('../imageConverter');
        if (signal?.aborted) return analysis;
        if (fmt === 'TIFF') {
          const decoded = await decodeImageFile(file);
          analysis.width = analysis.width ?? decoded.width;
          analysis.height = analysis.height ?? decoded.height;
          analysis.hasTransparency = decoded.hasTransparency;
          analysis.frameCount = decoded.frameCount;
          analysis.isAnimated = decoded.frameCount > 1;
          decoded.canvas.width = 0;
          decoded.canvas.height = 0;
        }
        const preview = await createImagePreviewUrl(file);
        if (preview?.url) {
          previewUrls.push(preview.url);
          analysis.previewUrl = preview.url;
          analysis.width = analysis.width ?? preview.width;
          analysis.height = analysis.height ?? preview.height;
          if (analysis.hasTransparency === undefined) {
            analysis.hasTransparency = preview.hasTransparency;
          }
        }
      } catch {
        analysis.notes.push(`Browser could not decode ${fmt} preview pixels locally.`);
        findings.push({
          level: 'warning',
          title: `${fmt} decode unavailable`,
          detail: 'Header signature matched, but the image payload could not be decoded for preview.',
        });
      }
    } else {
      const objUrl = URL.createObjectURL(file);
      previewUrls.push(objUrl);
      analysis.previewUrl = objUrl;

      const dims = await loadImageDimensions(objUrl);
      if (dims) {
        analysis.width = analysis.width ?? dims.width;
        analysis.height = analysis.height ?? dims.height;
        // Double-check actual alpha pixels for PNG/WEBP if header indicates alpha capability
        if ((fmt === 'PNG' && analysis.hasTransparency) || fmt === 'WEBP' || fmt === 'ICO') {
          const realAlpha = await sampleTransparencyFromImageUrl(objUrl);
          if (realAlpha !== undefined) {
            if (fmt === 'PNG' && analysis.hasTransparency && !realAlpha) {
              analysis.notes.push('PNG includes an alpha channel, though sampled pixels are fully opaque.');
            }
            analysis.hasTransparency = realAlpha;
          }
        }
      } else {
        findings.push({
          level: 'error',
          title: 'Browser failed to decode image pixels',
          detail: 'The file header matches an image format, but the image data appears truncated, corrupted, or uses an unsupported variant.',
        });
      }
    }
  } else {
    analysis.notes.push('Image preview and pixel sampling skipped for large file to conserve browser memory.');
  }

  analysis.aspectRatio = formatAspectRatio(analysis.width, analysis.height);
  if (!analysis.exifAvailable && fmt !== 'JPEG') {
    analysis.notes.push('EXIF metadata extraction is only available for JPEG APP1 segments in this browser inspector.');
  }
  return analysis;
}

async function inspectPdf(
  file: File,
  findings: IntegrityFinding[],
  previewUrls: string[],
  signal?: AbortSignal
): Promise<PdfAnalysis> {
  const quick = await quickScanPdfStructure(file);
  const analysis: PdfAnalysis = {
    pdfVersion: quick.pdfVersion,
    encrypted: quick.hasEncryptMarker,
    hasEofMarker: quick.hasEofMarker,
    notes: [],
  };

  if (!quick.hasEofMarker) {
    findings.push({
      level: 'warning',
      title: 'Missing %%EOF trailer marker',
      detail: 'Standard PDF files end with %%EOF. This file may be truncated or modified.',
    });
  }

  if (file.size > MAX_PDF_INSPECT_BYTES) {
    analysis.notes.push(
      `Deep PDF inspection skipped for ${formatBytes(file.size)} file (limit: ${formatBytes(MAX_PDF_INSPECT_BYTES)}).`
    );
    return analysis;
  }

  if (signal?.aborted) return analysis;

  // Read file once into memory and share buffer slice with pdfjs-dist / pdf-lib
  const sourceBuffer = await file.arrayBuffer();
  if (signal?.aborted) return analysis;

  // 1. Metadata via pdf-lib (read-only; never saves/modifies original)
  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(sourceBuffer.slice(0), {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    if (doc.isEncrypted) {
      analysis.encrypted = true;
    }
    analysis.title = doc.getTitle() || undefined;
    analysis.author = doc.getAuthor() || undefined;
    analysis.subject = doc.getSubject() || undefined;
    analysis.creator = doc.getCreator() || undefined;
    analysis.producer = doc.getProducer() || undefined;
    const cDate = doc.getCreationDate();
    const mDate = doc.getModificationDate();
    if (cDate) analysis.creationDate = cDate.toISOString().replace('T', ' ').slice(0, 19);
    if (mDate) analysis.modificationDate = mDate.toISOString().replace('T', ' ').slice(0, 19);
    analysis.pageCount = doc.getPageCount();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/encrypt|password/i.test(msg)) {
      analysis.encrypted = true;
    } else {
      findings.push({
        level: 'warning',
        title: 'pdf-lib could not read document dictionary',
        detail: msg || 'The PDF internal cross-reference table may be damaged.',
      });
    }
  }

  if (signal?.aborted) return analysis;

  // 2. Deep page inspection, text selectability, embedded images, and page 1 preview via PDF.js
  try {
    const pdfjsLib = await import('pdfjs-dist');
    const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

    const task = pdfjsLib.getDocument({ data: new Uint8Array(sourceBuffer.slice(0)) });
    try {
      const pdfDoc = await task.promise;
      analysis.pageCount = pdfDoc.numPages;

      // Fallback metadata from PDF.js info dict if pdf-lib left blanks
      try {
        const meta = await pdfDoc.getMetadata();
        const info = (meta.info || {}) as Record<string, string | undefined>;
        if (!analysis.title && info.Title) analysis.title = info.Title;
        if (!analysis.author && info.Author) analysis.author = info.Author;
        if (!analysis.subject && info.Subject) analysis.subject = info.Subject;
        if (!analysis.creator && info.Creator) analysis.creator = info.Creator;
        if (!analysis.producer && info.Producer) analysis.producer = info.Producer;
        if (!analysis.creationDate && info.CreationDate) analysis.creationDate = formatPdfDate(info.CreationDate);
        if (!analysis.modificationDate && info.ModDate) analysis.modificationDate = formatPdfDate(info.ModDate);
        if (info.PDFFormatVersion) analysis.pdfVersion = info.PDFFormatVersion;
      } catch {
        // Metadata dictionary may be absent
      }

      const pages: PdfPageDimSummary[] = [];
      let portraitCount = 0;
      let landscapeCount = 0;
      let squareCount = 0;
      let foundText = false;
      let textSample = '';
      let imageOpsCount = 0;

      const maxPagesToScan = Math.min(pdfDoc.numPages, 60);
      for (let i = 1; i <= maxPagesToScan; i += 1) {
        if (signal?.aborted) break;
        const page = await pdfDoc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        const w = Math.round(vp.width);
        const h = Math.round(vp.height);
        const orientation: 'portrait' | 'landscape' | 'square' =
          Math.abs(w - h) <= 4 ? 'square' : w > h ? 'landscape' : 'portrait';
        if (orientation === 'portrait') portraitCount += 1;
        else if (orientation === 'landscape') landscapeCount += 1;
        else squareCount += 1;
        pages.push({ pageNumber: i, widthPt: w, heightPt: h, orientation });

        // Check selectable text on first 5 pages until found
        if (!foundText && i <= 5) {
          try {
            const tc = await page.getTextContent();
            const joined = tc.items
              .map((it) => ('str' in it ? it.str : ''))
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (joined.length > 0) {
              foundText = true;
              textSample = joined.slice(0, 220);
            }
          } catch {
            // Skip text content error
          }
        }

        // Count embedded image draw operators on first 15 pages
        if (i <= 15) {
          try {
            const ops = await page.getOperatorList();
            const OPS = pdfjsLib.OPS;
            for (const fn of ops.fnArray) {
              if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
                imageOpsCount += 1;
              }
            }
          } catch {
            // Skip op list error
          }
        }

        // Render page 1 thumbnail preview
        if (i === 1 && typeof document !== 'undefined') {
          const thumbScale = Math.min(1.5, 420 / Math.max(vp.width, 1));
          const thumbVp = page.getViewport({ scale: thumbScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(thumbVp.width));
          canvas.height = Math.max(1, Math.floor(thumbVp.height));
          try {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvasContext: ctx, canvas, viewport: thumbVp }).promise;
              const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
              );
              if (blob) {
                const url = URL.createObjectURL(blob);
                previewUrls.push(url);
                analysis.previewUrl = url;
              }
            }
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
      }

      analysis.pages = pages;
      analysis.portraitCount = portraitCount;
      analysis.landscapeCount = landscapeCount;
      analysis.squareCount = squareCount;
      analysis.hasSelectableText = foundText;
      analysis.textSample = textSample || undefined;
      analysis.embeddedImageCount = imageOpsCount;

      if (pdfDoc.numPages > maxPagesToScan) {
        analysis.notes.push(
          `Orientation and dimensions scanned for first ${maxPagesToScan} of ${pdfDoc.numPages} pages.`
        );
      }
      if (pdfDoc.numPages > 15) {
        analysis.notes.push('Embedded image count reflects the first 15 pages.');
      }
    } finally {
      await task.destroy();
    }
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : '';
    if (name === 'PasswordException' || /password|encrypt/i.test(msg)) {
      analysis.encrypted = true;
      analysis.notes.push(
        'This PDF is password-protected or encrypted. Page dimensions, text, embedded images, and preview cannot be read without the password.'
      );
      findings.push({
        level: 'warning',
        title: 'Password-protected / encrypted PDF',
        detail: 'Encryption prevents local content extraction and page rendering.',
      });
    } else {
      findings.push({
        level: 'error',
        title: 'Unable to parse PDF structure',
        detail: msg || 'The PDF appears corrupted or malformed.',
      });
    }
  }

  return analysis;
}

async function inspectAudio(
  file: File,
  detection: UniversalDetectionResult,
  findings: IntegrityFinding[],
  previewUrls: string[],
  signal?: AbortSignal
): Promise<AudioAnalysis> {
  const analysis: AudioAnalysis = {
    container: detection.detectedFormat,
    notes: [],
  };

  if (detection.detectedFormat === 'WAV') {
    const w = await parseWavMetadata(file);
    Object.assign(analysis, w);
  } else if (detection.detectedFormat === 'FLAC') {
    const f = await parseFlacMetadata(file);
    Object.assign(analysis, f);
  } else if (detection.detectedFormat === 'MP3') {
    const m = await parseMp3Metadata(file);
    Object.assign(analysis, m);
  } else if (detection.detectedFormat === 'OGG') {
    const o = await parseOggMetadata(file);
    Object.assign(analysis, o);
  }

  if (signal?.aborted) return analysis;

  if (typeof URL !== 'undefined') {
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    analysis.previewUrl = url;
  }

  // Native browser probe (does NOT load FFmpeg.wasm)
  if (typeof document !== 'undefined') {
    const native = await probeAudioNative(file);
    analysis.playable = native.playable;
    if (!analysis.durationSec && native.durationSec) analysis.durationSec = native.durationSec;
    if (!analysis.sampleRate && native.sampleRate) analysis.sampleRate = native.sampleRate;
    if (!analysis.channels && native.channels) analysis.channels = native.channels;
    if (!analysis.bitrateKbps && native.bitrateKbps) {
      analysis.bitrateKbps = native.bitrateKbps;
      analysis.notes.push('Average bitrate estimated from file size and duration.');
    }
    if (!native.playable) {
      findings.push({
        level: 'warning',
        title: 'Audio not natively playable in this browser',
        detail: 'The container header was detected, but native playback failed. Use "Deep probe with FFmpeg" below for codec details.',
      });
    }
  }

  analysis.channelLayout = getChannelLayoutLabel(analysis.channels);
  if (!analysis.codec) {
    analysis.notes.push(
      'Codec could not be determined from native browser headers alone. Run optional FFmpeg deep probe if needed.'
    );
  }
  return analysis;
}

async function inspectVideo(
  file: File,
  detection: UniversalDetectionResult,
  findings: IntegrityFinding[],
  previewUrls: string[],
  signal?: AbortSignal
): Promise<VideoAnalysis> {
  const analysis: VideoAnalysis = {
    container: detection.detectedFormat,
    notes: [],
  };

  if (detection.detectedFormat === 'MP4' || detection.detectedFormat === 'MOV') {
    const hasMoov = await checkIsoBmffMoovAtom(file);
    analysis.hasMoovAtom = hasMoov;
    if (!hasMoov) {
      findings.push({
        level: 'warning',
        title: 'Missing MP4/MOV "moov" metadata atom',
        detail: 'The container lacks a top-level moov atom, which often indicates a truncated or incomplete recording.',
      });
    }
  }

  if (signal?.aborted) return analysis;

  if (typeof URL !== 'undefined') {
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    analysis.previewUrl = url;
  }

  // Native browser probe only — never initializes FFmpeg automatically
  if (typeof document !== 'undefined') {
    const native = await probeVideoNative(file);
    analysis.playable = native.playable;
    analysis.durationSec = native.durationSec;
    analysis.width = native.width;
    analysis.height = native.height;
    analysis.resolutionLabel = getResolutionLabel(native.width, native.height);
    if (native.durationSec && native.durationSec > 0) {
      analysis.bitrateKbps = Math.round((file.size * 8) / native.durationSec / 1000);
      analysis.notes.push('Overall container bitrate estimated from file size and duration.');
    }
    if (!native.playable) {
      findings.push({
        level: 'warning',
        title: 'Video not natively playable in this browser',
        detail: 'You can run the optional FFmpeg deep probe to inspect codecs, FPS, and audio tracks.',
      });
    }
  }

  analysis.notes.push(
    'Video codec, audio codec, FPS, and audio track presence are read only when running the optional FFmpeg deep probe (keeps initial inspection instant).'
  );
  return analysis;
}

/**
 * Optional user-triggered deep media inspection via existing FFmpeg.wasm worker.
 * Never invoked automatically when native browser metadata is sufficient.
 */
export async function deepProbeMediaWithFFmpeg(
  report: UniversalInspectionReport
): Promise<UniversalInspectionReport> {
  const ext = report.detection.detectedFormat.toLowerCase();
  const probed = await probeFileWithFFmpeg(report.file, ext);

  if (probed.probeSkippedReason) {
    if (report.video) {
      return {
        ...report,
        video: {
          ...report.video,
          notes: [...report.video.notes, probed.probeSkippedReason],
        },
      };
    }
    if (report.audio) {
      return {
        ...report,
        audio: {
          ...report.audio,
          notes: [...report.audio.notes, probed.probeSkippedReason],
        },
      };
    }
    return report;
  }

  if (report.video) {
    return {
      ...report,
      video: {
        ...report.video,
        durationSec: probed.durationSec ?? report.video.durationSec,
        bitrateKbps: probed.bitrateKbps ?? report.video.bitrateKbps,
        videoCodec: probed.videoCodec ?? report.video.videoCodec,
        audioCodec: probed.audioCodec ?? report.video.audioCodec,
        width: probed.width ?? report.video.width,
        height: probed.height ?? report.video.height,
        resolutionLabel: getResolutionLabel(
          probed.width ?? report.video.width,
          probed.height ?? report.video.height
        ),
        fps: probed.fps ?? report.video.fps,
        hasAudio: probed.hasAudio,
        audioSampleRate: probed.sampleRate ?? report.video.audioSampleRate,
        audioChannels: probed.channels ?? report.video.audioChannels,
        probedWithFfmpeg: true,
        notes: report.video.notes.filter((n) => !n.includes('optional FFmpeg deep probe')),
      },
    };
  }

  if (report.audio) {
    const ch = probed.channels ?? report.audio.channels;
    return {
      ...report,
      audio: {
        ...report.audio,
        durationSec: probed.durationSec ?? report.audio.durationSec,
        bitrateKbps: probed.bitrateKbps ?? report.audio.bitrateKbps,
        codec: probed.audioCodec ?? report.audio.codec,
        sampleRate: probed.sampleRate ?? report.audio.sampleRate,
        channels: ch,
        channelLayout: getChannelLayoutLabel(ch),
        probedWithFfmpeg: true,
        notes: report.audio.notes.filter((n) => !n.includes('optional FFmpeg deep probe')),
      },
    };
  }

  return report;
}

async function inspectDocument(
  file: File,
  detection: UniversalDetectionResult,
  findings: IntegrityFinding[],
  signal?: AbortSignal
): Promise<DocumentAnalysis> {
  const fmt = detection.detectedFormat;

  if (fmt === 'DOCX') {
    const analysis: DocumentAnalysis = { kind: 'docx', notes: [] };
    if (file.size > MAX_DOCX_INSPECT_BYTES) {
      analysis.notes.push(
        `Deep DOCX inspection skipped for ${formatBytes(file.size)} file (limit: ${formatBytes(MAX_DOCX_INSPECT_BYTES)}).`
      );
      return analysis;
    }

    const JSZip = (await import('jszip')).default;
    let loaded;
    try {
      loaded = await JSZip.loadAsync(file);
    } catch {
      findings.push({
        level: 'error',
        title: 'Invalid DOCX ZIP container',
        detail: 'Could not unpack DOCX XML container; the file may be corrupted or encrypted.',
      });
      return analysis;
    }
    if (signal?.aborted) return analysis;

    const docXmlFile = loaded.file('word/document.xml');
    if (!docXmlFile) {
      findings.push({
        level: 'error',
        title: 'Missing word/document.xml',
        detail: 'Valid DOCX files must contain word/document.xml inside the package.',
      });
      return analysis;
    }

    const docXml = await docXmlFile.async('string');
    analysis.paragraphCount = (docXml.match(/<w:p(?:\s|>)/g) || []).length;
    analysis.tableCount = (docXml.match(/<w:tbl(?:\s|>)/g) || []).length;
    const plainText = docXml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/[ \t]+/g, ' ')
      .trim();
    const stats = countTextStats(plainText);
    analysis.characterCount = stats.characterCount;
    analysis.wordCount = stats.wordCount;
    analysis.textPreview = plainText.slice(0, 600) || undefined;

    const mediaFiles = Object.keys(loaded.files).filter(
      (k) => k.startsWith('word/media/') && !loaded.files[k].dir
    );
    analysis.embeddedImageCount = mediaFiles.length;
    analysis.embeddedImageNames = mediaFiles.slice(0, 12).map((k) => k.replace('word/media/', ''));

    const coreFile = loaded.file('docProps/core.xml');
    if (coreFile) {
      const coreXml = await coreFile.async('string');
      analysis.title = formatXmlTagText(coreXml, 'title');
      analysis.author = formatXmlTagText(coreXml, 'creator');
      analysis.subject = formatXmlTagText(coreXml, 'subject');
      analysis.createdDate = formatXmlTagText(coreXml, 'created')?.replace('T', ' ').replace('Z', '');
      analysis.modifiedDate = formatXmlTagText(coreXml, 'modified')?.replace('T', ' ').replace('Z', '');
    }

    const appFile = loaded.file('docProps/app.xml');
    if (appFile) {
      const appXml = await appFile.async('string');
      analysis.application = formatXmlTagText(appXml, 'Application');
      const pagesStr = formatXmlTagText(appXml, 'Pages');
      const wordsStr = formatXmlTagText(appXml, 'Words');
      if (pagesStr && /^\d+$/.test(pagesStr)) analysis.declaredPageCount = parseInt(pagesStr, 10);
      if (wordsStr && /^\d+$/.test(wordsStr)) analysis.declaredWordCount = parseInt(wordsStr, 10);
    }

    if (!loaded.file('[Content_Types].xml')) {
      findings.push({
        level: 'warning',
        title: 'Missing [Content_Types].xml',
        detail: 'Office Open XML packages normally include [Content_Types].xml at the archive root.',
      });
    }

    return analysis;
  }

  if (fmt === 'XLSX' || fmt === 'PPTX' || fmt === 'ODT') {
    return {
      kind: 'other-office',
      notes: [
        `${fmt} container was recognized from internal ZIP structure. Full content conversion is not currently supported in Convertly.`,
      ],
    };
  }

  // TXT, HTML, RTF
  if (file.size > MAX_DOC_TEXT_READ_BYTES) {
    return {
      kind: fmt === 'HTML' ? 'html' : fmt === 'RTF' ? 'rtf' : 'txt',
      notes: [
        `Text content preview skipped for ${formatBytes(file.size)} file (limit: ${formatBytes(MAX_DOC_TEXT_READ_BYTES)}).`,
      ],
    };
  }

  const rawBuf = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuf);

  // Encoding detection
  let encoding = 'UTF-8';
  let decodeName = 'utf-8';
  if (rawBytes.length >= 3 && rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf) {
    encoding = 'UTF-8 (BOM)';
  } else if (rawBytes.length >= 2 && rawBytes[0] === 0xff && rawBytes[1] === 0xfe) {
    encoding = 'UTF-16 LE';
    decodeName = 'utf-16le';
  } else if (rawBytes.length >= 2 && rawBytes[0] === 0xfe && rawBytes[1] === 0xff) {
    encoding = 'UTF-16 BE';
    decodeName = 'utf-16be';
  } else {
    let isAsciiOnly = true;
    for (let i = 0; i < Math.min(rawBytes.length, 65536); i += 1) {
      if (rawBytes[i] >= 0x80) {
        isAsciiOnly = false;
        break;
      }
    }
    if (isAsciiOnly) encoding = 'ASCII / UTF-8';
  }

  const text = new TextDecoder(decodeName, { fatal: false }).decode(rawBytes);

  if (fmt === 'HTML') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/html');
    const title = doc.title?.trim() || undefined;
    const extUrls = new Set<string>();
    const collect = (selector: string, attr: string) => {
      doc.querySelectorAll(selector).forEach((el) => {
        const val = el.getAttribute(attr)?.trim();
        if (val && /^(https?:)?\/\//i.test(val)) {
          extUrls.add(val);
        }
      });
    };
    collect('script[src]', 'src');
    collect('link[href]', 'href');
    collect('img[src]', 'src');
    collect('iframe[src]', 'src');
    collect('source[src]', 'src');

    const scriptCount = doc.querySelectorAll('script').length;
    const iframeCount = doc.querySelectorAll('iframe').length;
    if (scriptCount > 0 || iframeCount > 0) {
      findings.push({
        level: 'info',
        title: `HTML contains active markup (${scriptCount} script, ${iframeCount} iframe)`,
        detail: 'Untrusted HTML is parsed strictly via DOMParser and never rendered into the application DOM.',
      });
    }

    const stats = countTextStats(text);
    return {
      kind: 'html',
      encoding,
      title,
      characterCount: stats.characterCount,
      wordCount: stats.wordCount,
      lineCount: stats.lineCount,
      lineEndings: stats.lineEndings,
      headingCount: doc.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
      paragraphCount: doc.querySelectorAll('p').length,
      tableCount: doc.querySelectorAll('table').length,
      linkCount: doc.querySelectorAll('a[href]').length,
      scriptTagCount: scriptCount,
      iframeTagCount: iframeCount,
      externalResources: Array.from(extUrls).slice(0, 20),
      notes: ['HTML source is inspected statically and never executed or injected into the page.'],
    };
  }

  if (fmt === 'RTF') {
    const stats = countTextStats(text);
    try {
      const parsed = parseRtf(text);
      return {
        kind: 'rtf',
        encoding,
        characterCount: parsed.text.length,
        wordCount: parsed.text.trim() ? parsed.text.trim().split(/\s+/).length : 0,
        lineCount: stats.lineCount,
        paragraphCount: parsed.blocks.length,
        textPreview: parsed.text.slice(0, 600) || undefined,
        notes: ['Extracted using Convertly’s local pure-TypeScript RTF parser.'],
      };
    } catch (err) {
      findings.push({
        level: 'error',
        title: 'Invalid RTF structure',
        detail: err instanceof Error ? err.message : 'Unable to parse RTF content.',
      });
      return { kind: 'rtf', encoding, notes: [] };
    }
  }

  const stats = countTextStats(text);
  return {
    kind: 'txt',
    encoding,
    characterCount: stats.characterCount,
    wordCount: stats.wordCount,
    lineCount: stats.lineCount,
    lineEndings: stats.lineEndings,
    textPreview: text.slice(0, 800) || undefined,
    notes: [],
  };
}

function buildSmartActions(
  file: File,
  detection: UniversalDetectionResult
): SmartInspectorAction[] {
  const actions: SmartInspectorAction[] = [];
  const fmt = detection.detectedFormat;
  const now = Date.now();

  if (!detection.isSupportedByConvertly) return actions;

  if (detection.category === 'image') {
    actions.push({
      id: 'open-images',
      label: 'Open Image Converter',
      description: `Convert or optimize this ${fmt} image locally.`,
      route: 'images',
      intent: { files: [file], detectedSourceFormat: fmt, timestamp: now },
      primary: true,
    });
  } else if (detection.category === 'pdf') {
    actions.push({
      id: 'open-pdf',
      label: 'Open PDF Tools',
      description: 'Convert pages to images, merge, split, or optimize.',
      route: 'pdf',
      intent: { files: [file], pdfSubTool: 'compress-pdf', timestamp: now },
      primary: true,
    });
    actions.push({
      id: 'open-pdf-to-images',
      label: 'Export PDF pages to images',
      description: 'Render pages locally as JPG, PNG, or WEBP.',
      route: 'pdf',
      intent: { files: [file], pdfSubTool: 'pdf-to-images', timestamp: now },
    });
  } else if (detection.category === 'audio') {
    actions.push({
      id: 'open-audio',
      label: 'Open Audio Converter',
      description: `Convert ${fmt} to MP3, WAV, OGG, or FLAC locally.`,
      route: 'audio',
      intent: { files: [file], timestamp: now },
      primary: true,
    });
  } else if (detection.category === 'video') {
    actions.push({
      id: 'open-video',
      label: 'Open Video Converter',
      description: `Transcode ${fmt} to MP4, WEBM, GIF, or extract audio.`,
      route: 'video',
      intent: { files: [file], timestamp: now },
      primary: true,
    });
  } else if (detection.category === 'document') {
    actions.push({
      id: 'open-docs',
      label: 'Open Document Converter',
      description: `Convert this ${fmt} document locally.`,
      route: 'documents',
      intent: { files: [file], timestamp: now },
      primary: true,
    });
  } else if (fmt === 'ZIP') {
    actions.push({
      id: 'open-archive',
      label: 'Open Archive Inspector',
      description: 'Browse folder tree, select files, and extract safely.',
      route: 'archives',
      intent: { files: [file], archiveSubTool: 'extract-zip', timestamp: now },
      primary: true,
    });
  }

  return actions;
}

function computeIntegrityStatus(
  detection: UniversalDetectionResult,
  findings: IntegrityFinding[]
): IntegrityStatus {
  if (detection.detectedFormat === 'EMPTY') return 'invalid';
  if (findings.some((f) => f.level === 'error')) return 'invalid';
  if (detection.mismatchWarning) return 'warning';
  if (findings.some((f) => f.level === 'warning')) return 'warning';
  if (detection.detectedFormat === 'UNKNOWN') return 'unknown';
  if (detection.confidence === 'low') return 'unknown';
  return 'valid';
}

export async function inspectFileUniversally(
  file: File,
  options?: { signal?: AbortSignal; onStage?: (label: string) => void }
): Promise<UniversalInspectionReport> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const signal = options?.signal;
  const previewUrls: string[] = [];
  const findings: IntegrityFinding[] = [];

  try {
    options?.onStage?.('Detecting file signature…');
    const detection = await detectFileUniversally(file);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    if (detection.detectedFormat === 'EMPTY') {
      findings.push({
        level: 'error',
        title: 'File is empty (0 bytes)',
        detail: 'Empty files have no headers or content to convert or inspect.',
      });
    }
    if (detection.mismatchWarning) {
      findings.push({
        level: 'warning',
        title: 'Extension / MIME mismatch',
        detail: detection.mismatchWarning,
      });
    }
    if (detection.detectedFormat === 'EXE' || detection.detectedFormat === 'ELF') {
      findings.push({
        level: 'info',
        title: 'Executable binary detected',
        detail: 'This file is a compiled program binary. Recognizing its header does not mean it is safe to run.',
      });
    }

    // Start SHA-256 checksum asynchronously in parallel with category analysis
    const shaPromise = computeSha256(file, signal);

    let image: ImageAnalysis | undefined;
    let pdf: PdfAnalysis | undefined;
    let audio: AudioAnalysis | undefined;
    let video: VideoAnalysis | undefined;
    let document: DocumentAnalysis | undefined;
    let archive: UniversalInspectionReport['archive'];

    if (detection.detectedFormat !== 'EMPTY') {
      if (detection.category === 'image') {
        options?.onStage?.('Analyzing image metadata…');
        image = await inspectImage(file, detection, findings, previewUrls, signal);
      } else if (detection.category === 'pdf') {
        options?.onStage?.('Inspecting PDF structure…');
        pdf = await inspectPdf(file, findings, previewUrls, signal);
      } else if (detection.category === 'audio') {
        options?.onStage?.('Probing audio headers…');
        audio = await inspectAudio(file, detection, findings, previewUrls, signal);
      } else if (detection.category === 'video') {
        options?.onStage?.('Probing video container…');
        video = await inspectVideo(file, detection, findings, previewUrls, signal);
      } else if (detection.category === 'document') {
        options?.onStage?.('Analyzing document structure…');
        document = await inspectDocument(file, detection, findings, signal);
      } else if (detection.detectedFormat === 'ZIP') {
        options?.onStage?.('Inspecting ZIP archive…');
        try {
          // Reuse existing hardened Archive Inspector — zero duplicate ZIP parser
          archive = await inspectZipArchive(file, { signal });
          if (archive.suspiciousCount > 0) {
            findings.push({
              level: 'warning',
              title: `${archive.suspiciousCount} unsafe path ${archive.suspiciousCount === 1 ? 'entry' : 'entries'} blocked`,
              detail: 'Archive contains path traversal, null-byte, or absolute/drive path entries.',
            });
          }
          if (archive.oversizedCount > 0) {
            findings.push({
              level: 'warning',
              title: `${archive.oversizedCount} oversized ${archive.oversizedCount === 1 ? 'file' : 'files'}`,
              detail: 'One or more entries exceed the 100 MB single-file browser extraction limit.',
            });
          }
          if (archive.duplicateCount > 0) {
            findings.push({
              level: 'warning',
              title: `${archive.duplicateCount} duplicate path(s) detected`,
              detail: 'Paths collide inside the archive; Archive Tools disambiguates extracted names.',
            });
          }
          if (archive.zipBombWarning) {
            findings.push({
              level: 'warning',
              title: 'High compression ratio or large expanded size',
              detail: 'Use selective extraction in Archive Tools to avoid exhausting browser memory.',
            });
          }
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') throw err;
          findings.push({
            level: 'error',
            title: 'ZIP archive could not be parsed',
            detail: err instanceof Error ? err.message : 'The ZIP structure appears corrupted or encrypted.',
          });
        }
      } else if (detection.category === 'archive') {
        findings.push({
          level: 'info',
          title: `Unsupported archive format (${detection.detectedFormat})`,
          detail: 'Recognized from header signature, but Convertly only inspects and extracts standard unencrypted .zip archives locally.',
        });
      }
    }

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    options?.onStage?.('Finalizing SHA-256 checksum…');
    const sha256 = await shaPromise;

    const integrityStatus = computeIntegrityStatus(detection, findings);
    const actions = buildSmartActions(file, detection);
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
    );

    return {
      file,
      detection,
      integrityStatus,
      integrityFindings: findings,
      sha256,
      image,
      pdf,
      audio,
      video,
      document,
      archive,
      actions,
      previewUrls,
      analyzedAt: Date.now(),
      elapsedMs,
    };
  } catch (err) {
    // Release any preview blob URLs created before error/abort
    for (const url of previewUrls) {
      if (url.startsWith('blob:') && typeof URL !== 'undefined') {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke failures
        }
      }
    }
    throw err;
  }
}
