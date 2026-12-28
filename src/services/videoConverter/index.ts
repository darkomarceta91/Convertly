import { buildOutputFilename, getExtension } from '../../utils/fileUtils';
import {
  MediaEnginePhase,
  runFFmpegJob,
} from '../mediaEngine/ffmpegService';
import {
  VideoConversionOptions,
  VideoConversionResult,
  detectVideoInputFormat,
  getResolutionMaxHeight,
  getVideoFormatMeta,
} from './types';

export * from './types';

function buildTransformFilters(options: VideoConversionOptions): string[] {
  const filters: string[] = [];
  const rotation = options.rotation ?? 0;
  if (rotation === 90) {
    filters.push('transpose=1');
  } else if (rotation === 180) {
    filters.push('hflip', 'vflip');
  } else if (rotation === 270) {
    filters.push('transpose=2');
  }
  // Apply flips after rotation to match CSS `scale(fx, fy) rotate(Rdeg)` preview order.
  if (options.flipHorizontal) {
    filters.push('hflip');
  }
  if (options.flipVertical) {
    filters.push('vflip');
  }
  return filters;
}

export function buildVideoFFmpegArgs(
  inputPath: string,
  outputPath: string,
  options: VideoConversionOptions,
  sourceHeight?: number,
  sourceWidth?: number,
  sourceHasAudio?: boolean
): string[] {
  const transformFilters = buildTransformFilters(options);
  const rotation = options.rotation ?? 0;
  const isSideways = rotation === 90 || rotation === 270;
  const effectiveSourceHeight = isSideways ? sourceWidth : sourceHeight;

  if (options.outputFormat === 'gif') {
    const start = Math.max(0, Number.isFinite(options.gifStartSec) ? options.gifStartSec : 0);
    const duration = Math.max(0.5, Math.min(30, Number.isFinite(options.gifDurationSec) ? options.gifDurationSec : 5));
    const fps = options.gifFps || 10;
    const width = options.gifWidth || 480;
    const gifStages: string[] = [
      ...transformFilters,
      `fps=${fps}`,
      `scale='min(iw,${width})':-1:flags=lanczos`,
    ];
    if (options.reverse) {
      gifStages.push('reverse');
    }
    // Never upscale beyond source width when scaling for GIF
    const filter =
      `${gifStages.join(',')},` +
      `split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;

    return [
      '-ss',
      start.toFixed(2),
      '-t',
      duration.toFixed(2),
      '-i',
      inputPath,
      '-vf',
      filter,
      '-loop',
      '0',
      outputPath,
    ];
  }

  const args: string[] = ['-i', inputPath];

  // Video filter: rotate/flip first, then scale without upscaling (using rotated height)
  // and always guarantee even dimensions for MP4 (libx264 with yuv420p fails on odd width/height).
  const targetMaxH = getResolutionMaxHeight(options.resolution);
  const filters: string[] = [...transformFilters];
  if (targetMaxH !== null && (!effectiveSourceHeight || effectiveSourceHeight > targetMaxH)) {
    // scale=-2:'min(ih,TARGET)' guarantees even width; trunc(min(ih,TARGET)/2)*2 guarantees even height too.
    if (options.outputFormat === 'mp4') {
      filters.push(`scale=-2:'trunc(min(ih,${targetMaxH})/2)*2'`);
    } else {
      filters.push(`scale=-2:'min(ih,${targetMaxH})'`);
    }
  } else if (options.outputFormat === 'mp4') {
    filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  }
  if (options.fps !== 'original') {
    filters.push(`fps=${options.fps}`);
  }
  // Reverse after scaling/fps to minimize frame buffering in single-threaded WASM RAM.
  if (options.reverse) {
    filters.push('reverse');
  }
  if (filters.length > 0) {
    args.push('-vf', filters.join(','));
  }

  const dropAudio = options.audioMode === 'remove' || (options.reverse && sourceHasAudio === false);
  const reverseAudio = Boolean(options.reverse) && !dropAudio;

  if (options.outputFormat === 'mp4') {
    const crf =
      options.quality === 'high' ? '20' : options.quality === 'smaller' ? '29' : '24';
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      crf,
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart'
    );
    if (dropAudio) {
      args.push('-an');
    } else {
      if (reverseAudio) {
        args.push('-af', 'areverse');
      }
      args.push('-c:a', 'aac', '-b:a', options.quality === 'smaller' ? '96k' : '128k');
    }
  } else if (options.outputFormat === 'webm') {
    const crf =
      options.quality === 'high' ? '22' : options.quality === 'smaller' ? '36' : '28';
    const vBitrate =
      options.quality === 'high' ? '2M' : options.quality === 'smaller' ? '700k' : '1.2M';
    args.push(
      '-c:v',
      'libvpx',
      '-crf',
      crf,
      '-b:v',
      vBitrate,
      '-deadline',
      'realtime',
      '-cpu-used',
      '5'
    );
    if (dropAudio) {
      args.push('-an');
    } else {
      if (reverseAudio) {
        args.push('-af', 'areverse');
      }
      args.push('-c:a', 'libvorbis', '-b:a', options.quality === 'smaller' ? '96k' : '128k');
    }
  }

  args.push(outputPath);
  return args;
}

export async function convertVideoFile(
  file: File,
  options: VideoConversionOptions,
  callbacks: {
    sourceDurationSec?: number;
    sourceWidth?: number;
    sourceHeight?: number;
    sourceHasAudio?: boolean;
    signal?: AbortSignal;
    onPhase?: (phase: MediaEnginePhase, detail?: string) => void;
    onProgress?: (percent: number | null) => void;
  } = {}
): Promise<VideoConversionResult> {
  if (!file || file.size === 0) {
    throw new Error('The selected video file is empty (0 bytes).');
  }

  const detected = detectVideoInputFormat(file.name, file.type);
  if (!detected) {
    throw new Error('This video format is not supported.');
  }

  const meta = getVideoFormatMeta(options.outputFormat);
  const inputExt = getExtension(file.name) || detected;
  const expectedDurationSec =
    options.outputFormat === 'gif'
      ? Math.max(0.5, Math.min(options.gifDurationSec, callbacks.sourceDurationSec ?? options.gifDurationSec))
      : callbacks.sourceDurationSec;

  const runWithAudioFlag = (hasAudioFlag: boolean | undefined) =>
    runFFmpegJob({
      inputFile: file,
      inputExt,
      outputExt: meta.extension,
      expectedDurationSec,
      signal: callbacks.signal,
      onPhase: callbacks.onPhase,
      onProgress: callbacks.onProgress,
      args: (inPath, outPath) =>
        buildVideoFFmpegArgs(
          inPath,
          outPath,
          options,
          callbacks.sourceHeight,
          callbacks.sourceWidth,
          hasAudioFlag
        ),
    });

  let jobOutput: Awaited<ReturnType<typeof runFFmpegJob>>;
  try {
    jobOutput = await runWithAudioFlag(callbacks.sourceHasAudio);
  } catch (err) {
    const canRetrySilent =
      !callbacks.signal?.aborted &&
      options.outputFormat !== 'gif' &&
      Boolean(options.reverse) &&
      options.audioMode === 'keep' &&
      callbacks.sourceHasAudio === undefined &&
      err instanceof Error &&
      /does not contain any stream|matches no streams|Conversion failed/i.test(err.message);
    if (!canRetrySilent) {
      throw err;
    }
    // Retry without audio reverse if the unprobed source clip had no audio stream.
    jobOutput = await runWithAudioFlag(false);
  }

  const blob = new Blob([jobOutput.data as Uint8Array<ArrayBuffer>], { type: meta.mimeType });

  if (blob.size === 0) {
    throw new Error('Conversion produced an empty video file.');
  }

  return {
    filename: buildOutputFilename(file.name, meta.extension),
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: meta.mimeType,
    format: meta.label,
  };
}

/**
 * Strips the video stream and extracts audio as a real 192 kbps MP3 file
 * using the shared single-threaded FFmpeg.wasm worker.
 */
export async function extractAudioFromVideo(
  file: File,
  callbacks: {
    sourceDurationSec?: number;
    bitrateKbps?: number;
    signal?: AbortSignal;
    onPhase?: (phase: MediaEnginePhase, detail?: string) => void;
    onProgress?: (percent: number | null) => void;
  } = {}
): Promise<VideoConversionResult> {
  if (!file || file.size === 0) {
    throw new Error('The selected video file is empty (0 bytes).');
  }
  const detected = detectVideoInputFormat(file.name, file.type);
  if (!detected) {
    throw new Error('This video format is not supported.');
  }

  const inputExt = getExtension(file.name) || detected;
  const bitrate = callbacks.bitrateKbps ?? 192;

  const { data } = await runFFmpegJob({
    inputFile: file,
    inputExt,
    outputExt: 'mp3',
    expectedDurationSec: callbacks.sourceDurationSec,
    signal: callbacks.signal,
    onPhase: callbacks.onPhase,
    onProgress: callbacks.onProgress,
    args: (inPath, outPath) => [
      '-i',
      inPath,
      '-vn',
      '-c:a',
      'libmp3lame',
      '-b:a',
      `${bitrate}k`,
      outPath,
    ],
  });

  const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' });
  if (blob.size === 0) {
    throw new Error('No audio track could be extracted from this video.');
  }

  return {
    filename: buildOutputFilename(file.name, 'mp3'),
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: 'audio/mpeg',
    format: 'MP3',
  };
}
