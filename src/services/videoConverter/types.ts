export type VideoInputFormat = 'mp4' | 'webm' | 'mov' | 'mkv' | 'avi';
export type VideoOutputFormat = 'mp4' | 'webm' | 'gif';

export type VideoResolutionPreset = 'original' | '2160p' | '1080p' | '720p' | '480p' | '360p';
export type VideoQualityPreset = 'high' | 'balanced' | 'smaller';
export type VideoFpsPreset = 'original' | 60 | 30 | 24;
export type VideoAudioMode = 'keep' | 'remove';
export type VideoRotation = 0 | 90 | 180 | 270;

export interface VideoFormatMeta {
  id: VideoOutputFormat;
  label: string;
  extension: string;
  mimeType: string;
  videoCodec: string;
  audioCodec?: string;
  description: string;
}

export const VIDEO_OUTPUT_FORMATS: VideoFormatMeta[] = [
  {
    id: 'mp4',
    label: 'MP4',
    extension: 'mp4',
    mimeType: 'video/mp4',
    videoCodec: 'libx264 (H.264)',
    audioCodec: 'AAC',
    description: 'Universal playback across phones, browsers, and editors.',
  },
  {
    id: 'webm',
    label: 'WEBM',
    extension: 'webm',
    mimeType: 'video/webm',
    videoCodec: 'libvpx (VP8)',
    audioCodec: 'Vorbis',
    description: 'Open web video container suited for lightweight embeds.',
  },
  {
    id: 'gif',
    label: 'GIF',
    extension: 'gif',
    mimeType: 'image/gif',
    videoCodec: 'Animated palette GIF',
    description: 'Trimmed looping silent clip using 2-pass palette optimization.',
  },
];

export const VIDEO_RESOLUTIONS: Array<{
  id: VideoResolutionPreset;
  label: string;
  maxHeight: number | null;
}> = [
  { id: 'original', label: 'Original', maxHeight: null },
  { id: '2160p', label: '2160p (4K)', maxHeight: 2160 },
  { id: '1080p', label: '1080p', maxHeight: 1080 },
  { id: '720p', label: '720p', maxHeight: 720 },
  { id: '480p', label: '480p', maxHeight: 480 },
  { id: '360p', label: '360p', maxHeight: 360 },
];

export const VIDEO_SUPPORTED_EXTS: VideoInputFormat[] = ['mp4', 'webm', 'mov', 'mkv', 'avi'];

export const VIDEO_ACCEPT =
  '.mp4,.webm,.mov,.mkv,.avi,video/mp4,video/webm,video/quicktime,video/x-matroska,video/x-msvideo';

export interface VideoMetadata {
  format: string;
  durationSec?: number;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasAudio?: boolean;
  bitrateKbps?: number;
  playable: boolean;
}

export interface VideoConversionOptions {
  outputFormat: VideoOutputFormat;
  resolution: VideoResolutionPreset;
  quality: VideoQualityPreset;
  fps: VideoFpsPreset;
  audioMode: VideoAudioMode;
  rotation?: VideoRotation;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  reverse?: boolean;
  gifStartSec: number;
  gifDurationSec: number;
  gifWidth: 320 | 480 | 640 | 800;
  gifFps: 8 | 10 | 12 | 15;
}

export interface VideoConversionResult {
  filename: string;
  blob: Blob;
  url: string;
  size: number;
  mimeType: string;
  format: string;
}

export function getVideoFormatMeta(format: VideoOutputFormat): VideoFormatMeta {
  return VIDEO_OUTPUT_FORMATS.find((f) => f.id === format) || VIDEO_OUTPUT_FORMATS[0];
}

export function getResolutionMaxHeight(preset: VideoResolutionPreset): number | null {
  return VIDEO_RESOLUTIONS.find((r) => r.id === preset)?.maxHeight ?? null;
}

export function detectVideoInputFormat(filename: string, mime?: string): VideoInputFormat | null {
  const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() || '' : '';
  if (ext === 'mp4' || ext === 'm4v') return 'mp4';
  if (ext === 'webm') return 'webm';
  if (ext === 'mov') return 'mov';
  if (ext === 'mkv') return 'mkv';
  if (ext === 'avi') return 'avi';

  const m = (mime || '').toLowerCase();
  if (m === 'video/mp4') return 'mp4';
  if (m === 'video/webm') return 'webm';
  if (m === 'video/quicktime') return 'mov';
  if (m === 'video/x-matroska') return 'mkv';
  if (m === 'video/x-msvideo' || m === 'video/avi') return 'avi';
  return null;
}
