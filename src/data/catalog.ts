import { ConversionPreset, RouteId, ToolAvailability } from '../types/conversion';

export interface CategoryCardItem {
  id: RouteId;
  title: string;
  description: string;
  formats: string;
  availability: ToolAvailability;
  statusLabel: string;
  processingLabel: string;
}

export const POPULAR_SHORTCUTS: ConversionPreset[] = [
  {
    id: 'jpg-to-png',
    label: 'JPG to PNG',
    from: 'JPG',
    to: 'PNG',
    route: 'images',
    description: 'Lossless raster conversion with alpha support',
    imageTargetFormat: 'png',
  },
  {
    id: 'png-to-webp',
    label: 'PNG to WEBP',
    from: 'PNG',
    to: 'WEBP',
    route: 'images',
    description: 'Modern web format keeping transparency',
    imageTargetFormat: 'webp',
  },
  {
    id: 'webp-to-jpg',
    label: 'WEBP to JPG',
    from: 'WEBP',
    to: 'JPG',
    route: 'images',
    description: 'Universal photo compatibility',
    imageTargetFormat: 'jpeg',
  },
  {
    id: 'jpg-to-ico',
    label: 'Image to ICO',
    from: 'IMG',
    to: 'ICO',
    route: 'images',
    description: 'Generate app and browser favicon icons',
    imageTargetFormat: 'ico',
  },
  {
    id: 'pdf-to-jpg',
    label: 'PDF to JPG / WEBP',
    from: 'PDF',
    to: 'IMG',
    route: 'pdf',
    description: 'Export document pages as crisp images',
    pdfSubTool: 'pdf-to-images',
  },
  {
    id: 'jpg-to-pdf',
    label: 'Images to PDF',
    from: 'IMG',
    to: 'PDF',
    route: 'pdf',
    description: 'Combine images into a multi-page PDF',
    pdfSubTool: 'images-to-pdf',
  },
  {
    id: 'pdf-merge',
    label: 'Merge PDF',
    from: 'PDF',
    to: 'PDF',
    route: 'pdf',
    description: 'Combine multiple PDFs in custom order',
    pdfSubTool: 'merge-pdf',
  },
  {
    id: 'pdf-split',
    label: 'Split & Extract PDF',
    from: 'PDF',
    to: 'PDF',
    route: 'pdf',
    description: 'Extract ranges or individual pages',
    pdfSubTool: 'split-pdf',
  },
];

export const TOOL_CATEGORIES: CategoryCardItem[] = [
  {
    id: 'images',
    title: 'Images',
    description: 'Convert JPEG, PNG, WEBP, BMP, TIFF, AVIF, GIF, ICO, and PDF with quality and size control.',
    formats: 'JPG · PNG · WEBP · AVIF · BMP · TIFF · ICO · GIF',
    availability: 'available',
    statusLabel: 'Available',
    processingLabel: 'Local in browser',
  },
  {
    id: 'pdf',
    title: 'PDF',
    description: 'Convert PDF pages to JPG/PNG/WEBP, build PDFs from images, merge, split, extract, and optimize.',
    formats: 'PDF · JPG · PNG · WEBP',
    availability: 'available',
    statusLabel: 'Available',
    processingLabel: 'Local in browser',
  },
  {
    id: 'archives',
    title: 'Archives',
    description: 'Create compressed ZIP archives from multiple files or inspect and extract ZIP packages.',
    formats: 'ZIP',
    availability: 'available',
    statusLabel: 'Available',
    processingLabel: 'Local in browser',
  },
  {
    id: 'documents',
    title: 'Documents',
    description: 'Office and rich-text conversion prepared for a future self-hosted LibreOffice service.',
    formats: 'DOCX · PDF · TXT · RTF',
    availability: 'coming-soon',
    statusLabel: 'Coming soon',
    processingLabel: 'Requires server engine',
  },
  {
    id: 'audio',
    title: 'Audio',
    description: 'Audio transcoding across MP3, WAV, M4A, and FLAC prepared for a future FFmpeg engine.',
    formats: 'MP3 · WAV · M4A · FLAC',
    availability: 'coming-soon',
    statusLabel: 'Coming soon',
    processingLabel: 'Requires server engine',
  },
  {
    id: 'video',
    title: 'Video',
    description: 'Video conversion, GIF creation, and audio extraction prepared for a future FFmpeg engine.',
    formats: 'MP4 · MOV · WEBM · GIF · MP3',
    availability: 'coming-soon',
    statusLabel: 'Coming soon',
    processingLabel: 'Requires server engine',
  },
];

export const IMAGE_RESIZE_PRESETS = [
  { id: 'fhd', label: '1920 × 1080', note: 'Full HD', width: 1920, height: 1080 },
  { id: 'hd', label: '1280 × 720', note: 'Web HD', width: 1280, height: 720 },
  { id: 'square', label: '1080 × 1080', note: 'Square', width: 1080, height: 1080 },
  { id: 'thumb', label: '800 × 600', note: 'Thumbnail', width: 800, height: 600 },
  { id: 'icon', label: '512 × 512', note: 'Icon', width: 512, height: 512 },
];

export interface UpcomingToolSpec {
  id: string;
  name: string;
  from: string;
  to: string;
  description: string;
}

export const DOCUMENT_TOOLS: UpcomingToolSpec[] = [
  { id: 'docx-pdf', name: 'DOCX to PDF', from: 'DOCX', to: 'PDF', description: 'Preserve layout, fonts, tables, and page breaks.' },
  { id: 'docx-txt', name: 'DOCX to TXT', from: 'DOCX', to: 'TXT', description: 'Extract plain UTF-8 text without formatting.' },
  { id: 'pdf-docx', name: 'PDF to DOCX', from: 'PDF', to: 'DOCX', description: 'Reconstruct editable paragraphs and tables.' },
  { id: 'txt-pdf', name: 'TXT to PDF', from: 'TXT', to: 'PDF', description: 'Typeset plain text onto formatted document pages.' },
  { id: 'rtf-txt', name: 'RTF to TXT', from: 'RTF', to: 'TXT', description: 'Strip rich-text styling into clean plain text.' },
];

export const AUDIO_TOOLS: UpcomingToolSpec[] = [
  { id: 'mp3-wav', name: 'MP3 to WAV', from: 'MP3', to: 'WAV', description: 'Decode to uncompressed PCM waveform audio.' },
  { id: 'wav-mp3', name: 'WAV to MP3', from: 'WAV', to: 'MP3', description: 'Encode uncompressed recordings to compact MP3.' },
  { id: 'm4a-mp3', name: 'M4A to MP3', from: 'M4A', to: 'MP3', description: 'Transcode Apple AAC audio for broad playback.' },
  { id: 'flac-mp3', name: 'FLAC to MP3', from: 'FLAC', to: 'MP3', description: 'Convert lossless archives to portable MP3.' },
  { id: 'wav-flac', name: 'WAV to FLAC', from: 'WAV', to: 'FLAC', description: 'Losslessly compress PCM audio into FLAC.' },
];

export const VIDEO_TOOLS: UpcomingToolSpec[] = [
  { id: 'mp4-webm', name: 'MP4 to WEBM', from: 'MP4', to: 'WEBM', description: 'Transcode to VP9/AV1 web-ready containers.' },
  { id: 'mov-mp4', name: 'MOV to MP4', from: 'MOV', to: 'MP4', description: 'Convert QuickTime recordings to H.264 MP4.' },
  { id: 'mp4-gif', name: 'MP4 to GIF', from: 'MP4', to: 'GIF', description: 'Generate trimmed looping animated GIF clips.' },
  { id: 'video-mp3', name: 'Video to MP3', from: 'VIDEO', to: 'MP3', description: 'Extract the audio track as compact MP3.' },
  { id: 'video-wav', name: 'Video to WAV', from: 'VIDEO', to: 'WAV', description: 'Extract uncompressed PCM audio from video.' },
];

export const UNSUPPORTED_ARCHIVE_FORMATS = ['RAR', '7Z', 'TAR', 'GZ', 'BZ2', 'XZ', 'ISO'];
