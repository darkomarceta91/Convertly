import { ConversionEngineAdapter, ConversionResultArtifact } from '../types/conversion';
import { getConfiguredBackendEndpoint } from './conversionManager';

export interface VideoConversionOptions {
  targetFormat: 'mp4' | 'webm' | 'gif' | 'mp3';
  maxWidth?: number;
  backendUrlOverride?: string;
}

/**
 * Adapter stub prepared for a future FFmpeg video processing service.
 */
export const videoAdapter: ConversionEngineAdapter<VideoConversionOptions> = {
  id: 'video-ffmpeg',
  name: 'Video Converter (FFmpeg Adapter)',
  availability: 'coming-soon',
  processingLocation: 'future-server',
  supportedInputFormats: ['MP4', 'MOV', 'WEBM'],
  supportedOutputFormats: ['MP4', 'WEBM', 'GIF', 'MP3'],
  isConfigured: () => Boolean(getConfiguredBackendEndpoint()),
  async convert(_file: File, options: VideoConversionOptions): Promise<ConversionResultArtifact> {
    const endpoint = getConfiguredBackendEndpoint(options.backendUrlOverride);
    if (!endpoint) {
      throw new Error(
        'Video conversion requires a connected FFmpeg processing service. This feature is coming soon.'
      );
    }
    throw new Error(
      `Remote FFmpeg endpoint (${endpoint}) is configured, but video job execution is not enabled in this browser-only build.`
    );
  },
};
