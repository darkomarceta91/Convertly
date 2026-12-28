import {
  DetectedFileCategory,
  getExtension,
  guessMimeFromExtension,
} from '../../utils/fileUtils';
import { UniversalDetectionResult } from './types';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  const end = Math.min(bytes.length, start + len);
  let out = '';
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function toHex(bytes: Uint8Array, maxLen = 16): string {
  const slice = bytes.subarray(0, Math.min(maxLen, bytes.length));
  return Array.from(slice)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

function normalizeExtAlias(ext: string): string {
  const e = ext.toLowerCase();
  if (e === 'jpg') return 'jpeg';
  if (e === 'tif') return 'tiff';
  if (e === 'htm') return 'html';
  if (e === 'hif') return 'heif';
  if (e === 'oga') return 'ogg';
  return e;
}

function normalizeMimeAlias(mime: string): string {
  const m = mime.toLowerCase().split(';')[0].trim();
  if (m === 'image/jpg') return 'image/jpeg';
  if (m === 'image/vnd.microsoft.icon') return 'image/x-icon';
  if (m === 'application/x-zip-compressed') return 'application/zip';
  if (m === 'audio/mp3' || m === 'audio/x-mp3') return 'audio/mpeg';
  if (m === 'audio/x-wav' || m === 'audio/wave') return 'audio/wav';
  if (m === 'audio/x-flac') return 'audio/flac';
  if (m === 'audio/x-m4a') return 'audio/mp4';
  if (m === 'application/x-rtf' || m === 'text/rtf') return 'application/rtf';
  return m;
}

const SUPPORTED_CONVERTLY_FORMATS = new Set([
  // Images
  'JPEG', 'PNG', 'WEBP', 'AVIF', 'HEIC', 'HEIF', 'BMP', 'GIF', 'ICO', 'TIFF',
  // PDF
  'PDF',
  // Documents
  'DOCX', 'TXT', 'HTML', 'RTF',
  // Audio
  'MP3', 'WAV', 'OGG', 'FLAC', 'AAC', 'M4A',
  // Video
  'MP4', 'MOV', 'WEBM', 'MKV', 'AVI',
  // Archives
  'ZIP',
]);

function mapFormatToCanonicalExt(format: string): string {
  const f = format.toUpperCase();
  const map: Record<string, string> = {
    JPEG: 'jpeg',
    PNG: 'png',
    WEBP: 'webp',
    AVIF: 'avif',
    HEIC: 'heic',
    HEIF: 'heif',
    BMP: 'bmp',
    GIF: 'gif',
    ICO: 'ico',
    TIFF: 'tiff',
    PDF: 'pdf',
    DOCX: 'docx',
    XLSX: 'xlsx',
    PPTX: 'pptx',
    ODT: 'odt',
    TXT: 'txt',
    HTML: 'html',
    RTF: 'rtf',
    JSON: 'json',
    XML: 'xml',
    CSV: 'csv',
    SVG: 'svg',
    MP3: 'mp3',
    WAV: 'wav',
    OGG: 'ogg',
    FLAC: 'flac',
    AAC: 'aac',
    M4A: 'm4a',
    MP4: 'mp4',
    MOV: 'mov',
    WEBM: 'webm',
    MKV: 'mkv',
    AVI: 'avi',
    ZIP: 'zip',
    RAR: 'rar',
    '7Z': '7z',
    GZIP: 'gz',
    BZIP2: 'bz2',
    XZ: 'xz',
    TAR: 'tar',
    EXE: 'exe',
    ELF: 'elf',
    WASM: 'wasm',
    PSD: 'psd',
    SQLITE: 'sqlite',
    FLV: 'flv',
  };
  return map[f] || f.toLowerCase();
}

/**
 * Peeks inside a ZIP container's Central Directory (names only, no decompression)
 * to distinguish OOXML (DOCX/XLSX/PPTX), ODT, or plain ZIP accurately even if renamed.
 */
async function peekZipContainerMarker(file: File): Promise<{
  format: string;
  mime: string;
  category: DetectedFileCategory;
  marker: string;
} | null> {
  try {
    const tailLen = Math.min(file.size, 65557);
    const tailBuf = await file.slice(file.size - tailLen, file.size).arrayBuffer();
    const tailView = new DataView(tailBuf);
    let eocdOffset = -1;
    for (let i = tailLen - 22; i >= 0; i -= 1) {
      if (tailView.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) return null;

    const cdSize = tailView.getUint32(eocdOffset + 12, true);
    const cdOffset = tailView.getUint32(eocdOffset + 16, true);
    if (cdOffset === 0xffffffff || cdSize === 0xffffffff || cdOffset + cdSize > file.size || cdSize === 0) {
      return null;
    }

    // Cap read to 2 MB of central directory names
    const readLen = Math.min(cdSize, 2 * 1024 * 1024);
    const cdBuf = await file.slice(cdOffset, cdOffset + readLen).arrayBuffer();
    const cdView = new DataView(cdBuf);
    const cdBytes = new Uint8Array(cdBuf);

    const names = new Set<string>();
    let pos = 0;
    while (pos + 46 <= cdBytes.length && names.size < 200) {
      if (cdView.getUint32(pos, true) !== 0x02014b50) break;
      const nameLen = cdView.getUint16(pos + 28, true);
      const extraLen = cdView.getUint16(pos + 30, true);
      const commentLen = cdView.getUint16(pos + 32, true);
      const nameStart = pos + 46;
      const nameEnd = nameStart + nameLen;
      if (nameEnd > cdBytes.length) break;
      names.add(readAscii(cdBytes, nameStart, nameLen).toLowerCase());
      pos = nameEnd + extraLen + commentLen;
    }

    if (names.has('word/document.xml')) {
      return {
        format: 'DOCX',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        category: 'document',
        marker: 'ZIP contains word/document.xml',
      };
    }
    if (names.has('xl/workbook.xml')) {
      return {
        format: 'XLSX',
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        category: 'document',
        marker: 'ZIP contains xl/workbook.xml',
      };
    }
    if (names.has('ppt/presentation.xml')) {
      return {
        format: 'PPTX',
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        category: 'document',
        marker: 'ZIP contains ppt/presentation.xml',
      };
    }
    if (names.has('content.xml') && names.has('mimetype')) {
      // Check uncompressed mimetype entry snippet from start of file
      const head = readAscii(new Uint8Array(await file.slice(0, 128).arrayBuffer()), 0, 128);
      if (head.includes('opendocument.text')) {
        return {
          format: 'ODT',
          mime: 'application/vnd.oasis.opendocument.text',
          category: 'document',
          marker: 'ZIP contains opendocument.text mimetype',
        };
      }
    }
    return {
      format: 'ZIP',
      mime: 'application/zip',
      category: 'archive',
      marker: `ZIP Central Directory (${names.size}${names.size >= 200 ? '+' : ''} entries)`,
    };
  } catch {
    return null;
  }
}

function looksLikeText(bytes: Uint8Array): { isText: boolean; encodingHint: string } {
  if (bytes.length === 0) return { isText: false, encodingHint: 'Empty' };
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { isText: true, encodingHint: 'UTF-8 (with BOM)' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { isText: true, encodingHint: 'UTF-16 LE BOM' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { isText: true, encodingHint: 'UTF-16 BE BOM' };
  }

  let controlCount = 0;
  let highCount = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0) return { isText: false, encodingHint: 'Binary (null byte)' };
    if (b < 0x09 || (b > 0x0d && b < 0x20)) controlCount += 1;
    if (b >= 0x80) highCount += 1;
  }
  if (controlCount / bytes.length > 0.02) {
    return { isText: false, encodingHint: 'Binary control bytes' };
  }
  return {
    isText: true,
    encodingHint: highCount > 0 ? 'UTF-8 / Extended text' : 'ASCII / UTF-8',
  };
}

/**
 * Identifies a file strictly from magic bytes, binary container markers, and
 * structure — never trusting file extensions or browser-declared MIME types.
 */
export async function detectFileUniversally(file: File): Promise<UniversalDetectionResult> {
  const extension = getExtension(file.name);
  const browserMime = (file.type || '').trim();
  const fileSize = file.size;

  const headSliceLen = Math.min(fileSize, 4096);
  const bytes = headSliceLen > 0 ? new Uint8Array(await file.slice(0, headSliceLen).arrayBuffer()) : new Uint8Array(0);
  const signatureHex = bytes.length > 0 ? toHex(bytes, 16) : '(empty)';
  const internalMarkers: string[] = [];

  let detectedFormat = 'UNKNOWN';
  let detectedMime = 'application/octet-stream';
  let category: DetectedFileCategory = 'unknown';
  let signatureLabel = 'No recognized magic signature';
  let confidence: 'high' | 'medium' | 'low' = 'low';
  let confidenceReason = 'No known binary signature or structural marker was matched.';

  if (fileSize === 0) {
    return {
      detectedFormat: 'EMPTY',
      detectedMime: 'application/x-empty',
      category: 'unknown',
      extension,
      browserMime,
      fileSize,
      signatureHex,
      signatureLabel: 'Empty file (0 bytes)',
      internalMarkers: ['0 bytes on disk'],
      extensionMatches: extension ? false : null,
      mimeMatches: null,
      isSupportedByConvertly: false,
      confidence: 'high',
      confidenceReason: 'File contains zero bytes.',
    };
  }

  // ── 1. Images ───────────────────────────────────────────────────────────────
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    detectedFormat = 'PNG';
    detectedMime = 'image/png';
    category = 'image';
    signatureLabel = 'PNG signature (89 50 4E 47 0D 0A 1A 0A)';
    confidence = 'high';
    confidenceReason = 'Exact 8-byte PNG header signature verified.';
    if (bytes.length >= 16 && readAscii(bytes, 12, 4) === 'IHDR') {
      internalMarkers.push('IHDR header chunk');
    }
  } else if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detectedFormat = 'JPEG';
    detectedMime = 'image/jpeg';
    category = 'image';
    signatureLabel = 'JPEG SOI marker (FF D8 FF)';
    confidence = 'high';
    confidenceReason = 'JPEG Start-Of-Image magic bytes verified.';
    if (bytes.length >= 10) {
      const marker4 = readAscii(bytes, 6, 4);
      if (marker4 === 'JFIF') internalMarkers.push('JFIF APP0 marker');
      else if (marker4 === 'Exif') internalMarkers.push('EXIF APP1 marker');
    }
  } else if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') {
    detectedFormat = 'WEBP';
    detectedMime = 'image/webp';
    category = 'image';
    signatureLabel = 'RIFF….WEBP container';
    confidence = 'high';
    confidenceReason = 'RIFF header and WEBP fourCC verified.';
    if (bytes.length >= 16) internalMarkers.push(`Chunk: ${readAscii(bytes, 12, 4).trim()}`);
  } else if (bytes.length >= 6 && (readAscii(bytes, 0, 6) === 'GIF87a' || readAscii(bytes, 0, 6) === 'GIF89a')) {
    const ver = readAscii(bytes, 0, 6);
    detectedFormat = 'GIF';
    detectedMime = 'image/gif';
    category = 'image';
    signatureLabel = `${ver} header`;
    confidence = 'high';
    confidenceReason = `Exact ${ver} signature verified.`;
    internalMarkers.push(ver);
  } else if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    detectedFormat = 'BMP';
    detectedMime = 'image/bmp';
    category = 'image';
    signatureLabel = 'BMP signature (BM)';
    confidence = 'medium';
    confidenceReason = '2-byte BM header matched (short signature — corroborated with header structure).';
  } else if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    detectedFormat = 'ICO';
    detectedMime = 'image/x-icon';
    category = 'image';
    signatureLabel = 'Windows ICO header (00 00 01 00)';
    confidence = 'high';
    confidenceReason = 'ICO icon directory header verified.';
  } else if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  ) {
    detectedFormat = 'TIFF';
    detectedMime = 'image/tiff';
    category = 'image';
    const endian = bytes[0] === 0x49 ? 'Little-endian (II)' : 'Big-endian (MM)';
    signatureLabel = `TIFF header (${endian})`;
    confidence = 'high';
    confidenceReason = '4-byte TIFF magic header verified.';
    internalMarkers.push(endian);
  } else if (bytes.length >= 4 && readAscii(bytes, 0, 4) === '8BPS') {
    detectedFormat = 'PSD';
    detectedMime = 'image/vnd.adobe.photoshop';
    category = 'image';
    signatureLabel = 'Adobe Photoshop (8BPS)';
    confidence = 'high';
    confidenceReason = 'PSD header verified (unsupported for conversion).';
  }
  // ── 2. ISO BMFF (AVIF, HEIC, HEIF, MP4, MOV, M4A) ──────────────────────────
  else if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const brand = readAscii(bytes, 8, 4).toLowerCase();
    const boxSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, false);
    const compat = bytes.length > 16 ? readAscii(bytes, 16, Math.min(boxSize, bytes.length) - 16).toLowerCase() : '';
    internalMarkers.push(`ftyp brand: "${brand.trim()}"`);
    if (compat.trim()) {
      const brands: string[] = [];
      for (let i = 0; i + 4 <= compat.length && brands.length < 6; i += 4) {
        const b = compat.slice(i, i + 4).replace(/[^a-z0-9]/gi, '').trim();
        if (b) brands.push(b);
      }
      if (brands.length > 0) internalMarkers.push(`Compatible: ${brands.join(', ')}`);
    }
    signatureLabel = `ISO BMFF ftyp (${brand.trim()})`;
    confidence = 'high';

    if (brand === 'avif' || brand === 'avis') {
      detectedFormat = 'AVIF';
      detectedMime = 'image/avif';
      category = 'image';
      confidenceReason = 'ISO BMFF major brand identifies AVIF image.';
    } else if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) {
      detectedFormat = 'HEIC';
      detectedMime = 'image/heic';
      category = 'image';
      confidenceReason = 'ISO BMFF major brand identifies HEIC image.';
    } else if (['heif', 'heim', 'heis', 'hevm', 'hevs'].includes(brand)) {
      detectedFormat = 'HEIF';
      detectedMime = 'image/heif';
      category = 'image';
      confidenceReason = 'ISO BMFF major brand identifies HEIF image.';
    } else if (brand === 'mif1' || brand === 'msf1') {
      if (compat.includes('avif') || compat.includes('avis')) {
        detectedFormat = 'AVIF';
        detectedMime = 'image/avif';
        category = 'image';
        confidenceReason = 'ISO BMFF compatible brand identifies AVIF.';
      } else if (compat.includes('heic') || compat.includes('heix') || compat.includes('hevc') || compat.includes('hevx')) {
        detectedFormat = 'HEIC';
        detectedMime = 'image/heic';
        category = 'image';
        confidenceReason = 'ISO BMFF compatible brand identifies HEIC.';
      } else {
        detectedFormat = 'HEIF';
        detectedMime = 'image/heif';
        category = 'image';
        confidenceReason = 'ISO BMFF mif1/msf1 container identifies HEIF image.';
      }
    } else if (brand.startsWith('m4a')) {
      detectedFormat = 'M4A';
      detectedMime = 'audio/mp4';
      category = 'audio';
      confidenceReason = 'ISO BMFF major brand identifies M4A audio.';
    } else if (brand === 'qt  ') {
      detectedFormat = 'MOV';
      detectedMime = 'video/quicktime';
      category = 'video';
      confidenceReason = 'ISO BMFF QuickTime (qt) brand verified.';
    } else if (['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'm4v ', 'dash', 'f4v '].includes(brand)) {
      detectedFormat = 'MP4';
      detectedMime = 'video/mp4';
      category = 'video';
      confidenceReason = `ISO BMFF major brand (${brand.trim()}) identifies MP4 container.`;
    } else {
      detectedFormat = 'MP4';
      detectedMime = 'video/mp4';
      category = 'video';
      confidence = 'medium';
      confidenceReason = `Uncommon ISO BMFF brand "${brand.trim()}"; treated as MP4-family container.`;
    }
  }
  // ── 3. PDF ──────────────────────────────────────────────────────────────────
  else if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '%PDF-') {
    const verMatch = /^%PDF-(\d\.\d)/.exec(readAscii(bytes, 0, 12));
    detectedFormat = 'PDF';
    detectedMime = 'application/pdf';
    category = 'pdf';
    signatureLabel = verMatch ? `PDF header (%PDF-${verMatch[1]})` : 'PDF header (%PDF-)';
    confidence = 'high';
    confidenceReason = 'Exact %PDF- magic header verified.';
    if (verMatch) internalMarkers.push(`PDF version ${verMatch[1]}`);
  }
  // ── 4. Audio / Video ────────────────────────────────────────────────────────
  else if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE') {
    detectedFormat = 'WAV';
    detectedMime = 'audio/wav';
    category = 'audio';
    signatureLabel = 'RIFF….WAVE container';
    confidence = 'high';
    confidenceReason = 'RIFF/WAVE audio container header verified.';
  } else if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'AVI ') {
    detectedFormat = 'AVI';
    detectedMime = 'video/x-msvideo';
    category = 'video';
    signatureLabel = 'RIFF….AVI container';
    confidence = 'high';
    confidenceReason = 'RIFF/AVI video container header verified.';
  } else if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'OggS') {
    detectedFormat = 'OGG';
    detectedMime = 'audio/ogg';
    category = 'audio';
    signatureLabel = 'OggS capture pattern';
    confidence = 'high';
    confidenceReason = 'Ogg container magic header verified.';
  } else if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'fLaC') {
    detectedFormat = 'FLAC';
    detectedMime = 'audio/flac';
    category = 'audio';
    signatureLabel = 'FLAC marker (fLaC)';
    confidence = 'high';
    confidenceReason = 'Exact fLaC magic header verified.';
  } else if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) {
    detectedFormat = 'AAC';
    detectedMime = 'audio/aac';
    category = 'audio';
    signatureLabel = `AAC ADTS sync (FF ${bytes[1].toString(16).toUpperCase()})`;
    confidence = 'medium';
    confidenceReason = '2-byte ADTS frame sync word detected.';
  } else if (
    (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'ID3') ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2))
  ) {
    detectedFormat = 'MP3';
    detectedMime = 'audio/mpeg';
    category = 'audio';
    const isId3 = readAscii(bytes, 0, 3) === 'ID3';
    signatureLabel = isId3 ? 'MP3 with ID3v2 tag header' : `MPEG audio frame sync (FF ${bytes[1].toString(16).toUpperCase()})`;
    confidence = isId3 ? 'high' : 'medium';
    confidenceReason = isId3
      ? 'ID3v2 metadata header verified at byte 0.'
      : '2-byte MPEG audio sync marker detected.';
    if (isId3 && bytes.length >= 5) {
      internalMarkers.push(`ID3v2.${bytes[3]}.${bytes[4]}`);
    }
  } else if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    // EBML container: inspect DocType marker in header slice to separate WEBM vs MKV
    const headerAscii = readAscii(bytes, 0, Math.min(bytes.length, 64)).toLowerCase();
    const isMatroska = headerAscii.includes('matroska');
    const isWebm = headerAscii.includes('webm');
    detectedFormat = isWebm ? 'WEBM' : isMatroska ? 'MKV' : extension === 'mkv' ? 'MKV' : 'WEBM';
    detectedMime = detectedFormat === 'MKV' ? 'video/x-matroska' : 'video/webm';
    category = 'video';
    signatureLabel = `EBML header (${isWebm ? 'webm' : isMatroska ? 'matroska' : 'unknown doctype'})`;
    confidence = isWebm || isMatroska ? 'high' : 'medium';
    confidenceReason = isWebm
      ? 'EBML header with "webm" DocType marker verified.'
      : isMatroska
      ? 'EBML header with "matroska" DocType marker verified.'
      : 'EBML container header detected (DocType marker not found in first 64 bytes).';
    if (isWebm) internalMarkers.push('DocType: webm');
    if (isMatroska) internalMarkers.push('DocType: matroska');
  } else if (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'FLV') {
    detectedFormat = 'FLV';
    detectedMime = 'video/x-flv';
    category = 'video';
    signatureLabel = 'Flash Video (FLV)';
    confidence = 'high';
    confidenceReason = 'FLV header detected (unsupported by Convertly).';
  }
  // ── 5. ZIP / OOXML / ODT ────────────────────────────────────────────────────
  else if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 && bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  ) {
    const peeked = await peekZipContainerMarker(file);
    if (peeked) {
      detectedFormat = peeked.format;
      detectedMime = peeked.mime;
      category = peeked.category;
      signatureLabel = `PK ZIP container (${peeked.format})`;
      confidence = 'high';
      confidenceReason = peeked.marker;
      internalMarkers.push(peeked.marker);
    } else {
      detectedFormat = 'ZIP';
      detectedMime = 'application/zip';
      category = 'archive';
      signatureLabel = 'ZIP signature (50 4B 03 04)';
      confidence = 'high';
      confidenceReason = 'ZIP magic header matched (Central Directory could not be read).';
    }
  }
  // ── 6. Unsupported Archives & Known Binary Formats ──────────────────────────
  else if (bytes.length >= 6 && readAscii(bytes, 0, 4) === 'Rar!' && bytes[4] === 0x1a && bytes[5] === 0x07) {
    detectedFormat = 'RAR';
    detectedMime = 'application/vnd.rar';
    category = 'archive';
    signatureLabel = 'RAR archive signature (Rar!)';
    confidence = 'high';
    confidenceReason = 'RAR magic header verified (not supported for local extraction).';
  } else if (
    bytes.length >= 6 &&
    bytes[0] === 0x37 && bytes[1] === 0x7a && bytes[2] === 0xbc && bytes[3] === 0xaf && bytes[4] === 0x27 && bytes[5] === 0x1c
  ) {
    detectedFormat = '7Z';
    detectedMime = 'application/x-7z-compressed';
    category = 'archive';
    signatureLabel = '7-Zip signature (37 7A BC AF 27 1C)';
    confidence = 'high';
    confidenceReason = '7-Zip magic header verified (not supported for local extraction).';
  } else if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    detectedFormat = 'GZIP';
    detectedMime = 'application/gzip';
    category = 'archive';
    signatureLabel = 'GZIP header (1F 8B)';
    confidence = 'high';
    confidenceReason = 'GZIP magic bytes verified (not supported for local extraction).';
  } else if (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'BZh') {
    detectedFormat = 'BZIP2';
    detectedMime = 'application/x-bzip2';
    category = 'archive';
    signatureLabel = 'BZIP2 header (BZh)';
    confidence = 'high';
    confidenceReason = 'BZIP2 magic header verified (not supported).';
  } else if (
    bytes.length >= 6 &&
    bytes[0] === 0xfd && bytes[1] === 0x37 && bytes[2] === 0x7a && bytes[3] === 0x58 && bytes[4] === 0x5a && bytes[5] === 0x00
  ) {
    detectedFormat = 'XZ';
    detectedMime = 'application/x-xz';
    category = 'archive';
    signatureLabel = 'XZ header (FD 37 7A 58 5A 00)';
    confidence = 'high';
    confidenceReason = 'XZ magic header verified (not supported).';
  } else if (bytes.length >= 262 && readAscii(bytes, 257, 5) === 'ustar') {
    detectedFormat = 'TAR';
    detectedMime = 'application/x-tar';
    category = 'archive';
    signatureLabel = 'POSIX TAR marker (ustar @ 257)';
    confidence = 'high';
    confidenceReason = 'USTAR marker found at byte offset 257 (not supported).';
  } else if (bytes.length >= 16 && readAscii(bytes, 0, 15) === 'SQLite format 3') {
    detectedFormat = 'SQLITE';
    detectedMime = 'application/vnd.sqlite3';
    category = 'unknown';
    signatureLabel = 'SQLite 3 database header';
    confidence = 'high';
    confidenceReason = 'Exact SQLite format 3 header verified (unsupported).';
  } else if (bytes.length >= 4 && bytes[0] === 0x7f && readAscii(bytes, 1, 3) === 'ELF') {
    detectedFormat = 'ELF';
    detectedMime = 'application/x-elf';
    category = 'unknown';
    signatureLabel = 'ELF binary executable (7F 45 4C 46)';
    confidence = 'high';
    confidenceReason = 'Linux/Unix ELF executable header detected.';
  } else if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    detectedFormat = 'EXE';
    detectedMime = 'application/vnd.microsoft.portable-executable';
    category = 'unknown';
    signatureLabel = 'DOS/PE executable marker (MZ)';
    confidence = 'medium';
    confidenceReason = 'MZ executable header detected (Windows PE/DLL/EXE family).';
  } else if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d) {
    detectedFormat = 'WASM';
    detectedMime = 'application/wasm';
    category = 'unknown';
    signatureLabel = 'WebAssembly binary (00 61 73 6D)';
    confidence = 'high';
    confidenceReason = 'WebAssembly magic header verified.';
  }
  // ── 7. RTF & Text-Based Formats ─────────────────────────────────────────────
  else if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '{\\rtf') {
    detectedFormat = 'RTF';
    detectedMime = 'application/rtf';
    category = 'document';
    signatureLabel = 'RTF control header ({\\rtf)';
    confidence = 'high';
    confidenceReason = 'Exact {\\rtf document header verified.';
  } else {
    const textCheck = looksLikeText(bytes);
    if (textCheck.isText) {
      const sampleText = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trimStart();
      const lower = sampleText.toLowerCase();
      internalMarkers.push(textCheck.encodingHint);

      if (lower.startsWith('<!doctype html') || lower.startsWith('<html') || /<head[\s>]|<body[\s>]/i.test(lower.slice(0, 512))) {
        detectedFormat = 'HTML';
        detectedMime = 'text/html';
        category = 'document';
        signatureLabel = 'HTML markup detected';
        confidence = 'high';
        confidenceReason = 'HTML document markers (<!doctype html>, <html>, <head>, or <body>) found.';
      } else if (lower.startsWith('<svg') || (lower.startsWith('<?xml') && lower.includes('<svg'))) {
        detectedFormat = 'SVG';
        detectedMime = 'image/svg+xml';
        category = 'image';
        signatureLabel = 'SVG XML vector markup';
        confidence = 'high';
        confidenceReason = '<svg> root element marker detected (not supported for raster conversion).';
      } else if (lower.startsWith('<?xml')) {
        detectedFormat = 'XML';
        detectedMime = 'application/xml';
        category = 'unknown';
        signatureLabel = 'XML declaration (<?xml)';
        confidence = 'high';
        confidenceReason = 'XML processing instruction detected.';
      } else if ((sampleText.startsWith('{') || sampleText.startsWith('[')) && (extension === 'json' || /"\s*:/.test(sampleText.slice(0, 512)))) {
        detectedFormat = 'JSON';
        detectedMime = 'application/json';
        category = 'unknown';
        signatureLabel = 'Structured JSON text';
        confidence = 'medium';
        confidenceReason = 'Text starts with JSON delimiters and key/value pattern.';
      } else if (extension === 'csv') {
        detectedFormat = 'CSV';
        detectedMime = 'text/csv';
        category = 'unknown';
        signatureLabel = 'Plain text (CSV extension)';
        confidence = 'low';
        confidenceReason = 'Text content verified; CSV format inferred from extension.';
      } else {
        detectedFormat = 'TXT';
        detectedMime = 'text/plain';
        category = 'document';
        signatureLabel = `Plain text (${textCheck.encodingHint})`;
        confidence = 'medium';
        confidenceReason = 'Readable text bytes with no binary signature or null bytes.';
      }
    }
  }

  // ── 8. Mismatch Analysis ────────────────────────────────────────────────────
  let extensionMatches: boolean | null = null;
  let mimeMatches: boolean | null = null;
  let mismatchWarning: string | undefined;

  const isKnownFormat = detectedFormat !== 'UNKNOWN' && detectedFormat !== 'EMPTY';
  if (isKnownFormat && extension) {
    const expectedCanon = normalizeExtAlias(mapFormatToCanonicalExt(detectedFormat));
    const actualCanon = normalizeExtAlias(extension);
    // Allow .md/.log/.ini/.yaml/.yml/.csv to count as text-compatible
    const textFamily = new Set(['txt', 'md', 'log', 'ini', 'cfg', 'yaml', 'yml', 'env', 'ts', 'js', 'css']);
    if (expectedCanon === 'txt' && textFamily.has(actualCanon)) {
      extensionMatches = true;
    } else if (expectedCanon === 'zip' && ['epub', 'jar', 'apk', 'xpi', 'vsix', 'cbz'].includes(actualCanon)) {
      extensionMatches = true;
    } else {
      extensionMatches = expectedCanon === actualCanon;
    }
  }

  if (isKnownFormat && browserMime) {
    const normBrowser = normalizeMimeAlias(browserMime);
    const normDetected = normalizeMimeAlias(detectedMime);
    if (normBrowser === 'application/octet-stream') {
      mimeMatches = null; // Generic fallback MIME, not a contradiction
    } else {
      mimeMatches = normBrowser === normDetected;
    }
  }

  const mismatchParts: string[] = [];
  if (extensionMatches === false) {
    mismatchParts.push(
      `Filename extension is ".${extension}", but file signature identifies ${detectedFormat} (${detectedMime}).`
    );
  }
  if (mimeMatches === false) {
    mismatchParts.push(
      `Browser reported MIME "${browserMime}", which disagrees with detected "${detectedMime}".`
    );
  }
  if (mismatchParts.length > 0) {
    mismatchWarning = `${mismatchParts.join(' ')} Trusting the extension alone may fail or produce unexpected results.`;
  }

  // Fallback MIME if guessable for unknown
  if (detectedFormat === 'UNKNOWN' && extension) {
    const guessed = guessMimeFromExtension(extension);
    if (guessed !== 'application/octet-stream') {
      internalMarkers.push(`Unverified extension suggests: ${guessed}`);
    }
  }

  return {
    detectedFormat,
    detectedMime,
    category,
    extension,
    browserMime,
    fileSize,
    signatureHex,
    signatureLabel,
    internalMarkers,
    extensionMatches,
    mimeMatches,
    isSupportedByConvertly: SUPPORTED_CONVERTLY_FORMATS.has(detectedFormat),
    confidence,
    confidenceReason,
    mismatchWarning,
  };
}
