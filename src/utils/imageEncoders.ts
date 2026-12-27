import UTIF from 'utif';
import * as gifencNs from 'gifenc';
import { PDFDocument } from 'pdf-lib';

const gifenc = (
  typeof gifencNs.GIFEncoder === 'function'
    ? gifencNs
    : (gifencNs as unknown as { default: typeof gifencNs }).default
) as typeof gifencNs;

/**
 * Encodes RGBA pixel data into a spec-compliant 24-bit uncompressed Windows BMP (BI_RGB).
 * Bottom-up row order with 4-byte row padding ensures universal compatibility across
 * Windows, macOS Preview, Android Gallery, Linux, and browsers.
 */
export function encodeBmpFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Uint8Array {
  const rowSizeUnpadded = width * 3;
  const rowStride = (rowSizeUnpadded + 3) & ~3; // pad each row to multiple of 4 bytes
  const pixelArraySize = rowStride * height;
  const fileHeaderSize = 14;
  const infoHeaderSize = 40;
  const fileSize = fileHeaderSize + infoHeaderSize + pixelArraySize;

  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // BITMAPFILEHEADER (14 bytes)
  bytes[0] = 0x42; // 'B'
  bytes[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint32(10, fileHeaderSize + infoHeaderSize, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, infoHeaderSize, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up DIB
  view.setUint16(26, 1, true); // color planes
  view.setUint16(28, 24, true); // bits per pixel (24-bit BGR)
  view.setUint32(30, 0, true); // BI_RGB uncompressed
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // ~72 DPI X
  view.setInt32(42, 2835, true); // ~72 DPI Y
  view.setUint32(46, 0, true); // colors in palette
  view.setUint32(50, 0, true); // important colors

  let dstOffset = fileHeaderSize + infoHeaderSize;
  for (let y = height - 1; y >= 0; y -= 1) {
    const srcRowStart = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const s = srcRowStart + x * 4;
      const a = rgba[s + 3] / 255;
      // Alpha-composite onto white because 24-bit BMP does not support alpha
      const r = Math.round(rgba[s] * a + 255 * (1 - a));
      const g = Math.round(rgba[s + 1] * a + 255 * (1 - a));
      const b = Math.round(rgba[s + 2] * a + 255 * (1 - a));
      bytes[dstOffset] = b;
      bytes[dstOffset + 1] = g;
      bytes[dstOffset + 2] = r;
      dstOffset += 3;
    }
    const pad = rowStride - rowSizeUnpadded;
    for (let p = 0; p < pad; p += 1) {
      bytes[dstOffset] = 0;
      dstOffset += 1;
    }
  }

  return bytes;
}

/**
 * Encodes RGBA pixel data into a spec-compliant TIFF image using UTIF.
 */
export function encodeTiffFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Uint8Array {
  const copy = new Uint8Array(rgba.byteLength);
  copy.set(rgba);
  const tiffBuffer = UTIF.encodeImage(copy, width, height);
  return new Uint8Array(tiffBuffer);
}

/**
 * Wraps a valid PNG payload inside a standard Windows ICO container (ICONDIR + ICONDIRENTRY + PNG).
 * Dimensions must be between 1 and 256 pixels per side (256 is encoded as 0 per ICO specification).
 */
export function encodeIcoFromPngBytes(
  pngBytes: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const safeW = Math.max(1, Math.min(256, Math.round(width)));
  const safeH = Math.max(1, Math.min(256, Math.round(height)));
  const headerSize = 6 + 16; // ICONDIR (6) + 1 ICONDIRENTRY (16)
  const totalSize = headerSize + pngBytes.byteLength;

  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // ICONDIR
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: 1 = ICO
  view.setUint16(4, 1, true); // number of images

  // ICONDIRENTRY
  bytes[6] = safeW === 256 ? 0 : safeW;
  bytes[7] = safeH === 256 ? 0 : safeH;
  bytes[8] = 0; // color palette count
  bytes[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.byteLength, true); // payload size
  view.setUint32(18, headerSize, true); // payload offset

  bytes.set(pngBytes, headerSize);
  return bytes;
}

/**
 * Encodes RGBA pixel data into a valid static GIF89a image using gifenc.
 * Preserves 1-bit transparency when alpha pixels are present.
 */
export function encodeGifFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  hasTransparency = false
): Uint8Array {
  const paletteFormat = hasTransparency ? 'rgba4444' : 'rgb565';
  const palette = gifenc.quantize(rgba, 256, {
    format: paletteFormat,
    oneBitAlpha: hasTransparency,
    clearAlpha: hasTransparency,
  });
  const index = gifenc.applyPalette(rgba, palette, paletteFormat);

  let transparentIndex = 0;
  let foundTransparent = false;
  if (hasTransparency) {
    for (let i = 0; i < palette.length; i += 1) {
      if (palette[i].length >= 4 && palette[i][3] === 0) {
        transparentIndex = i;
        foundTransparent = true;
        break;
      }
    }
  }

  const encoder = gifenc.GIFEncoder();
  encoder.writeFrame(index, width, height, {
    palette,
    transparent: foundTransparent,
    transparentIndex: foundTransparent ? transparentIndex : 0,
  });
  encoder.finish();
  return encoder.bytes();
}

/**
 * Wraps PNG or JPEG bytes into a single-page PDF matching the image's exact dimensions.
 */
export async function encodeImageToPdfBytes(
  imageBytes: Uint8Array,
  mimeType: 'image/jpeg' | 'image/png'
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const embedded =
    mimeType === 'image/jpeg'
      ? await pdfDoc.embedJpg(imageBytes)
      : await pdfDoc.embedPng(imageBytes);

  const page = pdfDoc.addPage([embedded.width, embedded.height]);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: embedded.width,
    height: embedded.height,
  });

  const saved = await pdfDoc.save({ useObjectStreams: true });
  return new Uint8Array(saved);
}

const nativeEncodeSupportCache = new Map<string, boolean>();

/**
 * Probes whether the current browser natively encodes the given image MIME type.
 * Never fakes support by falling back to PNG.
 */
export function probeBrowserCanvasEncoder(mimeType: string): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  const cached = nativeEncodeSupportCache.get(mimeType);
  if (typeof cached === 'boolean') return Promise.resolve(cached);

  return new Promise((resolve) => {
    try {
      const c = document.createElement('canvas');
      c.width = 4;
      c.height = 4;
      const ctx = c.getContext('2d');
      if (!ctx) {
        nativeEncodeSupportCache.set(mimeType, false);
        resolve(false);
        return;
      }
      ctx.fillStyle = '#0066CC';
      ctx.fillRect(0, 0, 4, 4);
      c.toBlob(
        (blob) => {
          const supported = Boolean(blob && blob.type === mimeType && blob.size > 0);
          nativeEncodeSupportCache.set(mimeType, supported);
          resolve(supported);
        },
        mimeType,
        0.75
      );
    } catch {
      nativeEncodeSupportCache.set(mimeType, false);
      resolve(false);
    }
  });
}
