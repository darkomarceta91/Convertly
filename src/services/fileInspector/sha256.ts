import { formatBytes } from '../../utils/fileUtils';
import { Sha256Result } from './types';

export const MAX_SHA256_BYTES = 256 * 1024 * 1024; // 256 MB memory guard for single-buffer SubtleCrypto digest

function bytesToHex(bytes: Uint8Array): string {
  const hex: string[] = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    hex[i] = bytes[i].toString(16).padStart(2, '0');
  }
  return hex.join('');
}

/**
 * Computes a local SHA-256 checksum using the browser's Web Crypto API.
 * Never uploads data and refuses files above MAX_SHA256_BYTES to protect browser RAM.
 */
export async function computeSha256(
  file: File,
  signal?: AbortSignal
): Promise<Sha256Result> {
  if (signal?.aborted) {
    return { status: 'skipped', reason: 'Checksum calculation cancelled.' };
  }

  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle?.digest) {
    return {
      status: 'unavailable',
      reason: 'Web Crypto API (crypto.subtle) is unavailable in this browser context.',
    };
  }

  if (file.size > MAX_SHA256_BYTES) {
    return {
      status: 'skipped',
      reason: `Skipped for ${formatBytes(file.size)} file to avoid allocating a full duplicate buffer in browser memory (limit: ${formatBytes(MAX_SHA256_BYTES)}).`,
    };
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    let buffer: ArrayBuffer | null = await file.arrayBuffer();
    if (signal?.aborted) {
      buffer = null;
      return { status: 'skipped', reason: 'Checksum calculation cancelled.' };
    }
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    buffer = null; // Release reference promptly
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
    );
    return {
      status: 'computed',
      hash: bytesToHex(new Uint8Array(digest)),
      elapsedMs,
    };
  } catch (err) {
    return {
      status: 'error',
      reason: err instanceof Error ? err.message : 'Unable to compute SHA-256 checksum.',
    };
  }
}
