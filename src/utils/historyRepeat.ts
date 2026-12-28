import {
  HistoryEntry,
  ImageOutputFormat,
  RouteId,
  RouteLaunchIntent,
} from '../types/conversion';

function normalizeImageFormat(label: string): ImageOutputFormat | undefined {
  const v = label.trim().toLowerCase();
  if (v === 'jpg' || v === 'jpeg') return 'jpeg';
  if (['png', 'webp', 'avif', 'bmp', 'tiff', 'pdf', 'ico', 'gif'].includes(v)) {
    return v as ImageOutputFormat;
  }
  return undefined;
}

/**
 * Reconstructs a safe launch intent from a HistoryEntry's lightweight metadata
 * (or tool name for older history entries) without ever storing file bytes.
 */
export function buildRepeatIntent(entry: HistoryEntry): {
  route: RouteId;
  intent: RouteLaunchIntent;
  summary: string;
} | null {
  const s = entry.settings;
  if (s) {
    if (s.route === 'images') {
      return {
        route: 'images',
        intent: {
          imageTargetFormat: s.imageOutputFormat,
          compressionMode: s.compressionMode,
          imageOptions: {
            outputFormat: s.imageOutputFormat,
            quality: s.imageQuality,
            resizeMode: s.resizeMode,
            width: s.width,
            height: s.height,
            percentage: s.percentage,
            maintainAspectRatio: s.maintainAspectRatio,
            icoSize: s.icoSize,
            targetSizeMB: s.targetSizeMB,
          },
          timestamp: Date.now(),
        },
        summary: `${s.imageOutputFormat?.toUpperCase() || entry.targetFormat}${
          s.imageQuality ? ` · ${s.imageQuality}%` : ''
        }`,
      };
    }

    if (s.route === 'pdf') {
      return {
        route: 'pdf',
        intent: {
          pdfSubTool: s.pdfSubTool || 'pdf-to-images',
          pdfImageFormat: s.pdfImageFormat,
          timestamp: Date.now(),
        },
        summary: entry.tool,
      };
    }

    if (s.route === 'archives') {
      return {
        route: 'archives',
        intent: {
          archiveSubTool: s.archiveSubTool || 'create-zip',
          timestamp: Date.now(),
        },
        summary: entry.tool,
      };
    }

    if (s.route === 'documents') {
      return {
        route: 'documents',
        intent: {
          documentTargetFormat: s.documentTargetFormat,
          timestamp: Date.now(),
        },
        summary: s.documentTargetFormat ? `To ${s.documentTargetFormat.toUpperCase()}` : entry.tool,
      };
    }

    if (s.route === 'audio') {
      return {
        route: 'audio',
        intent: {
          audioTargetFormat: s.audioTargetFormat,
          timestamp: Date.now(),
        },
        summary: s.audioTargetFormat ? `To ${s.audioTargetFormat.toUpperCase()}` : entry.tool,
      };
    }

    if (s.route === 'video') {
      return {
        route: 'video',
        intent: {
          videoTargetFormat: s.videoTargetFormat,
          timestamp: Date.now(),
        },
        summary: s.videoTargetFormat ? `To ${s.videoTargetFormat.toUpperCase()}` : entry.tool,
      };
    }
  }

  // Fallback for legacy history entries created before structured settings were saved
  const toolLower = entry.tool.toLowerCase();
  if (toolLower.includes('zip extract')) {
    return {
      route: 'archives',
      intent: { archiveSubTool: 'extract-zip', timestamp: Date.now() },
      summary: 'Extract ZIP',
    };
  }
  if (toolLower.includes('zip')) {
    return {
      route: 'archives',
      intent: { archiveSubTool: 'create-zip', timestamp: Date.now() },
      summary: 'Create ZIP',
    };
  }
  if (toolLower.includes('document')) {
    const t = entry.targetFormat.trim().toLowerCase();
    const docFmt = ['pdf', 'txt', 'html', 'docx', 'jpg', 'png'].includes(t)
      ? (t as 'pdf' | 'txt' | 'html' | 'docx' | 'jpg' | 'png')
      : undefined;
    return {
      route: 'documents',
      intent: { documentTargetFormat: docFmt, timestamp: Date.now() },
      summary: docFmt ? `To ${docFmt.toUpperCase()}` : 'Document Converter',
    };
  }
  if (toolLower.includes('audio')) {
    const t = entry.targetFormat.trim().toLowerCase();
    const audioFmt = ['mp3', 'wav', 'ogg', 'flac'].includes(t)
      ? (t as 'mp3' | 'wav' | 'ogg' | 'flac')
      : undefined;
    return {
      route: 'audio',
      intent: { audioTargetFormat: audioFmt, timestamp: Date.now() },
      summary: audioFmt ? `To ${audioFmt.toUpperCase()}` : 'Audio Converter',
    };
  }
  if (toolLower.includes('video')) {
    const t = entry.targetFormat.trim().toLowerCase();
    const videoFmt = ['mp4', 'webm', 'gif'].includes(t)
      ? (t as 'mp4' | 'webm' | 'gif')
      : undefined;
    return {
      route: 'video',
      intent: { videoTargetFormat: videoFmt, timestamp: Date.now() },
      summary: videoFmt ? `To ${videoFmt.toUpperCase()}` : 'Video Converter',
    };
  }
  if (toolLower.includes('merge pdf')) {
    return {
      route: 'pdf',
      intent: { pdfSubTool: 'merge-pdf', timestamp: Date.now() },
      summary: 'Merge PDF',
    };
  }
  if (toolLower.includes('split pdf')) {
    return {
      route: 'pdf',
      intent: { pdfSubTool: 'split-pdf', timestamp: Date.now() },
      summary: 'Split PDF',
    };
  }
  if (toolLower.includes('organize pdf')) {
    return {
      route: 'pdf',
      intent: { pdfSubTool: 'organize-pdf', timestamp: Date.now() },
      summary: 'Organize PDF',
    };
  }
  if (toolLower.includes('optimize pdf')) {
    return {
      route: 'pdf',
      intent: { pdfSubTool: 'compress-pdf', timestamp: Date.now() },
      summary: 'Optimize PDF',
    };
  }
  if (toolLower.includes('images to pdf')) {
    return {
      route: 'pdf',
      intent: { pdfSubTool: 'images-to-pdf', timestamp: Date.now() },
      summary: 'Images to PDF',
    };
  }
  if (toolLower.includes('pdf to images')) {
    const fmt = normalizeImageFormat(entry.targetFormat);
    const pdfFmt = fmt === 'jpeg' || fmt === 'png' || fmt === 'webp' ? fmt : undefined;
    return {
      route: 'pdf',
      intent: { pdfSubTool: 'pdf-to-images', pdfImageFormat: pdfFmt, timestamp: Date.now() },
      summary: `PDF to ${entry.targetFormat}`,
    };
  }

  const fmt = normalizeImageFormat(entry.targetFormat);
  if (fmt) {
    return {
      route: 'images',
      intent: {
        imageTargetFormat: fmt,
        compressionMode: entry.compressionMode,
        timestamp: Date.now(),
      },
      summary: `To ${entry.targetFormat}`,
    };
  }

  return null;
}
