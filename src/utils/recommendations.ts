import {
  CompressionMode,
  ImageOutputFormat,
  RecommendationGoal,
} from '../types/conversion';
import { getImageFormatMeta } from '../services/imageConverter';

export interface CompressionPreset {
  id: CompressionMode;
  label: string;
  shortLabel: string;
  quality: number;
  description: string;
}

export const COMPRESSION_PRESETS: Record<CompressionMode, CompressionPreset> = {
  smallest: {
    id: 'smallest',
    label: 'Smallest File',
    shortLabel: 'Smallest',
    quality: 58,
    description: 'Uses 58% lossy quality to reduce file size while keeping original dimensions.',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    shortLabel: 'Balanced',
    quality: 82,
    description: 'Uses 82% quality for sharp visuals with reliable size reduction.',
  },
  best: {
    id: 'best',
    label: 'Best Quality',
    shortLabel: 'Best',
    quality: 96,
    description: 'Uses 96% quality to minimize compression artifacts for print or archiving.',
  },
};

export const COMPRESSION_MODE_LIST: CompressionPreset[] = [
  COMPRESSION_PRESETS.smallest,
  COMPRESSION_PRESETS.balanced,
  COMPRESSION_PRESETS.best,
];

export const RECOMMENDATION_GOALS: Array<{ id: RecommendationGoal; label: string }> = [
  { id: 'smallest', label: 'Reduce size' },
  { id: 'web', label: 'Website' },
  { id: 'print', label: 'Printing' },
  { id: 'transparency', label: 'Transparency' },
  { id: 'compatibility', label: 'Compatibility' },
  { id: 'social', label: 'Social media' },
  { id: 'document', label: 'Document (PDF)' },
  { id: 'quality', label: 'Max quality' },
];

export interface AnalyzedImageFile {
  originalFormat: string;
  originalSize: number;
  hasTransparency?: boolean;
  width?: number;
  height?: number;
}

export interface FormatRecommendation {
  goal: RecommendationGoal;
  format: ImageOutputFormat;
  label: string;
  compressionMode?: CompressionMode;
  quality?: number;
  reason: string;
  warning?: string;
}

export function matchCompressionMode(quality: number): CompressionMode | null {
  if (quality === COMPRESSION_PRESETS.smallest.quality) return 'smallest';
  if (quality === COMPRESSION_PRESETS.balanced.quality) return 'balanced';
  if (quality === COMPRESSION_PRESETS.best.quality) return 'best';
  return null;
}

export function detectDefaultGoal(files: AnalyzedImageFile[]): RecommendationGoal {
  if (files.length === 0) return 'web';

  const anyAlpha = files.some((f) => f.hasTransparency);
  const avgSize = files.reduce((s, f) => s + f.originalSize, 0) / files.length;
  const formats = new Set(files.map((f) => f.originalFormat.toUpperCase()));
  const allUncompressedOrHeavy = Array.from(formats).every((f) =>
    ['BMP', 'TIFF', 'TIF'].includes(f)
  );
  const allModernOrHeic = Array.from(formats).every((f) =>
    ['WEBP', 'AVIF', 'HEIC', 'HEIF', 'HIF'].includes(f)
  );

  if (allUncompressedOrHeavy) return 'smallest';
  if (allModernOrHeic) return 'compatibility';
  if (anyAlpha && avgSize < 1.5 * 1024 * 1024) return 'transparency';
  if (avgSize >= 2 * 1024 * 1024) return 'smallest';
  return 'web';
}

export function getSmartRecommendation(
  files: AnalyzedImageFile[],
  goal: RecommendationGoal,
  avifSupported: boolean | null
): FormatRecommendation {
  const anyAlpha = files.some((f) => f.hasTransparency);
  const sourceFormats = new Set(files.map((f) => f.originalFormat.toUpperCase()));
  const singleSource = sourceFormats.size === 1 ? Array.from(sourceFormats)[0] : null;
  const isAlreadyPng = singleSource === 'PNG';
  const isAlreadyWebp = singleSource === 'WEBP';
  const isLargeBatch = files.some((f) => f.originalSize > 1.5 * 1024 * 1024);

  if (goal === 'smallest') {
    if (avifSupported === true) {
      return {
        goal,
        format: 'avif',
        label: getImageFormatMeta('avif').label,
        compressionMode: 'smallest',
        quality: COMPRESSION_PRESETS.smallest.quality,
        reason: anyAlpha
          ? 'Your browser encodes AVIF natively, producing the smallest files while preserving transparency.'
          : 'Your browser encodes AVIF natively, giving the smallest file size at 58% quality.',
      };
    }
    return {
      goal,
      format: 'webp',
      label: getImageFormatMeta('webp').label,
      compressionMode: 'smallest',
      quality: COMPRESSION_PRESETS.smallest.quality,
      reason: anyAlpha
        ? 'WEBP compresses transparent images much smaller than PNG without losing alpha channels.'
        : 'WEBP at 58% quality produces compact files with broad modern browser support.',
    };
  }

  if (goal === 'compatibility') {
    if (anyAlpha) {
      return {
        goal,
        format: 'png',
        label: getImageFormatMeta('png').label,
        reason: 'Detected transparency. PNG opens reliably across operating systems and apps while keeping alpha intact.',
      };
    }
    return {
      goal,
      format: 'jpeg',
      label: getImageFormatMeta('jpeg').label,
      compressionMode: 'balanced',
      quality: COMPRESSION_PRESETS.balanced.quality,
      reason: 'JPG is universally supported in email clients, mobile galleries, and older software.',
    };
  }

  if (goal === 'quality') {
    return {
      goal,
      format: 'png',
      label: getImageFormatMeta('png').label,
      reason: anyAlpha
        ? 'Lossless PNG retains exact pixels and full 8-bit transparency with zero compression artifacts.'
        : 'Lossless PNG preserves full image sharpness with zero generation loss across repeated saves.',
    };
  }

  if (goal === 'print') {
    return {
      goal,
      format: 'tiff',
      label: getImageFormatMeta('tiff').label,
      reason:
        'Lossless TIFF avoids compression artifacts for print workflows. Verify physical dimensions and DPI before printing — canvas export does not add missing DPI resolution.',
      warning:
        'Print readiness depends on your target print size (typically 300 DPI). Enlarging a low-resolution image will not make it print-sharp.',
    };
  }

  if (goal === 'social') {
    return {
      goal,
      format: anyAlpha ? 'png' : 'jpeg',
      label: getImageFormatMeta(anyAlpha ? 'png' : 'jpeg').label,
      compressionMode: anyAlpha ? undefined : 'balanced',
      quality: anyAlpha ? undefined : COMPRESSION_PRESETS.balanced.quality,
      reason: anyAlpha
        ? 'PNG preserves crisp logos and transparent overlays when uploading to social platforms.'
        : 'JPG at 82% quality is accepted across Instagram, Facebook, and YouTube. Pair with a social resize preset below for exact framing.',
    };
  }

  if (goal === 'document') {
    return {
      goal,
      format: 'pdf',
      label: getImageFormatMeta('pdf').label,
      reason:
        'Wraps the image in a clean, single-page PDF sized to its exact dimensions for easy sharing, archiving, or emailing.',
    };
  }

  if (goal === 'transparency') {
    if (isAlreadyPng && isLargeBatch) {
      return {
        goal,
        format: 'webp',
        label: getImageFormatMeta('webp').label,
        compressionMode: 'best',
        quality: COMPRESSION_PRESETS.best.quality,
        reason: 'Keeps alpha transparency intact while shrinking large PNG files significantly at 96% quality.',
      };
    }
    return {
      goal,
      format: 'png',
      label: getImageFormatMeta('png').label,
      reason: anyAlpha
        ? 'Preserves detected transparency losslessly across design tools, browsers, and mobile apps.'
        : 'No transparency detected yet, though PNG safely preserves alpha channels whenever needed.',
    };
  }

  // Default: 'web'
  if (isAlreadyWebp && anyAlpha) {
    return {
      goal,
      format: 'png',
      label: getImageFormatMeta('png').label,
      reason: 'Already WEBP. Choose PNG if you need a lossless, universally compatible copy with transparency.',
    };
  }
  return {
    goal,
    format: 'webp',
    label: getImageFormatMeta('webp').label,
    compressionMode: 'balanced',
    quality: COMPRESSION_PRESETS.balanced.quality,
    reason: anyAlpha
      ? 'Ideal for websites: keeps transparency while staying substantially smaller than PNG.'
      : isLargeBatch
      ? 'Balanced WEBP cuts web payload significantly compared to JPG/PNG with strong visual sharpness.'
      : 'Modern web standard balancing compact file size, sharpness, and wide browser support.',
  };
}

export type QuickPresetId = 'website' | 'email' | 'print' | 'smallest' | 'best-quality';

export interface QuickPreset {
  id: QuickPresetId;
  label: string;
  description: string;
  outputFormat: ImageOutputFormat;
  quality: number;
  targetSizeMB?: number;
  resizeMode: 'original';
}

export function getQuickPresets(avifSupported: boolean | null): QuickPreset[] {
  return [
    {
      id: 'website',
      label: 'Website',
      description: 'WEBP · 82% · fast & sharp',
      outputFormat: 'webp',
      quality: 82,
      resizeMode: 'original',
    },
    {
      id: 'email',
      label: 'Email',
      description: 'JPG · 76% · max 1 MB',
      outputFormat: 'jpeg',
      quality: 76,
      targetSizeMB: 1,
      resizeMode: 'original',
    },
    {
      id: 'print',
      label: 'Print',
      description: 'TIFF · lossless archival',
      outputFormat: 'tiff',
      quality: 100,
      resizeMode: 'original',
    },
    {
      id: 'smallest',
      label: 'Smallest File',
      description: avifSupported === true ? 'AVIF · 58% · minimal size' : 'WEBP · 58% · minimal size',
      outputFormat: avifSupported === true ? 'avif' : 'webp',
      quality: COMPRESSION_PRESETS.smallest.quality,
      resizeMode: 'original',
    },
    {
      id: 'best-quality',
      label: 'Best Quality',
      description: 'PNG · lossless & alpha',
      outputFormat: 'png',
      quality: 100,
      resizeMode: 'original',
    },
  ];
}

