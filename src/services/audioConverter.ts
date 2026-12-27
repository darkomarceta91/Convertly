import { ConversionEngineAdapter, ConversionResultArtifact } from '../types/conversion';
import { getConfiguredBackendEndpoint } from './conversionManager';

export interface AudioConversionOptions {
  targetFormat: 'mp3' | 'wav' | 'm4a' | 'flac';
  bitrateKbps?: number;
  backendUrlOverride?: string;
}

/**
 * Adapter stub prepared for a future FFmpeg audio processing service.
 */
export const audioAdapter: ConversionEngineAdapter<AudioConversionOptions> = {
  id: 'audio-ffmpeg',
  name: 'Audio Converter (FFmpeg Adapter)',
  availability: 'coming-soon',
  processingLocation: 'future-server',
  supportedInputFormats: ['MP3', 'WAV', 'M4A', 'FLAC'],
  supportedOutputFormats: ['MP3', 'WAV'],
  isConfigured: () => Boolean(getConfiguredBackendEndpoint()),
  async convert(_file: File, options: AudioConversionOptions): Promise<ConversionResultArtifact> {
    const endpoint = getConfiguredBackendEndpoint(options.backendUrlOverride);
    if (!endpoint) {
      throw new Error(
        'Audio conversion requires a connected FFmpeg processing service. This feature is coming soon.'
      );
    }
    throw new Error(
      `Remote FFmpeg endpoint (${endpoint}) is configured, but audio job execution is not enabled in this browser-only build.`
    );
  },
};
