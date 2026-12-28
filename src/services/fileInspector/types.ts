import { RouteId, RouteLaunchIntent } from '../../types/conversion';
import { DetectedFileCategory } from '../../utils/fileUtils';
import { ZipInspectionReport } from '../archiveConverter';

export type IntegrityStatus = 'valid' | 'warning' | 'invalid' | 'unknown';

export const INTEGRITY_LABELS: Record<IntegrityStatus, string> = {
  valid: 'Valid structure detected',
  warning: 'Possible structural issue',
  invalid: 'Corrupted or invalid structure detected',
  unknown: 'Unable to verify',
};

export type DetectionConfidence = 'high' | 'medium' | 'low';

export interface UniversalDetectionResult {
  detectedFormat: string;
  detectedMime: string;
  category: DetectedFileCategory;
  extension: string;
  browserMime: string;
  fileSize: number;
  signatureHex: string;
  signatureLabel: string;
  internalMarkers: string[];
  extensionMatches: boolean | null; // null if no extension or unknown format
  mimeMatches: boolean | null; // null if browser omitted MIME or unknown format
  isSupportedByConvertly: boolean;
  confidence: DetectionConfidence;
  confidenceReason: string;
  mismatchWarning?: string;
}

export interface IntegrityFinding {
  level: 'info' | 'warning' | 'error';
  title: string;
  detail: string;
}

export interface ExifMetadata {
  make?: string;
  model?: string;
  software?: string;
  orientation?: string;
  orientationCode?: number;
  dateTime?: string;
  dateTimeOriginal?: string;
  colorSpace?: string;
  exposureTime?: string;
  fNumber?: string;
  iso?: number;
  focalLength?: string;
  gpsLatitude?: number;
  gpsLongitude?: number;
  gpsAltitude?: number;
}

export interface ImageAnalysis {
  width?: number;
  height?: number;
  aspectRatio?: string;
  colorSpace?: string;
  bitDepth?: number;
  hasTransparency?: boolean;
  isAnimated?: boolean;
  frameCount?: number;
  dpi?: string;
  iccProfileName?: string;
  exif?: ExifMetadata;
  exifAvailable: boolean;
  previewUrl?: string;
  notes: string[];
}

export interface PdfPageDimSummary {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  orientation: 'portrait' | 'landscape' | 'square';
}

export interface PdfAnalysis {
  pdfVersion?: string;
  pageCount?: number;
  portraitCount?: number;
  landscapeCount?: number;
  squareCount?: number;
  pages?: PdfPageDimSummary[];
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
  encrypted: boolean;
  hasSelectableText?: boolean;
  textSample?: string;
  embeddedImageCount?: number;
  previewUrl?: string;
  hasEofMarker?: boolean;
  notes: string[];
}

export interface AudioAnalysis {
  durationSec?: number;
  codec?: string;
  container?: string;
  bitrateKbps?: number;
  sampleRate?: number;
  channels?: number;
  channelLayout?: string;
  bitDepth?: number;
  playable?: boolean;
  previewUrl?: string;
  probedWithFfmpeg?: boolean;
  notes: string[];
}

export interface VideoAnalysis {
  durationSec?: number;
  container?: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  resolutionLabel?: string;
  fps?: number;
  bitrateKbps?: number;
  hasAudio?: boolean;
  audioSampleRate?: number;
  audioChannels?: number;
  hasMoovAtom?: boolean;
  playable?: boolean;
  previewUrl?: string;
  probedWithFfmpeg?: boolean;
  notes: string[];
}

export interface DocumentAnalysis {
  kind: 'docx' | 'txt' | 'html' | 'rtf' | 'other-office';
  encoding?: string;
  characterCount?: number;
  wordCount?: number;
  lineCount?: number;
  lineEndings?: string;
  paragraphCount?: number;
  tableCount?: number;
  embeddedImageCount?: number;
  embeddedImageNames?: string[];
  title?: string;
  author?: string;
  subject?: string;
  application?: string;
  createdDate?: string;
  modifiedDate?: string;
  declaredPageCount?: number;
  declaredWordCount?: number;
  externalResources?: string[];
  headingCount?: number;
  linkCount?: number;
  scriptTagCount?: number;
  iframeTagCount?: number;
  textPreview?: string;
  notes: string[];
}

export interface Sha256Result {
  status: 'computed' | 'skipped' | 'unavailable' | 'error';
  hash?: string;
  elapsedMs?: number;
  reason?: string;
}

export interface SmartInspectorAction {
  id: string;
  label: string;
  description: string;
  route: RouteId;
  intent: RouteLaunchIntent;
  primary?: boolean;
}

export interface UniversalInspectionReport {
  file: File;
  detection: UniversalDetectionResult;
  integrityStatus: IntegrityStatus;
  integrityFindings: IntegrityFinding[];
  sha256: Sha256Result;
  image?: ImageAnalysis;
  pdf?: PdfAnalysis;
  audio?: AudioAnalysis;
  video?: VideoAnalysis;
  document?: DocumentAnalysis;
  archive?: ZipInspectionReport;
  actions: SmartInspectorAction[];
  previewUrls: string[];
  analyzedAt: number;
  elapsedMs: number;
}
