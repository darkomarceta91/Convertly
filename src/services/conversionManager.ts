import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { ConversionEngineAdapter, ConversionResultArtifact } from '../types/conversion';
import { documentAdapter } from './documentConverter';
import { audioAdapter } from './audioConverter';
import { videoAdapter } from './videoConverter';
import { createId, sanitizeFilename } from '../utils/fileUtils';

export function getConfiguredBackendEndpoint(userOverride?: string): string {
  const fromUser = (userOverride || '').trim();
  if (fromUser) return fromUser.replace(/\/$/, '');
  const fromEnv = (import.meta.env.VITE_CONVERSION_API_URL as string | undefined) || '';
  return fromEnv.trim().replace(/\/$/, '');
}

export function downloadArtifact(artifact: ConversionResultArtifact): void {
  saveAs(artifact.blob, artifact.filename);
}

export function downloadBlob(blob: Blob, filename: string): void {
  saveAs(blob, sanitizeFilename(filename));
}

export async function downloadArtifactsAsZip(
  artifacts: ConversionResultArtifact[],
  zipFilename = 'convertly_batch.zip',
  onProgress?: (percent: number) => void
): Promise<ConversionResultArtifact> {
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const item of artifacts) {
    const cleanName = sanitizeFilename(item.filename);
    let targetName = cleanName;
    if (usedNames.has(targetName.toLowerCase())) {
      const dotIndex = cleanName.lastIndexOf('.');
      const base = dotIndex !== -1 ? cleanName.slice(0, dotIndex) : cleanName;
      const ext = dotIndex !== -1 ? cleanName.slice(dotIndex) : '';
      let counter = 2;
      do {
        targetName = `${base}_${counter}${ext}`;
        counter += 1;
      } while (usedNames.has(targetName.toLowerCase()));
    }
    usedNames.add(targetName.toLowerCase());
    zip.file(targetName, item.blob);
  }

  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (metadata) => {
      onProgress?.(Math.round(metadata.percent));
    }
  );

  const safeZipName = sanitizeFilename(
    zipFilename.toLowerCase().endsWith('.zip') ? zipFilename : `${zipFilename}.zip`
  );
  saveAs(blob, safeZipName);

  return {
    id: createId('zip'),
    filename: safeZipName,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: 'application/zip',
    format: 'ZIP',
  };
}

export function getExternalAdapters(): Array<Omit<ConversionEngineAdapter<unknown>, 'convert'>> {
  return [documentAdapter, audioAdapter, videoAdapter];
}
