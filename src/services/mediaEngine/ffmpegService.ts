import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { createId } from '../../utils/fileUtils';

export type MediaEnginePhase =
  | 'idle'
  | 'loading-engine'
  | 'preparing'
  | 'converting'
  | 'finalizing';

export interface FFmpegCapabilities {
  coreVersion: string;
  license: string;
  singleThreaded: true;
  audioEncoders: string[];
  videoEncoders: string[];
  containers: string[];
}

export const VERIFIED_FFMPEG_CAPABILITIES: FFmpegCapabilities = {
  coreVersion: '0.13.0',
  license: 'GPL-2.0-or-later (@ffmpeg/core)',
  singleThreaded: true,
  audioEncoders: ['libmp3lame', 'pcm_s16le', 'libvorbis', 'libopus', 'flac', 'aac'],
  videoEncoders: ['libx264', 'libvpx', 'libvpx-vp9', 'mpeg4', 'gif'],
  containers: ['mp3', 'wav', 'ogg', 'flac', 'mp4', 'mov', 'webm', 'mkv', 'avi', 'gif'],
};

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;
let loadGeneration = 0;
let activeJobId: string | null = null;

export function isMediaEngineLoaded(): boolean {
  return Boolean(ffmpegInstance && ffmpegInstance.loaded);
}

export function isMediaEngineBusy(): boolean {
  return activeJobId !== null;
}

export function getActiveMediaJobId(): string | null {
  return activeJobId;
}

function getCoreAssetBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/ffmpeg`;
  }
  return '/ffmpeg';
}

/**
 * Lazily initializes a single-threaded FFmpeg.wasm instance inside its Web Worker,
 * loading core assets strictly from same-origin /ffmpeg/ (no third-party CDN).
 */
export async function getFFmpegInstance(
  onStatus?: (message: string) => void
): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }

  if (loadPromise) {
    return loadPromise;
  }

  const myGen = ++loadGeneration;
  loadPromise = (async () => {
    onStatus?.('Loading local media engine…');
    const { FFmpeg: FFmpegClass } = await import('@ffmpeg/ffmpeg');
    const instance = new FFmpegClass();
    const base = getCoreAssetBaseUrl();

    await instance.load({
      coreURL: `${base}/ffmpeg-core.js`,
      wasmURL: `${base}/ffmpeg-core.wasm`,
      threads: 1,
    });

    // If resetFFmpegEngine() was called while loading, terminate the orphaned worker immediately
    if (loadGeneration !== myGen) {
      try {
        instance.terminate();
      } catch {
        // Ignore already-terminated worker
      }
      throw new DOMException('Aborted', 'AbortError');
    }

    ffmpegInstance = instance;
    return instance;
  })().catch((err) => {
    if (loadGeneration === myGen) {
      ffmpegInstance = null;
      loadPromise = null;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(normalizeMediaError(err, 'engine'));
  });

  return loadPromise;
}

/**
 * Terminates the active FFmpeg worker so a stalled or cancelled conversion
 * immediately releases CPU/memory. Next job will lazily re-initialize the engine.
 */
export function resetFFmpegEngine(): void {
  loadGeneration += 1;
  try {
    ffmpegInstance?.terminate();
  } catch {
    // Ignore already-terminated worker
  }
  ffmpegInstance = null;
  loadPromise = null;
  activeJobId = null;
}

export function estimateMemoryWarning(fileSizeBytes: number, kind: 'audio' | 'video'): string | null {
  const mb = fileSizeBytes / (1024 * 1024);
  if (kind === 'video' && mb > 400) {
    return `This video is ${mb.toFixed(0)} MB. Browser-side transcoding keeps data in RAM and may run out of memory on mobile or lower-RAM devices.`;
  }
  if (kind === 'video' && mb > 180) {
    return `Large video (${mb.toFixed(0)} MB): conversion runs locally in your browser and may take several minutes depending on your device.`;
  }
  if (kind === 'audio' && mb > 150) {
    return `Large audio file (${mb.toFixed(0)} MB): processing locally may take extra time and browser memory.`;
  }
  return null;
}

export function normalizeMediaError(
  err: unknown,
  context: 'engine' | 'convert' = 'convert',
  logTail = ''
): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${msg}\n${logTail}`;

  if (
    /AbortError|aborted|terminated|cancel/i.test(msg)
  ) {
    return 'Conversion was cancelled. Your original file has not been modified.';
  }
  if (
    /out of memory|memory access out of bounds|Cannot enlarge memory|RangeError|Array buffer allocation failed/i.test(
      combined
    )
  ) {
    return 'Your browser does not have enough available memory to process this file. Try a shorter clip, lower resolution, or close unused tabs.';
  }
  if (/Invalid data found when processing input|moov atom not found|EBML header parsing failed/i.test(combined)) {
    return 'The file appears to be damaged or incomplete. Your original file has not been modified.';
  }
  if (/Output file #0 does not contain any stream|does not contain any stream|matches no streams/i.test(combined)) {
    return 'This file does not contain an audio track to extract. Your original file has not been modified.';
  }
  if (/Decoder.*not found|Encoder.*not found|Unsupported codec|Unknown decoder|Unknown encoder/i.test(combined)) {
    return 'This file uses a codec that is not supported by the local browser converter.';
  }
  if (context === 'engine') {
    if (/404|fetch|network|wasm/i.test(combined)) {
      return 'Could not load the local media processing engine (/ffmpeg/ffmpeg-core.wasm). Ensure you are connected for the initial load and try again.';
    }
    return 'The local media processing engine failed to start. Please refresh and try again.';
  }
  return 'Conversion failed. Your original file has not been modified.';
}

export interface RunFFmpegJobParams {
  inputFile: File;
  inputExt: string;
  outputExt: string;
  args: (inputPath: string, outputPath: string) => string[];
  expectedDurationSec?: number;
  signal?: AbortSignal;
  onPhase?: (phase: MediaEnginePhase, detail?: string) => void;
  onProgress?: (percent: number | null) => void;
  onLogLine?: (line: string) => void;
}

export interface RunFFmpegJobOutput {
  data: Uint8Array;
  logs: string[];
}

export async function runFFmpegJob(params: RunFFmpegJobParams): Promise<RunFFmpegJobOutput> {
  if (activeJobId !== null) {
    throw new Error(
      'Another audio or video conversion is already running. Please wait for it to finish or cancel it first.'
    );
  }

  const jobId = createId('ffjob');
  activeJobId = jobId;
  const cleanInExt = params.inputExt.replace(/^\./, '').toLowerCase() || 'bin';
  const cleanOutExt = params.outputExt.replace(/^\./, '').toLowerCase() || 'bin';
  const inputPath = `in_${jobId}.${cleanInExt}`;
  const outputPath = `out_${jobId}.${cleanOutExt}`;
  const logs: string[] = [];

  let ff: FFmpeg | null = null;
  let lastProgressAt = 0;

  const logHandler = ({ message }: { type: string; message: string }) => {
    if (!message) return;
    if (logs.length > 160) logs.shift();
    logs.push(message);
    params.onLogLine?.(message);
  };

  const progressHandler = ({ progress, time }: { progress: number; time: number }) => {
    const now = Date.now();
    if (now - lastProgressAt < 80) return;
    lastProgressAt = now;

    if (params.expectedDurationSec && params.expectedDurationSec > 0 && time > 0) {
      const sec = time / 1_000_000;
      const pct = Math.min(99, Math.max(1, Math.round((sec / params.expectedDurationSec) * 100)));
      params.onProgress?.(pct);
      return;
    }
    if (Number.isFinite(progress) && progress > 0 && progress <= 1.05) {
      params.onProgress?.(Math.min(99, Math.max(1, Math.round(progress * 100))));
      return;
    }
    params.onProgress?.(null);
  };

  try {
    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    params.onPhase?.('loading-engine', 'Loading local media engine (first run downloads ~34 MB locally)…');
    let abortDuringLoad: (() => void) | null = null;
    const onLoadAbort = () => {
      resetFFmpegEngine();
    };
    if (params.signal) {
      params.signal.addEventListener('abort', onLoadAbort, { once: true });
      abortDuringLoad = onLoadAbort;
    }
    try {
      ff = await getFFmpegInstance((msg) => params.onPhase?.('loading-engine', msg));
    } finally {
      if (params.signal && abortDuringLoad) {
        params.signal.removeEventListener('abort', abortDuringLoad);
      }
    }

    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    ff.on('log', logHandler);
    ff.on('progress', progressHandler);

    params.onPhase?.('preparing', 'Preparing file in browser memory…');
    params.onProgress?.(null);

    // Scope input buffer so it becomes GC-eligible immediately after copying into WASM FS
    {
      const inputBytes = new Uint8Array(await params.inputFile.arrayBuffer());
      if (inputBytes.byteLength === 0) {
        throw new Error('The selected file is empty (0 bytes).');
      }
      await ff.writeFile(inputPath, inputBytes);
    }

    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    params.onPhase?.('converting', 'Converting locally…');
    const cmdArgs = params.args(inputPath, outputPath);
    const exitCode = await ff.exec(cmdArgs, -1, { signal: params.signal });

    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (exitCode !== 0) {
      const tail = logs.slice(-24).join('\n');
      throw new Error(normalizeMediaError(new Error(`FFmpeg exit code ${exitCode}`), 'convert', tail));
    }

    params.onPhase?.('finalizing', 'Verifying output file…');
    const rawOut = await ff.readFile(outputPath);
    const data =
      typeof rawOut === 'string' ? new TextEncoder().encode(rawOut) : new Uint8Array(rawOut);

    if (!data || data.byteLength === 0) {
      throw new Error('Conversion produced an empty output file. Your original file has not been modified.');
    }

    params.onProgress?.(100);
    return { data, logs };
  } catch (err) {
    if (params.signal?.aborted) {
      resetFFmpegEngine();
      throw new Error('Conversion was cancelled. Your original file has not been modified.');
    }
    const tail = logs.slice(-24).join('\n');
    const normalized =
      err instanceof Error &&
      /^(Your browser|The file appears|This file (uses|does not)|Conversion was cancelled|Could not load|The local media|Conversion failed|Another audio)/i.test(
        err.message
      )
        ? err.message
        : normalizeMediaError(err, 'convert', tail);
    throw new Error(normalized);
  } finally {
    if (ff) {
      ff.off('log', logHandler);
      ff.off('progress', progressHandler);
      try {
        await ff.deleteFile(inputPath);
      } catch {
        // Ignore cleanup errors
      }
      try {
        await ff.deleteFile(outputPath);
      } catch {
        // Ignore cleanup errors
      }
    }
    if (activeJobId === jobId) {
      activeJobId = null;
    }
  }
}

export interface ParsedFFmpegProbe {
  durationSec?: number;
  bitrateKbps?: number;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  fps?: number;
  sampleRate?: number;
  channels?: number;
  hasAudio: boolean;
  probeSkippedReason?: string;
}

export function parseFFmpegProbeLogs(logs: string[]): ParsedFFmpegProbe {
  const joined = logs.join('\n');
  const out: ParsedFFmpegProbe = { hasAudio: false };

  const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i.exec(joined);
  if (durMatch) {
    out.durationSec =
      parseInt(durMatch[1], 10) * 3600 +
      parseInt(durMatch[2], 10) * 60 +
      parseFloat(durMatch[3]);
  }

  const brMatch = /bitrate:\s*(\d+)\s*kb\/s/i.exec(joined);
  if (brMatch) {
    out.bitrateKbps = parseInt(brMatch[1], 10);
  }

  const videoMatch = /Stream\s+#\d+:\d+[^\n]*?Video:\s*([a-zA-Z0-9_]+)[^\n]*?(\d{2,5})x(\d{2,5})([^\n]*)/i.exec(
    joined
  );
  if (videoMatch) {
    out.videoCodec = videoMatch[1].toUpperCase();
    out.width = parseInt(videoMatch[2], 10);
    out.height = parseInt(videoMatch[3], 10);
    const fpsMatch = /(\d+(?:\.\d+)?)\s*fps/i.exec(videoMatch[4]);
    if (fpsMatch) out.fps = Math.round(parseFloat(fpsMatch[1]) * 100) / 100;
  }

  const audioMatch = /Stream\s+#\d+:\d+[^\n]*?Audio:\s*([a-zA-Z0-9_]+)([^\n]*)/i.exec(joined);
  if (audioMatch) {
    out.hasAudio = true;
    out.audioCodec = audioMatch[1].toUpperCase();
    const srMatch = /(\d+)\s*Hz/i.exec(audioMatch[2]);
    if (srMatch) out.sampleRate = parseInt(srMatch[1], 10);
    if (/\bmono\b/i.test(audioMatch[2])) out.channels = 1;
    else if (/\bstereo\b/i.test(audioMatch[2])) out.channels = 2;
    else {
      const chMatch = /(\d+)\s*channels?/i.exec(audioMatch[2]);
      if (chMatch) out.channels = parseInt(chMatch[1], 10);
    }
  }

  return out;
}

/**
 * Probes stream codec, duration, resolution, FPS, sample rate, and channels using FFmpeg.
 * Runs quickly (-i without output) and safely ignores the expected exit code 1.
 */
export const MAX_PROBE_FILE_BYTES = 128 * 1024 * 1024;

export async function probeFileWithFFmpeg(
  file: File,
  ext: string
): Promise<ParsedFFmpegProbe> {
  if (activeJobId !== null) {
    return { hasAudio: false };
  }
  // Avoid silently slicing large MP4/MOV files (trailing moov atoms would be lost).
  if (file.size > MAX_PROBE_FILE_BYTES) {
    return {
      hasAudio: false,
      probeSkippedReason: `Codec pre-inspection skipped for large file (${(file.size / (1024 * 1024)).toFixed(0)} MB) to avoid excessive memory usage. Full details will be read during conversion.`,
    };
  }
  const jobId = createId('ffprobe');
  activeJobId = jobId;
  const inputPath = `probe_${jobId}.${ext.replace(/^\./, '').toLowerCase() || 'bin'}`;
  const logs: string[] = [];
  let ff: FFmpeg | null = null;

  const logHandler = ({ message }: { type: string; message: string }) => {
    if (message && logs.length < 160) logs.push(message);
  };

  try {
    ff = await getFFmpegInstance();
    ff.on('log', logHandler);
    {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await ff.writeFile(inputPath, bytes);
    }
    await ff.exec(['-i', inputPath, '-hide_banner']);
  } catch {
    // Expected: FFmpeg exits non-zero when no output file is passed
  } finally {
    if (ff) {
      ff.off('log', logHandler);
      try {
        await ff.deleteFile(inputPath);
      } catch {
        // Ignore cleanup
      }
    }
    if (activeJobId === jobId) {
      activeJobId = null;
    }
  }

  return parseFFmpegProbeLogs(logs);
}
