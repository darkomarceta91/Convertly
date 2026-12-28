/**
 * Dependency-free binary metadata inspector for JPEG (APP1 EXIF/GPS/SOF),
 * PNG (IHDR color mode, pHYs DPI, eXIf/tEXt/iTXt chunks), and TIFF headers.
 * Runs 100% locally in browser memory.
 */

export interface ImageMetadataReport {
  colorMode?: string;
  bitDepth?: number;
  hasExif: boolean;
  hasGps: boolean;
  gpsSummary?: string;
  gpsLatitude?: number;
  gpsLongitude?: number;
  cameraMake?: string;
  cameraModel?: string;
  software?: string;
  dateTaken?: string;
  orientation?: number;
  dpiX?: number;
  dpiY?: number;
  exposureTime?: string;
  fNumber?: string;
  iso?: number;
  focalLength?: string;
  hasTextChunks?: boolean;
  rawTagCount: number;
  notes: string[];
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i += 1) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number | null {
  if (offset + 8 > view.byteLength) return null;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  if (den === 0) return null;
  return num / den;
}

function formatGpsCoord(
  view: DataView,
  offset: number,
  littleEndian: boolean,
  ref: string
): number | null {
  const deg = readRational(view, offset, littleEndian);
  const min = readRational(view, offset + 8, littleEndian);
  const sec = readRational(view, offset + 16, littleEndian);
  if (deg === null || min === null || sec === null) return null;
  let value = deg + min / 60 + sec / 3600;
  if (ref === 'S' || ref === 'W') value = -value;
  return Number.isFinite(value) ? value : null;
}

function getValueOffset(
  view: DataView,
  tiffStart: number,
  entryOffset: number,
  type: number,
  count: number,
  littleEndian: boolean
): number | null {
  const typeSize: Record<number, number> = {
    1: 1, // BYTE
    2: 1, // ASCII
    3: 2, // SHORT
    4: 4, // LONG
    5: 8, // RATIONAL
    7: 1, // UNDEFINED
    9: 4, // SLONG
    10: 8, // SRATIONAL
  };
  const byteSize = (typeSize[type] || 1) * count;
  if (byteSize <= 4) return entryOffset + 8;
  const rel = view.getUint32(entryOffset + 8, littleEndian);
  const abs = tiffStart + rel;
  if (abs < tiffStart || abs + byteSize > view.byteLength) return null;
  return abs;
}

function parseTiffExif(
  view: DataView,
  tiffStart: number,
  report: ImageMetadataReport
): void {
  if (tiffStart + 8 > view.byteLength) return;
  const byteOrder = view.getUint16(tiffStart, false);
  const littleEndian = byteOrder === 0x4949;
  if (!littleEndian && byteOrder !== 0x4d4d) return;

  const magic = view.getUint16(tiffStart + 2, littleEndian);
  if (magic !== 42) return;

  const firstIfdRel = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Offset = tiffStart + firstIfdRel;
  if (ifd0Offset + 2 > view.byteLength) return;

  let resUnit = 2; // default inches
  let exifIfdOffset: number | null = null;
  let gpsIfdOffset: number | null = null;

  const entryCount = view.getUint16(ifd0Offset, littleEndian);
  const maxEntries = Math.min(entryCount, 128);
  report.hasExif = true;

  for (let i = 0; i < maxEntries; i += 1) {
    const entryOffset = ifd0Offset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const valOff = getValueOffset(view, tiffStart, entryOffset, type, count, littleEndian);
    if (valOff === null) continue;
    report.rawTagCount += 1;

    if (tag === 0x010f && type === 2) {
      report.cameraMake = readAscii(view, valOff, count) || undefined;
    } else if (tag === 0x0110 && type === 2) {
      report.cameraModel = readAscii(view, valOff, count) || undefined;
    } else if (tag === 0x0131 && type === 2) {
      report.software = readAscii(view, valOff, count) || undefined;
    } else if (tag === 0x0132 && type === 2 && !report.dateTaken) {
      report.dateTaken = readAscii(view, valOff, count) || undefined;
    } else if (tag === 0x0112 && type === 3) {
      report.orientation = view.getUint16(valOff, littleEndian);
    } else if (tag === 0x011a && type === 5) {
      const r = readRational(view, valOff, littleEndian);
      if (r && r > 0) report.dpiX = r;
    } else if (tag === 0x011b && type === 5) {
      const r = readRational(view, valOff, littleEndian);
      if (r && r > 0) report.dpiY = r;
    } else if (tag === 0x0128 && type === 3) {
      resUnit = view.getUint16(valOff, littleEndian);
    } else if (tag === 0x8769) {
      const rel = view.getUint32(entryOffset + 8, littleEndian);
      if (tiffStart + rel < view.byteLength) exifIfdOffset = tiffStart + rel;
    } else if (tag === 0x8825) {
      const rel = view.getUint32(entryOffset + 8, littleEndian);
      if (tiffStart + rel < view.byteLength) gpsIfdOffset = tiffStart + rel;
    }
  }

  // Convert pixels/cm to DPI if ResolutionUnit === 3
  if (resUnit === 3) {
    if (report.dpiX) report.dpiX = Math.round(report.dpiX * 2.54);
    if (report.dpiY) report.dpiY = Math.round(report.dpiY * 2.54);
  } else if (resUnit === 1) {
    // No absolute unit
    report.dpiX = undefined;
    report.dpiY = undefined;
  } else {
    if (report.dpiX) report.dpiX = Math.round(report.dpiX);
    if (report.dpiY) report.dpiY = Math.round(report.dpiY);
  }

  if (exifIfdOffset && exifIfdOffset + 2 <= view.byteLength) {
    const subCount = Math.min(view.getUint16(exifIfdOffset, littleEndian), 128);
    for (let i = 0; i < subCount; i += 1) {
      const entryOffset = exifIfdOffset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;
      const tag = view.getUint16(entryOffset, littleEndian);
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);
      const valOff = getValueOffset(view, tiffStart, entryOffset, type, count, littleEndian);
      if (valOff === null) continue;
      report.rawTagCount += 1;

      if (tag === 0x9003 && type === 2) {
        report.dateTaken = readAscii(view, valOff, count) || report.dateTaken;
      } else if (tag === 0x829a && type === 5) {
        const exp = readRational(view, valOff, littleEndian);
        if (exp && exp > 0) {
          report.exposureTime = exp < 1 ? `1/${Math.round(1 / exp)}s` : `${exp.toFixed(1)}s`;
        }
      } else if (tag === 0x829d && type === 5) {
        const fn = readRational(view, valOff, littleEndian);
        if (fn && fn > 0) report.fNumber = `f/${fn.toFixed(1).replace(/\.0$/, '')}`;
      } else if (tag === 0x8827 && type === 3) {
        report.iso = view.getUint16(valOff, littleEndian);
      } else if (tag === 0x920a && type === 5) {
        const fl = readRational(view, valOff, littleEndian);
        if (fl && fl > 0) report.focalLength = `${Math.round(fl)}mm`;
      }
    }
  }

  if (gpsIfdOffset && gpsIfdOffset + 2 <= view.byteLength) {
    const gpsCount = Math.min(view.getUint16(gpsIfdOffset, littleEndian), 64);
    let latRef = 'N';
    let lonRef = 'E';
    let latOff: number | null = null;
    let lonOff: number | null = null;
    let foundGpsTag = false;

    for (let i = 0; i < gpsCount; i += 1) {
      const entryOffset = gpsIfdOffset + 2 + i * 12;
      if (entryOffset + 12 > view.byteLength) break;
      const tag = view.getUint16(entryOffset, littleEndian);
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);
      const valOff = getValueOffset(view, tiffStart, entryOffset, type, count, littleEndian);
      if (valOff === null) continue;
      foundGpsTag = true;
      report.rawTagCount += 1;

      if (tag === 0x0001 && type === 2) latRef = readAscii(view, valOff, count) || 'N';
      else if (tag === 0x0002 && type === 5 && count >= 3) latOff = valOff;
      else if (tag === 0x0003 && type === 2) lonRef = readAscii(view, valOff, count) || 'E';
      else if (tag === 0x0004 && type === 5 && count >= 3) lonOff = valOff;
    }

    if (latOff !== null && lonOff !== null) {
      const lat = formatGpsCoord(view, latOff, littleEndian, latRef);
      const lon = formatGpsCoord(view, lonOff, littleEndian, lonRef);
      if (lat !== null && lon !== null) {
        report.hasGps = true;
        report.gpsLatitude = lat;
        report.gpsLongitude = lon;
        report.gpsSummary = `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
      }
    } else if (foundGpsTag) {
      report.hasGps = true;
      report.gpsSummary = 'GPS tags present';
    }
  }
}

function inspectJpeg(view: DataView, report: ImageMetadataReport): void {
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    if (marker >= 0xd0 && marker <= 0xd7) {
      offset += 2;
      continue;
    }
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > view.byteLength) break;

    // APP0 JFIF density
    if (marker === 0xe0 && segLen >= 16) {
      const sig = readAscii(view, offset + 4, 5);
      if (sig === 'JFIF') {
        const units = view.getUint8(offset + 11);
        const xDen = view.getUint16(offset + 12, false);
        const yDen = view.getUint16(offset + 14, false);
        if (!report.dpiX && xDen > 0 && yDen > 0) {
          if (units === 1) {
            report.dpiX = xDen;
            report.dpiY = yDen;
          } else if (units === 2) {
            report.dpiX = Math.round(xDen * 2.54);
            report.dpiY = Math.round(yDen * 2.54);
          }
        }
      }
    }

    // APP1 EXIF
    if (marker === 0xe1 && segLen > 8) {
      const sig = readAscii(view, offset + 4, 6);
      if (sig === 'Exif') {
        parseTiffExif(view, offset + 10, report);
      }
    }

    // SOF0 / SOF1 / SOF2 color mode & bit depth
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segLen >= 8) {
        const precision = view.getUint8(offset + 4);
        const components = view.getUint8(offset + 9);
        report.bitDepth = precision;
        if (components === 1) report.colorMode = 'Grayscale';
        else if (components === 3) report.colorMode = 'YCbCr / RGB';
        else if (components === 4) {
          report.colorMode = 'CMYK / YCCK';
          report.notes.push(
            'This JPEG uses a 4-channel (CMYK) color layout. Browser canvas conversion converts it to RGB, which may slightly shift print colors.'
          );
        }
      }
    }

    offset += 2 + segLen;
  }
}

function inspectPng(view: DataView, report: ImageMetadataReport): void {
  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset, false);
    const type = readAscii(view, offset + 4, 4);
    const dataStart = offset + 8;
    if (dataStart + length > view.byteLength) break;

    if (type === 'IHDR' && length >= 13) {
      const bitDepth = view.getUint8(dataStart + 8);
      const colorType = view.getUint8(dataStart + 9);
      report.bitDepth = bitDepth;
      const modeMap: Record<number, string> = {
        0: 'Grayscale',
        2: 'RGB',
        3: 'Indexed palette',
        4: 'Grayscale + Alpha',
        6: 'RGBA',
      };
      report.colorMode = modeMap[colorType] || 'Unknown';
    } else if (type === 'pHYs' && length >= 9) {
      const ppuX = view.getUint32(dataStart, false);
      const ppuY = view.getUint32(dataStart + 4, false);
      const unit = view.getUint8(dataStart + 8);
      if (unit === 1 && ppuX > 0 && ppuY > 0) {
        report.dpiX = Math.round(ppuX * 0.0254);
        report.dpiY = Math.round(ppuY * 0.0254);
      }
    } else if (type === 'eXIf' && length >= 8) {
      parseTiffExif(view, dataStart, report);
    } else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      report.hasTextChunks = true;
    } else if (type === 'IEND') {
      break;
    }

    offset = dataStart + length + 4;
  }
}

export async function inspectImageMetadata(file: File): Promise<ImageMetadataReport> {
  const report: ImageMetadataReport = {
    hasExif: false,
    hasGps: false,
    rawTagCount: 0,
    notes: [],
  };

  try {
    // Inspect first 512 KB — sufficient for JPEG APP1 EXIF/SOF, PNG headers, and TIFF IFDs
    const slice = file.slice(0, Math.min(file.size, 512 * 1024));
    const buffer = await slice.arrayBuffer();
    const view = new DataView(buffer);

    if (view.byteLength >= 3 && view.getUint8(0) === 0xff && view.getUint8(1) === 0xd8) {
      inspectJpeg(view, report);
    } else if (
      view.byteLength >= 8 &&
      view.getUint8(0) === 0x89 &&
      view.getUint8(1) === 0x50 &&
      view.getUint8(2) === 0x4e &&
      view.getUint8(3) === 0x47
    ) {
      inspectPng(view, report);
    } else if (
      view.byteLength >= 8 &&
      ((view.getUint8(0) === 0x49 && view.getUint8(1) === 0x49 && view.getUint8(2) === 0x2a && view.getUint8(3) === 0x00) ||
        (view.getUint8(0) === 0x4d && view.getUint8(1) === 0x4d && view.getUint8(2) === 0x00 && view.getUint8(3) === 0x2a))
    ) {
      parseTiffExif(view, 0, report);
    } else if (
      view.byteLength >= 12 &&
      readAscii(view, 0, 4) === 'RIFF' &&
      readAscii(view, 8, 4) === 'WEBP'
    ) {
      report.colorMode = 'RGB / RGBA (WEBP)';
    } else if (
      view.byteLength >= 12 &&
      readAscii(view, 4, 4) === 'ftyp'
    ) {
      const brand = readAscii(view, 8, 4).toLowerCase();
      if (['heic', 'heix', 'hevc', 'hevx', 'heif', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) {
        report.notes.push(
          'HEIC/HEIF container metadata (such as embedded camera/GPS tags) is not fully parsed in the browser, but canvas re-encoding strips all container metadata from the exported file.'
        );
      }
    }
  } catch {
    report.notes.push('Metadata header could not be inspected for this file.');
  }

  return report;
}

export function formatCameraLabel(meta?: ImageMetadataReport | null): string | null {
  if (!meta) return null;
  const parts = [meta.cameraMake, meta.cameraModel].filter(Boolean) as string[];
  if (parts.length === 0) return null;
  // Avoid duplicating brand name (e.g. "Apple Apple iPhone 15")
  if (parts.length === 2 && parts[1].toLowerCase().startsWith(parts[0].toLowerCase())) {
    return parts[1];
  }
  return parts.join(' ');
}
