import { buildOutputFilename, getExtension } from '../../utils/fileUtils';
import {
  MediaEnginePhase,
  runFFmpegJob,
} from '../mediaEngine/ffmpegService';
import {
  AudioConversionOptions,
  AudioConversionResult,
  detectAudioInputFormat,
  getAudioFormatMeta,
} from './types';

export * from './types';

export function buildAudioFFmpegArgs(
  inputPath: string,
  outputPath: string,
  options: AudioConversionOptions
): string[] {
  const meta = getAudioFormatMeta(options.outputFormat);
  const args: string[] = ['-i', inputPath, '-vn'];

  if (options.sampleRate !== 'original') {
    args.push('-ar', String(options.sampleRate));
  }

  if (options.channels === 'mono') {
    args.push('-ac', '1');
  } else if (options.channels === 'stereo') {
    args.push('-ac', '2');
  }

  if (options.outputFormat === 'mp3') {
    args.push('-c:a', meta.encoder, '-b:a', `${options.bitrateKbps}k`);
  } else if (options.outputFormat === 'ogg') {
    args.push('-c:a', meta.encoder, '-b:a', `${options.bitrateKbps}k`);
  } else if (options.outputFormat === 'wav') {
    args.push('-c:a', meta.encoder);
  } else if (options.outputFormat === 'flac') {
    args.push('-c:a', meta.encoder, '-compression_level', '5');
  }

  args.push(outputPath);
  return args;
}

export async function convertAudioFile(
  file: File,
  options: AudioConversionOptions,
  callbacks: {
    expectedDurationSec?: number;
    signal?: AbortSignal;
    onPhase?: (phase: MediaEnginePhase, detail?: string) => void;
    onProgress?: (percent: number | null) => void;
  } = {}
): Promise<AudioConversionResult> {
  if (!file || file.size === 0) {
    throw new Error('The selected audio file is empty (0 bytes).');
  }

  const detected = detectAudioInputFormat(file.name, file.type);
  if (!detected) {
    throw new Error('This audio format is not supported.');
  }

  const meta = getAudioFormatMeta(options.outputFormat);
  const inputExt = getExtension(file.name) || detected;

  const { data } = await runFFmpegJob({
    inputFile: file,
    inputExt,
    outputExt: meta.extension,
    expectedDurationSec: callbacks.expectedDurationSec,
    signal: callbacks.signal,
    onPhase: callbacks.onPhase,
    onProgress: callbacks.onProgress,
    args: (inPath, outPath) => buildAudioFFmpegArgs(inPath, outPath, options),
  });

  const blob = new Blob(
    [data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer],
    { type: meta.mimeType }
  );

  if (blob.size === 0) {
    throw new Error('Conversion produced an empty audio file.');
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
