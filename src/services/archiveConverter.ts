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
  maxEntries: 2000,
  maxUncompressedBytes: 500 * 1024 * 1024, // 500 MB total decompressed cap
  maxSingleFileBytes: 100 * 1024 * 1024, // 100 MB single-file decompressed cap
  maxCompressionRatio: 100, // 100:1 potential zip-bomb threshold
} as const;

const ZIP_BOMB_MIN_BYTES = 1024 * 1024; // Only flag compression ratio > 100:1 for files >= 1 MB

const DANGEROUS_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'com', 'msi', 'msp', 'ps1', 'psm1', 'scr', 'sh',
  'bash', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'jar', 'dll', 'sys',
  'reg', 'hta', 'lnk', 'pif', 'app', 'dmg', 'pkg',
]);

export interface BlockedZipEntryInfo {
  path: string;
  reason: string;
}

export interface ZipInspectionReport {
  entries: ExtractedZipEntry[];
  fileCount: number;
  directoryCount: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
  overallCompressionRatio: number | null;
  suspiciousCount: number;
  dangerousCount: number;
  duplicateCount: number;
  oversizedCount: number;
  zipBombWarning: boolean;
  blockedEntries: BlockedZipEntryInfo[];
}

export interface ZipOperationOptions {
  signal?: AbortSignal;
}

export interface CreateZipOptions extends ZipOperationOptions {
  /** Optional relative paths matching each File in `files` (e.g. from webkitRelativePath). */
  relativePaths?: string[];
}

function createAbortError(message = 'Operation cancelled.'): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: string }).name === 'AbortError';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

/**
 * Checks whether a ZIP entry path poses a security or extraction risk.
 * Returns a human-readable explanation if blocked, or null if safe.
 */
export function getBlockedPathReason(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') {
    return 'Empty or malformed entry path';
  }
  if (rawPath.includes('\0') || rawPath.includes('\u0000')) {
    return 'Null byte detected in filename';
  }
  // Check raw UNC / Windows backslash prefixes before normalizing
  if (rawPath.startsWith('\\\\') || rawPath.startsWith('//')) {
    return 'UNC network path is not allowed';
  }
  const normalized = rawPath.replace(/\\/g, '/');
  if (normalized.startsWith('/')) {
    return 'Absolute path (leading slash) is not allowed';
  }
  if (/^[a-zA-Z]:/.test(normalized)) {
    return 'Windows drive path is not allowed';
  }
  // Guard against control characters in path
  if (/[\u0001-\u001F\u007F]/.test(normalized)) {
    return 'Control character detected in filename';
  }
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) {
    return 'Path traversal (../) is not allowed';
  }
  return null;
}

export function isSuspiciousZipPath(rawPath: string): boolean {
  return getBlockedPathReason(rawPath) !== null;
}

export function isDangerousZipExtension(filename: string): boolean {
  const ext = getExtension(filename);
  return DANGEROUS_EXTENSIONS.has(ext);
}

/**
 * Normalizes a relative ZIP path while preserving Unicode characters and safe
 * nested folder structure. Strips traversal, drive prefixes, and control chars.
 */
export function sanitizeRelativeZipPath(rawPath: string, fallbackName = 'file'): string {
  const cleaned = (rawPath || fallbackName)
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');

  const rawParts = cleaned.split('/');
  const safeParts: string[] = [];

  for (const part of rawParts) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') continue;
    if (/^[a-zA-Z]:$/.test(trimmed)) continue;
    const withoutDrive = trimmed.replace(/^[a-zA-Z]:/, '');
    if (!withoutDrive || withoutDrive === '.' || withoutDrive === '..') continue;
    safeParts.push(sanitizeFilename(withoutDrive));
  }

  if (safeParts.length === 0) {
    return sanitizeFilename(fallbackName);
  }
  return safeParts.join('/');
}

function normalizeZipPathKey(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function disambiguateFilename(name: string, usedKeys: Set<string>): string {
  let candidate = name;
  const key = candidate.toLowerCase();
  if (!usedKeys.has(key)) {
    usedKeys.add(key);
    return candidate;
  }

  const slashIdx = candidate.lastIndexOf('/');
  const dir = slashIdx !== -1 ? candidate.slice(0, slashIdx + 1) : '';
  const leaf = slashIdx !== -1 ? candidate.slice(slashIdx + 1) : candidate;
  const dot = leaf.lastIndexOf('.');
  const base = dot > 0 ? leaf.slice(0, dot) : leaf;
  const ext = dot > 0 ? leaf.slice(dot) : '';

  let counter = 2;
  do {
    candidate = `${dir}${base}_${counter}${ext}`;
    counter += 1;
  } while (usedKeys.has(candidate.toLowerCase()));

  usedKeys.add(candidate.toLowerCase());
  return candidate;
}

function toOwnedBlob(rawBytes: Uint8Array, mimeType: string): Blob {
  if (rawBytes.byteOffset === 0 && rawBytes.byteLength === rawBytes.buffer.byteLength) {
    return new Blob([rawBytes as Uint8Array<ArrayBuffer>], { type: mimeType });
  }
  const copy = rawBytes.buffer.slice(
    rawBytes.byteOffset,
    rawBytes.byteOffset + rawBytes.byteLength
  ) as ArrayBuffer;
  return new Blob([copy], { type: mimeType });
}

async function verifyAndLoadZip(file: File, signal?: AbortSignal): Promise<JSZip> {
  throwIfAborted(signal);

  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes) and cannot be opened.`);
  }
  if (file.size > ZIP_SAFETY_LIMITS.maxArchiveBytes) {
    throw new Error(
      `Archive size (${formatBytes(file.size)}) exceeds the ${formatBytes(ZIP_SAFETY_LIMITS.maxArchiveBytes)} safe browser limit.`
    );
  }

  const sigBytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  throwIfAborted(signal);

  const hasZipMagic =
    sigBytes.length >= 4 &&
    sigBytes[0] === 0x50 &&
    sigBytes[1] === 0x4b &&
    (sigBytes[2] === 0x03 || sigBytes[2] === 0x05 || sigBytes[2] === 0x07) &&
    (sigBytes[3] === 0x04 || sigBytes[3] === 0x06 || sigBytes[3] === 0x08);

  if (!isZipFile(file) && !hasZipMagic) {
    const ext = getExtension(file.name).toUpperCase() || 'file';
    throw new Error(
      `${ext} archives are not supported in the browser. Only standard .zip archives can be inspected locally.`
    );
  }

  if (!hasZipMagic) {
    throw new Error(
      `"${file.name}" does not have a valid ZIP file header. It may be corrupted or renamed from another format.`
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

  throwIfAborted(signal);

  const allCount = Object.keys(loaded.files).length;
  if (allCount > ZIP_SAFETY_LIMITS.maxEntries) {
    throw new Error(
      `Archive contains ${allCount.toLocaleString()} entries, exceeding the safe browser limit of ${ZIP_SAFETY_LIMITS.maxEntries.toLocaleString()} entries.`
    );
  }
  return loaded;
}

interface RawCentralEntry {
  rawName: string;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
}

const textDecoderUtf8 = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

function decodeEntryName(bytes: Uint8Array): string {
  if (textDecoderUtf8) return textDecoderUtf8.decode(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
}

/**
 * Parses the ZIP Central Directory directly to inspect RAW entry filenames,
 * sizes, and duplicates before JSZip normalizes `../` or overwrites duplicate keys.
 */
async function scanCentralDirectoryEntries(file: File): Promise<RawCentralEntry[]> {
  try {
    const tailLen = Math.min(file.size, 65557); // Max EOCD (22) + max comment (65535)
    const tailBuf = await file.slice(file.size - tailLen, file.size).arrayBuffer();
    const tailView = new DataView(tailBuf);

    let eocdOffset = -1;
    for (let i = tailLen - 22; i >= 0; i -= 1) {
      if (tailView.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) return [];

    const cdSize = tailView.getUint32(eocdOffset + 12, true);
    const cdOffset = tailView.getUint32(eocdOffset + 16, true);
    // Skip ZIP64 sentinel values or invalid bounds; JSZip handles ZIP64 fallback
    if (cdOffset === 0xffffffff || cdSize === 0xffffffff || cdOffset + cdSize > file.size || cdSize === 0) {
      return [];
    }

    const cdBuf = await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer();
    const cdView = new DataView(cdBuf);
    const cdBytes = new Uint8Array(cdBuf);

    const results: RawCentralEntry[] = [];
    let pos = 0;
    while (pos + 46 <= cdBytes.length && results.length <= ZIP_SAFETY_LIMITS.maxEntries + 1) {
      if (cdView.getUint32(pos, true) !== 0x02014b50) break;
      const compressedSize = cdView.getUint32(pos + 20, true);
      const uncompressedSize = cdView.getUint32(pos + 24, true);
      const nameLen = cdView.getUint16(pos + 28, true);
      const extraLen = cdView.getUint16(pos + 30, true);
      const commentLen = cdView.getUint16(pos + 32, true);
      const nameStart = pos + 46;
      const nameEnd = nameStart + nameLen;
      if (nameEnd > cdBytes.length) break;

      const rawName = decodeEntryName(cdBytes.subarray(nameStart, nameEnd));
      results.push({
        rawName,
        compressedSize,
        uncompressedSize,
        isDir: rawName.endsWith('/') || rawName.endsWith('\\'),
      });
      pos = nameEnd + extraLen + commentLen;
    }
    return results;
  } catch {
    return [];
  }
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

/**
 * Creates a real ZIP archive in browser memory from multiple files (and optional
 * folder relative paths), preserving Unicode names and avoiding collisions.
 */
export async function createZipArchive(
  files: File[],
  archiveName = 'convertly_archive.zip',
  compressionLevel = 6,
  onProgress?: (percent: number) => void,
  options?: CreateZipOptions
): Promise<ConversionResultArtifact> {
  const signal = options?.signal;
  throwIfAborted(signal);

  if (files.length === 0) {
    throw new Error('Add at least one file to create a ZIP archive.');
  }
  if (files.length > ZIP_SAFETY_LIMITS.maxEntries) {
    throw new Error(
      `Cannot bundle ${files.length.toLocaleString()} files at once. The safe browser limit is ${ZIP_SAFETY_LIMITS.maxEntries.toLocaleString()} entries.`
    );
  }

  const totalInputBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (totalInputBytes > ZIP_SAFETY_LIMITS.maxUncompressedBytes) {
    throw new Error(
      `Combined size (${formatBytes(totalInputBytes)}) exceeds the ${formatBytes(ZIP_SAFETY_LIMITS.maxUncompressedBytes)} browser safety limit.`
    );
  }

  const zip = new JSZip();
  const usedPaths = new Set<string>();
  const relPaths = options?.relativePaths;

  for (let i = 0; i < files.length; i += 1) {
    throwIfAborted(signal);
    const file = files[i];
    if (file.size > ZIP_SAFETY_LIMITS.maxSingleFileBytes) {
      throw new Error(
        `"${file.name}" (${formatBytes(file.size)}) exceeds the ${formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} single-file limit.`
      );
    }

    const rawRel =
      relPaths?.[i] ||
      ((file as File & { webkitRelativePath?: string }).webkitRelativePath || '');
    const safePath = rawRel
      ? sanitizeRelativeZipPath(rawRel, file.name)
      : sanitizeFilename(file.name);
    const uniquePath = disambiguateFilename(safePath, usedPaths);

    zip.file(uniquePath, file, { createFolders: uniquePath.includes('/') });
  }

  const level = Math.min(9, Math.max(1, compressionLevel));
  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: compressionLevel > 0 ? 'DEFLATE' : 'STORE',
      compressionOptions: compressionLevel > 0 ? { level } : undefined,
      streamFiles: true,
    },
    (metadata) => {
      throwIfAborted(signal);
      onProgress?.(Math.round(metadata.percent));
    }
  );

  throwIfAborted(signal);

  const trimmed = archiveName.trim() || 'convertly_archive.zip';
  const cleanName = sanitizeFilename(
    trimmed.toLowerCase().endsWith('.zip') ? trimmed : `${trimmed}.zip`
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
 * into memory. Scans both raw ZIP Central Directory headers (to catch `../`
 * paths before JSZip normalizes them) and parsed JSZip objects.
 */
export async function inspectZipArchive(
  file: File,
  options?: ZipOperationOptions
): Promise<ZipInspectionReport> {
  const signal = options?.signal;
  const loaded = await verifyAndLoadZip(file, signal);
  const rawCentral = await scanCentralDirectoryEntries(file);
  throwIfAborted(signal);

  // Map raw unsafe entries (before JSZip normalizes `../`) so we never miss or silently drop them
  const rawBlockedByNormalized = new Map<string, { rawName: string; reason: string }>();
  const rawSeenFileKeys = new Set<string>();
  const rawDuplicateKeys = new Set<string>();
  const unmappedRawBlocked: Array<{ rawName: string; reason: string; isDir: boolean; uncompressed: number; compressed: number }> = [];

  for (const r of rawCentral) {
    if (r.rawName.startsWith('__MACOSX/')) continue;
    const reason = getBlockedPathReason(r.rawName);
    if (reason) {
      const stripped = sanitizeRelativeZipPath(r.rawName, '');
      const normStripped = stripped ? normalizeZipPathKey(stripped) : '';
      if (normStripped && !rawBlockedByNormalized.has(normStripped)) {
        rawBlockedByNormalized.set(normStripped, { rawName: r.rawName, reason });
      } else {
        unmappedRawBlocked.push({
          rawName: r.rawName,
          reason,
          isDir: r.isDir,
          uncompressed: r.uncompressedSize,
          compressed: r.compressedSize,
        });
      }
    }
    if (!r.isDir) {
      const k = normalizeZipPathKey(r.rawName);
      if (rawSeenFileKeys.has(k)) rawDuplicateKeys.add(k);
      else rawSeenFileKeys.add(k);
    }
  }

  const allItems = Object.values(loaded.files);

  const entries: ExtractedZipEntry[] = [];
  const blockedEntries: BlockedZipEntryInfo[] = [];
  const seenFileKeys = new Set<string>();
  const matchedRawBlockedKeys = new Set<string>();

  let fileCount = 0;
  let directoryCount = 0;
  let totalCompressedBytes = 0;
  let totalUncompressedBytes = 0;
  let suspiciousCount = 0;
  let dangerousCount = 0;
  let duplicateCount = rawDuplicateKeys.size;
  let oversizedCount = 0;
  let zipBombWarning = false;

  for (const item of allItems) {
    throwIfAborted(signal);
    if (item.name.startsWith('__MACOSX/')) continue;

    const normKey = normalizeZipPathKey(item.name);
    const strippedKey = normalizeZipPathKey(sanitizeRelativeZipPath(item.name, ''));
    const rawHitKey = rawBlockedByNormalized.has(normKey)
      ? normKey
      : rawBlockedByNormalized.has(strippedKey)
      ? strippedKey
      : null;
    const rawBlockedHit = rawHitKey ? rawBlockedByNormalized.get(rawHitKey) : undefined;
    if (rawHitKey) matchedRawBlockedKeys.add(rawHitKey);

    const directBlockedReason = getBlockedPathReason(item.name);
    const blockedReason = directBlockedReason || rawBlockedHit?.reason || null;
    const displayPath = rawBlockedHit && !directBlockedReason ? rawBlockedHit.rawName : item.name;
    const suspicious = blockedReason !== null;
    if (suspicious) {
      suspiciousCount += 1;
      blockedEntries.push({ path: displayPath, reason: blockedReason });
    }

    const segments = displayPath.replace(/\\/g, '/').split('/').filter(Boolean);
    const shortName = segments[segments.length - 1] || displayPath;
    const { uncompressed, compressed } = readInternalEntrySizes(item);
    const ratio = compressed > 0 ? uncompressed / compressed : 0;

    if (item.dir) {
      directoryCount += 1;
      entries.push({
        id: createId('zentry'),
        path: displayPath,
        name: shortName,
        size: 0,
        compressedSize: 0,
        isDirectory: true,
        extension: '',
        mimeType: 'inode/directory',
        isSuspiciousPath: suspicious,
        blockedReason: blockedReason || undefined,
        warningReason: blockedReason || undefined,
      });
    } else {
      fileCount += 1;
      totalCompressedBytes += compressed;
      totalUncompressedBytes += uncompressed;

      const isDuplicatePath = seenFileKeys.has(normKey) || rawDuplicateKeys.has(normKey);
      if (seenFileKeys.has(normKey) && !rawDuplicateKeys.has(normKey)) duplicateCount += 1;
      seenFileKeys.add(normKey);

      const dangerous = isDangerousZipExtension(shortName);
      if (dangerous) dangerousCount += 1;

      const isOversized = uncompressed > ZIP_SAFETY_LIMITS.maxSingleFileBytes;
      if (isOversized) {
        oversizedCount += 1;
        blockedEntries.push({
          path: displayPath,
          reason: `Uncompressed size (${formatBytes(uncompressed)}) exceeds ${formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} per-file limit`,
        });
      }

      const isBombRatio =
        uncompressed >= ZIP_BOMB_MIN_BYTES && ratio > ZIP_SAFETY_LIMITS.maxCompressionRatio;
      if (isBombRatio) zipBombWarning = true;

      const warnings: string[] = [];
      if (blockedReason) warnings.push(blockedReason);
      if (isOversized) {
        warnings.push(
          `Exceeds ${formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} single-file limit`
        );
      }
      if (isDuplicatePath) warnings.push('Duplicate path inside archive');
      if (dangerous) warnings.push('Executable or script file type');
      if (isBombRatio) warnings.push(`Very high compression ratio (${Math.round(ratio)}:1)`);

      const ext = getExtension(shortName);
      entries.push({
        id: createId('zentry'),
        path: item.name, // keep JSZip key for lookups
        name: rawBlockedHit && !directBlockedReason ? displayPath : shortName,
        size: uncompressed,
        compressedSize: compressed,
        compressionRatio: ratio > 0 ? Math.round(ratio * 10) / 10 : undefined,
        isDirectory: false,
        extension: ext ? ext.toUpperCase() : 'FILE',
        mimeType: guessMimeFromExtension(ext),
        isSuspiciousPath: suspicious,
        isDangerousExtension: dangerous,
        isDuplicatePath,
        isOversized,
        blockedReason:
          blockedReason ||
          (isOversized
            ? `Uncompressed size exceeds ${formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} single-file limit`
            : undefined),
        warningReason: warnings.length > 0 ? warnings.join(' · ') : undefined,
      });
    }
  }

  // Add any raw blocked entries that didn't match a JSZip object
  for (const [k, info] of rawBlockedByNormalized.entries()) {
    if (matchedRawBlockedKeys.has(k)) continue;
    suspiciousCount += 1;
    blockedEntries.push({ path: info.rawName, reason: info.reason });
    entries.push({
      id: createId('zentry'),
      path: info.rawName,
      name: info.rawName,
      size: 0,
      compressedSize: 0,
      isDirectory: info.rawName.endsWith('/') || info.rawName.endsWith('\\'),
      extension: getExtension(info.rawName).toUpperCase() || 'FILE',
      mimeType: 'application/octet-stream',
      isSuspiciousPath: true,
      blockedReason: info.reason,
      warningReason: info.reason,
    });
  }
  for (const u of unmappedRawBlocked) {
    suspiciousCount += 1;
    blockedEntries.push({ path: u.rawName, reason: u.reason });
    entries.push({
      id: createId('zentry'),
      path: u.rawName,
      name: u.rawName,
      size: u.uncompressed,
      compressedSize: u.compressed,
      isDirectory: u.isDir,
      extension: getExtension(u.rawName).toUpperCase() || 'FILE',
      mimeType: 'application/octet-stream',
      isSuspiciousPath: true,
      blockedReason: u.reason,
      warningReason: u.reason,
    });
  }

  if (totalUncompressedBytes > ZIP_SAFETY_LIMITS.maxUncompressedBytes) {
    zipBombWarning = true;
  }

  const overallCompressionRatio =
    totalCompressedBytes > 0 && totalUncompressedBytes > 0
      ? Math.round((totalUncompressedBytes / totalCompressedBytes) * 10) / 10
      : null;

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
    overallCompressionRatio,
    suspiciousCount,
    dangerousCount,
    duplicateCount,
    oversizedCount,
    zipBombWarning,
    blockedEntries,
  };
}

/**
 * Extracts only the selected file paths from a ZIP archive while enforcing
 * raw path safety (including pre-normalization Central Directory checks),
 * per-file and total byte limits, duplicate filename handling, and AbortSignal.
 */
export async function extractSelectedZipEntries(
  file: File,
  selectedPaths: string[],
  onProgress?: (percent: number) => void,
  options?: ZipOperationOptions
): Promise<ExtractedZipEntry[]> {
  const signal = options?.signal;
  const loaded = await verifyAndLoadZip(file, signal);
  const rawCentral = await scanCentralDirectoryEntries(file);
  throwIfAborted(signal);

  const rawBlockedNormalized = new Map<string, string>();
  for (const r of rawCentral) {
    const reason = getBlockedPathReason(r.rawName);
    if (reason) {
      const stripped = sanitizeRelativeZipPath(r.rawName, '');
      if (stripped) {
        rawBlockedNormalized.set(normalizeZipPathKey(stripped), reason);
      }
      rawBlockedNormalized.set(normalizeZipPathKey(r.rawName), reason);
    }
  }

  const pathSet = new Set(selectedPaths);
  const skippedReasons: string[] = [];

  for (const p of selectedPaths) {
    const direct = getBlockedPathReason(p);
    if (direct && !loaded.files[p]) {
      skippedReasons.push(`${p} (${direct})`);
    }
  }

  const targets = Object.values(loaded.files).filter((item) => {
    if (item.dir || !pathSet.has(item.name)) return false;
    const directBlocked = getBlockedPathReason(item.name);
    const rawBlocked = rawBlockedNormalized.get(normalizeZipPathKey(item.name));
    const blocked = directBlocked || rawBlocked;
    if (blocked) {
      skippedReasons.push(`${item.name} (${blocked})`);
      return false;
    }
    const { uncompressed } = readInternalEntrySizes(item);
    if (uncompressed > ZIP_SAFETY_LIMITS.maxSingleFileBytes) {
      skippedReasons.push(
        `${item.name} (exceeds ${formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} per-file limit)`
      );
      return false;
    }
    return true;
  });

  if (targets.length === 0) {
    if (skippedReasons.length > 0) {
      throw new Error(
        `Selected entries were blocked for safety: ${skippedReasons.slice(0, 3).join('; ')}`
      );
    }
    throw new Error('No safe files selected for extraction.');
  }

  const extracted: ExtractedZipEntry[] = [];
  const usedOutputNames = new Set<string>();
  let runningBytes = 0;

  const cleanupExtracted = () => {
    for (const entry of extracted) {
      if (entry.url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(entry.url);
        } catch {
          // Ignore revoke failures
        }
      }
    }
  };

  try {
    for (let i = 0; i < targets.length; i += 1) {
      throwIfAborted(signal);
      const item = targets[i];
      const segments = item.name.replace(/\\/g, '/').split('/').filter(Boolean);
      const rawShortName = sanitizeFilename(segments[segments.length - 1] || item.name);
      const uniqueShortName = disambiguateFilename(rawShortName, usedOutputNames);
      const ext = getExtension(uniqueShortName);
      const mimeType = guessMimeFromExtension(ext);

      const rawBytes = await item.async('uint8array');
      throwIfAborted(signal);

      if (rawBytes.byteLength > ZIP_SAFETY_LIMITS.maxSingleFileBytes) {
        throw new Error(
          `Stopped extraction: "${rawShortName}" (${formatBytes(rawBytes.byteLength)}) exceeds the ${formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} per-file limit.`
        );
      }

      runningBytes += rawBytes.byteLength;
      if (runningBytes > ZIP_SAFETY_LIMITS.maxUncompressedBytes) {
        throw new Error(
          `Stopped extraction: total decompressed data exceeded the ${formatBytes(ZIP_SAFETY_LIMITS.maxUncompressedBytes)} browser safety limit.`
        );
      }

      const typedBlob = toOwnedBlob(rawBytes, mimeType);
      const url =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(typedBlob)
          : undefined;

      extracted.push({
        id: createId('zext'),
        path: item.name,
        name: uniqueShortName,
        size: typedBlob.size,
        isDirectory: false,
        blob: typedBlob,
        url,
        extension: ext ? ext.toUpperCase() : 'FILE',
        mimeType,
        isDangerousExtension: isDangerousZipExtension(uniqueShortName),
      });

      onProgress?.(Math.round(((i + 1) / targets.length) * 100));
    }

    return extracted;
  } catch (err) {
    cleanupExtracted();
    throw err;
  }
}

export async function extractZipArchive(
  file: File,
  onProgress?: (percent: number) => void,
  options?: ZipOperationOptions
): Promise<ExtractedZipEntry[]> {
  const report = await inspectZipArchive(file, options);
  const safePaths = report.entries
    .filter((e) => !e.isDirectory && !e.isSuspiciousPath && !e.isOversized)
    .map((e) => e.path);
  return extractSelectedZipEntries(file, safePaths, onProgress, options);
}
