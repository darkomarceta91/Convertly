import { FileRecognitionEvent, RecognitionTone } from '../components/FileRecognitionOverlay';

/**
 * Formats a concise, consistent recognition overlay payload for single or
 * multi-file uploads so batches never produce overlapping animations.
 */
export function buildRecognitionEvent(params: {
  files: File[];
  format: string;
  headline?: string;
  subtitle?: string;
  tone?: RecognitionTone;
}): Omit<FileRecognitionEvent, 'id'> {
  const { files, subtitle, tone = 'detected' } = params;
  const normalizedFormat = (params.format || 'FILE').toUpperCase();
  const totalSize = files.reduce((sum, f) => sum + f.size, 0);
  const count = files.length;

  let headline = params.headline;
  if (!headline) {
    if (count === 1) {
      headline = `${normalizedFormat} DETECTED`;
    } else if (normalizedFormat === 'IMAGE') {
      headline = `${count} IMAGES DETECTED`;
    } else if (normalizedFormat === 'FILES' || normalizedFormat === 'FILE') {
      headline = `${count} FILES DETECTED`;
    } else {
      headline = `${count} ${normalizedFormat} FILES DETECTED`;
    }
  }

  let filename = '';
  if (count === 1) {
    filename = files[0].name;
  } else if (count === 2) {
    filename = `${files[0].name}, ${files[1].name}`;
  } else if (count > 2) {
    filename = `${files[0].name}, ${files[1].name} +${count - 2} more`;
  }

  return {
    format: normalizedFormat === 'IMAGE' ? 'IMG' : normalizedFormat === 'FILES' ? 'FILE' : normalizedFormat,
    headline,
    filename,
    totalSize,
    count,
    subtitle,
    tone,
  };
}
