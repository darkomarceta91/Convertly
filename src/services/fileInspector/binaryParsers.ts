import { ExifMetadata } from './types';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  const end = Math.min(bytes.length, start + len);
  let out = '';
  for (let i = start; i < end; i += 1) {
    const c = bytes[i];
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

export function formatAspectRatio(width?: number, height?: number): string | undefined {
  if (!width || !height || width <= 0 || height <= 0) return undefined;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(Math.round(width), Math.round(height));
  const rw = Math.round(width) / d;
  const rh = Math.round(height) / d;
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `${(width / height).toFixed(2)}:1`;
}

export function getResolutionLabel(width?: number, height?: number): string | undefined {
  if (!width || !height) return undefined;
  const longSide = Math.max(width, height);
  const shortSide = Math.min(width, height);
  if (longSide >= 7680 || shortSide >= 4320) return '8K UHD';
  if (longSide >= 3840 || shortSide >= 2160) return '4K UHD';
  if (longSide >= 2560 || shortSide >= 1440) return '1440p QHD';
  if (longSide >= 1920 || shortSide >= 1080) return '1080p Full HD';
  if (longSide >= 1280 || shortSide >= 720) return '720p HD';
  if (longSide >= 854 || shortSide >= 480) return '480p SD';
  if (longSide >= 640 || shortSide >= 360) return '360p';
  return `${width}×${height}`;
}

export function getChannelLayoutLabel(channels?: number): string | undefined {
  if (!channels) return undefined;
  if (channels === 1) return 'Mono (1.0)';
  if (channels === 2) return 'Stereo (2.0)';
  if (channels === 3) return '2.1';
  if (channels === 4) return 'Quad (4.0)';
  if (channels === 6) return '5.1 Surround';
  if (channels === 8) return '7.1 Surround';
  return `${channels} channels`;
}

// ── PNG Binary Metadata ──────────────────────────────────────────────────────

export interface PngHeaderInfo {
  width?: number;
  height?: number;
  bitDepth?: number;
  colorType?: number;
  colorSpace?: string;
  hasTransparency?: boolean;
  isAnimated?: boolean;
  frameCount?: number;
  iccProfileName?: string;
  dpi?: string;
}

export async function parsePngMetadata(file: File): Promise<PngHeaderInfo> {
  const info: PngHeaderInfo = {};
  // Read first 512 KB for chunks (IHDR, acTL, iCCP, pHYs, tRNS)
  const sliceLen = Math.min(file.size, 512 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (bytes.length < 33) return info;

  let pos = 8; // skip 8-byte PNG signature
  while (pos + 8 <= bytes.length) {
    const length = view.getUint32(pos, false);
    const type = readAscii(bytes, pos + 4, 4);
    const dataStart = pos + 8;

    if (type === 'IHDR' && dataStart + 13 <= bytes.length) {
      info.width = view.getUint32(dataStart, false);
      info.height = view.getUint32(dataStart + 4, false);
      info.bitDepth = bytes[dataStart + 8];
      info.colorType = bytes[dataStart + 9];
      const map: Record<number, string> = {
        0: 'Grayscale',
        2: 'RGB',
        3: 'Indexed Palette',
        4: 'Grayscale + Alpha',
        6: 'RGBA',
      };
      info.colorSpace = map[info.colorType] || `Color type ${info.colorType}`;
      if (info.colorType === 4 || info.colorType === 6) {
        info.hasTransparency = true; // has alpha channel (may still be fully opaque)
      }
    } else if (type === 'tRNS') {
      info.hasTransparency = true;
    } else if (type === 'acTL' && dataStart + 4 <= bytes.length) {
      const frames = view.getUint32(dataStart, false);
      info.isAnimated = frames > 1;
      info.frameCount = frames;
    } else if (type === 'iCCP' && dataStart < bytes.length) {
      const name = readAscii(bytes, dataStart, Math.min(80, length));
      if (name) info.iccProfileName = name;
    } else if (type === 'pHYs' && dataStart + 9 <= bytes.length) {
      const ppuX = view.getUint32(dataStart, false);
      const ppuY = view.getUint32(dataStart + 4, false);
      const unit = bytes[dataStart + 8];
      if (unit === 1 && ppuX > 0 && ppuY > 0) {
        const dpiX = Math.round(ppuX * 0.0254);
        const dpiY = Math.round(ppuY * 0.0254);
        info.dpi = dpiX === dpiY ? `${dpiX} DPI` : `${dpiX}×${dpiY} DPI`;
      }
    } else if (type === 'IDAT' || type === 'IEND') {
      break;
    }

    const next = dataStart + length + 4;
    if (next <= pos || next > bytes.length) break;
    pos = next;
  }
  return info;
}

// ── JPEG SOF + EXIF APP1 Parser ──────────────────────────────────────────────

const ORIENTATION_LABELS: Record<number, string> = {
  1: 'Normal (0°)',
  2: 'Mirrored horizontal',
  3: 'Rotated 180°',
  4: 'Mirrored vertical',
  5: 'Mirrored & rotated 270°',
  6: 'Rotated 90° CW',
  7: 'Mirrored & rotated 90°',
  8: 'Rotated 270° CW',
};

function readTiffValue(
  view: DataView,
  bytes: Uint8Array,
  tiffStart: number,
  entryOffset: number,
  littleEndian: boolean
): { type: number; count: number; valueOffset: number; rawStr?: string; num?: number; rationals?: number[] } | null {
  if (entryOffset + 12 > bytes.length) return null;
  const type = view.getUint16(entryOffset + 2, littleEndian);
  const count = view.getUint32(entryOffset + 4, littleEndian);

  const typeSize: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const sz = (typeSize[type] || 1) * count;
  const valueOffset = sz <= 4 ? entryOffset + 8 : tiffStart + view.getUint32(entryOffset + 8, littleEndian);
  if (valueOffset < 0 || valueOffset >= bytes.length) return null;

  if (type === 2 && valueOffset + Math.min(count, 256) <= bytes.length) {
    return {
      type, count, valueOffset,
      rawStr: readAscii(bytes, valueOffset, Math.min(count, 256)).trim(),
    };
  }
  if (type === 3 && valueOffset + 2 <= bytes.length) {
    return { type, count, valueOffset, num: view.getUint16(valueOffset, littleEndian) };
  }
  if (type === 4 && valueOffset + 4 <= bytes.length) {
    return { type, count, valueOffset, num: view.getUint32(valueOffset, littleEndian) };
  }
  if (type === 5 && count > 0 && count <= 4 && valueOffset + count * 8 <= bytes.length) {
    const rationals: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const n = view.getUint32(valueOffset + i * 8, littleEndian);
      const d = view.getUint32(valueOffset + i * 8 + 4, littleEndian);
      rationals.push(d !== 0 ? n / d : 0);
    }
    return { type, count, valueOffset, rationals };
  }
  return { type, count, valueOffset };
}

function parseExifBlock(bytes: Uint8Array, view: DataView, tiffStart: number): ExifMetadata | undefined {
  if (tiffStart + 8 > bytes.length) return undefined;
  const endianByte0 = bytes[tiffStart];
  const endianByte1 = bytes[tiffStart + 1];
  const littleEndian = endianByte0 === 0x49 && endianByte1 === 0x49;
  const bigEndian = endianByte0 === 0x4d && endianByte1 === 0x4d;
  if (!littleEndian && !bigEndian) return undefined;

  if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return undefined;
  const ifd0Offset = tiffStart + view.getUint32(tiffStart + 4, littleEndian);
  if (ifd0Offset + 2 > bytes.length) return undefined;

  const exif: ExifMetadata = {};
  let exifIfdOffset = 0;
  let gpsIfdOffset = 0;

  const count0 = view.getUint16(ifd0Offset, littleEndian);
  for (let i = 0; i < Math.min(count0, 128); i += 1) {
    const entry = ifd0Offset + 2 + i * 12;
    if (entry + 12 > bytes.length) break;
    const tag = view.getUint16(entry, littleEndian);
    const val = readTiffValue(view, bytes, tiffStart, entry, littleEndian);
    if (!val) continue;

    if (tag === 0x010f && val.rawStr) exif.make = val.rawStr;
    else if (tag === 0x0110 && val.rawStr) exif.model = val.rawStr;
    else if (tag === 0x0112 && val.num !== undefined) {
      exif.orientationCode = val.num;
      exif.orientation = ORIENTATION_LABELS[val.num] || `Code ${val.num}`;
    } else if (tag === 0x0131 && val.rawStr) exif.software = val.rawStr;
    else if (tag === 0x0132 && val.rawStr) exif.dateTime = val.rawStr;
    else if (tag === 0x8769 && val.num) exifIfdOffset = tiffStart + val.num;
    else if (tag === 0x8825 && val.num) gpsIfdOffset = tiffStart + val.num;
  }

  if (exifIfdOffset > 0 && exifIfdOffset + 2 <= bytes.length) {
    const countEx = view.getUint16(exifIfdOffset, littleEndian);
    for (let i = 0; i < Math.min(countEx, 128); i += 1) {
      const entry = exifIfdOffset + 2 + i * 12;
      if (entry + 12 > bytes.length) break;
      const tag = view.getUint16(entry, littleEndian);
      const val = readTiffValue(view, bytes, tiffStart, entry, littleEndian);
      if (!val) continue;

      if (tag === 0x9003 && val.rawStr) exif.dateTimeOriginal = val.rawStr;
      else if (tag === 0xa001 && val.num !== undefined) {
        exif.colorSpace = val.num === 1 ? 'sRGB' : val.num === 65535 ? 'Uncalibrated' : `Code ${val.num}`;
      } else if (tag === 0x829a && val.rationals?.[0]) {
        const exp = val.rationals[0];
        exif.exposureTime = exp < 1 && exp > 0 ? `1/${Math.round(1 / exp)}s` : `${exp.toFixed(2)}s`;
      } else if (tag === 0x829d && val.rationals?.[0]) {
        exif.fNumber = `f/${val.rationals[0].toFixed(1)}`;
      } else if (tag === 0x8827 && val.num !== undefined) {
        exif.iso = val.num;
      } else if (tag === 0x920a && val.rationals?.[0]) {
        exif.focalLength = `${Math.round(val.rationals[0] * 10) / 10} mm`;
      }
    }
  }

  if (gpsIfdOffset > 0 && gpsIfdOffset + 2 <= bytes.length) {
    let latRef = 'N';
    let lonRef = 'E';
    let latDms: number[] | undefined;
    let lonDms: number[] | undefined;
    let altRef = 0;
    let altVal: number | undefined;

    const countGps = view.getUint16(gpsIfdOffset, littleEndian);
    for (let i = 0; i < Math.min(countGps, 64); i += 1) {
      const entry = gpsIfdOffset + 2 + i * 12;
      if (entry + 12 > bytes.length) break;
      const tag = view.getUint16(entry, littleEndian);
      const val = readTiffValue(view, bytes, tiffStart, entry, littleEndian);
      if (!val) continue;
      if (tag === 0x0001 && val.rawStr) latRef = val.rawStr;
      else if (tag === 0x0002 && val.rationals?.length === 3) latDms = val.rationals;
      else if (tag === 0x0003 && val.rawStr) lonRef = val.rawStr;
      else if (tag === 0x0004 && val.rationals?.length === 3) lonDms = val.rationals;
      else if (tag === 0x0005 && val.num !== undefined) altRef = val.num;
      else if (tag === 0x0006 && val.rationals?.[0] !== undefined) altVal = val.rationals[0];
    }

    if (latDms) {
      let dec = latDms[0] + latDms[1] / 60 + latDms[2] / 3600;
      if (latRef.toUpperCase().startsWith('S')) dec = -dec;
      if (Number.isFinite(dec)) exif.gpsLatitude = Math.round(dec * 1e6) / 1e6;
    }
    if (lonDms) {
      let dec = lonDms[0] + lonDms[1] / 60 + lonDms[2] / 3600;
      if (lonRef.toUpperCase().startsWith('W')) dec = -dec;
      if (Number.isFinite(dec)) exif.gpsLongitude = Math.round(dec * 1e6) / 1e6;
    }
    if (altVal !== undefined && Number.isFinite(altVal)) {
      exif.gpsAltitude = Math.round((altRef === 1 ? -altVal : altVal) * 10) / 10;
    }
  }

  return Object.keys(exif).length > 0 ? exif : undefined;
}

export interface JpegHeaderInfo {
  width?: number;
  height?: number;
  colorSpace?: string;
  exif?: ExifMetadata;
}

export async function parseJpegMetadata(file: File): Promise<JpegHeaderInfo> {
  const info: JpegHeaderInfo = {};
  const sliceLen = Math.min(file.size, 512 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return info;

  let pos = 2;
  while (pos + 4 < bytes.length) {
    if (bytes[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    const marker = bytes[pos + 1];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    if (marker === 0xda) break; // Start of Scan
    const segLen = view.getUint16(pos + 2, false);
    if (segLen < 2 || pos + 2 + segLen > bytes.length) break;

    if (marker === 0xe1 && segLen > 10 && readAscii(bytes, pos + 4, 6) === 'Exif') {
      info.exif = parseExifBlock(bytes, view, pos + 10);
    } else if (
      (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
      segLen >= 8
    ) {
      info.height = view.getUint16(pos + 5, false);
      info.width = view.getUint16(pos + 7, false);
      const components = bytes[pos + 9];
      info.colorSpace =
        components === 1
          ? 'Grayscale'
          : components === 3
          ? 'YCbCr (RGB)'
          : components === 4
          ? 'CMYK'
          : `${components} components`;
    }

    pos += 2 + segLen;
  }

  return info;
}

// ── GIF Metadata ─────────────────────────────────────────────────────────────

export interface GifHeaderInfo {
  width?: number;
  height?: number;
  frameCount: number;
  isAnimated: boolean;
  hasTransparency: boolean;
}

export async function parseGifMetadata(file: File): Promise<GifHeaderInfo> {
  const result: GifHeaderInfo = { frameCount: 0, isAnimated: false, hasTransparency: false };
  // Scan up to 8 MB for frame counting
  const sliceLen = Math.min(file.size, 8 * 1024 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (bytes.length < 13) return result;

  result.width = view.getUint16(6, true);
  result.height = view.getUint16(8, true);
  const packed = bytes[10];
  let pos = 13;
  if (packed & 0x80) {
    const gctSize = 3 * (1 << ((packed & 0x07) + 1));
    pos += gctSize;
  }

  const skipSubBlocks = () => {
    while (pos < bytes.length) {
      const sz = bytes[pos];
      pos += 1;
      if (sz === 0) break;
      pos += sz;
    }
  };

  while (pos < bytes.length) {
    const intro = bytes[pos];
    pos += 1;
    if (intro === 0x3b) break; // Trailer
    if (intro === 0x21) {
      if (pos >= bytes.length) break;
      const label = bytes[pos];
      pos += 1;
      if (label === 0xf9 && pos + 5 <= bytes.length) {
        // Graphic Control Extension
        const gcePacked = bytes[pos + 1];
        if (gcePacked & 0x01) result.hasTransparency = true;
      }
      skipSubBlocks();
    } else if (intro === 0x2c) {
      // Image Descriptor
      result.frameCount += 1;
      if (pos + 9 > bytes.length) break;
      const imgPacked = bytes[pos + 8];
      pos += 9;
      if (imgPacked & 0x80) {
        pos += 3 * (1 << ((imgPacked & 0x07) + 1));
      }
      if (pos >= bytes.length) break;
      pos += 1; // LZW min code size
      skipSubBlocks();
      if (result.frameCount >= 500) break;
    } else {
      break;
    }
  }
  result.isAnimated = result.frameCount > 1;
  return result;
}

// ── WEBP Metadata ────────────────────────────────────────────────────────────

export interface WebpHeaderInfo {
  width?: number;
  height?: number;
  hasTransparency?: boolean;
  isAnimated?: boolean;
  frameCount?: number;
}

export async function parseWebpMetadata(file: File): Promise<WebpHeaderInfo> {
  const info: WebpHeaderInfo = {};
  const sliceLen = Math.min(file.size, 2 * 1024 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (bytes.length < 30 || readAscii(bytes, 8, 4) !== 'WEBP') return info;

  let pos = 12;
  let anmfCount = 0;
  while (pos + 8 <= bytes.length) {
    const fourcc = readAscii(bytes, pos, 4);
    const size = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;

    if (fourcc === 'VP8X' && dataStart + 10 <= bytes.length) {
      const flags = bytes[dataStart];
      info.hasTransparency = Boolean(flags & 0x10);
      info.isAnimated = Boolean(flags & 0x02);
      info.width = 1 + (bytes[dataStart + 4] | (bytes[dataStart + 5] << 8) | (bytes[dataStart + 6] << 16));
      info.height = 1 + (bytes[dataStart + 7] | (bytes[dataStart + 8] << 8) | (bytes[dataStart + 9] << 16));
    } else if (fourcc === 'VP8 ' && !info.width && dataStart + 10 <= bytes.length) {
      if (bytes[dataStart + 3] === 0x9d && bytes[dataStart + 4] === 0x01 && bytes[dataStart + 5] === 0x2a) {
        info.width = view.getUint16(dataStart + 6, true) & 0x3fff;
        info.height = view.getUint16(dataStart + 8, true) & 0x3fff;
      }
    } else if (fourcc === 'VP8L' && !info.width && dataStart + 5 <= bytes.length && bytes[dataStart] === 0x2f) {
      const bits = view.getUint32(dataStart + 1, true);
      info.width = (bits & 0x3fff) + 1;
      info.height = ((bits >> 14) & 0x3fff) + 1;
      info.hasTransparency = Boolean((bits >> 28) & 1);
    } else if (fourcc === 'ANMF') {
      anmfCount += 1;
    }

    pos = dataStart + size + (size & 1);
  }
  if (anmfCount > 0) {
    info.frameCount = anmfCount;
    info.isAnimated = anmfCount > 1;
  }
  return info;
}

// ── BMP Metadata ─────────────────────────────────────────────────────────────

export async function parseBmpMetadata(file: File): Promise<{ width?: number; height?: number; bitDepth?: number }> {
  if (file.size < 30) return {};
  const buf = await file.slice(0, 54).arrayBuffer();
  const view = new DataView(buf);
  const width = Math.abs(view.getInt32(18, true));
  const height = Math.abs(view.getInt32(22, true));
  const bitDepth = view.getUint16(28, true);
  return {
    width: width > 0 ? width : undefined,
    height: height > 0 ? height : undefined,
    bitDepth: bitDepth > 0 ? bitDepth : undefined,
  };
}

// ── Audio Binary Header Parsers (WAV, FLAC, MP3, OGG) ────────────────────────

export interface AudioHeaderInfo {
  codec?: string;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  bitrateKbps?: number;
  durationSec?: number;
}

export async function parseWavMetadata(file: File): Promise<AudioHeaderInfo> {
  const sliceLen = Math.min(file.size, 64 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const info: AudioHeaderInfo = {};
  if (bytes.length < 44) return info;

  let pos = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (pos + 8 <= bytes.length) {
    const id = readAscii(bytes, pos, 4);
    const sz = view.getUint32(pos + 4, true);
    const ds = pos + 8;
    if (id === 'fmt ' && ds + 16 <= bytes.length) {
      const audioFmt = view.getUint16(ds, true);
      const codecMap: Record<number, string> = {
        1: 'PCM',
        3: 'IEEE Float PCM',
        6: 'A-Law',
        7: 'µ-Law',
        17: 'IMA ADPCM',
        85: 'MP3 in WAV',
      };
      info.codec = codecMap[audioFmt] || `WAV Format 0x${audioFmt.toString(16)}`;
      info.channels = view.getUint16(ds + 2, true);
      info.sampleRate = view.getUint32(ds + 4, true);
      byteRate = view.getUint32(ds + 8, true);
      info.bitDepth = view.getUint16(ds + 14, true);
    } else if (id === 'data') {
      dataSize = sz;
      break;
    }
    pos = ds + sz + (sz & 1);
  }
  if (byteRate > 0) {
    info.bitrateKbps = Math.round((byteRate * 8) / 1000);
    if (dataSize > 0) {
      info.durationSec = Math.round((dataSize / byteRate) * 100) / 100;
    }
  }
  return info;
}

export async function parseFlacMetadata(file: File): Promise<AudioHeaderInfo> {
  if (file.size < 42) return { codec: 'FLAC' };
  const buf = await file.slice(0, 64).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const blockType = bytes[4] & 0x7f;
  if (blockType !== 0) return { codec: 'FLAC' };
  // STREAMINFO starts at byte 8 (34 bytes)
  const sampleRate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
  const channels = ((bytes[20] >> 1) & 0x07) + 1;
  const bitDepth = (((bytes[20] & 0x01) << 4) | (bytes[21] >> 4)) + 1;
  const totalSamples =
    (bytes[21] & 0x0f) * 2 ** 32 +
    bytes[22] * 2 ** 24 +
    bytes[23] * 2 ** 16 +
    bytes[24] * 2 ** 8 +
    bytes[25];
  const durationSec = sampleRate > 0 && totalSamples > 0 ? totalSamples / sampleRate : undefined;
  const bitrateKbps =
    durationSec && durationSec > 0 ? Math.round((file.size * 8) / durationSec / 1000) : undefined;
  return {
    codec: 'FLAC',
    sampleRate: sampleRate || undefined,
    channels: channels || undefined,
    bitDepth: bitDepth || undefined,
    durationSec,
    bitrateKbps,
  };
}

const MP3_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MP3_BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MP3_SAMPLE_RATES_V1 = [44100, 48000, 32000, 0];
const MP3_SAMPLE_RATES_V2 = [22050, 24000, 16000, 0];

export async function parseMp3Metadata(file: File): Promise<AudioHeaderInfo> {
  const sliceLen = Math.min(file.size, 256 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  let pos = 0;

  // Skip ID3v2 header if present
  if (bytes.length >= 10 && readAscii(bytes, 0, 3) === 'ID3') {
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    pos = 10 + tagSize;
  }

  // Scan for first MPEG audio frame header
  for (let i = pos; i + 4 < bytes.length; i += 1) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const versionBits = (bytes[i + 1] >> 3) & 0x03;
      const layerBits = (bytes[i + 1] >> 1) & 0x03;
      const brIdx = (bytes[i + 2] >> 4) & 0x0f;
      const srIdx = (bytes[i + 2] >> 2) & 0x03;
      const chMode = (bytes[i + 3] >> 6) & 0x03;

      if (versionBits === 1 || layerBits !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) {
        continue;
      }
      const isV1 = versionBits === 3;
      const bitrateKbps = isV1 ? MP3_BITRATES_V1_L3[brIdx] : MP3_BITRATES_V2_L3[brIdx];
      const sampleRate = isV1 ? MP3_SAMPLE_RATES_V1[srIdx] : MP3_SAMPLE_RATES_V2[srIdx];
      const channels = chMode === 3 ? 1 : 2;
      return {
        codec: isV1 ? 'MPEG-1 Layer III (MP3)' : 'MPEG-2 Layer III (MP3)',
        bitrateKbps: bitrateKbps || undefined,
        sampleRate: sampleRate || undefined,
        channels,
      };
    }
  }
  return { codec: 'MP3' };
}

export async function parseOggMetadata(file: File): Promise<AudioHeaderInfo> {
  const sliceLen = Math.min(file.size, 64 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (bytes.length < 36 || readAscii(bytes, 0, 4) !== 'OggS') return {};

  const segCount = bytes[26];
  const packetStart = 27 + segCount;
  if (packetStart + 16 > bytes.length) return {};

  const marker = readAscii(bytes, packetStart, 8);
  if (marker.startsWith('\x01vorbis')) {
    const channels = bytes[packetStart + 11];
    const sampleRate = view.getUint32(packetStart + 12, true);
    return {
      codec: 'Vorbis',
      channels: channels || undefined,
      sampleRate: sampleRate || undefined,
    };
  }
  if (marker === 'OpusHead') {
    const channels = bytes[packetStart + 9];
    const sampleRate = view.getUint32(packetStart + 12, true);
    return {
      codec: 'Opus',
      channels: channels || undefined,
      sampleRate: sampleRate || 48000,
    };
  }
  if (readAscii(bytes, packetStart + 1, 4) === 'FLAC') {
    return { codec: 'FLAC (in Ogg)' };
  }
  return {};
}

// ── MP4/MOV Container Structural Quick-Check ─────────────────────────────────

export async function checkIsoBmffMoovAtom(file: File): Promise<boolean> {
  // Scan top-level atom headers from start of file (fast — skips mdat payload via seek)
  let pos = 0;
  let hops = 0;
  while (pos + 8 <= file.size && hops < 64) {
    const hdr = await file.slice(pos, pos + 16).arrayBuffer();
    if (hdr.byteLength < 8) return false;
    const view = new DataView(hdr);
    let size = view.getUint32(0, false);
    const type = readAscii(new Uint8Array(hdr), 4, 4);
    if (type === 'moov') return true;
    if (size === 1 && hdr.byteLength >= 16) {
      const high = view.getUint32(8, false);
      const low = view.getUint32(12, false);
      size = high * 2 ** 32 + low;
    } else if (size === 0) {
      // Box extends to EOF
      break;
    }
    if (size < 8) return false;
    pos += size;
    hops += 1;
  }
  return false;
}

// ── PDF Fast Header / Trailer Quick-Scan ─────────────────────────────────────

export async function quickScanPdfStructure(file: File): Promise<{
  pdfVersion?: string;
  hasEofMarker: boolean;
  hasEncryptMarker: boolean;
}> {
  const head = readAscii(
    new Uint8Array(await file.slice(0, Math.min(file.size, 1024)).arrayBuffer()),
    0,
    1024
  );
  const verMatch = /%PDF-(\d\.\d)/.exec(head);

  const tailLen = Math.min(file.size, 4096);
  const tail = readAscii(
    new Uint8Array(await file.slice(file.size - tailLen, file.size).arrayBuffer()),
    0,
    tailLen
  );
  const hasEofMarker = tail.includes('%%EOF');
  const hasEncryptMarker = tail.includes('/Encrypt') || head.includes('/Encrypt');

  return {
    pdfVersion: verMatch ? verMatch[1] : undefined,
    hasEofMarker,
    hasEncryptMarker,
  };
}
