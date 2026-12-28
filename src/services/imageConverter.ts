import UTIF from 'utif';
import imageCompression from 'browser-image-compression';
import {
  ConversionResultArtifact,
  ImageConversionOptions,
  ImageOutputFormat,
} from '../types/conversion';
import { buildOutputFilename, createId, isHeicFile, isTiffFile } from '../utils/fileUtils';
import {
  encodeBmpFromRgba,
  encodeGifFromRgba,
  encodeIcoFromPngBytes,
  encodeImageToPdfBytes,
  encodeTiffFromRgba,
  probeBrowserCanvasEncoder,
} from '../utils/imageEncoders';

export interface DecodedImageSource {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  hasTransparency: boolean;
  frameCount: number;
  note?: string;
}

export interface ImageFormatMeta {
  id: ImageOutputFormat;
  label: string;
  extension: string;
  mimeType: string;
  supportsQuality: boolean;
  supportsTransparency: boolean;
  note: string;
}

export const IMAGE_OUTPUT_FORMATS: ImageFormatMeta[] = [
  { id: 'png', label: 'PNG', extension: 'png', mimeType: 'image/png', supportsQuality: false, supportsTransparency: true, note: 'Lossless with full transparency.' },
  { id: 'jpeg', label: 'JPG', extension: 'jpg', mimeType: 'image/jpeg', supportsQuality: true, supportsTransparency: false, note: 'Compact photo format. No alpha.' },
  { id: 'webp', label: 'WEBP', extension: 'webp', mimeType: 'image/webp', supportsQuality: true, supportsTransparency: true, note: 'Modern web format with alpha.' },
  { id: 'avif', label: 'AVIF', extension: 'avif', mimeType: 'image/avif', supportsQuality: true, supportsTransparency: true, note: 'Next-gen compression (browser encoder).' },
  { id: 'bmp', label: 'BMP', extension: 'bmp', mimeType: 'image/bmp', supportsQuality: false, supportsTransparency: false, note: 'Uncompressed 24-bit bitmap.' },
  { id: 'tiff', label: 'TIFF', extension: 'tiff', mimeType: 'image/tiff', supportsQuality: false, supportsTransparency: true, note: 'Lossless archival raster format.' },
  { id: 'pdf', label: 'PDF', extension: 'pdf', mimeType: 'application/pdf', supportsQuality: false, supportsTransparency: true, note: 'Single-page document matching image size.' },
  { id: 'ico', label: 'ICO', extension: 'ico', mimeType: 'image/x-icon', supportsQuality: false, supportsTransparency: true, note: 'App/favicon container (up to 256×256).' },
  { id: 'gif', label: 'GIF', extension: 'gif', mimeType: 'image/gif', supportsQuality: false, supportsTransparency: true, note: 'Static GIF89a with 256-color palette.' },
];

export function getImageFormatMeta(format: ImageOutputFormat): ImageFormatMeta {
  return IMAGE_OUTPUT_FORMATS.find((f) => f.id === format) || IMAGE_OUTPUT_FORMATS[0];
}

function checkCanvasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const stepX = Math.max(1, Math.floor(width / 128));
  const stepY = Math.max(1, Math.floor(height / 128));
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        if (data[(y * width + x) * 4 + 3] < 250) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

async function decodeTiffToCanvas(file: File): Promise<DecodedImageSource> {
  const buffer = await file.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) {
    throw new Error('Could not decode TIFF image. The file may be corrupted or use unsupported compression.');
  }
  const firstIfd = ifds[0];
  UTIF.decodeImage(buffer, firstIfd);
  const rgba = UTIF.toRGBA8(firstIfd);
  const width = firstIfd.width;
  const height = firstIfd.height;

  if (!width || !height || !rgba || rgba.length === 0) {
    throw new Error('Decoded TIFF image contains invalid dimensions or empty pixel data.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create canvas rendering context.');

  const copyBuffer = new ArrayBuffer(rgba.byteLength);
  const clamped = new Uint8ClampedArray(copyBuffer);
  clamped.set(rgba);
  ctx.putImageData(new ImageData(clamped, width, height), 0, 0);

  const hasTransparency = checkCanvasTransparency(ctx, width, height);
  const frameCount = ifds.length;
  const note =
    frameCount > 1
      ? `This TIFF contains ${frameCount} pages/frames. Only the first page is converted in the browser.`
      : undefined;

  return { canvas, width, height, hasTransparency, frameCount, note };
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new Error(
          `Unable to decode "${file.name}". Please ensure it is a valid image supported by your browser.`
        )
      );
    };
    img.src = url;
  });
}

async function hasTiffMagicBytes(file: File): Promise<boolean> {
  try {
    const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return (
      header.length >= 4 &&
      ((header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0x00) ||
        (header[0] === 0x4d && header[1] === 0x4d && header[2] === 0x00 && header[3] === 0x2a))
    );
  } catch {
    return false;
  }
}

async function hasHeicMagicBytes(file: File): Promise<boolean> {
  try {
    const header = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    if (header.length < 12) return false;
    const ftyp = String.fromCharCode(header[4], header[5], header[6], header[7]);
    if (ftyp !== 'ftyp') return false;
    const brand = String.fromCharCode(header[8], header[9], header[10], header[11]).toLowerCase();
    if (brand === 'avif' || brand === 'avis') return false;
    if (['heic', 'heix', 'hevc', 'hevx', 'heif', 'heim', 'heis', 'hevm', 'hevs'].includes(brand)) {
      return true;
    }
    if (brand === 'mif1' || brand === 'msf1') {
      let compat = '';
      for (let i = 16; i < header.length; i += 1) {
        compat += String.fromCharCode(header[i]);
      }
      compat = compat.toLowerCase();
      if (compat.includes('avif') || compat.includes('avis')) return false;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function drawDecodedImageToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  fileName: string
): DecodedImageSource {
  if (!width || !height) {
    throw new Error(`"${fileName}" has zero width or height and cannot be processed.`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize image canvas.');
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  const hasTransparency = checkCanvasTransparency(ctx, width, height);
  return {
    canvas,
    width,
    height,
    hasTransparency,
    frameCount: 1,
  };
}

async function decodeHeicToCanvas(file: File): Promise<DecodedImageSource> {
  // Fast path: browsers with native HEIC decoding (e.g., Safari on macOS/iOS)
  try {
    const nativeImg = await loadImageElement(file);
    const width = nativeImg.naturalWidth || nativeImg.width;
    const height = nativeImg.naturalHeight || nativeImg.height;
    if (width > 0 && height > 0) {
      return drawDecodedImageToCanvas(nativeImg, width, height, file.name);
    }
  } catch {
    // Fall through to bundled libheif decoder (heic-to)
  }

  let heicToModule: typeof import('heic-to');
  try {
    heicToModule = await import('heic-to');
  } catch {
    throw new Error(
      `Could not load the local HEIC decoder for "${file.name}". Please refresh the page and try again.`
    );
  }

  try {
    const bitmap = await heicToModule.heicTo({
      blob: file,
      type: 'bitmap',
    });
    try {
      return drawDecodedImageToCanvas(bitmap, bitmap.width, bitmap.height, file.name);
    } finally {
      bitmap.close?.();
    }
  } catch {
    // Fallback to PNG blob if ImageBitmap decoding is unavailable in this browser
    try {
      const pngBlob = await heicToModule.heicTo({
        blob: file,
        type: 'image/png',
      });
      const pngFile = new File([pngBlob], `${file.name}.png`, { type: 'image/png' });
      const img = await loadImageElement(pngFile);
      return drawDecodedImageToCanvas(
        img,
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        file.name
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      throw new Error(
        `Could not decode HEIC image "${file.name}". ${
          detail ? `(${detail})` : 'The file may be corrupted or use an unsupported codec.'
        }`
      );
    }
  }
}

async function canvasToThumbnailPreview(
  decoded: DecodedImageSource
): Promise<{
  url: string;
  width: number;
  height: number;
  hasTransparency: boolean;
  note?: string;
}> {
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
  const tw = Math.max(1, Math.round(decoded.width * scale));
  const th = Math.max(1, Math.round(decoded.height * scale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  try {
    thumbCanvas.getContext('2d')?.drawImage(decoded.canvas, 0, 0, tw, th);
    const mime = decoded.hasTransparency ? 'image/png' : 'image/jpeg';
    const blob = await canvasToBlob(thumbCanvas, mime, decoded.hasTransparency ? undefined : 0.88);
    return {
      url: URL.createObjectURL(blob),
      width: decoded.width,
      height: decoded.height,
      hasTransparency: decoded.hasTransparency,
      note: decoded.note,
    };
  } finally {
    thumbCanvas.width = 0;
    thumbCanvas.height = 0;
    decoded.canvas.width = 0;
    decoded.canvas.height = 0;
  }
}

export async function decodeImageFile(file: File): Promise<DecodedImageSource> {
  if (isTiffFile(file) || (await hasTiffMagicBytes(file))) {
    return decodeTiffToCanvas(file);
  }
  if (isHeicFile(file) || (await hasHeicMagicBytes(file))) {
    return decodeHeicToCanvas(file);
  }

  const img = await loadImageElement(file);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  return drawDecodedImageToCanvas(img, width, height, file.name);
}

export async function createImagePreviewUrl(file: File): Promise<{
  url: string;
  width: number;
  height: number;
  hasTransparency: boolean;
  note?: string;
}> {
  if (isTiffFile(file) || (await hasTiffMagicBytes(file))) {
    const decoded = await decodeTiffToCanvas(file);
    return canvasToThumbnailPreview(decoded);
  }
  if (isHeicFile(file) || (await hasHeicMagicBytes(file))) {
    // Use native preview URL if the browser natively renders HEIC (Safari)
    try {
      const nativeImg = await loadImageElement(file);
      const width = nativeImg.naturalWidth || nativeImg.width;
      const height = nativeImg.naturalHeight || nativeImg.height;
      if (width > 0 && height > 0) {
        return {
          url: URL.createObjectURL(file),
          width,
          height,
          hasTransparency: false,
        };
      }
    } catch {
      // Fall through to libheif preview generation
    }
    const decoded = await decodeHeicToCanvas(file);
    return canvasToThumbnailPreview(decoded);
  }

  const img = await loadImageElement(file);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const url = URL.createObjectURL(file);

  let hasTransparency = false;
  if (
    ['image/png', 'image/webp', 'image/gif', 'image/avif', 'image/x-icon'].includes(file.type) ||
    /\.(png|webp|gif|avif|ico)$/i.test(file.name)
  ) {
    const probeCanvas = document.createElement('canvas');
    const scale = Math.min(1, 256 / Math.max(width, height));
    probeCanvas.width = Math.max(1, Math.round(width * scale));
    probeCanvas.height = Math.max(1, Math.round(height * scale));
    try {
      const pCtx = probeCanvas.getContext('2d');
      if (pCtx) {
        pCtx.drawImage(img, 0, 0, probeCanvas.width, probeCanvas.height);
        hasTransparency = checkCanvasTransparency(pCtx, probeCanvas.width, probeCanvas.height);
      }
    } finally {
      probeCanvas.width = 0;
      probeCanvas.height = 0;
    }
  }

  return { url, width, height, hasTransparency };
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Browser failed to encode output as ${mimeType}.`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

export interface ImageOutputPlan {
  orientedWidth: number;
  orientedHeight: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  width: number;
  height: number;
  clampedCrop?: boolean;
}

export function getOrientedDimensions(
  srcWidth: number,
  srcHeight: number,
  rotation: number = 0
): { width: number; height: number } {
  const norm = (((rotation % 360) + 360) % 360);
  if (norm === 90 || norm === 270) {
    return { width: srcHeight, height: srcWidth };
  }
  return { width: srcWidth, height: srcHeight };
}

/**
 * Shared math for both live preview and actual canvas export so crop boxes
 * and output dimensions match pixel-for-pixel.
 */
export function computeImageOutputPlan(
  rawSrcWidth: number,
  rawSrcHeight: number,
  options: ImageConversionOptions
): ImageOutputPlan {
  const oriented = getOrientedDimensions(rawSrcWidth, rawSrcHeight, options.rotation ?? 0);
  const srcWidth = Math.max(1, oriented.width);
  const srcHeight = Math.max(1, oriented.height);

  if (options.resizeMode === 'crop') {
    const reqW = options.cropWidth && options.cropWidth > 0 ? Math.round(options.cropWidth) : srcWidth;
    const reqH = options.cropHeight && options.cropHeight > 0 ? Math.round(options.cropHeight) : srcHeight;
    const focusX = Math.max(0, Math.min(1, options.cropFocusX ?? 0.5));
    const focusY = Math.max(0, Math.min(1, options.cropFocusY ?? 0.5));
    const mode = options.cropMode ?? 'cover';

    if (mode === 'exact') {
      const clampedCrop = reqW > srcWidth || reqH > srcHeight;
      const cw = Math.max(1, Math.min(reqW, srcWidth));
      const ch = Math.max(1, Math.min(reqH, srcHeight));
      const sx = Math.round((srcWidth - cw) * focusX);
      const sy = Math.round((srcHeight - ch) * focusY);
      return {
        orientedWidth: srcWidth,
        orientedHeight: srcHeight,
        sx,
        sy,
        sw: cw,
        sh: ch,
        width: cw,
        height: ch,
        clampedCrop,
      };
    }

    // Cover & crop: scale proportionally to fill reqW × reqH without distortion, trimming excess edges.
    const scale = Math.max(reqW / srcWidth, reqH / srcHeight);
    const cropSrcW = Math.min(srcWidth, reqW / scale);
    const cropSrcH = Math.min(srcHeight, reqH / scale);
    const sx = Math.max(0, Math.min(srcWidth - cropSrcW, (srcWidth - cropSrcW) * focusX));
    const sy = Math.max(0, Math.min(srcHeight - cropSrcH, (srcHeight - cropSrcH) * focusY));
    return {
      orientedWidth: srcWidth,
      orientedHeight: srcHeight,
      sx,
      sy,
      sw: cropSrcW,
      sh: cropSrcH,
      width: reqW,
      height: reqH,
    };
  }

  let width = srcWidth;
  let height = srcHeight;

  if (options.resizeMode === 'percentage' && options.percentage) {
    const scale = Math.max(0.05, Math.min(3, options.percentage / 100));
    width = Math.max(1, Math.round(srcWidth * scale));
    height = Math.max(1, Math.round(srcHeight * scale));
  } else if (options.resizeMode === 'dimensions' || options.resizeMode === 'preset') {
    const reqW = options.width && options.width > 0 ? Math.round(options.width) : undefined;
    const reqH = options.height && options.height > 0 ? Math.round(options.height) : undefined;

    if (reqW || reqH) {
      if (options.maintainAspectRatio) {
        const ratio = srcWidth / srcHeight;
        if (reqW && reqH) {
          const scale = Math.min(reqW / srcWidth, reqH / srcHeight);
          width = Math.max(1, Math.round(srcWidth * scale));
          height = Math.max(1, Math.round(srcHeight * scale));
        } else if (reqW) {
          width = reqW;
          height = Math.max(1, Math.round(reqW / ratio));
        } else if (reqH) {
          width = Math.max(1, Math.round(reqH * ratio));
          height = reqH;
        }
      } else {
        width = reqW || srcWidth;
        height = reqH || srcHeight;
      }
    }
  }

  return {
    orientedWidth: srcWidth,
    orientedHeight: srcHeight,
    sx: 0,
    sy: 0,
    sw: srcWidth,
    sh: srcHeight,
    width,
    height,
  };
}

/**
 * Applies rotation first and flips second in display space, matching CSS
 * `transform: scale(fx, fy) rotate(Rdeg)` so preview and output are identical.
 */
function applyOrientationToCanvas(
  source: HTMLCanvasElement,
  rotation: number = 0,
  flipHorizontal: boolean = false,
  flipVertical: boolean = false
): HTMLCanvasElement {
  const norm = (((rotation % 360) + 360) % 360);
  if (norm === 0 && !flipHorizontal && !flipVertical) {
    return source;
  }

  const outDims = getOrientedDimensions(source.width, source.height, norm);
  const orientedCanvas = document.createElement('canvas');
  orientedCanvas.width = outDims.width;
  orientedCanvas.height = outDims.height;

  const ctx = orientedCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas context for image transformation.');
  }

  ctx.save();
  ctx.translate(outDims.width / 2, outDims.height / 2);
  ctx.scale(flipHorizontal ? -1 : 1, flipVertical ? -1 : 1);
  ctx.rotate((norm * Math.PI) / 180);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  ctx.restore();

  return orientedCanvas;
}

function toBlobFromUint8Array(bytes: Uint8Array, mimeType: string): Blob {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buf], { type: mimeType });
}

export async function convertImageFile(
  file: File,
  options: ImageConversionOptions,
  onProgress?: (percent: number) => void
): Promise<{ artifact: ConversionResultArtifact; note?: string; hadTransparency: boolean }> {
  onProgress?.(10);
  const decoded = await decodeImageFile(file);
  onProgress?.(35);

  const notes: string[] = [];
  if (decoded.note) notes.push(decoded.note);

  const orientedCanvas = applyOrientationToCanvas(
    decoded.canvas,
    options.rotation ?? 0,
    Boolean(options.flipHorizontal),
    Boolean(options.flipVertical)
  );
  if (orientedCanvas !== decoded.canvas) {
    decoded.canvas.width = 0;
    decoded.canvas.height = 0;
  }

  const meta = getImageFormatMeta(options.outputFormat);
  const plan = computeImageOutputPlan(decoded.width, decoded.height, options);
  let targetDims = { width: plan.width, height: plan.height };

  if (plan.clampedCrop) {
    notes.push(
      `Requested crop exceeded image size (${plan.orientedWidth}×${plan.orientedHeight}); cropped to ${plan.width}×${plan.height}.`
    );
  }

  // ICO specification caps individual entries at 256x256 pixels
  if (options.outputFormat === 'ico') {
    const icoMax = options.icoSize || 256;
    const scale = Math.min(1, icoMax / Math.max(targetDims.width, targetDims.height));
    targetDims = {
      width: Math.max(1, Math.round(targetDims.width * scale)),
      height: Math.max(1, Math.round(targetDims.height * scale)),
    };
    if (plan.width > icoMax || plan.height > icoMax) {
      notes.push(`Scaled to ${targetDims.width}×${targetDims.height} to fit the ICO specification (max ${icoMax}px).`);
    }
  }

  // Draw oriented + cropped/resized source onto clean target canvas
  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetDims.width;
  outCanvas.height = targetDims.height;

  let resultBlob: Blob;
  try {
    const ctx = outCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not create output canvas context.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const needsWhiteBg = options.outputFormat === 'jpeg' || options.outputFormat === 'bmp';
    if (needsWhiteBg) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetDims.width, targetDims.height);
      if (decoded.hasTransparency) {
        notes.push(
          `${meta.label} does not support transparency; transparent areas were composited onto white.`
        );
      }
    } else {
      ctx.clearRect(0, 0, targetDims.width, targetDims.height);
    }

    ctx.drawImage(
      orientedCanvas,
      plan.sx,
      plan.sy,
      plan.sw,
      plan.sh,
      0,
      0,
      targetDims.width,
      targetDims.height
    );
    onProgress?.(60);

    const qualityDecimal = Math.max(0.1, Math.min(1, options.quality / 100));

    if (options.outputFormat === 'avif') {
      const supported = await probeBrowserCanvasEncoder('image/avif');
      if (!supported) {
        throw new Error(
          'Your current browser does not support native AVIF encoding. Try WEBP or JPG for smaller files, or open CONVERTLY in a recent Chromium-based browser.'
        );
      }
      const encoded = await canvasToBlob(outCanvas, 'image/avif', qualityDecimal);
      if (encoded.type !== 'image/avif') {
        throw new Error('Browser did not return a valid AVIF stream.');
      }
      resultBlob = encoded;
    } else if (options.outputFormat === 'bmp') {
      const rgba = ctx.getImageData(0, 0, targetDims.width, targetDims.height).data;
      const bmpBytes = encodeBmpFromRgba(rgba, targetDims.width, targetDims.height);
      resultBlob = toBlobFromUint8Array(bmpBytes, 'image/bmp');
    } else if (options.outputFormat === 'tiff') {
      const rgba = ctx.getImageData(0, 0, targetDims.width, targetDims.height).data;
      const tiffBytes = encodeTiffFromRgba(rgba, targetDims.width, targetDims.height);
      resultBlob = toBlobFromUint8Array(tiffBytes, 'image/tiff');
    } else if (options.outputFormat === 'ico') {
      const pngBlob = await canvasToBlob(outCanvas, 'image/png');
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const icoBytes = encodeIcoFromPngBytes(pngBytes, targetDims.width, targetDims.height);
      resultBlob = toBlobFromUint8Array(icoBytes, 'image/x-icon');
    } else if (options.outputFormat === 'gif') {
      const rgba = ctx.getImageData(0, 0, targetDims.width, targetDims.height).data;
      const gifBytes = encodeGifFromRgba(
        rgba,
        targetDims.width,
        targetDims.height,
        decoded.hasTransparency
      );
      resultBlob = toBlobFromUint8Array(gifBytes, 'image/gif');
      notes.push('GIF uses a 256-color palette, which may subtly reduce photographic gradients.');
    } else if (options.outputFormat === 'pdf') {
      const useJpeg = !decoded.hasTransparency && file.type === 'image/jpeg';
      const embedMime = useJpeg ? 'image/jpeg' : 'image/png';
      const embedBlob = await canvasToBlob(outCanvas, embedMime, useJpeg ? qualityDecimal : undefined);
      const embedBytes = new Uint8Array(await embedBlob.arrayBuffer());
      const pdfBytes = await encodeImageToPdfBytes(embedBytes, embedMime);
      resultBlob = toBlobFromUint8Array(pdfBytes, 'application/pdf');
    } else {
      // Native PNG, JPEG, WEBP — verify browser didn't silently fall back to another MIME (e.g. PNG)
      const encoded = await canvasToBlob(
        outCanvas,
        meta.mimeType,
        meta.supportsQuality ? qualityDecimal : undefined
      );
      if (encoded.type && encoded.type !== meta.mimeType) {
        throw new Error(
          `Your browser does not natively encode ${meta.label} images. Choose another output format.`
        );
      }
      resultBlob = encoded;
    }
  } finally {
    outCanvas.width = 0;
    outCanvas.height = 0;
    orientedCanvas.width = 0;
    orientedCanvas.height = 0;
    decoded.canvas.width = 0;
    decoded.canvas.height = 0;
  }

  const qualityDecimal = Math.max(0.1, Math.min(1, options.quality / 100));

  // Optional target file size optimization via browser-image-compression for lossy/raster outputs
  const supportsWorkerCompress = ['jpeg', 'webp', 'png'].includes(options.outputFormat);
  if (
    supportsWorkerCompress &&
    options.targetSizeMB &&
    options.targetSizeMB > 0 &&
    resultBlob.size > options.targetSizeMB * 1024 * 1024
  ) {
    onProgress?.(78);
    try {
      const tempFile = new File(
        [resultBlob],
        buildOutputFilename(file.name, meta.extension),
        { type: meta.mimeType }
      );
      const compressed = await imageCompression(tempFile, {
        maxSizeMB: options.targetSizeMB,
        fileType: meta.mimeType,
        initialQuality: qualityDecimal,
        useWebWorker: true,
        preserveExif: false,
      });
      if (compressed && compressed.size < resultBlob.size) {
        resultBlob = compressed;
      }
      if (resultBlob.size > options.targetSizeMB * 1024 * 1024) {
        notes.push(
          `Closest achievable size was ${(resultBlob.size / (1024 * 1024)).toFixed(2)} MB.`
        );
      }
    } catch {
      notes.push('Target size pass skipped because the browser worker could not compress further.');
    }
  }

  onProgress?.(95);

  const filename = buildOutputFilename(file.name, meta.extension);
  const artifact: ConversionResultArtifact = {
    id: createId('img'),
    filename,
    blob: resultBlob,
    url: URL.createObjectURL(resultBlob),
    size: resultBlob.size,
    mimeType: resultBlob.type || meta.mimeType,
    format: meta.label,
    width: targetDims.width,
    height: targetDims.height,
  };

  onProgress?.(100);
  return {
    artifact,
    note: notes.length > 0 ? notes.join(' ') : undefined,
    hadTransparency: decoded.hasTransparency,
  };
}
