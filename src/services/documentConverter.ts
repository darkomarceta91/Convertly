import { ConversionEngineAdapter, ConversionResultArtifact } from '../types/conversion';
import { getConfiguredBackendEndpoint } from './conversionManager';

export interface DocumentConversionOptions {
  targetFormat: 'pdf' | 'docx' | 'txt';
  backendUrlOverride?: string;
}

/**
 * Adapter stub prepared for a future self-hosted LibreOffice conversion service.
 * Never fakes conversions by renaming extensions.
 */
export const documentAdapter: ConversionEngineAdapter<DocumentConversionOptions> = {
  id: 'document-libreoffice',
  name: 'Document Converter (LibreOffice Adapter)',
  availability: 'coming-soon',
  processingLocation: 'future-server',
  supportedInputFormats: ['DOCX', 'PDF', 'TXT', 'RTF', 'HTML'],
  supportedOutputFormats: ['PDF', 'DOCX', 'TXT'],
  isConfigured: () => Boolean(getConfiguredBackendEndpoint()),
  async convert(_file: File, options: DocumentConversionOptions): Promise<ConversionResultArtifact> {
    const endpoint = getConfiguredBackendEndpoint(options.backendUrlOverride);
    if (!endpoint) {
      throw new Error(
        'Document conversion requires a connected LibreOffice conversion service. This feature is coming soon.'
      );
    }
    throw new Error(
      `Remote LibreOffice endpoint (${endpoint}) is configured, but document job execution is not enabled in this browser-only build.`
    );
  },
};
