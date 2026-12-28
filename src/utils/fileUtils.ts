export const FILE_SIZE_LIMITS = {
  imageBytes: 100 * 1024 * 1024, // 100 MB
  pdfBytes: 150 * 1024 * 1024, // 150 MB
  archiveBytes: 250 * 1024 * 1024, // 250 MB
  generalBytes: 250 * 1024 * 1024,
} as const;

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value.toFixed(i === 0 ? 0 : dm)} ${sizes[i]}`;
}

export function formatPercentDelta(originalSize: number, resultSize: number): {
  label: string;
  direction: 'smaller' | 'larger' | 'same';
  percent: number;
} {
  if (originalSize <= 0 || resultSize <= 0) {
    return { label: '0%', direction: 'same', percent: 0 };
  }
  const diff = originalSize - resultSize;
  const pct = (Math.abs(diff) / originalSize) * 100;
  if (Math.abs(diff) < 16 || pct < 0.1) {
    return { label: '0%', direction: 'same', percent: 0 };
  }
  if (diff > 0) {
    return { label: `-${pct.toFixed(pct >= 10 ? 0 : 1)}%`, direction: 'smaller', percent: pct };
  }
  return { label: `+${pct.toFixed(pct >= 10 ? 0 : 1)}%`, direction: 'larger', percent: pct };
}

export function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;

  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function getBaseName(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return filename;
  return filename.slice(0, idx);
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim() || 'converted_file';
}

export function buildOutputFilename(
  originalName: string,
  targetExt: string,
  suffix = ''
): string {
  const cleanBase = sanitizeFilename(getBaseName(originalName));
  const cleanExt = targetExt.replace(/^\./, '').toLowerCase();
  return `${cleanBase}${suffix}.${cleanExt}`;
}

export function getFormatLabel(extOrMime: string): string {
  const value = extOrMime.toLowerCase();
  if (value === 'image/jpeg' || value === 'jpeg' || value === 'image/jpg' || value === 'jpg') return 'JPEG';
  if (value === 'image/png' || value === 'png') return 'PNG';
  if (value === 'image/webp' || value === 'webp') return 'WEBP';
  if (value === 'image/avif' || value === 'avif') return 'AVIF';
  if (value === 'image/bmp' || value === 'bmp') return 'BMP';
  if (value === 'image/gif' || value === 'gif') return 'GIF';
  if (value === 'image/x-icon' || value === 'image/vnd.microsoft.icon' || value === 'ico') return 'ICO';
  if (value === 'image/tiff' || value === 'tiff' || value === 'tif') return 'TIFF';
  if (
    value === 'image/heic' ||
    value === 'image/heic-sequence' ||
    value === 'heic'
  ) return 'HEIC';
  if (
    value === 'image/heif' ||
    value === 'image/heif-sequence' ||
    value === 'heif' ||
    value === 'hif'
  ) return 'HEIF';
  if (value === 'application/pdf' || value === 'pdf') return 'PDF';
  if (value === 'application/zip' || value === 'application/x-zip-compressed' || value === 'zip') return 'ZIP';
  return value ? value.toUpperCase() : 'FILE';
}

export type DetectedFileCategory =
  | 'image'
  | 'pdf'
  | 'archive'
  | 'document'
  | 'audio'
  | 'video'
  | 'unknown';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export async function sniffFileSignature(file: File): Promise<{
  detectedFormat: string | null;
  detectedMime: string | null;
  category: DetectedFileCategory;
}> {
  const ext = getExtension(file.name);
  const headerSlice = file.slice(0, 32);
  const buffer = await headerSlice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { detectedFormat: 'JPEG', detectedMime: 'image/jpeg', category: 'image' };
  }
  // PNG: 89 50 4E 47
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { detectedFormat: 'PNG', detectedMime: 'image/png', category: 'image' };
  }
  // GIF: GIF87a / GIF89a
  if (bytes.length >= 6) {
    const gifSig = readAscii(bytes, 0, 6);
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return { detectedFormat: 'GIF', detectedMime: 'image/gif', category: 'image' };
    }
  }
  // BMP: BM
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { detectedFormat: 'BMP', detectedMime: 'image/bmp', category: 'image' };
  }
  // ICO: 00 00 01 00
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x01 &&
    bytes[3] === 0x00
  ) {
    return { detectedFormat: 'ICO', detectedMime: 'image/x-icon', category: 'image' };
  }
  // WEBP: RIFF....WEBP
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') {
    return { detectedFormat: 'WEBP', detectedMime: 'image/webp', category: 'image' };
  }
  // WAV: RIFF....WAVE
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE') {
    return { detectedFormat: 'WAV', detectedMime: 'audio/wav', category: 'audio' };
  }
  // AVI: RIFF....AVI 
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'AVI ') {
    return { detectedFormat: 'AVI', detectedMime: 'video/x-msvideo', category: 'video' };
  }
  // OGG: OggS
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'OggS') {
    return { detectedFormat: 'OGG', detectedMime: 'audio/ogg', category: 'audio' };
  }
  // ISO BMFF (AVIF, HEIC/HEIF, MP4, MOV, M4A): ....ftyp<brand>[minor][compat...]
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const brand = readAscii(bytes, 8, 4).toLowerCase();
    const compat =
      bytes.length > 16 ? readAscii(bytes, 16, bytes.length - 16).toLowerCase() : '';
    if (brand === 'avif' || brand === 'avis') {
      return { detectedFormat: 'AVIF', detectedMime: 'image/avif', category: 'image' };
    }
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) {
      return { detectedFormat: 'HEIC', detectedMime: 'image/heic', category: 'image' };
    }
    if (['heif', 'heim', 'heis', 'hevm', 'hevs'].includes(brand)) {
      return { detectedFormat: 'HEIF', detectedMime: 'image/heif', category: 'image' };
    }
    if (brand === 'mif1' || brand === 'msf1') {
      if (compat.includes('avif') || compat.includes('avis') || ext === 'avif') {
        return { detectedFormat: 'AVIF', detectedMime: 'image/avif', category: 'image' };
      }
      if (
        compat.includes('heic') ||
        compat.includes('heix') ||
        compat.includes('hevc') ||
        compat.includes('hevx') ||
        ext === 'heic'
      ) {
        return { detectedFormat: 'HEIC', detectedMime: 'image/heic', category: 'image' };
      }
      return { detectedFormat: 'HEIF', detectedMime: 'image/heif', category: 'image' };
    }
    if (brand.startsWith('m4a')) {
      return { detectedFormat: 'M4A', detectedMime: 'audio/mp4', category: 'audio' };
    }
    if (brand === 'qt  ') {
      return { detectedFormat: 'MOV', detectedMime: 'video/quicktime', category: 'video' };
    }
    if (['isom', 'iso2', 'mp41', 'mp42', 'avc1'].includes(brand)) {
      return { detectedFormat: 'MP4', detectedMime: 'video/mp4', category: 'video' };
    }
  }
  // TIFF: II*\0 or MM\0*
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  ) {
    return { detectedFormat: 'TIFF', detectedMime: 'image/tiff', category: 'image' };
  }
  // PDF: %PDF-
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === '%PDF') {
    return { detectedFormat: 'PDF', detectedMime: 'application/pdf', category: 'pdf' };
  }
  // RTF: {\rtf
  if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '{\\rtf') {
    return { detectedFormat: 'RTF', detectedMime: 'application/rtf', category: 'document' };
  }
  // FLAC: fLaC
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'fLaC') {
    return { detectedFormat: 'FLAC', detectedMime: 'audio/flac', category: 'audio' };
  }
  // AAC ADTS: FF F1 / FF F9
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) {
    return { detectedFormat: 'AAC', detectedMime: 'audio/aac', category: 'audio' };
  }
  // MP3: ID3 or frame sync FF FB / FF F3 / FF F2
  if (
    (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'ID3') ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2))
  ) {
    return { detectedFormat: 'MP3', detectedMime: 'audio/mpeg', category: 'audio' };
  }
  // WEBM / MKV: 1A 45 DF A3
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return {
      detectedFormat: ext === 'mkv' ? 'MKV' : 'WEBM',
      detectedMime: ext === 'mkv' ? 'video/x-matroska' : 'video/webm',
      category: 'video',
    };
  }
  // ZIP / OOXML (DOCX, XLSX, PPTX)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  ) {
    if (['docx', 'xlsx', 'pptx', 'odt'].includes(ext)) {
      return {
        detectedFormat: ext.toUpperCase(),
        detectedMime: file.type || guessMimeFromExtension(ext),
        category: 'document',
      };
    }
    return { detectedFormat: 'ZIP', detectedMime: 'application/zip', category: 'archive' };
  }

  return fallbackDetectByExtension(file);
}

export function fallbackDetectByExtension(file: File): {
  detectedFormat: string | null;
  detectedMime: string | null;
  category: DetectedFileCategory;
} {
  const ext = getExtension(file.name);
  const mime = (file.type || '').toLowerCase();

  if (
    ['jpg', 'jpeg', 'png', 'webp', 'avif', 'heic', 'heif', 'hif', 'bmp', 'gif', 'ico', 'tif', 'tiff'].includes(ext) ||
    mime.startsWith('image/')
  ) {
    const label = ext ? getFormatLabel(ext) : getFormatLabel(mime);
    return {
      detectedFormat: label,
      detectedMime: mime || guessMimeFromExtension(ext || label.toLowerCase()),
      category: 'image',
    };
  }
  if (ext === 'pdf' || mime === 'application/pdf') {
    return { detectedFormat: 'PDF', detectedMime: 'application/pdf', category: 'pdf' };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext) || mime.includes('zip')) {
    return {
      detectedFormat: ext ? ext.toUpperCase() : 'ARCHIVE',
      detectedMime: mime || 'application/zip',
      category: 'archive',
    };
  }
  if (['doc', 'docx', 'rtf', 'txt', 'odt', 'html', 'htm'].includes(ext)) {
    return {
      detectedFormat: ext.toUpperCase(),
      detectedMime: mime || guessMimeFromExtension(ext),
      category: 'document',
    };
  }
  if (['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac'].includes(ext) || mime.startsWith('audio/')) {
    return {
      detectedFormat: ext ? ext.toUpperCase() : 'AUDIO',
      detectedMime: mime || guessMimeFromExtension(ext),
      category: 'audio',
    };
  }
  if (['mp4', 'mov', 'webm', 'avi', 'mkv'].includes(ext) || mime.startsWith('video/')) {
    return {
      detectedFormat: ext ? ext.toUpperCase() : 'VIDEO',
      detectedMime: mime || guessMimeFromExtension(ext),
      category: 'video',
    };
  }
  return { detectedFormat: ext ? ext.toUpperCase() : null, detectedMime: mime || null, category: 'unknown' };
}

export function isSupportedImageFile(file: File): boolean {
  const ext = getExtension(file.name);
  const mime = file.type.toLowerCase();
  return (
    ['jpg', 'jpeg', 'png', 'webp', 'avif', 'heic', 'heif', 'hif', 'bmp', 'gif', 'ico', 'tif', 'tiff'].includes(ext) ||
    [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/avif',
      'image/heic',
      'image/heif',
      'image/heic-sequence',
      'image/heif-sequence',
      'image/bmp',
      'image/gif',
      'image/x-icon',
      'image/vnd.microsoft.icon',
      'image/tiff',
    ].includes(mime)
  );
}

export function isPdfFile(file: File): boolean {
  const ext = getExtension(file.name);
  return ext === 'pdf' || file.type.toLowerCase() === 'application/pdf';
}

export function isZipFile(file: File): boolean {
  const ext = getExtension(file.name);
  return (
    ext === 'zip' ||
    file.type.toLowerCase() === 'application/zip' ||
    file.type.toLowerCase() === 'application/x-zip-compressed'
  );
}

export function isTiffFile(file: File): boolean {
  const ext = getExtension(file.name);
  return ext === 'tif' || ext === 'tiff' || file.type.toLowerCase() === 'image/tiff';
}

export function isHeicFile(file: File): boolean {
  const ext = getExtension(file.name);
  const mime = file.type.toLowerCase();
  return (
    ['heic', 'heif', 'hif'].includes(ext) ||
    ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'].includes(mime)
  );
}

export function parsePageRange(input: string, maxPages: number): {
  pages: number[];
  error?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { pages: [], error: 'Enter at least one page number or range (for example, 1-3, 5).' };
  }

  const parts = trimmed.split(',');
  const result = new Set<number>();

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;

    if (part.includes('-')) {
      const [startStr, endStr, ...rest] = part.split('-').map((s) => s.trim());
      if (rest.length > 0 || !startStr || !endStr) {
        return { pages: [], error: `Invalid range "${part}". Use format like 1-3.` };
      }
      const start = Number(startStr);
      const end = Number(endStr);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1) {
        return { pages: [], error: `Page numbers in "${part}" must be positive integers.` };
      }
      if (start > end) {
        return { pages: [], error: `Start page cannot exceed end page in "${part}".` };
      }
      if (end > maxPages) {
        return { pages: [], error: `Page ${end} exceeds this document's ${maxPages} pages.` };
      }
      for (let i = start; i <= end; i += 1) {
        result.add(i);
      }
    } else {
      const num = Number(part);
      if (!Number.isInteger(num) || num < 1) {
        return { pages: [], error: `"${part}" is not a valid page number.` };
      }
      if (num > maxPages) {
        return { pages: [], error: `Page ${num} exceeds this document's ${maxPages} pages.` };
      }
      result.add(num);
    }
  }

  const sorted = Array.from(result).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { pages: [], error: 'No valid pages selected.' };
  }
  return { pages: sorted };
}

export function parseSplitGroups(input: string, maxPages: number): {
  groups: number[][];
  error?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { groups: [], error: 'Enter page ranges separated by commas (e.g., 1-2, 3-5).' };
  }
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  const groups: number[][] = [];
  for (const part of parts) {
    const parsed = parsePageRange(part, maxPages);
    if (parsed.error) return { groups: [], error: parsed.error };
    groups.push(parsed.pages);
  }
  return { groups };
}

export function safeRevokeUrl(url?: string | null): void {
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore already-revoked object URLs
    }
  }
}

export function guessMimeFromExtension(ext: string): string {
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif',
    heic: 'image/heic',
    heif: 'image/heif',
    hif: 'image/heif',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    rtf: 'application/rtf',
    txt: 'text/plain',
    json: 'application/json',
    csv: 'text/csv',
    html: 'text/html',
    xml: 'application/xml',
    zip: 'application/zip',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    aac: 'audio/aac',
    m4a: 'audio/mp4',
    flac: 'audio/flac',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    mkv: 'video/x-matroska',
    avi: 'video/x-msvideo',
  };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}
