import JSZip from 'jszip';
import { ConversionResultArtifact, ExtractedZipEntry } from '../types/conversion';
import {
  createId,
  formatBytes,
  getExtension,
  guessMimeFromExtension,
  isZipFile,
  sanitizeFilename,
} from '../utils/fileUtils';

export const ZIP_SAFETY_LIMITS = {
  maxArchiveBytes: 250 * 1024 * 1024, // 250 MB compressed input
  maxEntries: 1000,
  maxUncompressedBytes: 500 * 1024 * 1024, // 500 MB total decompressed cap
  maxCompressionRatio: 100, // Flag potential zip-bomb entries
} as const;

const DANGEROUS_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'com', 'msi', 'msp', 'ps1', 'psm1', 'scr', 'sh',
  'bash', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'jar', 'dll', 'sys',
  'reg', 'hta', 'lnk', 'pif', 'app', 'dmg', 'pkg',
]);

export interface ZipInspectionReport {
  entries: ExtractedZipEntry[];
  fileCount: number;
  directoryCount: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
  suspiciousCount: number;
  dangerousCount: number;
  zipBombWarning: boolean;
}

export function isSuspiciousZipPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return true;
  const parts = normalized.split('/');
  return parts.some((p) => p === '..');
}

export function isDangerousZipExtension(filename: string): boolean {
  const ext = getExtension(filename);
  return DANGEROUS_EXTENSIONS.has(ext);
}

async function verifyAndLoadZip(file: File): Promise<JSZip> {
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes) and cannot be opened.`);
  }
  if (file.size > ZIP_SAFETY_LIMITS.maxArchiveBytes) {
    throw new Error(
      `Archive size (${formatBytes(file.size)}) exceeds the ${formatBytes(ZIP_SAFETY_LIMITS.maxArchiveBytes)} safe browser limit.`
    );
  }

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
      `${ext} archives are not supported in the browser yet. Only standard .zip archives can be inspected locally.`
    );
  }

  const zip = new JSZip();
  let loaded: JSZip;
  try {
    loaded = await zip.loadAsync(file);
  } catch {
    throw new Error(
      `Could not read "${file.name}". The ZIP archive may be corrupted, incomplete, or password-protected.`
    );
  }

  const allCount = Object.keys(loaded.files).length;
  if (allCount > ZIP_SAFETY_LIMITS.maxEntries) {
    throw new Error(
      `Archive contains ${allCount.toLocaleString()} entries, exceeding the safe browser inspection limit of ${ZIP_SAFETY_LIMITS.maxEntries.toLocaleString()}.`
    );
  }
  return loaded;
}

function readInternalEntrySizes(item: JSZip.JSZipObject): {
  uncompressed: number;
  compressed: number;
} {
  const internal = item as unknown as {
    _data?: { uncompressedSize?: number; compressedSize?: number };
  };
  const uncompressed = Number(internal._data?.uncompressedSize ?? 0);
  const compressed = Number(internal._data?.compressedSize ?? 0);
  return {
    uncompressed: Number.isFinite(uncompressed) && uncompressed > 0 ? uncompressed : 0,
    compressed: Number.isFinite(compressed) && compressed > 0 ? compressed : 0,
  };
}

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

/**
 * Safely inspects a ZIP archive's directory without decompressing file contents
 * into memory. Protects against path traversal, excessive file counts, and
 * potential decompression bombs.
 */
export async function inspectZipArchive(file: File): Promise<ZipInspectionReport> {
  const loaded = await verifyAndLoadZip(file);
  const allItems = Object.values(loaded.files);

  const entries: ExtractedZipEntry[] = [];
  let fileCount = 0;
  let directoryCount = 0;
  let totalCompressedBytes = 0;
  let totalUncompressedBytes = 0;
  let suspiciousCount = 0;
  let dangerousCount = 0;
  let zipBombWarning = false;

  for (const item of allItems) {
    if (item.name.startsWith('__MACOSX/')) continue;

    const suspicious = isSuspiciousZipPath(item.name);
    if (suspicious) suspiciousCount += 1;

    const segments = item.name.replace(/\\/g, '/').split('/').filter(Boolean);
    const shortName = segments[segments.length - 1] || item.name;
    const { uncompressed, compressed } = readInternalEntrySizes(item);
    const ratio = compressed > 0 ? uncompressed / compressed : 0;

    if (item.dir) {
      directoryCount += 1;
      entries.push({
        id: createId('zentry'),
        path: item.name,
        name: shortName,
        size: 0,
        compressedSize: 0,
        isDirectory: true,
        extension: '',
        mimeType: 'inode/directory',
        isSuspiciousPath: suspicious,
        warningReason: suspicious ? 'Suspicious relative or absolute path detected.' : undefined,
      });
    } else {
      fileCount += 1;
      totalCompressedBytes += compressed;
      totalUncompressedBytes += uncompressed;

      const dangerous = isDangerousZipExtension(shortName);
      if (dangerous) dangerousCount += 1;

      const isBombRatio = uncompressed > 5 * 1024 * 1024 && ratio > ZIP_SAFETY_LIMITS.maxCompressionRatio;
      if (isBombRatio) zipBombWarning = true;

      const warnings: string[] = [];
      if (suspicious) warnings.push('Unsafe path traversal (../ or absolute path)');
      if (dangerous) warnings.push('Executable or script file type');
      if (isBombRatio) warnings.push(`Very high compression ratio (${Math.round(ratio)}:1)`);

      const ext = getExtension(shortName);
      entries.push({
        id: createId('zentry'),
        path: item.name,
        name: shortName,
        size: uncompressed,
        compressedSize: compressed,
        compressionRatio: ratio > 0 ? Math.round(ratio * 10) / 10 : undefined,
        isDirectory: false,
        extension: ext ? ext.toUpperCase() : 'FILE',
        mimeType: guessMimeFromExtension(ext),
        isSuspiciousPath: suspicious,
        isDangerousExtension: dangerous,
        warningReason: warnings.length > 0 ? warnings.join(' · ') : undefined,
      });
    }
  }

  if (totalUncompressedBytes > ZIP_SAFETY_LIMITS.maxUncompressedBytes) {
    zipBombWarning = true;
  }

  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  return {
    entries,
    fileCount,
    directoryCount,
    totalCompressedBytes,
    totalUncompressedBytes,
    suspiciousCount,
    dangerousCount,
    zipBombWarning,
  };
}

/**
 * Extracts only the selected file paths from a ZIP archive while enforcing
 * decompression byte limits and skipping unsafe path traversal entries.
 */
export async function extractSelectedZipEntries(
  file: File,
  selectedPaths: string[],
  onProgress?: (percent: number) => void
): Promise<ExtractedZipEntry[]> {
  const loaded = await verifyAndLoadZip(file);
  const pathSet = new Set(selectedPaths);
  const targets = Object.values(loaded.files).filter(
    (item) => !item.dir && pathSet.has(item.name) && !isSuspiciousZipPath(item.name)
  );

  if (targets.length === 0) {
    throw new Error('No safe files selected for extraction.');
  }

  const extracted: ExtractedZipEntry[] = [];
  let runningBytes = 0;

  for (let i = 0; i < targets.length; i += 1) {
    const item = targets[i];
    const segments = item.name.replace(/\\/g, '/').split('/').filter(Boolean);
    const shortName = sanitizeFilename(segments[segments.length - 1] || item.name);
    const ext = getExtension(shortName);
    const mimeType = guessMimeFromExtension(ext);

    const rawBytes = await item.async('uint8array');
    runningBytes += rawBytes.byteLength;
    if (runningBytes > ZIP_SAFETY_LIMITS.maxUncompressedBytes) {
      throw new Error(
        `Stopped extraction: total decompressed data exceeded the ${formatBytes(ZIP_SAFETY_LIMITS.maxUncompressedBytes)} browser safety limit.`
      );
    }

    const buf = rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength) as ArrayBuffer;
    const typedBlob = new Blob([buf], { type: mimeType });

    extracted.push({
      id: createId('zext'),
      path: item.name,
      name: shortName,
      size: typedBlob.size,
      isDirectory: false,
      blob: typedBlob,
      url: URL.createObjectURL(typedBlob),
      extension: ext ? ext.toUpperCase() : 'FILE',
      mimeType,
      isDangerousExtension: isDangerousZipExtension(shortName),
    });

    onProgress?.(Math.round(((i + 1) / targets.length) * 100));
  }

  return extracted;
}

export async function extractZipArchive(
  file: File,
  onProgress?: (percent: number) => void
): Promise<ExtractedZipEntry[]> {
  const report = await inspectZipArchive(file);
  const safePaths = report.entries
    .filter((e) => !e.isDirectory && !e.isSuspiciousPath)
    .map((e) => e.path);
  return extractSelectedZipEntries(file, safePaths, onProgress);
}
