/**
 * Extracts real File objects from a paste event while ignoring text inputs so
 * normal copy/paste typing is never intercepted.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable
  );
}

function extensionFromMime(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/bmp': 'bmp',
    'image/gif': 'gif',
    'image/tiff': 'tiff',
    'image/x-icon': 'ico',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
  };
  return map[mime.toLowerCase()] || 'bin';
}

export function extractFilesFromClipboard(event: ClipboardEvent): File[] {
  const data = event.clipboardData;
  if (!data) return [];

  const collected: File[] = [];
  if (data.items && data.items.length > 0) {
    for (let i = 0; i < data.items.length; i += 1) {
      const item = data.items[i];
      if (item.kind !== 'file') continue;
      const raw = item.getAsFile();
      if (!raw || raw.size === 0) continue;
      collected.push(normalizeClipboardFile(raw, i));
    }
  } else if (data.files && data.files.length > 0) {
    for (let i = 0; i < data.files.length; i += 1) {
      const raw = data.files[i];
      if (!raw || raw.size === 0) continue;
      collected.push(normalizeClipboardFile(raw, i));
    }
  }

  return collected;
}

function normalizeClipboardFile(file: File, index: number): File {
  const name = (file.name || '').trim();
  const isGeneric =
    !name || /^image\.(png|jpe?g|webp|gif|bmp)$/i.test(name) || name === 'blob';
  if (!isGeneric) return file;

  const ext = extensionFromMime(file.type || 'image/png');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const suffix = index > 0 ? `_${index + 1}` : '';
  const friendlyName = file.type === 'application/pdf'
    ? `pasted_document_${stamp}${suffix}.pdf`
    : `pasted_image_${stamp}${suffix}.${ext}`;

  return new File([file], friendlyName, {
    type: file.type || 'image/png',
    lastModified: Date.now(),
  });
}

export async function readImagesFromClipboardApi(): Promise<{
  files: File[];
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
    return {
      files: [],
      error: 'Direct clipboard reading is not supported in this browser. Use Ctrl+V / ⌘V or long-press and Paste instead.',
    };
  }
  try {
    const items = await navigator.clipboard.read();
    const files: File[] = [];
    let index = 0;
    for (const item of items) {
      const imageType = item.types.find((t) => t.startsWith('image/'));
      if (!imageType) continue;
      const blob = await item.getType(imageType);
      if (blob.size === 0) continue;
      const ext = extensionFromMime(imageType);
      const raw = new File([blob], `image.${ext}`, { type: imageType });
      files.push(normalizeClipboardFile(raw, index));
      index += 1;
    }
    if (files.length === 0) {
      return {
        files: [],
        error: 'No image was found in your clipboard. Copy an image or screenshot and try again.',
      };
    }
    return { files };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError') {
      return {
        files: [],
        error: 'Clipboard access was blocked by the browser. Press Ctrl+V / ⌘V directly on the page to paste instead.',
      };
    }
    return {
      files: [],
      error: 'Unable to read clipboard right now. Try pressing Ctrl+V / ⌘V directly on the page.',
    };
  }
}
