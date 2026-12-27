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
