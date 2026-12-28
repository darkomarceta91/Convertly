export type RouteId =
  | 'home'
  | 'images'
  | 'pdf'
  | 'documents'
  | 'audio'
  | 'video'
  | 'archives'
  | 'inspector'
  | 'history'
  | 'settings'
  | 'privacy'
  | 'terms'
  | 'not-found';

export type JobStatus = 'waiting' | 'processing' | 'completed' | 'failed';

export type ImageOutputFormat =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'avif'
  | 'bmp'
  | 'tiff'
  | 'pdf'
  | 'ico'
  | 'gif';

export type CompressionMode = 'smallest' | 'balanced' | 'best';

export type RecommendationGoal =
  | 'web'
  | 'compatibility'
  | 'quality'
  | 'transparency'
  | 'smallest'
  | 'print'
  | 'social'
  | 'document';

export type PdfSubTool =
  | 'pdf-to-images'
  | 'images-to-pdf'
  | 'merge-pdf'
  | 'split-pdf'
  | 'organize-pdf'
  | 'compress-pdf';

export type ArchiveSubTool = 'create-zip' | 'extract-zip';

export type ToolAvailability = 'available' | 'partial' | 'coming-soon';

export interface ConversionResultArtifact {
  id: string;
  filename: string;
  blob: Blob;
  url: string;
  size: number;
  mimeType: string;
  format: string;
  width?: number;
  height?: number;
}

export interface ConversionJob {
  id: string;
  file: File;
  originalName: string;
  originalFormat: string;
  originalSize: number;
  targetFormat: string;
  status: JobStatus;
  progress: number;
  error?: string;
  previewUrl?: string;
  result?: ConversionResultArtifact;
  createdAt: number;
  note?: string;
  width?: number;
  height?: number;
}

export type ImageRotation = 0 | 90 | 180 | 270;
export type ImageCropMode = 'cover' | 'exact';

export interface ImageConversionOptions {
  outputFormat: ImageOutputFormat;
  quality: number; // 10 - 100
  targetSizeMB?: number; // optional target size compression
  resizeMode: 'original' | 'dimensions' | 'percentage' | 'preset' | 'crop';
  width?: number;
  height?: number;
  percentage?: number; // 10 - 200
  maintainAspectRatio: boolean;
  rotation?: ImageRotation;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  cropWidth?: number;
  cropHeight?: number;
  cropMode?: ImageCropMode;
  cropFocusX?: number; // 0 (left) to 1 (right), default 0.5
  cropFocusY?: number; // 0 (top) to 1 (bottom), default 0.5
  icoSize?: 32 | 64 | 128 | 256;
  preserveTransparency: boolean;
  stripGps?: boolean;
  stripMetadata?: boolean;
}

export interface PdfToImagesOptions {
  outputFormat: 'jpeg' | 'png' | 'webp';
  quality: number; // 0.1 - 1.0
  scale: number; // 1.0 - 3.0
  pageSelection: 'all' | 'custom';
  pageRange: string; // e.g., "1-3, 5"
}

export interface ImagesToPdfOptions {
  pageSize: 'a4' | 'letter' | 'original';
  orientation: 'portrait' | 'landscape' | 'auto';
  margin: number; // points: 0, 18, 36, 54
  fit: 'contain' | 'cover' | 'stretch';
}

export interface PdfPageItem {
  id: string;
  originalIndex: number; // 0-based
  pageNumber: number; // 1-based label
  rotation: 0 | 90 | 180 | 270;
  deleted: boolean;
  thumbnailUrl: string;
  width: number;
  height: number;
}

export interface ExtractedZipEntry {
  id: string;
  path: string;
  name: string;
  size: number;
  compressedSize?: number;
  compressionRatio?: number;
  isDirectory: boolean;
  blob?: Blob;
  url?: string;
  extension: string;
  mimeType: string;
  isSuspiciousPath?: boolean;
  isDangerousExtension?: boolean;
  isDuplicatePath?: boolean;
  isOversized?: boolean;
  blockedReason?: string;
  warningReason?: string;
}

export interface HistoryRepeatSettings {
  route: 'images' | 'pdf' | 'documents' | 'audio' | 'video' | 'archives';
  imageOutputFormat?: ImageOutputFormat;
  imageQuality?: number;
  compressionMode?: CompressionMode;
  resizeMode?: ImageConversionOptions['resizeMode'];
  width?: number;
  height?: number;
  percentage?: number;
  maintainAspectRatio?: boolean;
  icoSize?: 32 | 64 | 128 | 256;
  targetSizeMB?: number;
  pdfSubTool?: PdfSubTool;
  pdfImageFormat?: 'jpeg' | 'png' | 'webp';
  archiveSubTool?: ArchiveSubTool;
  documentTargetFormat?: 'pdf' | 'txt' | 'html' | 'docx' | 'jpg' | 'png';
  audioTargetFormat?: 'mp3' | 'wav' | 'ogg' | 'flac';
  videoTargetFormat?: 'mp4' | 'webm' | 'gif';
}

export interface HistoryEntry {
  id: string;
  originalName: string;
  sourceFormat: string;
  targetFormat: string;
  convertedAt: number;
  status: 'completed' | 'failed';
  originalSize: number;
  resultSize?: number;
  tool: string;
  errorMessage?: string;
  compressionMode?: CompressionMode;
  settings?: HistoryRepeatSettings;
}

export interface UserPreferences {
  defaultImageFormat: 'jpeg' | 'png' | 'webp';
  defaultImageQuality: number;
  defaultPdfImageFormat: 'jpeg' | 'png' | 'webp';
  autoDownloadSingle: boolean;
  preserveFilenames: boolean;
  historyLimit: number;
  customBackendUrl: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
}

export interface ConversionPreset {
  id: string;
  label: string;
  from: string;
  to: string;
  route: RouteId;
  description: string;
  imageTargetFormat?: ImageOutputFormat;
  imageCompressMode?: boolean;
  pdfSubTool?: PdfSubTool;
}

export interface ConversionEngineAdapter<TOptions = Record<string, unknown>> {
  id: string;
  name: string;
  availability: ToolAvailability;
  processingLocation: 'local-browser' | 'future-server';
  supportedInputFormats: string[];
  supportedOutputFormats: string[];
  isConfigured: () => boolean;
  convert: (file: File, options: TOptions) => Promise<ConversionResultArtifact>;
}

export interface RouteLaunchIntent {
  imageTargetFormat?: ImageOutputFormat;
  imageCompressFocus?: boolean;
  compressionMode?: CompressionMode;
  imageOptions?: Partial<ImageConversionOptions>;
  detectedSourceFormat?: string;
  pdfSubTool?: PdfSubTool;
  pdfImageFormat?: 'jpeg' | 'png' | 'webp';
  archiveSubTool?: ArchiveSubTool;
  documentTargetFormat?: 'pdf' | 'txt' | 'html' | 'docx' | 'jpg' | 'png';
  audioTargetFormat?: 'mp3' | 'wav' | 'ogg' | 'flac';
  videoTargetFormat?: 'mp4' | 'webm' | 'gif';
  files?: File[];
  timestamp: number;
}
