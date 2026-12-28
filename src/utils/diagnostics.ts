/**
 * Pre-conversion compatibility checker and smart file diagnostics for
 * images and PDFs. All checks run deterministically in the browser.
 */

import { ImageConversionOptions, ImageOutputFormat } from '../types/conversion';
import { formatBytes, getExtension } from './fileUtils';
import { ImageMetadataReport } from './metadata';

export interface DiagnosticIssue {
  id: string;
  severity: 'info' | 'warning' | 'error';
  title: string;
  detail: string;
}

export interface PdfCompatibilityReport {
  pageCount: number;
  widthPt: number;
  heightPt: number;
  hasMixedSizes: boolean;
  isEncrypted: boolean;
  canOpen: boolean;
  warnings: DiagnosticIssue[];
}

const MAX_SAFE_CANVAS_PIXELS = 64_000_000; // ~256 MB RGBA buffer

export function detectExtensionMismatch(
  filename: string,
  detectedFormat?: string | null
): DiagnosticIssue | null {
  if (!detectedFormat) return null;
  const ext = getExtension(filename);
  if (!ext) return null;

  const normalizedExt =
    ext === 'jpg'
      ? 'jpeg'
      : ext === 'tif'
      ? 'tiff'
      : ext === 'hif'
      ? 'heif'
      : ext;
  const normalizedDetected =
    detectedFormat.toLowerCase() === 'jpg'
      ? 'jpeg'
      : detectedFormat.toLowerCase() === 'tif'
      ? 'tiff'
      : detectedFormat.toLowerCase();

  // HEIC/HEIF container interchange is normal
  if (
    (normalizedExt === 'heic' && normalizedDetected === 'heif') ||
    (normalizedExt === 'heif' && normalizedDetected === 'heic')
  ) {
    return null;
  }

  if (normalizedExt !== normalizedDetected && normalizedDetected !== 'image' && normalizedDetected !== 'file') {
    return {
      id: `mismatch-${filename}`,
      severity: 'warning',
      title: 'File extension mismatch',
      detail: `"${filename}" has a .${ext} extension, but its binary header matches ${detectedFormat}. CONVERTLY decodes using the real file content without silently renaming the original.`,
    };
  }
  return null;
}

export function estimateDecodedMemoryBytes(width?: number, height?: number): number {
  if (!width || !height || width <= 0 || height <= 0) return 0;
  return width * height * 4;
}

export function buildImageCompatibilityDiagnostics(params: {
  filename: string;
  originalFormat: string;
  originalSize: number;
  width?: number;
  height?: number;
  hasTransparency?: boolean;
  metadata?: ImageMetadataReport | null;
  outputFormat: ImageOutputFormat;
  targetSupportsTransparency: boolean;
  resizeMode: ImageConversionOptions['resizeMode'];
  targetWidth?: number;
  targetHeight?: number;
  percentage?: number;
  maintainAspectRatio?: boolean;
  printGoalSelected?: boolean;
}): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];
  const {
    filename,
    originalFormat,
    originalSize,
    width,
    height,
    hasTransparency,
    metadata,
    outputFormat,
    targetSupportsTransparency,
    resizeMode,
    targetWidth,
    targetHeight,
    percentage,
    printGoalSelected,
  } = params;

  const mismatch = detectExtensionMismatch(filename, originalFormat);
  if (mismatch) issues.push(mismatch);

  if (width && height) {
    const pixels = width * height;
    const memBytes = estimateDecodedMemoryBytes(width, height);
    if (pixels > MAX_SAFE_CANVAS_PIXELS) {
      issues.push({
        id: 'high-memory',
        severity: 'warning',
        title: 'Large image memory footprint',
        detail: `${width}×${height} px requires roughly ${formatBytes(memBytes)} of uncompressed browser canvas memory. Consider resizing down if conversion feels slow.`,
      });
    }
    if (width <= 0 || height <= 0) {
      issues.push({
        id: 'invalid-dims',
        severity: 'error',
        title: 'Invalid image dimensions',
        detail: 'The decoded image reported zero width or height and cannot be safely converted.',
      });
    }

    // Upscaling warning
    if (resizeMode === 'percentage' && percentage && percentage > 100) {
      issues.push({
        id: 'upscale-pct',
        severity: 'warning',
        title: 'Enlarging beyond original resolution',
        detail: `Scaling to ${percentage}% increases pixel dimensions beyond ${width}×${height} px, which can soften fine details.`,
      });
    } else if (
      (resizeMode === 'dimensions' || resizeMode === 'preset') &&
      ((targetWidth && targetWidth > width) || (targetHeight && targetHeight > height))
    ) {
      issues.push({
        id: 'upscale-dims',
        severity: 'warning',
        title: 'Enlarging beyond original resolution',
        detail: `Target size exceeds the original ${width}×${height} px. Upscaling does not add real sharpness.`,
      });
    }
  }

  if (hasTransparency && !targetSupportsTransparency) {
    issues.push({
      id: 'alpha-loss',
      severity: 'warning',
      title: 'Transparency will be removed',
      detail: `${outputFormat.toUpperCase()} does not support an alpha channel. Transparent pixels will be flattened onto a white background.`,
    });
  }

  if (outputFormat === 'gif') {
    issues.push({
      id: 'gif-palette',
      severity: 'info',
      title: '256-color palette limit',
      detail: 'GIF supports at most 256 colors per frame, which may introduce banding on photographs.',
    });
  }

  if (outputFormat === 'bmp' && originalSize < 5_000_000) {
    issues.push({
      id: 'bmp-size',
      severity: 'info',
      title: 'Uncompressed output',
      detail: 'BMP stores raw pixels without compression, so the converted file is usually much larger than the original.',
    });
  }

  if (metadata?.notes?.length) {
    metadata.notes.forEach((n, idx) => {
      issues.push({
        id: `meta-note-${idx}`,
        severity: 'info',
        title: 'Metadata / color note',
        detail: n,
      });
    });
  }

  if (metadata?.hasGps) {
    issues.push({
      id: 'gps-detected',
      severity: 'warning',
      title: 'GPS location detected',
      detail: `Original file contains location metadata (${metadata.gpsSummary || 'coordinates present'}). Keep privacy stripping enabled to remove it on export.`,
    });
  }

  if (printGoalSelected) {
    if (!metadata?.dpiX || !metadata?.dpiY) {
      issues.push({
        id: 'print-dpi-unknown',
        severity: 'info',
        title: 'Print DPI not embedded',
        detail:
          'No physical DPI metadata was detected in this file. Print readiness depends on your intended physical print size (for example, 300 DPI requires 2400×3000 px for an 8×10 inch print).',
      });
    } else if (metadata.dpiX < 250 || metadata.dpiY < 250) {
      issues.push({
        id: 'print-dpi-low',
        severity: 'warning',
        title: `Source metadata lists ${metadata.dpiX}×${metadata.dpiY} DPI`,
        detail:
          'Standard sharp print output typically targets 300 DPI at the final physical size. Verify pixel dimensions against your print layout.',
      });
    }
  }

  return issues;
}

/**
 * Estimates output file size heuristically as a rough guide only.
 * Actual size is always measured after real conversion.
 */
export function estimateOutputSizeRange(
  srcWidth: number | undefined,
  srcHeight: number | undefined,
  format: ImageOutputFormat,
  quality: number
): string | null {
  if (!srcWidth || !srcHeight || srcWidth <= 0 || srcHeight <= 0) return null;
  const pixels = srcWidth * srcHeight;
  const q = Math.max(0.1, Math.min(1, quality / 100));

  if (format === 'bmp') {
    const bytes = pixels * 3 + 54;
    return `~${formatBytes(bytes)}`;
  }
  if (format === 'tiff') {
    const bytes = pixels * 4 + 256;
    return `~${formatBytes(bytes)}`;
  }
  if (format === 'ico') {
    return '~15 KB – 120 KB';
  }
  if (format === 'pdf') {
    const low = Math.max(10_000, pixels * 0.15);
    const high = Math.max(low * 2, pixels * 1.1);
    return `~${formatBytes(low)} – ${formatBytes(high)}`;
  }
  if (format === 'png') {
    const low = Math.max(8_000, pixels * 0.35);
    const high = Math.max(low * 2, pixels * 1.6);
    return `~${formatBytes(low)} – ${formatBytes(high)}`;
  }
  if (format === 'gif') {
    const low = Math.max(5_000, pixels * 0.18);
    const high = Math.max(low * 2, pixels * 0.85);
    return `~${formatBytes(low)} – ${formatBytes(high)}`;
  }
  // Lossy formats (JPEG, WEBP, AVIF)
  const baseBpp = format === 'avif' ? 0.08 : format === 'webp' ? 0.14 : 0.24;
  const factor = 0.35 + q * 1.45;
  const mid = Math.max(4_000, pixels * baseBpp * factor);
  return `~${formatBytes(mid * 0.65)} – ${formatBytes(mid * 1.45)}`;
}
