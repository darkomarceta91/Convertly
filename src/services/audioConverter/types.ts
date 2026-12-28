export type AudioInputFormat = 'mp3' | 'wav' | 'ogg' | 'flac' | 'm4a' | 'aac';
export type AudioOutputFormat = 'mp3' | 'wav' | 'ogg' | 'flac';

export type AudioBitrateKbps = 64 | 96 | 128 | 192 | 256 | 320;
export type AudioSampleRate = 'original' | 22050 | 44100 | 48000;
export type AudioChannelMode = 'original' | 'mono' | 'stereo';

export interface AudioFormatMeta {
  id: AudioOutputFormat;
  label: string;
  extension: string;
  mimeType: string;
  encoder: string;
  supportsBitrate: boolean;
  lossless: boolean;
  description: string;
}

export const AUDIO_OUTPUT_FORMATS: AudioFormatMeta[] = [
  {
    id: 'mp3',
    label: 'MP3',
    extension: 'mp3',
    mimeType: 'audio/mpeg',
    encoder: 'libmp3lame',
    supportsBitrate: true,
    lossless: false,
    description: 'Universal compressed audio compatible with every player.',
  },
  {
    id: 'wav',
    label: 'WAV',
    extension: 'wav',
    mimeType: 'audio/wav',
    encoder: 'pcm_s16le',
    supportsBitrate: false,
    lossless: true,
    description: 'Uncompressed 16-bit PCM audio for editing and mastering.',
  },
  {
    id: 'ogg',
    label: 'OGG',
    extension: 'ogg',
    mimeType: 'audio/ogg',
    encoder: 'libvorbis',
    supportsBitrate: true,
    lossless: false,
    description: 'Open Vorbis container ideal for web and games.',
  },
  {
    id: 'flac',
    label: 'FLAC',
    extension: 'flac',
    mimeType: 'audio/flac',
    encoder: 'flac',
    supportsBitrate: false,
    lossless: true,
    description: 'Lossless compressed audio preserving studio fidelity.',
  },
];

export const AUDIO_BITRATES: AudioBitrateKbps[] = [64, 96, 128, 192, 256, 320];
export const AUDIO_SAMPLE_RATES: AudioSampleRate[] = ['original', 22050, 44100, 48000];
export const AUDIO_SUPPORTED_EXTS: AudioInputFormat[] = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'];

export const AUDIO_ACCEPT =
  '.mp3,.wav,.ogg,.flac,.m4a,.aac,audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/flac,audio/mp4,audio/aac';

export interface AudioMetadata {
  format: string;
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  bitrateKbps?: number;
  codec?: string;
  playable: boolean;
}

export interface AudioConversionOptions {
  outputFormat: AudioOutputFormat;
  bitrateKbps: AudioBitrateKbps;
  sampleRate: AudioSampleRate;
  channels: AudioChannelMode;
}

export interface AudioConversionResult {
  filename: string;
  blob: Blob;
  url: string;
  size: number;
  mimeType: string;
  format: string;
}

export function getAudioFormatMeta(format: AudioOutputFormat): AudioFormatMeta {
  return AUDIO_OUTPUT_FORMATS.find((f) => f.id === format) || AUDIO_OUTPUT_FORMATS[0];
}

export function detectAudioInputFormat(filename: string, mime?: string): AudioInputFormat | null {
  const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() || '' : '';
  if (ext === 'mp3') return 'mp3';
  if (ext === 'wav') return 'wav';
  if (ext === 'ogg' || ext === 'oga') return 'ogg';
  if (ext === 'flac') return 'flac';
  if (ext === 'm4a') return 'm4a';
  if (ext === 'aac') return 'aac';

  const m = (mime || '').toLowerCase();
  if (m === 'audio/mpeg' || m === 'audio/mp3') return 'mp3';
  if (m === 'audio/wav' || m === 'audio/x-wav' || m === 'audio/wave') return 'wav';
  if (m === 'audio/ogg') return 'ogg';
  if (m === 'audio/flac' || m === 'audio/x-flac') return 'flac';
  if (m === 'audio/mp4' || m === 'audio/x-m4a') return 'm4a';
  if (m === 'audio/aac') return 'aac';
  return null;
}
