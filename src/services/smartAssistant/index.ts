import { DocumentInputFormat, DocumentOutputFormat, getSupportedDocumentTargets } from '../documentConverter/types';
import {
  AudioBitrateKbps,
  AudioChannelMode,
  AudioInputFormat,
  AudioMetadata,
  AudioOutputFormat,
  AudioSampleRate,
} from '../audioConverter/types';
import {
  VideoAudioMode,
  VideoInputFormat,
  VideoMetadata,
  VideoOutputFormat,
  VideoQualityPreset,
  VideoResolutionPreset,
} from '../videoConverter/types';

export type AssistantComplexity = 'fast' | 'moderate' | 'heavy';

export interface SmartAssistantGoalOption {
  id: string;
  label: string;
  description?: string;
}

export interface SmartAssistantRecommendation<TPatch = Record<string, unknown>> {
  goal: string;
  outputFormat: string;
  outputLabel: string;
  suggestedSettingsLabel: string;
  reason: string;
  complexity: AssistantComplexity;
  complexityNote: string;
  warnings: string[];
  actionLabel?: string;
  actionKind?: 'apply' | 'multi-export' | 'extract-audio' | 'optimize-pdf';
  patch?: TPatch;
}

// ── DOCUMENTS ────────────────────────────────────────────────────────────────

export interface DocumentAssistantPatch {
  targetFormat: DocumentOutputFormat;
}

export function getDocumentGoals(inputFormat: DocumentInputFormat): SmartAssistantGoalOption[] {
  const targets = getSupportedDocumentTargets(inputFormat);
  const goals: SmartAssistantGoalOption[] = [];

  if (targets.includes('pdf') || inputFormat === 'pdf') {
    goals.push({
      id: 'share',
      label: 'Make it easier to share',
      description: inputFormat === 'pdf' ? 'Export portable page images' : 'Create a universal PDF',
    });
  }
  if (targets.includes('pdf')) {
    goals.push({
      id: 'to-pdf',
      label: 'Convert to PDF',
      description: 'Fixed layout for viewing & printing',
    });
  }
  if (targets.includes('txt')) {
    goals.push({
      id: 'extract-text',
      label: 'Extract text',
      description: 'Plain UTF-8 text without styling',
    });
  }
  if (targets.includes('docx')) {
    goals.push({
      id: 'editable',
      label: 'Make it editable',
      description: 'Standard Word (.docx) document',
    });
  }
  if (inputFormat === 'pdf') {
    goals.push({
      id: 'reduce-size',
      label: 'Reduce file size',
      description: 'Optimize structure or recompress pages',
    });
  }
  if (targets.length >= 2) {
    goals.push({
      id: 'multi',
      label: 'Convert to multiple formats',
      description: `Generate ${targets.map((t) => t.toUpperCase()).join(', ')} at once`,
    });
  }

  return goals;
}

export function getDocumentRecommendation(
  inputFormat: DocumentInputFormat,
  fileSize: number,
  goalId: string,
  pageCount?: number
): SmartAssistantRecommendation<DocumentAssistantPatch> {
  const targets = getSupportedDocumentTargets(inputFormat);
  const mb = fileSize / (1024 * 1024);
  const isLarge = mb > 10 || (pageCount !== undefined && pageCount > 40);

  if (goalId === 'multi' && targets.length >= 2) {
    return {
      goal: goalId,
      outputFormat: 'multi',
      outputLabel: targets.map((t) => t.toUpperCase()).join(' + '),
      suggestedSettingsLabel: 'All supported outputs · ZIP bundle',
      reason: `Exports your ${inputFormat.toUpperCase()} into every supported local target format sequentially and bundles them into a single ZIP download.`,
      complexity: isLarge ? 'moderate' : 'fast',
      complexityNote: isLarge ? 'May take a few seconds per output format.' : 'Runs quickly in browser memory.',
      warnings: inputFormat === 'docx'
        ? ['DOCX-to-PDF simplifies headers, footers, floating objects, and embedded images.']
        : [],
      actionKind: 'multi-export',
      actionLabel: 'Open multi-format export',
    };
  }

  if (goalId === 'reduce-size' && inputFormat === 'pdf') {
    return {
      goal: goalId,
      outputFormat: 'pdf',
      outputLabel: 'PDF (Optimized)',
      suggestedSettingsLabel: 'PDF Tools → Optimize PDF',
      reason:
        'Use Optimize PDF for lossless structural cleanup (Maximum Quality) or optional JPEG page recompression (Balanced / Smallest File) with honest before/after comparison.',
      complexity: isLarge ? 'heavy' : 'moderate',
      complexityNote: 'Lossless cleanup is instant; image-based compression renders each page.',
      warnings: [
        'Recompressing pages as images reduces size on scanned PDFs but turns selectable text into images.',
      ],
      actionKind: 'optimize-pdf',
      actionLabel: 'Open PDF Optimizer',
    };
  }

  if (goalId === 'editable' && targets.includes('docx')) {
    return {
      goal: goalId,
      outputFormat: 'docx',
      outputLabel: 'DOCX',
      suggestedSettingsLabel: 'Editable Word paragraphs & line breaks',
      reason:
        'Generates a real standards-compliant .docx file using the local docx engine so you can edit text directly in Word, LibreOffice, or Google Docs.',
      complexity: 'fast',
      complexityNote: 'Instant local generation.',
      warnings: [],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { targetFormat: 'docx' },
    };
  }

  if (goalId === 'extract-text' && targets.includes('txt')) {
    return {
      goal: goalId,
      outputFormat: 'txt',
      outputLabel: 'TXT',
      suggestedSettingsLabel: 'UTF-8 plain text',
      reason:
        inputFormat === 'docx'
          ? 'Extracts clean raw text from the DOCX container without Word formatting overhead — ideal for copy-paste, indexing, or AI prompts.'
          : 'Strips markup and saves clean UTF-8 plain text for maximum portability.',
      complexity: 'fast',
      complexityNote: 'Instant local extraction.',
      warnings: ['Formatting, tables, colors, and embedded images are intentionally omitted in TXT.'],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { targetFormat: 'txt' },
    };
  }

  if ((goalId === 'to-pdf' || goalId === 'share') && targets.includes('pdf')) {
    return {
      goal: goalId,
      outputFormat: 'pdf',
      outputLabel: 'PDF',
      suggestedSettingsLabel: 'A4 layout · Auto Unicode support',
      reason:
        'PDF opens consistently across phones, browsers, and email clients without requiring Word or a code editor.',
      complexity: isLarge ? 'moderate' : 'fast',
      complexityNote: isLarge
        ? 'Multi-page documents may take a few seconds to typeset.'
        : 'Fast local PDF generation.',
      warnings:
        inputFormat === 'docx'
          ? ['Complex Word headers, footers, footnotes, and embedded images are simplified in browser PDF export.']
          : inputFormat === 'html'
          ? ['External stylesheets, images, and scripts are omitted for privacy.']
          : [],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { targetFormat: 'pdf' },
    };
  }

  // PDF share fallback -> JPG/PNG
  const fallback: DocumentOutputFormat = targets.includes('jpg') ? 'jpg' : targets[0];
  return {
    goal: goalId,
    outputFormat: fallback,
    outputLabel: fallback.toUpperCase(),
    suggestedSettingsLabel: fallback === 'jpg' ? '2× DPI · 90% JPEG quality' : '2× DPI lossless PNG',
    reason:
      fallback === 'jpg'
        ? 'Exports every PDF page as a compact JPEG image that previews instantly on messaging apps and social media.'
        : 'Renders crisp page images preserving sharp typography and diagrams.',
    complexity: pageCount && pageCount > 15 ? 'moderate' : 'fast',
    complexityNote: 'Rendered locally page by page with PDF.js.',
    warnings: pageCount && pageCount > 25 ? [`This PDF has ${pageCount} pages; exporting all pages may take a minute.`] : [],
    actionKind: 'apply',
    actionLabel: 'Use recommendation',
    patch: { targetFormat: fallback },
  };
}

// ── AUDIO ────────────────────────────────────────────────────────────────────

export interface AudioAssistantPatch {
  outputFormat: AudioOutputFormat;
  bitrateKbps?: AudioBitrateKbps;
  sampleRate?: AudioSampleRate;
  channels?: AudioChannelMode;
}

export const AUDIO_GOALS: SmartAssistantGoalOption[] = [
  { id: 'reduce-size', label: 'Reduce file size', description: 'Smaller file for sharing or storage' },
  { id: 'quality', label: 'Preserve audio quality', description: 'Lossless studio fidelity' },
  { id: 'compatibility', label: 'Improve compatibility', description: 'Plays on any device or car stereo' },
  { id: 'editing', label: 'Prepare for editing', description: 'Uncompressed PCM waveform' },
  { id: 'multi', label: 'Convert to multiple formats', description: 'Export MP3, WAV, OGG, FLAC together' },
];

export function getAudioRecommendation(
  inputFormat: AudioInputFormat,
  fileSize: number,
  goalId: string,
  meta?: AudioMetadata
): SmartAssistantRecommendation<AudioAssistantPatch> {
  const mb = fileSize / (1024 * 1024);
  const durationMin = meta?.durationSec ? meta.durationSec / 60 : undefined;
  const isLong = mb > 40 || (durationMin !== undefined && durationMin > 15);
  const isLossySource = inputFormat === 'mp3' || inputFormat === 'ogg' || inputFormat === 'aac' || inputFormat === 'm4a';

  if (goalId === 'multi') {
    return {
      goal: goalId,
      outputFormat: 'multi',
      outputLabel: 'MP3 + WAV + OGG + FLAC',
      suggestedSettingsLabel: 'Sequential FFmpeg export · ZIP bundle',
      reason:
        'Reuses the single local FFmpeg.wasm worker to generate every selected format in sequence without overloading browser RAM.',
      complexity: isLong ? 'heavy' : 'moderate',
      complexityNote: 'Jobs execute sequentially so memory stays stable.',
      warnings: isLong ? ['Large track detected — exporting multiple formats will take longer in WebAssembly.'] : [],
      actionKind: 'multi-export',
      actionLabel: 'Open multi-format export',
    };
  }

  if (goalId === 'editing') {
    return {
      goal: goalId,
      outputFormat: 'wav',
      outputLabel: 'WAV',
      suggestedSettingsLabel: '16-bit PCM · Original sample rate',
      reason:
        'Uncompressed WAV loads instantaneously in DAWs and video editors with zero decoding overhead or further generation loss.',
      complexity: 'fast',
      complexityNote: 'PCM encoding is fast in WebAssembly.',
      warnings: isLossySource
        ? [
            `Converting ${inputFormat.toUpperCase()} to WAV creates a much larger file and cannot restore audio detail lost during original compression.`,
          ]
        : ['Uncompressed WAV files are significantly larger than MP3, OGG, or FLAC.'],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { outputFormat: 'wav', sampleRate: 'original', channels: 'original' },
    };
  }

  if (goalId === 'quality') {
    return {
      goal: goalId,
      outputFormat: 'flac',
      outputLabel: 'FLAC',
      suggestedSettingsLabel: 'Lossless compression (level 5)',
      reason:
        'FLAC preserves 100% of decoded audio samples with roughly 30–50% smaller files than uncompressed WAV.',
      complexity: isLong ? 'moderate' : 'fast',
      complexityNote: isLong ? 'Larger tracks take slightly longer to compress losslessly.' : 'Fast local FLAC encoding.',
      warnings: isLossySource
        ? [
            `Your source is ${inputFormat.toUpperCase()} (lossy). FLAC prevents additional loss, but cannot recreate frequencies removed earlier.`,
          ]
        : [],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { outputFormat: 'flac', sampleRate: 'original', channels: 'original' },
    };
  }

  if (goalId === 'reduce-size') {
    const lowBitrate: AudioBitrateKbps = meta?.bitrateKbps && meta.bitrateKbps <= 128 ? 96 : 128;
    const isLikelySmallAlready = isLossySource && meta?.bitrateKbps !== undefined && meta.bitrateKbps <= 96;
    return {
      goal: goalId,
      outputFormat: inputFormat === 'ogg' ? 'mp3' : 'mp3',
      outputLabel: 'MP3',
      suggestedSettingsLabel: `${lowBitrate} kbps · 44.1 kHz`,
      reason:
        inputFormat === 'wav' || inputFormat === 'flac'
          ? `Compressing lossless ${inputFormat.toUpperCase()} to ${lowBitrate} kbps MP3 typically reduces file size dramatically while staying clean for casual listening and sharing.`
          : `Re-encoding at ${lowBitrate} kbps reduces bitrate compared to higher-bitrate sources while keeping broad device compatibility.`,
      complexity: isLong ? 'moderate' : 'fast',
      complexityNote: 'Single-threaded libmp3lame runs locally in a Web Worker.',
      warnings: isLikelySmallAlready
        ? ['Source already uses a low bitrate — re-encoding may reduce clarity without saving much space.']
        : ['Actual output size depends on track length and audio complexity.'],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { outputFormat: 'mp3', bitrateKbps: lowBitrate, sampleRate: 44100, channels: 'original' },
    };
  }

  // Default: compatibility
  const recBitrate: AudioBitrateKbps =
    inputFormat === 'wav' || inputFormat === 'flac' ? 192 : 192;
  return {
    goal: goalId,
    outputFormat: 'mp3',
    outputLabel: 'MP3',
    suggestedSettingsLabel: `${recBitrate} kbps · Original sample rate`,
    reason:
      'MP3 plays reliably across every phone, browser, smart TV, car stereo, and messaging app worldwide.',
    complexity: isLong ? 'moderate' : 'fast',
    complexityNote: 'Processed locally via FFmpeg.wasm.',
    warnings:
      inputFormat === 'mp3'
        ? ['This file is already MP3. Re-encoding is only needed if you want to lower bitrate, sample rate, or switch to mono.']
        : [],
    actionKind: 'apply',
    actionLabel: 'Use recommendation',
    patch: { outputFormat: 'mp3', bitrateKbps: recBitrate, sampleRate: 'original', channels: 'original' },
  };
}

// ── VIDEO ────────────────────────────────────────────────────────────────────

export interface VideoAssistantPatch {
  outputFormat: VideoOutputFormat;
  resolution?: VideoResolutionPreset;
  quality?: VideoQualityPreset;
  audioMode?: VideoAudioMode;
  gifDurationSec?: number;
  gifWidth?: 320 | 480 | 640 | 800;
  gifFps?: 8 | 10 | 12 | 15;
}

export const VIDEO_GOALS: SmartAssistantGoalOption[] = [
  { id: 'reduce-size', label: 'Reduce file size', description: 'Smaller clip with balanced clarity' },
  { id: 'quality', label: 'Preserve visual quality', description: 'Minimal compression artifacts' },
  { id: 'web', label: 'Convert for web playback', description: 'Lightweight embeddable WEBM' },
  { id: 'compatibility', label: 'Improve device compatibility', description: 'Universal H.264/AAC MP4' },
  { id: 'extract-audio', label: 'Extract audio', description: 'Save soundtrack as MP3' },
  { id: 'gif', label: 'Create animated GIF', description: 'Looping silent clip from segment' },
  { id: 'multi', label: 'Convert to multiple formats', description: 'Export MP4, WEBM, GIF together' },
];

export function getVideoRecommendation(
  inputFormat: VideoInputFormat,
  fileSize: number,
  goalId: string,
  meta?: VideoMetadata
): SmartAssistantRecommendation<VideoAssistantPatch> {
  const mb = fileSize / (1024 * 1024);
  const h = meta?.height;
  const is4k = h !== undefined && h >= 1800;
  const isFullHd = h !== undefined && h >= 1000 && h < 1800;
  const isLarge = mb > 80;
  const isVeryLarge = mb > 250;

  if (goalId === 'multi') {
    return {
      goal: goalId,
      outputFormat: 'multi',
      outputLabel: 'MP4 + WEBM + GIF',
      suggestedSettingsLabel: 'Sequential FFmpeg export · ZIP bundle',
      reason:
        'Generates each selected format one at a time on the shared FFmpeg.wasm worker and bundles successful outputs into a ZIP archive.',
      complexity: 'heavy',
      complexityNote: 'Running multiple video encodes sequentially may take several minutes on longer clips.',
      warnings: isLarge
        ? [`Large source (${mb.toFixed(0)} MB) — consider shorter resolution presets or exporting one format at a time.`]
        : [],
      actionKind: 'multi-export',
      actionLabel: 'Open multi-format export',
    };
  }

  if (goalId === 'extract-audio') {
    const warnings: string[] = [];
    if (meta?.hasAudio === false) {
      warnings.push('No audio track was detected in this video. Extraction will fail if the clip is silent.');
    }
    return {
      goal: goalId,
      outputFormat: 'mp3',
      outputLabel: 'MP3 Audio',
      suggestedSettingsLabel: '192 kbps stereo MP3 (video stripped)',
      reason:
        'Strips the video stream locally and encodes only the audio soundtrack as a compact, widely playable MP3 file.',
      complexity: isVeryLarge ? 'moderate' : 'fast',
      complexityNote: 'Much faster than transcoding video because only the audio stream is re-encoded.',
      warnings,
      actionKind: 'extract-audio',
      actionLabel: 'Extract MP3 audio',
    };
  }

  if (goalId === 'gif') {
    const warnings = [
      'GIFs use per-frame palettes without inter-frame video compression, so keep duration short (3–6 s) and width ≤ 480 px.',
    ];
    if (meta?.durationSec && meta.durationSec > 15) {
      warnings.push(`Source is ${Math.round(meta.durationSec)}s long — only the selected clip window will be turned into a GIF.`);
    }
    return {
      goal: goalId,
      outputFormat: 'gif',
      outputLabel: 'GIF',
      suggestedSettingsLabel: '480 px wide · 10 FPS · 5s clip',
      reason:
        'Uses two-pass palette generation for clean gradients and smooth looping compatible with chats, docs, and READMEs.',
      complexity: 'moderate',
      complexityNote: '2-pass palette GIF encoding runs locally in WebAssembly.',
      warnings,
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: {
        outputFormat: 'gif',
        gifWidth: 480,
        gifFps: 10,
        gifDurationSec: meta?.durationSec ? Math.max(1, Math.min(5, Math.floor(meta.durationSec))) : 5,
      },
    };
  }

  if (goalId === 'reduce-size') {
    const targetRes: VideoResolutionPreset = is4k
      ? '1080p'
      : isFullHd || mb > 40
      ? '720p'
      : 'original';
    const warnings: string[] = [
      'Exact final file size depends on motion, frame rate, and scene complexity.',
    ];
    if (isVeryLarge || is4k) {
      warnings.push(
        `Large${is4k ? ' 4K' : ''} video (${mb.toFixed(0)} MB): single-threaded browser transcoding may take significant time and RAM.`
      );
    }
    return {
      goal: goalId,
      outputFormat: 'mp4',
      outputLabel: 'MP4 (H.264)',
      suggestedSettingsLabel: `${targetRes === 'original' ? 'Original resolution' : targetRes} · Smallest File (CRF 29)`,
      reason: is4k
        ? 'Downscaling 4K to 1080p with CRF 29 H.264 typically cuts file size dramatically while remaining sharp on laptops and phones.'
        : targetRes === '720p'
        ? 'Downscaling to 720p with compact H.264 settings balances strong size savings with clean playback.'
        : 'Re-encoding with compact H.264 (CRF 29) reduces bitrate while keeping original dimensions intact.',
      complexity: isVeryLarge || is4k ? 'heavy' : 'moderate',
      complexityNote: 'Runs in a background Web Worker so the page stays responsive.',
      warnings,
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { outputFormat: 'mp4', resolution: targetRes, quality: 'smaller', audioMode: 'keep' },
    };
  }

  if (goalId === 'web') {
    return {
      goal: goalId,
      outputFormat: 'webm',
      outputLabel: 'WEBM (VP8)',
      suggestedSettingsLabel: `${is4k ? '1080p' : 'Original resolution'} · Balanced`,
      reason:
        'WEBM (VP8 + Vorbis) is an open, royalty-free container built for lightweight HTML5 `<video>` embeds across modern browsers.',
      complexity: isVeryLarge || is4k ? 'heavy' : 'moderate',
      complexityNote: 'VP8 real-time preset balances encoding speed with visual quality.',
      warnings: isLarge
        ? ['Large files take longer in single-threaded WebAssembly; consider lowering resolution to 720p for faster export.']
        : [],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: {
        outputFormat: 'webm',
        resolution: is4k ? '1080p' : 'original',
        quality: 'balanced',
        audioMode: 'keep',
      },
    };
  }

  if (goalId === 'quality') {
    return {
      goal: goalId,
      outputFormat: 'mp4',
      outputLabel: 'MP4 (H.264)',
      suggestedSettingsLabel: 'Original resolution · Maximum Quality (CRF 20)',
      reason:
        'Uses conservative CRF 20 H.264 encoding at your original resolution to preserve fine detail and avoid visible blockiness.',
      complexity: isLarge || is4k ? 'heavy' : 'moderate',
      complexityNote: 'Higher quality produces larger files and takes longer than Smaller mode.',
      warnings:
        inputFormat === 'mp4'
          ? ['Source is already MP4. Re-encoding with lossy compression will not improve quality beyond the original.']
          : [],
      actionKind: 'apply',
      actionLabel: 'Use recommendation',
      patch: { outputFormat: 'mp4', resolution: 'original', quality: 'high', audioMode: 'keep' },
    };
  }

  // Default: compatibility
  return {
    goal: goalId,
    outputFormat: 'mp4',
    outputLabel: 'MP4 (H.264 + AAC)',
    suggestedSettingsLabel: `${is4k ? '1080p' : 'Original resolution'} · Balanced (CRF 24)`,
    reason:
      'H.264 + AAC MP4 with yuv420p and faststart plays natively on iPhone, Android, Windows, macOS, browsers, and messaging apps.',
    complexity: isLarge || is4k ? 'heavy' : 'moderate',
    complexityNote: 'Even dimensions are guaranteed automatically for H.264 playback.',
    warnings:
      inputFormat === 'mkv' || inputFormat === 'avi'
        ? [`${inputFormat.toUpperCase()} is poorly supported on phones and browsers; MP4 solves playback compatibility.`]
        : [],
    actionKind: 'apply',
    actionLabel: 'Use recommendation',
    patch: { outputFormat: 'mp4', resolution: 'original', quality: 'balanced', audioMode: 'keep' },
  };
}

// ── ARCHIVES ─────────────────────────────────────────────────────────────────

export interface ArchiveAssistantPatch {
  action: 'inspect' | 'extract-all' | 'extract-selected' | 'create-zip';
  compressionLevel?: number;
}

export const ARCHIVE_INSPECT_GOALS: SmartAssistantGoalOption[] = [
  { id: 'inspect', label: 'Inspect archive safely', description: 'Review folders, sizes, and safety flags' },
  { id: 'extract-all', label: 'Extract everything safe', description: 'Unpack all non-blocked files at once' },
  { id: 'extract-selected', label: 'Extract selected files', description: 'Unpack only the files you checked' },
];

export const ARCHIVE_CREATE_GOALS: SmartAssistantGoalOption[] = [
  { id: 'create-zip', label: 'Create ZIP archive', description: 'Bundle files with balanced DEFLATE compression' },
  { id: 'store-fast', label: 'Store quickly (already compressed)', description: 'Skip re-compression for photos, video, or PDFs' },
];

export interface ArchiveInspectSummary {
  fileCount: number;
  directoryCount: number;
  suspiciousCount: number;
  dangerousCount: number;
  oversizedCount: number;
  duplicateCount: number;
  zipBombWarning: boolean;
  totalUncompressedBytes: number;
  selectedCount: number;
}

export function getArchiveInspectRecommendation(
  summary: ArchiveInspectSummary,
  goalId: string
): SmartAssistantRecommendation<ArchiveAssistantPatch> {
  const warnings: string[] = [];
  if (summary.suspiciousCount > 0) {
    warnings.push(
      `${summary.suspiciousCount} unsafe ${summary.suspiciousCount === 1 ? 'entry is' : 'entries are'} blocked from extraction.`
    );
  }
  if (summary.oversizedCount > 0) {
    warnings.push(
      `${summary.oversizedCount} ${summary.oversizedCount === 1 ? 'file exceeds' : 'files exceed'} the 100 MB single-file browser limit.`
    );
  }
  if (summary.dangerousCount > 0) {
    warnings.push(
      `${summary.dangerousCount} executable/script ${summary.dangerousCount === 1 ? 'file was' : 'files were'} unchecked by default.`
    );
  }
  if (summary.duplicateCount > 0) {
    warnings.push(`${summary.duplicateCount} duplicate path(s) detected inside this archive.`);
  }
  if (summary.zipBombWarning) {
    warnings.push('Very high compression ratio or expanded size detected — extract selectively.');
  }

  const isHeavy =
    summary.totalUncompressedBytes > 100 * 1024 * 1024 || summary.fileCount > 300;

  if (goalId === 'extract-all') {
    return {
      goal: goalId,
      outputFormat: 'files',
      outputLabel: 'Extract all safe files',
      suggestedSettingsLabel: `${summary.fileCount} files · Blocked entries excluded`,
      reason:
        'Unpacks every safe entry locally in your browser without uploading data. Blocked paths and oversized files are skipped automatically.',
      complexity: isHeavy ? 'heavy' : summary.fileCount > 40 ? 'moderate' : 'fast',
      complexityNote: 'Runs in browser memory with per-file and total size caps.',
      warnings,
      actionKind: 'apply',
      actionLabel: 'Extract all safe',
      patch: { action: 'extract-all' },
    };
  }

  if (goalId === 'extract-selected') {
    return {
      goal: goalId,
      outputFormat: 'files',
      outputLabel: `Extract selected (${summary.selectedCount})`,
      suggestedSettingsLabel: 'Selective decompression · Lower RAM usage',
      reason:
        'Only decompresses the exact files you checked in the folder tree, saving time and browser memory on large archives.',
      complexity: summary.selectedCount > 100 ? 'moderate' : 'fast',
      complexityNote: 'Recommended when you only need a few items from a large ZIP.',
      warnings,
      actionKind: 'apply',
      actionLabel: summary.selectedCount > 0 ? `Extract selected (${summary.selectedCount})` : 'Review selection',
      patch: { action: 'extract-selected' },
    };
  }

  return {
    goal: goalId,
    outputFormat: 'zip',
    outputLabel: 'Inspect archive contents',
    suggestedSettingsLabel: `${summary.fileCount} files · ${summary.directoryCount} folders`,
    reason:
      'Preview the folder hierarchy, compression ratio, duplicate paths, and safety warnings before extracting anything into memory.',
    complexity: 'fast',
    complexityNote: 'Directory inspection reads headers only without full decompression.',
    warnings,
    actionKind: 'apply',
    actionLabel: 'Scroll to inspector',
    patch: { action: 'inspect' },
  };
}

export function getArchiveCreateRecommendation(
  fileCount: number,
  totalBytes: number,
  goalId: string,
  hasMostlyCompressedFiles = false
): SmartAssistantRecommendation<ArchiveAssistantPatch> {
  const isLarge = totalBytes > 50 * 1024 * 1024 || fileCount > 150;
  if (goalId === 'store-fast') {
    return {
      goal: goalId,
      outputFormat: 'zip',
      outputLabel: 'ZIP (Store)',
      suggestedSettingsLabel: 'Level 0 · Instant packaging, zero re-compression',
      reason:
        'Media formats like JPG, PNG, MP4, MP3, and PDF are already compressed. Storing skips wasted CPU time while keeping everything in one .zip bundle.',
      complexity: 'fast',
      complexityNote: 'Fastest way to package large folders locally.',
      warnings: isLarge ? ['Large archive will be assembled in browser memory.'] : [],
      actionKind: 'apply',
      actionLabel: 'Use Store mode',
      patch: { action: 'create-zip', compressionLevel: 0 },
    };
  }

  return {
    goal: goalId,
    outputFormat: 'zip',
    outputLabel: 'ZIP (DEFLATE)',
    suggestedSettingsLabel: `Level ${hasMostlyCompressedFiles ? 3 : 6} · Balanced size & speed`,
    reason: hasMostlyCompressedFiles
      ? 'Most selected files are already compressed, so a lighter DEFLATE level saves CPU time while still shrinking any text or documents.'
      : 'Creates a universally compatible .zip archive preserving Unicode filenames and relative folder structure.',
    complexity: isLarge ? 'moderate' : 'fast',
    complexityNote: 'Runs locally using JSZip with cancellation support.',
    warnings: totalBytes > 200 * 1024 * 1024 ? ['Combined size is close to the 250 MB browser recommendation.'] : [],
    actionKind: 'apply',
    actionLabel: 'Use recommended level',
    patch: { action: 'create-zip', compressionLevel: hasMostlyCompressedFiles ? 3 : 6 },
  };
}

