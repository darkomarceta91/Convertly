import JSZip from 'jszip';
import { ConversionResultArtifact, ExtractedZipEntry } from '../types/conversion';
import {
  createId,
  getExtension,
  guessMimeFromExtension,
  isZipFile,
  sanitizeFilename,
} from '../utils/fileUtils';

export async function createZipArchive(
  files: File[],
  archiveName = 'convertly_archive.zip',
  compressionLevel = 6,
  onProgress?: (percent: number) => void
): Promise<ConversionResultArtifact> {
  if (files.length === 0) {
    throw new Error('Add at least one file to create a ZIP archive.');
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const file of files) {
    const cleanName = sanitizeFilename(file.name);
    let targetName = cleanName;
    if (usedNames.has(targetName.toLowerCase())) {
      const dot = cleanName.lastIndexOf('.');
      const base = dot !== -1 ? cleanName.slice(0, dot) : cleanName;
      const ext = dot !== -1 ? cleanName.slice(dot) : '';
      let counter = 2;
      do {
        targetName = `${base}_${counter}${ext}`;
        counter += 1;
      } while (usedNames.has(targetName.toLowerCase()));
    }
    usedNames.add(targetName.toLowerCase());
    zip.file(targetName, file);
  }

  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: compressionLevel > 0 ? 'DEFLATE' : 'STORE',
      compressionOptions: { level: Math.min(9, Math.max(1, compressionLevel)) },
    },
    (metadata) => {
      onProgress?.(Math.round(metadata.percent));
    }
  );

  const cleanName = sanitizeFilename(
    archiveName.toLowerCase().endsWith('.zip') ? archiveName : `${archiveName}.zip`
  );

  return {
    id: createId('archive'),
    filename: cleanName,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    mimeType: 'application/zip',
    format: 'ZIP',
  };
}

export async function extractZipArchive(
  file: File,
  onProgress?: (percent: number) => void
): Promise<ExtractedZipEntry[]> {
  const sigBytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const hasZipMagic =
    sigBytes.length >= 4 &&
    sigBytes[0] === 0x50 &&
    sigBytes[1] === 0x4b &&
    (sigBytes[2] === 0x03 || sigBytes[2] === 0x05 || sigBytes[2] === 0x07) &&
    (sigBytes[3] === 0x04 || sigBytes[3] === 0x06 || sigBytes[3] === 0x08);

  if (!isZipFile(file) && !hasZipMagic) {
    const ext = getExtension(file.name).toUpperCase() || 'file';
    throw new Error(
      `${ext} archives are not supported in the browser yet. Only standard .zip archives can be extracted locally.`
    );
  }

  const zip = new JSZip();
  let loaded: JSZip;
  try {
    loaded = await zip.loadAsync(file);
  } catch {
    throw new Error(
      `Could not read "${file.name}". The ZIP archive may be corrupted or password-protected.`
    );
  }

  const entries: ExtractedZipEntry[] = [];
  const allItems = Object.values(loaded.files);
  const total = Math.max(1, allItems.length);

  for (let i = 0; i < allItems.length; i += 1) {
    const item = allItems[i];
    // Ignore macOS metadata clutter only if directory? Keep visible transparently or strip __MACOSX
    if (item.name.startsWith('__MACOSX/')) {
      onProgress?.(Math.round(((i + 1) / total) * 100));
      continue;
    }

    const segments = item.name.split('/').filter(Boolean);
    const shortName = segments[segments.length - 1] || item.name;

    if (item.dir) {
      entries.push({
        id: createId('zentry'),
        path: item.name,
        name: shortName,
        size: 0,
        isDirectory: true,
        extension: '',
        mimeType: 'inode/directory',
      });
    } else {
      const ext = getExtension(shortName);
      const mimeType = guessMimeFromExtension(ext);
      const rawBlob = await item.async('blob');
      const typedBlob = new Blob([rawBlob], { type: mimeType });

      entries.push({
        id: createId('zentry'),
        path: item.name,
        name: shortName,
        size: typedBlob.size,
        isDirectory: false,
        blob: typedBlob,
        url: URL.createObjectURL(typedBlob),
        extension: ext ? ext.toUpperCase() : 'FILE',
        mimeType,
      });
    }

    onProgress?.(Math.round(((i + 1) / total) * 100));
  }

  return entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}
