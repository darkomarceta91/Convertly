export type DocumentInputFormat = 'docx' | 'txt' | 'html' | 'rtf' | 'pdf';
export type DocumentOutputFormat = 'pdf' | 'txt' | 'html' | 'docx' | 'jpg' | 'png';

export interface DocumentConversionSpec {
  id: string;
  from: DocumentInputFormat;
  to: DocumentOutputFormat;
  label: string;
  description: string;
  note?: string;
}

export const DOCUMENT_CONVERSION_MATRIX: Record<DocumentInputFormat, DocumentOutputFormat[]> = {
  docx: ['pdf', 'txt', 'html'],
  txt: ['pdf', 'docx'],
  html: ['pdf', 'txt'],
  rtf: ['txt', 'html', 'pdf'],
  pdf: ['jpg', 'png'],
};

export const DOCUMENT_FORMAT_LABELS: Record<string, string> = {
  docx: 'DOCX',
  txt: 'TXT',
  html: 'HTML',
  rtf: 'RTF',
  pdf: 'PDF',
  jpg: 'JPG',
  png: 'PNG',
};

export const DOCUMENT_ACCEPT =
  '.docx,.txt,.html,.htm,.rtf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/html,application/rtf,text/rtf,application/pdf';

export const DOCUMENT_SUPPORTED_EXTS = ['docx', 'txt', 'html', 'htm', 'rtf', 'pdf'];

export interface DocumentBlock {
  type: 'heading' | 'paragraph' | 'list-item' | 'blockquote' | 'code' | 'table-row' | 'hr';
  level?: number; // 1..4 for heading
  text: string;
  ordered?: boolean;
  index?: number;
  cells?: string[];
  bold?: boolean;
  italic?: boolean;
}

export interface DocumentConversionResult {
  filename: string;
  blob: Blob;
  url: string;
  size: number;
  mimeType: string;
  format: string;
  pageCount?: number;
  notes: string[];
}

export interface DocumentConversionOptions {
  targetFormat: DocumentOutputFormat;
  pdfScale?: number; // for PDF -> JPG/PNG
  pdfQuality?: number; // 0.1..1.0 for PDF -> JPG
  onProgress?: (percent: number, phase?: string) => void;
}

export function getSupportedDocumentTargets(input: DocumentInputFormat): DocumentOutputFormat[] {
  return DOCUMENT_CONVERSION_MATRIX[input] || [];
}

export function detectDocumentInputFormat(filename: string, mime?: string): DocumentInputFormat | null {
  const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() || '' : '';
  if (ext === 'docx') return 'docx';
  if (ext === 'txt') return 'txt';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'rtf') return 'rtf';
  if (ext === 'pdf') return 'pdf';

  const m = (mime || '').toLowerCase();
  if (m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (m === 'text/plain') return 'txt';
  if (m === 'text/html') return 'html';
  if (m === 'application/rtf' || m === 'text/rtf') return 'rtf';
  if (m === 'application/pdf') return 'pdf';
  return null;
}

export function isBinaryTextBuffer(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 4096);
  if (sampleLen === 0) return false;
  let nullCount = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    if (bytes[i] === 0) nullCount += 1;
  }
  return nullCount > 0;
}
