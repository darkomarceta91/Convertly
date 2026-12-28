export interface NativeAudioMetadata {
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  bitrateKbps?: number;
  playable: boolean;
}

export interface NativeVideoMetadata {
  durationSec?: number;
  width?: number;
  height?: number;
  playable: boolean;
}

export function formatDuration(seconds?: number): string {
  if (!Number.isFinite(seconds) || seconds === undefined || seconds < 0) return '—';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Extracts instant native audio metadata without loading FFmpeg.wasm.
 * Also attempts lightweight Web Audio header decode for files <= 25 MB to read sampleRate/channels.
 */
export async function probeAudioNative(file: File): Promise<NativeAudioMetadata> {
  const url = URL.createObjectURL(file);
  let durationSec: number | undefined;
  let playable = false;

  try {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    try {
      durationSec = await new Promise<number | undefined>((resolve) => {
        const timer = window.setTimeout(() => resolve(undefined), 3500);
        audio.onloadedmetadata = () => {
          window.clearTimeout(timer);
          playable = true;
          resolve(Number.isFinite(audio.duration) ? audio.duration : undefined);
        };
        audio.onerror = () => {
          window.clearTimeout(timer);
          resolve(undefined);
        };
        audio.src = url;
      });
    } finally {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
    }
  } finally {
    URL.revokeObjectURL(url);
  }

  let sampleRate: number | undefined;
  let channels: number | undefined;

  if (file.size > 0 && file.size <= 20 * 1024 * 1024 && typeof AudioContext !== 'undefined') {
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const buf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf);
      sampleRate = decoded.sampleRate;
      channels = decoded.numberOfChannels;
      if (!durationSec && Number.isFinite(decoded.duration)) {
        durationSec = decoded.duration;
      }
      playable = true;
    } catch {
      // Browser native decoder may not handle every format (e.g. certain FLAC/OGG/AAC containers)
    } finally {
      if (ctx) {
        void ctx.close().catch(() => undefined);
      }
    }
  }

  const bitrateKbps =
    durationSec && durationSec > 0
      ? Math.round((file.size * 8) / durationSec / 1000)
      : undefined;

  return { durationSec, sampleRate, channels, bitrateKbps, playable };
}

/**
 * Extracts instant native video metadata (dimensions & duration) without loading FFmpeg.wasm.
 */
export async function probeVideoNative(file: File): Promise<NativeVideoMetadata> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    try {
      return await new Promise<NativeVideoMetadata>((resolve) => {
        const timer = window.setTimeout(() => resolve({ playable: false }), 4000);
        video.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve({
            durationSec: Number.isFinite(video.duration) ? video.duration : undefined,
            width: video.videoWidth > 0 ? video.videoWidth : undefined,
            height: video.videoHeight > 0 ? video.videoHeight : undefined,
            playable: video.videoWidth > 0 || Number.isFinite(video.duration),
          });
        };
        video.onerror = () => {
          window.clearTimeout(timer);
          resolve({ playable: false });
        };
        video.src = url;
      });
    } finally {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
