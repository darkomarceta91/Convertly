import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
} from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { FileFormatIcon } from '../components/FileFormatIcon';
import { FileRecognitionEvent } from '../components/FileRecognitionOverlay';
import {
  FileDecodingOverlay,
  FileDecodingState,
} from '../components/FileDecodingOverlay';
import { useScrollToDownload } from '../hooks/useScrollToDownload';
import { buildRecognitionEvent } from '../utils/recognition';
import { SPRING_CONTROL } from '../utils/motion';
import {
  ConversionResultArtifact,
  HistoryEntry,
  ImagesToPdfOptions,
  PdfPageItem,
  PdfSubTool,
  PdfToImagesOptions,
  RouteLaunchIntent,
  UserPreferences,
} from '../types/conversion';
import {
  FILE_SIZE_LIMITS,
  createId,
  formatBytes,
  formatPercentDelta,
  isHeicFile,
  isPdfFile,
  isSupportedImageFile,
  isTiffFile,
  safeRevokeUrl,
  sniffFileSignature,
} from '../utils/fileUtils';
import {
  PdfCompressionMode,
  PdfOptimizeResult,
  getPdfMetadataAndThumbnails,
  getPdfPageCount,
  imagesToPdf,
  mergePdfs,
  optimizePdf,
  organizePdf,
  pdfToImages,
  splitPdf,
} from '../services/pdfConverter';
import { createImagePreviewUrl } from '../services/imageConverter';
import { downloadArtifact, downloadArtifactsAsZip, downloadBlob } from '../services/conversionManager';
import { CompressionComparison } from '../components/CompressionComparison';

interface PdfToolsPageProps {
  preferences: UserPreferences;
  launchIntent: RouteLaunchIntent | null;
  onConsumeIntent: () => void;
  onAddHistory: (entry: Omit<HistoryEntry, 'id' | 'convertedAt'>) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onFileDetected: (event: Omit<FileRecognitionEvent, 'id'>) => void;
  hideHeading?: boolean;
}

const PDF_TABS: { id: PdfSubTool; label: string }[] = [
  { id: 'pdf-to-images', label: 'PDF to Images' },
  { id: 'images-to-pdf', label: 'Images to PDF' },
  { id: 'merge-pdf', label: 'Merge PDF' },
  { id: 'split-pdf', label: 'Split PDF' },
  { id: 'organize-pdf', label: 'Organize PDF' },
  { id: 'compress-pdf', label: 'Optimize PDF' },
];

interface OrderedImageItem {
  id: string;
  file: File;
  previewUrl?: string;
  width?: number;
  height?: number;
}

interface OrderedPdfItem {
  id: string;
  file: File;
  pageCount?: number;
  error?: string;
}

export const PdfToolsPage: React.FC<PdfToolsPageProps> = ({
  preferences,
  launchIntent,
  onConsumeIntent,
  onAddHistory,
  onNotify,
  onFileDetected,
  hideHeading = false,
}) => {
  const [activeTool, setActiveTool] = useState<PdfSubTool>('pdf-to-images');
  const [isWorking, setIsWorking] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [decodingState, setDecodingState] = useState<FileDecodingState | null>(null);
  const [draggedOrgIndex, setDraggedOrgIndex] = useState<number | null>(null);
  const [dragOverOrgIndex, setDragOverOrgIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const addMoreImagesRef = useRef<HTMLInputElement | null>(null);
  const addMorePdfsRef = useRef<HTMLInputElement | null>(null);
  const {
    downloadSectionRef,
    isHighlighted: isDownloadHighlighted,
    triggerScrollToDownload,
    resetHighlight,
  } = useScrollToDownload();

  const trackUrl = useCallback((url?: string) => {
    if (url && url.startsWith('blob:')) {
      trackedUrlsRef.current.add(url);
    }
  }, []);

  const releaseUrl = useCallback((url?: string) => {
    if (url) {
      safeRevokeUrl(url);
      trackedUrlsRef.current.delete(url);
    }
  }, []);

  useEffect(() => {
    const urls = trackedUrlsRef.current;
    return () => {
      urls.forEach((u) => safeRevokeUrl(u));
      urls.clear();
    };
  }, []);

  const handleZipDownload = useCallback(
    async (artifacts: ConversionResultArtifact[], zipFilename: string) => {
      if (isZipping || artifacts.length === 0) return;
      setIsZipping(true);
      try {
        const zipArtifact = await downloadArtifactsAsZip(artifacts, zipFilename);
        safeRevokeUrl(zipArtifact.url);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create ZIP download.';
        setErrorMsg(msg);
        onNotify('error', 'ZIP download failed', msg);
      } finally {
        setIsZipping(false);
      }
    },
    [isZipping, onNotify]
  );

  const isActualPdfFile = async (file: File): Promise<boolean> => {
    if (isPdfFile(file)) return true;
    const sniffed = await sniffFileSignature(file);
    return sniffed.category === 'pdf';
  };

  const isActualImageFile = async (file: File): Promise<boolean> => {
    if (isSupportedImageFile(file)) return true;
    const sniffed = await sniffFileSignature(file);
    return sniffed.category === 'image';
  };

  // --- Tool 1: PDF to Images ---
  const [p2iFile, setP2iFile] = useState<File | null>(null);
  const [p2iPageCount, setP2iPageCount] = useState<number>(0);
  const [p2iOptions, setP2iOptions] = useState<PdfToImagesOptions>({
    outputFormat: preferences.defaultPdfImageFormat,
    quality: 0.9,
    scale: 2,
    pageSelection: 'all',
    pageRange: '1-3',
  });
  const [p2iResults, setP2iResults] = useState<ConversionResultArtifact[]>([]);

  // --- Tool 2: Images to PDF ---
  const [i2pItems, setI2pItems] = useState<OrderedImageItem[]>([]);
  const [i2pFilename, setI2pFilename] = useState('converted_images.pdf');
  const [i2pOptions, setI2pOptions] = useState<ImagesToPdfOptions>({
    pageSize: 'a4',
    orientation: 'auto',
    margin: 18,
    fit: 'contain',
  });
  const [i2pResult, setI2pResult] = useState<ConversionResultArtifact | null>(null);

  // --- Tool 3: Merge PDF ---
  const [mergeItems, setMergeItems] = useState<OrderedPdfItem[]>([]);
  const [mergeFilename, setMergeFilename] = useState('merged_document.pdf');
  const [mergeResult, setMergeResult] = useState<ConversionResultArtifact | null>(null);

  // --- Tool 4: Split PDF ---
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPageCount, setSplitPageCount] = useState(0);
  const [splitMode, setSplitMode] = useState<'every-page' | 'extract-single' | 'ranges'>('every-page');
  const [splitRangeInput, setSplitRangeInput] = useState('1-2, 3-4');
  const [splitResults, setSplitResults] = useState<ConversionResultArtifact[]>([]);

  // --- Tool 5: Organize PDF ---
  const [orgFile, setOrgFile] = useState<File | null>(null);
  const [orgPages, setOrgPages] = useState<PdfPageItem[]>([]);
  const [orgLoadingThumbs, setOrgLoadingThumbs] = useState(false);
  const [orgResult, setOrgResult] = useState<ConversionResultArtifact | null>(null);

  // --- Tool 6: Compress / Optimize PDF ---
  const [optFile, setOptFile] = useState<File | null>(null);
  const [optMode, setOptMode] = useState<PdfCompressionMode>('best');
  const [optStripMetadata, setOptStripMetadata] = useState(true);
  const [optResult, setOptResult] = useState<PdfOptimizeResult | null>(null);

  // File load helpers
  const loadP2iFile = useCallback(async (file: File, silent = false) => {
    setErrorMsg(null);
    if (file.size === 0) {
      setErrorMsg(`"${file.name}" is empty (0 bytes) and cannot be processed.`);
      return;
    }
    if (file.size > FILE_SIZE_LIMITS.pdfBytes) {
      setErrorMsg(`File exceeds the ${formatBytes(FILE_SIZE_LIMITS.pdfBytes)} browser limit.`);
      return;
    }
    if (!(await isActualPdfFile(file))) {
      setErrorMsg('Please select a valid PDF file.');
      return;
    }
    try {
      const count = await getPdfPageCount(file);
      p2iResults.forEach((r) => releaseUrl(r.url));
      setP2iResults([]);
      setP2iFile(file);
      setP2iPageCount(count);
      setP2iOptions((prev) => ({ ...prev, pageRange: count > 1 ? `1-${Math.min(count, 3)}` : '1' }));
      if (!silent) {
        onFileDetected(
          buildRecognitionEvent({
            files: [file],
            format: 'PDF',
            subtitle: `${count} ${count === 1 ? 'page' : 'pages'} ready to convert`,
            tone: 'detected',
          })
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open PDF file.');
    }
  }, [p2iResults, releaseUrl, onFileDetected]);

  const addI2pFiles = useCallback(async (files: File[], silent = false) => {
    setErrorMsg(null);
    const next: OrderedImageItem[] = [];
    const rejected: string[] = [];
    try {
      for (let idx = 0; idx < files.length; idx += 1) {
        const file = files[idx];
        if (file.size === 0) {
          rejected.push(`"${file.name}" (empty file)`);
          continue;
        }
        if (file.size > FILE_SIZE_LIMITS.imageBytes) {
          rejected.push(`"${file.name}" (exceeds ${formatBytes(FILE_SIZE_LIMITS.imageBytes)})`);
          continue;
        }
        if (!(await isActualImageFile(file))) {
          rejected.push(`"${file.name}" (unsupported format)`);
          continue;
        }
        const sniffed = await sniffFileSignature(file);
        const fmt = (sniffed.detectedFormat || 'IMAGE').toUpperCase();
        const needsLoader =
          isHeicFile(file) ||
          isTiffFile(file) ||
          ['HEIC', 'HEIF', 'HIF', 'TIFF', 'TIF'].includes(fmt);
        if (needsLoader) {
          setDecodingState({
            format: fmt,
            filename: file.name,
            fileSize: file.size,
            current: idx + 1,
            total: files.length,
          });
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => window.setTimeout(resolve, 0));
          });
        }
        let previewUrl: string | undefined;
        let width: number | undefined;
        let height: number | undefined;
        try {
          const preview = await createImagePreviewUrl(file);
          previewUrl = preview.url;
          width = preview.width;
          height = preview.height;
          trackUrl(previewUrl);
        } catch {
          // Leave undefined if thumbnail preview fails
        }
        next.push({ id: createId('i2p'), file, previewUrl, width, height });
      }
    } finally {
      setDecodingState(null);
    }
    if (next.length === 0) {
      setErrorMsg(
        rejected.length > 0
          ? `Skipped ${rejected.join(', ')}. Please select valid JPG, PNG, WEBP, AVIF, HEIC, BMP, GIF, ICO, or TIFF images.`
          : 'Please select JPG, PNG, WEBP, AVIF, HEIC, BMP, GIF, ICO, or TIFF images.'
      );
      return;
    }
    if (rejected.length > 0) {
      setErrorMsg(`Skipped: ${rejected.join(', ')}.`);
    }
    setI2pItems((prev) => [...prev, ...next]);
    if (i2pResult) {
      releaseUrl(i2pResult.url);
      setI2pResult(null);
    }
    if (!silent) {
      onFileDetected(
        buildRecognitionEvent({
          files: next.map((n) => n.file),
          format: 'IMAGE',
          subtitle: 'Ready to combine into a PDF',
          tone: 'detected',
        })
      );
    }
  }, [i2pResult, releaseUrl, trackUrl, onFileDetected]);

  const addMergeFiles = useCallback(async (files: File[], silent = false) => {
    setErrorMsg(null);
    const next: OrderedPdfItem[] = [];
    const rejected: string[] = [];
    for (const file of files) {
      if (file.size === 0) {
        rejected.push(`"${file.name}" (empty file)`);
        continue;
      }
      if (file.size > FILE_SIZE_LIMITS.pdfBytes) {
        rejected.push(`"${file.name}" (exceeds ${formatBytes(FILE_SIZE_LIMITS.pdfBytes)})`);
        continue;
      }
      if (!(await isActualPdfFile(file))) {
        rejected.push(`"${file.name}" (not a PDF)`);
        continue;
      }
      try {
        const count = await getPdfPageCount(file);
        next.push({ id: createId('mpdf'), file, pageCount: count });
      } catch (err) {
        next.push({
          id: createId('mpdf'),
          file,
          error: err instanceof Error ? err.message : 'Unreadable PDF',
        });
      }
    }
    if (next.length === 0) {
      setErrorMsg(
        rejected.length > 0
          ? `Skipped ${rejected.join(', ')}. Please select valid PDF files to merge.`
          : 'Please select valid PDF files to merge.'
      );
      return;
    }
    if (rejected.length > 0) {
      setErrorMsg(`Skipped: ${rejected.join(', ')}.`);
    }
    setMergeItems((prev) => [...prev, ...next]);
    if (mergeResult) {
      releaseUrl(mergeResult.url);
      setMergeResult(null);
    }
    if (!silent) {
      onFileDetected(
        buildRecognitionEvent({
          files: next.map((n) => n.file),
          format: 'PDF',
          subtitle: 'Added to merge queue',
          tone: 'detected',
        })
      );
    }
  }, [mergeResult, releaseUrl, onFileDetected]);

  const loadSplitFile = useCallback(async (file: File, silent = false) => {
    setErrorMsg(null);
    if (file.size === 0) {
      setErrorMsg(`"${file.name}" is empty (0 bytes) and cannot be processed.`);
      return;
    }
    if (file.size > FILE_SIZE_LIMITS.pdfBytes) {
      setErrorMsg(`File exceeds the ${formatBytes(FILE_SIZE_LIMITS.pdfBytes)} browser limit.`);
      return;
    }
    if (!(await isActualPdfFile(file))) {
      setErrorMsg('Please select a valid PDF file.');
      return;
    }
    try {
      const count = await getPdfPageCount(file);
      splitResults.forEach((r) => releaseUrl(r.url));
      setSplitResults([]);
      setSplitFile(file);
      setSplitPageCount(count);
      setSplitRangeInput(count >= 4 ? '1-2, 3-4' : count >= 2 ? '1, 2' : '1');
      if (!silent) {
        onFileDetected(
          buildRecognitionEvent({
            files: [file],
            format: 'PDF',
            subtitle: `${count} ${count === 1 ? 'page' : 'pages'} ready to split`,
            tone: 'detected',
          })
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read PDF file.');
    }
  }, [splitResults, releaseUrl, onFileDetected]);

  const loadOrgFile = useCallback(async (file: File, silent = false) => {
    setErrorMsg(null);
    if (file.size === 0) {
      setErrorMsg(`"${file.name}" is empty (0 bytes) and cannot be processed.`);
      return;
    }
    if (file.size > FILE_SIZE_LIMITS.pdfBytes) {
      setErrorMsg(`File exceeds the ${formatBytes(FILE_SIZE_LIMITS.pdfBytes)} browser limit.`);
      return;
    }
    if (!(await isActualPdfFile(file))) {
      setErrorMsg('Please select a valid PDF file.');
      return;
    }
    setOrgLoadingThumbs(true);
    setProgress(0);
    setProgressLabel('Rendering page previews...');
    orgPages.forEach((p) => releaseUrl(p.thumbnailUrl));
    if (orgResult) releaseUrl(orgResult.url);
    setOrgResult(null);

    try {
      const { pages } = await getPdfMetadataAndThumbnails(file, 260, (pct) => setProgress(pct));
      pages.forEach((p) => trackUrl(p.thumbnailUrl));
      setOrgFile(file);
      setOrgPages(pages);
      if (!silent) {
        onFileDetected(
          buildRecognitionEvent({
            files: [file],
            format: 'PDF',
            subtitle: `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} loaded`,
            tone: 'detected',
          })
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to render PDF pages.');
      setOrgFile(null);
      setOrgPages([]);
    } finally {
      setOrgLoadingThumbs(false);
      setProgress(0);
      setProgressLabel('');
    }
  }, [orgPages, orgResult, releaseUrl, trackUrl, onFileDetected]);

  const loadOptFile = useCallback(async (file: File, silent = false) => {
    setErrorMsg(null);
    if (file.size === 0) {
      setErrorMsg(`"${file.name}" is empty (0 bytes) and cannot be processed.`);
      return;
    }
    if (file.size > FILE_SIZE_LIMITS.pdfBytes) {
      setErrorMsg(`File exceeds the ${formatBytes(FILE_SIZE_LIMITS.pdfBytes)} browser limit.`);
      return;
    }
    if (!(await isActualPdfFile(file))) {
      setErrorMsg('Please select a valid PDF file.');
      return;
    }
    if (optResult?.artifact) releaseUrl(optResult.artifact.url);
    setOptResult(null);
    setOptFile(file);
    if (!silent) {
      onFileDetected(
        buildRecognitionEvent({
          files: [file],
          format: 'PDF',
          subtitle: 'Ready to optimize',
          tone: 'detected',
        })
      );
    }
  }, [optResult, releaseUrl, onFileDetected]);

  useEffect(() => {
    if (!launchIntent) return;
    const targetSub = launchIntent.pdfSubTool || 'pdf-to-images';
    setActiveTool(targetSub);
    if (launchIntent.pdfImageFormat) {
      setP2iOptions((prev) => ({ ...prev, outputFormat: launchIntent.pdfImageFormat! }));
    }
    if (launchIntent.files && launchIntent.files.length > 0) {
      const files = launchIntent.files;
      if (targetSub === 'images-to-pdf') void addI2pFiles(files, true);
      else if (targetSub === 'merge-pdf') void addMergeFiles(files, true);
      else if (targetSub === 'split-pdf') void loadSplitFile(files[0], true);
      else if (targetSub === 'organize-pdf') void loadOrgFile(files[0], true);
      else if (targetSub === 'compress-pdf') void loadOptFile(files[0], true);
      else void loadP2iFile(files[0], true);
    }
    onConsumeIntent();
  }, [launchIntent, onConsumeIntent, addI2pFiles, addMergeFiles, loadSplitFile, loadOrgFile, loadOptFile, loadP2iFile]);

  const switchTab = (tab: PdfSubTool) => {
    setActiveTool(tab);
    setErrorMsg(null);
    resetHighlight();
  };

  // --- Action Handlers ---
  const handleRunPdfToImages = async () => {
    if (!p2iFile || isWorking) return;
    setIsWorking(true);
    setErrorMsg(null);
    setProgress(0);
    setProgressLabel('Preparing document...');
    p2iResults.forEach((r) => releaseUrl(r.url));
    setP2iResults([]);

    try {
      const artifacts = await pdfToImages(p2iFile, p2iOptions, (pct, detail) => {
        setProgress(pct);
        if (detail) setProgressLabel(detail);
      });
      artifacts.forEach((a) => trackUrl(a.url));
      setP2iResults(artifacts);
      triggerScrollToDownload();
      const totalResultSize = artifacts.reduce((s, a) => s + a.size, 0);
      onAddHistory({
        originalName: p2iFile.name,
        sourceFormat: 'PDF',
        targetFormat: p2iOptions.outputFormat === 'jpeg' ? 'JPG' : p2iOptions.outputFormat.toUpperCase(),
        status: 'completed',
        originalSize: p2iFile.size,
        resultSize: totalResultSize,
        tool: 'PDF to Images',
        settings: {
          route: 'pdf',
          pdfSubTool: 'pdf-to-images',
          pdfImageFormat: p2iOptions.outputFormat,
        },
      });
      onNotify(
        'success',
        `Rendered ${artifacts.length} ${artifacts.length === 1 ? 'page' : 'pages'}`,
        `Saved as ${p2iOptions.outputFormat === 'jpeg' ? 'JPG' : p2iOptions.outputFormat.toUpperCase()}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF rendering failed.';
      setErrorMsg(msg);
      onNotify('error', 'Rendering failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const handleRunImagesToPdf = async () => {
    if (i2pItems.length === 0 || isWorking) return;
    setIsWorking(true);
    setErrorMsg(null);
    setProgress(0);
    if (i2pResult) releaseUrl(i2pResult.url);
    setI2pResult(null);

    try {
      const files = i2pItems.map((i) => i.file);
      const origTotal = files.reduce((s, f) => s + f.size, 0);
      const artifact = await imagesToPdf(files, i2pOptions, i2pFilename, (pct, detail) => {
        setProgress(pct);
        if (detail) setProgressLabel(detail);
      });
      trackUrl(artifact.url);
      setI2pResult(artifact);
      triggerScrollToDownload();
      onAddHistory({
        originalName: `${files.length} ${files.length === 1 ? 'image' : 'images'}`,
        sourceFormat: 'IMG',
        targetFormat: 'PDF',
        status: 'completed',
        originalSize: origTotal,
        resultSize: artifact.size,
        tool: 'Images to PDF',
        settings: { route: 'pdf', pdfSubTool: 'images-to-pdf' },
      });
      onNotify('success', 'PDF created', `${artifact.filename} is ready to download.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create PDF.';
      setErrorMsg(msg);
      onNotify('error', 'Creation failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const handleRunMerge = async () => {
    const validItems = mergeItems.filter((m) => !m.error);
    if (validItems.length < 2 || isWorking) {
      setErrorMsg('Add at least two readable PDF files to merge.');
      return;
    }
    setIsWorking(true);
    setErrorMsg(null);
    setProgress(0);
    if (mergeResult) releaseUrl(mergeResult.url);
    setMergeResult(null);

    try {
      const files = validItems.map((m) => m.file);
      const origTotal = files.reduce((s, f) => s + f.size, 0);
      const artifact = await mergePdfs(files, mergeFilename, (pct, detail) => {
        setProgress(pct);
        if (detail) setProgressLabel(detail);
      });
      trackUrl(artifact.url);
      setMergeResult(artifact);
      triggerScrollToDownload();
      onAddHistory({
        originalName: `${files.length} PDF files`,
        sourceFormat: 'PDF',
        targetFormat: 'PDF',
        status: 'completed',
        originalSize: origTotal,
        resultSize: artifact.size,
        tool: 'Merge PDF',
        settings: { route: 'pdf', pdfSubTool: 'merge-pdf' },
      });
      onNotify('success', 'PDFs merged', `${artifact.filename} is ready to download.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to merge PDFs.';
      setErrorMsg(msg);
      onNotify('error', 'Merge failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const handleRunSplit = async () => {
    if (!splitFile || isWorking) return;
    setIsWorking(true);
    setErrorMsg(null);
    setProgress(0);
    splitResults.forEach((r) => releaseUrl(r.url));
    setSplitResults([]);

    try {
      const artifacts = await splitPdf(splitFile, splitMode, splitRangeInput, (pct, detail) => {
        setProgress(pct);
        if (detail) setProgressLabel(detail);
      });
      artifacts.forEach((a) => trackUrl(a.url));
      setSplitResults(artifacts);
      triggerScrollToDownload();
      onAddHistory({
        originalName: splitFile.name,
        sourceFormat: 'PDF',
        targetFormat: 'PDF',
        status: 'completed',
        originalSize: splitFile.size,
        resultSize: artifacts.reduce((s, a) => s + a.size, 0),
        tool: 'Split PDF',
        settings: { route: 'pdf', pdfSubTool: 'split-pdf' },
      });
      onNotify(
        'success',
        `Created ${artifacts.length} PDF ${artifacts.length === 1 ? 'file' : 'files'}`,
        'Download individually or as a ZIP archive.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to split PDF.';
      setErrorMsg(msg);
      onNotify('error', 'Split failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const handleRunOrganize = async () => {
    if (!orgFile || isWorking) return;
    setIsWorking(true);
    setErrorMsg(null);
    setProgress(0);
    if (orgResult) releaseUrl(orgResult.url);
    setOrgResult(null);

    try {
      const artifact = await organizePdf(orgFile, orgPages, undefined, (pct) => setProgress(pct));
      trackUrl(artifact.url);
      setOrgResult(artifact);
      triggerScrollToDownload();
      onAddHistory({
        originalName: orgFile.name,
        sourceFormat: 'PDF',
        targetFormat: 'PDF',
        status: 'completed',
        originalSize: orgFile.size,
        resultSize: artifact.size,
        tool: 'Organize PDF',
        settings: { route: 'pdf', pdfSubTool: 'organize-pdf' },
      });
      onNotify('success', 'Organized PDF ready', `${artifact.filename} exported successfully.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export organized PDF.';
      setErrorMsg(msg);
      onNotify('error', 'Export failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const handleRunOptimize = async () => {
    if (!optFile || isWorking) return;
    setIsWorking(true);
    setErrorMsg(null);
    setProgress(0);
    if (optResult?.artifact) releaseUrl(optResult.artifact.url);
    setOptResult(null);

    try {
      const res = await optimizePdf(optFile, optStripMetadata, (pct) => setProgress(pct), optMode);
      if (res.artifact) trackUrl(res.artifact.url);
      setOptResult(res);
      triggerScrollToDownload();
      onAddHistory({
        originalName: optFile.name,
        sourceFormat: 'PDF',
        targetFormat: 'PDF',
        status: 'completed',
        originalSize: res.originalSize,
        resultSize: res.wasReduced ? res.optimizedSize : res.originalSize,
        tool: 'Optimize PDF',
        compressionMode: optMode,
        settings: { route: 'pdf', pdfSubTool: 'compress-pdf' },
      });
      if (res.wasReduced) {
        onNotify(
          'success',
          'PDF optimized',
          optMode === 'best'
            ? 'Structural overhead was reduced without losing sharpness.'
            : 'Pages were recompressed to reduce file size.'
        );
      } else {
        onNotify('info', 'No reduction achieved', 'Keep your original PDF — the output was not smaller.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF optimization failed.';
      setErrorMsg(msg);
      onNotify('error', 'Optimization failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const moveItem = <T,>(arr: T[], from: number, to: number): T[] => {
    if (to < 0 || to >= arr.length) return arr;
    const copy = [...arr];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    return copy;
  };

  const activeOrgPageCount = orgPages.filter((p) => !p.deleted).length;
  const jpgQualityProgress = `${((p2iOptions.quality - 0.2) / 0.8) * 100}%`;

  return (
    <div className="space-y-8 pb-10">
      {!hideHeading && (
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
            PDF Tools
          </h1>
          <p className="mt-1.5 text-[15px] text-[#5B5B63] max-w-xl">
            Render, assemble, merge, split, reorganize, and optimize PDF documents privately in your browser.
          </p>
        </div>
      )}

      {/* Sub-tool segmented control */}
      <div className="overflow-x-auto pb-1 -mx-1 px-1">
        <div className="inline-flex items-center gap-0.5 p-1 rounded-[11px] bg-[#F2F1EE]">
          {PDF_TABS.map((tab) => {
            const active = activeTool === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative px-3.5 py-[7px] rounded-[8px] text-[13px] transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[#111113] font-semibold'
                    : 'text-[#5B5B63] font-medium hover:text-[#111113]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="pdf-tab-pill"
                    transition={SPRING_CONTROL}
                    className="absolute inset-0 rounded-[8px] bg-white shadow-control"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B]"
        >
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
          <p className="leading-relaxed">{errorMsg}</p>
        </div>
      )}

      {/* TOOL 1: PDF TO IMAGES */}
      {activeTool === 'pdf-to-images' && (
        <div className="space-y-6">
          {!p2iFile ? (
            <DropZone
              onFilesSelected={(files) => void loadP2iFile(files[0])}
              accept=".pdf,application/pdf"
              multiple={false}
              title="Drop a PDF to export pages as images"
              subtitle="Choose JPG, PNG, or WEBP, pick specific pages, and download individually or as a ZIP."
              formatsHint="PDF · Processed locally via PDF.js"
              buttonLabel="Select PDF"
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_328px] gap-6 items-start">
              <div className="space-y-5 min-w-0">
                <div className="rounded-[16px] bg-white shadow-surface p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <FileFormatIcon format="PDF" />
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#111113] truncate">
                        {p2iFile.name}
                      </p>
                      <p className="text-[12px] text-[#5B5B63] font-mono tabular-nums mt-0.5">
                        {p2iPageCount} {p2iPageCount === 1 ? 'page' : 'pages'} · {formatBytes(p2iFile.size)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      p2iResults.forEach((r) => releaseUrl(r.url));
                      setP2iResults([]);
                      setP2iFile(null);
                      setP2iPageCount(0);
                    }}
                    className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:text-[#111113] hover:bg-black/[0.04] transition-colors"
                  >
                    Change file
                  </button>
                </div>

                {isWorking && (
                  <div className="rounded-[16px] bg-white shadow-surface p-5 space-y-3">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="flex items-center gap-2 font-medium text-[#111113]">
                        <Loader2 size={14.5} className="animate-spin text-[#0057FF]" />
                        {progressLabel || 'Rendering pages...'}
                      </span>
                      <span className="font-mono text-[12px] text-[#0057FF] font-semibold tabular-nums">
                        {progress}%
                      </span>
                    </div>
                    <div className="h-[4px] w-full rounded-full bg-black/[0.06] overflow-hidden">
                      <div
                        className="h-full w-full origin-left progress-bar-active rounded-full transition-transform duration-150 will-change-transform"
                        style={{ transform: `scaleX(${Math.max(0.05, Math.min(1, progress / 100))})` }}
                      />
                    </div>
                  </div>
                )}

                {p2iResults.length > 0 && (
                  <div className="space-y-4 animate-fade-in">
                    <div
                      ref={downloadSectionRef}
                      className={[
                        'scroll-mt-24 scroll-mb-24 flex flex-wrap items-center justify-between gap-3 px-5 py-4 rounded-[14px] bg-[#F2FBF5] border border-[#C6EED2]',
                        isDownloadHighlighted ? 'download-card-highlight' : '',
                      ].join(' ')}
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                        <CheckCircle2 size={18} className="text-[#16A34A] shrink-0 mt-0.5 sm:mt-0" />
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#14532D] leading-snug">
                            {p2iResults.length === 1 ? 'Your file is ready' : 'Your files are ready'}
                          </p>
                          <p className="mt-0.5 font-mono text-[12px] text-[#166534] tabular-nums truncate">
                            {p2iResults.length === 1 ? (
                              <>
                                <span className="font-sans font-medium text-[#14532D]">{p2iResults[0].filename}</span>
                                <span className="text-[#15803D]/45 mx-1.5">·</span>
                                <span className="font-semibold">{p2iResults[0].format}</span>
                                <span className="text-[#15803D]/45 mx-1.5">·</span>
                                {formatBytes(p2iResults[0].size)}
                              </>
                            ) : (
                              <>
                                {p2iResults.length} pages · {p2iResults[0].format} · {formatBytes(p2iResults.reduce((s, r) => s + r.size, 0))}
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      {p2iResults.length === 1 ? (
                        <button
                          type="button"
                          onClick={() => downloadArtifact(p2iResults[0])}
                          className={[
                            'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                            isDownloadHighlighted ? 'download-btn-highlight' : '',
                          ].join(' ')}
                        >
                          <Download size={14} />
                          <span>Download {p2iResults[0].format}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isZipping}
                          onClick={() =>
                            void handleZipDownload(
                              p2iResults,
                              `${p2iFile.name.replace(/\.pdf$/i, '')}_images.zip`
                            )
                          }
                          className={[
                            'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap shrink-0 w-full sm:w-auto',
                            isDownloadHighlighted ? 'download-btn-highlight' : '',
                          ].join(' ')}
                        >
                          {isZipping ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Archive size={14} />
                          )}
                          <span>{isZipping ? 'Creating ZIP...' : 'Download all (.zip)'}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                      {p2iResults.map((item) => (
                        <div
                          key={item.id}
                          className="group rounded-[14px] bg-white shadow-surface overflow-hidden flex flex-col"
                        >
                          <div className="aspect-[3/4] bg-[#F4F3F0] flex items-center justify-center p-3 overflow-hidden">
                            <img
                              src={item.url}
                              alt={item.filename}
                              className="max-h-full max-w-full object-contain rounded-[3px] shadow-[0_3px_12px_rgba(0,0,0,0.09)] bg-white"
                            />
                          </div>
                          <div className="p-3 border-t border-black/[0.055] flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[12px] font-medium text-[#111113] truncate">
                                {item.filename}
                              </p>
                              <p className="text-[11px] font-mono text-[#888891] tabular-nums">
                                {formatBytes(item.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => downloadArtifact(item)}
                              aria-label={`Download ${item.filename}`}
                              className="press-scale p-2 rounded-[8px] bg-[#EEF4FF] text-[#0057FF] hover:bg-[#0057FF] hover:text-white transition-colors shrink-0"
                            >
                              <Download size={13.5} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <aside className="rounded-[18px] bg-white shadow-surface p-6 space-y-5 lg:sticky lg:top-[80px]">
                <div>
                  <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                    Output format
                  </label>
                  <div className="grid grid-cols-3 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px]">
                    {(['png', 'jpeg', 'webp'] as const).map((fmt) => {
                      const active = p2iOptions.outputFormat === fmt;
                      return (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setP2iOptions((p) => ({ ...p, outputFormat: fmt }))}
                          className={`relative py-[7px] rounded-[8px] text-[12.5px] font-semibold transition-colors ${
                            active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="p2i-format-pill"
                              transition={SPRING_CONTROL}
                              className="absolute inset-0 rounded-[8px] bg-white shadow-control"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{fmt === 'jpeg' ? 'JPG' : fmt.toUpperCase()}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                    Pages to export
                  </label>
                  <div className="grid grid-cols-2 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px] mb-2.5">
                    {([
                      ['all', 'All pages'],
                      ['custom', 'Selected'],
                    ] as const).map(([val, label]) => {
                      const active = p2iOptions.pageSelection === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setP2iOptions((p) => ({ ...p, pageSelection: val }))}
                          className={`relative py-1.5 rounded-[7px] text-[12px] font-medium transition-colors ${
                            active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="p2i-pages-pill"
                              transition={SPRING_CONTROL}
                              className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {p2iOptions.pageSelection === 'custom' && (
                    <input
                      type="text"
                      value={p2iOptions.pageRange}
                      onChange={(e) => setP2iOptions((p) => ({ ...p, pageRange: e.target.value }))}
                      placeholder="e.g., 1-3, 5"
                      className="w-full rounded-[9px] border border-black/[0.12] px-3 py-2 font-mono text-[13px] focus:border-[#0057FF] outline-none"
                    />
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[12.5px] font-semibold text-[#111113]">
                      Resolution scale
                    </label>
                    <span className="font-mono text-[11.5px] text-[#0057FF] font-semibold tabular-nums">
                      {p2iOptions.scale}× ({Math.round(72 * p2iOptions.scale)} DPI)
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px]">
                    {[1, 2, 3].map((scale) => {
                      const active = p2iOptions.scale === scale;
                      return (
                        <button
                          key={scale}
                          type="button"
                          onClick={() => setP2iOptions((p) => ({ ...p, scale }))}
                          className={`relative py-1.5 rounded-[7px] text-[12px] font-medium transition-colors ${
                            active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="p2i-scale-pill"
                              transition={SPRING_CONTROL}
                              className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{scale}×</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {p2iOptions.outputFormat !== 'png' && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-[12.5px] font-semibold text-[#111113]">
                        {p2iOptions.outputFormat === 'webp' ? 'WEBP' : 'JPG'} quality
                      </label>
                      <span className="font-mono text-[12px] text-[#0057FF] font-semibold tabular-nums">
                        {Math.round(p2iOptions.quality * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={p2iOptions.quality}
                      style={{ '--range-progress': jpgQualityProgress } as React.CSSProperties}
                      onChange={(e) => setP2iOptions((p) => ({ ...p, quality: Number(e.target.value) }))}
                      className="convertly-slider w-full"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => void handleRunPdfToImages()}
                  className="press-scale w-full py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
                >
                  {isWorking ? 'Rendering...' : 'Convert to images'}
                </button>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* TOOL 2: IMAGES TO PDF */}
      {activeTool === 'images-to-pdf' && (
        <div className="space-y-6">
          {i2pItems.length === 0 ? (
            <DropZone
              onFilesSelected={(files) => void addI2pFiles(files)}
              accept=".jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.bmp,.gif,.ico,.tif,.tiff,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/bmp,image/gif,image/x-icon,image/vnd.microsoft.icon,image/tiff"
              title="Drop images to combine into a PDF"
              subtitle="Reorder pages, choose A4, Letter, or original dimensions, and set margins."
              formatsHint="JPG · PNG · WEBP · AVIF · HEIC · BMP · GIF · ICO · TIFF"
              buttonLabel="Select images"
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_328px] gap-6 items-start">
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[13.5px] font-semibold text-[#111113] tabular-nums">
                    {i2pItems.length} {i2pItems.length === 1 ? 'image' : 'images'} in page order
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={addMoreImagesRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.bmp,.gif,.ico,.tif,.tiff,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/bmp,image/gif,image/x-icon,image/vnd.microsoft.icon,image/tiff"
                      multiple
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0) void addI2pFiles(files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => addMoreImagesRef.current?.click()}
                      className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white shadow-surface text-[12.5px] font-medium text-[#111113] hover:bg-[#FAF9F7]"
                    >
                      <Plus size={14} />
                      <span>Add images</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        i2pItems.forEach((i) => releaseUrl(i.previewUrl));
                        setI2pItems([]);
                        if (i2pResult) releaseUrl(i2pResult.url);
                        setI2pResult(null);
                      }}
                      className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:text-[#C62828] hover:bg-[#FEF2F2]"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {i2pResult && (
                  <div
                    ref={downloadSectionRef}
                    className={[
                      'scroll-mt-24 scroll-mb-24 rounded-[14px] bg-[#F2FBF5] border border-[#C6EED2] px-5 py-4 flex flex-wrap items-center justify-between gap-3 animate-fade-in',
                      isDownloadHighlighted ? 'download-card-highlight' : '',
                    ].join(' ')}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <CheckCircle2 size={18} className="text-[#16A34A] shrink-0 mt-0.5 sm:mt-0" />
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#14532D] leading-snug">
                          Your file is ready
                        </p>
                        <p className="mt-0.5 font-mono text-[12px] text-[#166534] tabular-nums truncate">
                          <span className="font-sans font-medium text-[#14532D]">{i2pResult.filename}</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          <span className="font-semibold">PDF</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          {formatBytes(i2pResult.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadArtifact(i2pResult)}
                      className={[
                        'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                        isDownloadHighlighted ? 'download-btn-highlight' : '',
                      ].join(' ')}
                    >
                      <Download size={14} />
                      <span>Download PDF</span>
                    </button>
                  </div>
                )}

                <ul className="rounded-[16px] bg-white shadow-surface divide-y divide-black/[0.05] overflow-hidden">
                  {i2pItems.map((item, idx) => (
                    <li key={item.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F7] transition-colors">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span className="font-mono text-[11.5px] text-[#888891] w-5 text-right tabular-nums shrink-0">
                          {idx + 1}
                        </span>
                        <div className="w-11 h-11 rounded-[9px] shadow-[0_0_0_1px_rgba(0,0,0,0.08)] transparency-grid overflow-hidden shrink-0 flex items-center justify-center">
                          {item.previewUrl ? (
                            <img src={item.previewUrl} alt={item.file.name} className="w-full h-full object-cover" />
                          ) : (
                            <FileFormatIcon format="IMG" size="sm" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-medium text-[#111113] truncate">
                            {item.file.name}
                          </p>
                          <p className="text-[11.5px] font-mono text-[#5B5B63] tabular-nums">
                            {formatBytes(item.file.size)}
                            {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => setI2pItems((prev) => moveItem(prev, idx, idx - 1))}
                          aria-label="Move up"
                          className="p-1.5 rounded-[7px] text-[#5B5B63] hover:bg-black/[0.04] disabled:opacity-25"
                        >
                          <ArrowUp size={14.5} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === i2pItems.length - 1}
                          onClick={() => setI2pItems((prev) => moveItem(prev, idx, idx + 1))}
                          aria-label="Move down"
                          className="p-1.5 rounded-[7px] text-[#5B5B63] hover:bg-black/[0.04] disabled:opacity-25"
                        >
                          <ArrowDown size={14.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            releaseUrl(item.previewUrl);
                            setI2pItems((prev) => prev.filter((x) => x.id !== item.id));
                          }}
                          aria-label={`Remove ${item.file.name}`}
                          className="p-1.5 rounded-[7px] text-[#888891] hover:text-[#C62828] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 size={14.5} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <aside className="rounded-[18px] bg-white shadow-surface p-6 space-y-5 lg:sticky lg:top-[80px]">
                <div>
                  <label htmlFor="i2p-filename" className="block text-[12.5px] font-semibold text-[#111113] mb-1.5">
                    Output filename
                  </label>
                  <input
                    id="i2p-filename"
                    type="text"
                    value={i2pFilename}
                    onChange={(e) => setI2pFilename(e.target.value)}
                    className="w-full rounded-[9px] border border-black/[0.12] px-3 py-2 text-[13px] focus:border-[#0057FF] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                    Page size
                  </label>
                  <div className="grid grid-cols-3 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px] text-[12px]">
                    {(['a4', 'letter', 'original'] as const).map((sz) => {
                      const active = i2pOptions.pageSize === sz;
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setI2pOptions((p) => ({ ...p, pageSize: sz }))}
                          className={`relative py-1.5 rounded-[7px] font-medium capitalize transition-colors ${
                            active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="i2p-pagesize-pill"
                              transition={SPRING_CONTROL}
                              className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{sz === 'a4' ? 'A4' : sz}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {i2pOptions.pageSize !== 'original' && (
                  <div>
                    <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                      Orientation
                    </label>
                    <div className="grid grid-cols-3 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px] text-[12px]">
                      {(['auto', 'portrait', 'landscape'] as const).map((ori) => {
                        const active = i2pOptions.orientation === ori;
                        return (
                          <button
                            key={ori}
                            type="button"
                            onClick={() => setI2pOptions((p) => ({ ...p, orientation: ori }))}
                            className={`relative py-1.5 rounded-[7px] font-medium capitalize transition-colors ${
                              active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="i2p-orientation-pill"
                                transition={SPRING_CONTROL}
                                className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                                aria-hidden="true"
                              />
                            )}
                            <span className="relative z-10">{ori}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                    Margins
                  </label>
                  <div className="grid grid-cols-4 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px] text-[11.5px]">
                    {[
                      [0, 'None'],
                      [18, 'Small'],
                      [36, 'Med'],
                      [54, 'Large'],
                    ].map(([val, label]) => {
                      const active = i2pOptions.margin === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setI2pOptions((p) => ({ ...p, margin: Number(val) }))}
                          className={`relative py-1.5 rounded-[7px] font-medium transition-colors ${
                            active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="i2p-margin-pill"
                              transition={SPRING_CONTROL}
                              className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                    Image fit
                  </label>
                  <div className="grid grid-cols-3 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px] text-[12px]">
                    {(['contain', 'cover', 'stretch'] as const).map((fit) => {
                      const active = i2pOptions.fit === fit;
                      return (
                        <button
                          key={fit}
                          type="button"
                          onClick={() => setI2pOptions((p) => ({ ...p, fit }))}
                          className={`relative py-1.5 rounded-[7px] font-medium capitalize transition-colors ${
                            active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="i2p-fit-pill"
                              transition={SPRING_CONTROL}
                              className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                              aria-hidden="true"
                            />
                          )}
                          <span className="relative z-10">{fit}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => void handleRunImagesToPdf()}
                  className="press-scale w-full py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
                >
                  {isWorking ? `Building PDF (${progress}%)...` : 'Create PDF'}
                </button>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* TOOL 3: MERGE PDF */}
      {activeTool === 'merge-pdf' && (
        <div className="space-y-6">
          {mergeItems.length === 0 ? (
            <DropZone
              onFilesSelected={(files) => void addMergeFiles(files)}
              accept=".pdf,application/pdf"
              title="Drop multiple PDFs to merge into one"
              subtitle="Arrange your documents in exact sequence before combining."
              formatsHint="PDF · Two or more files"
              buttonLabel="Select PDFs"
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_328px] gap-6 items-start">
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[13.5px] font-semibold text-[#111113] tabular-nums">
                    {mergeItems.length} PDF {mergeItems.length === 1 ? 'document' : 'documents'} ·{' '}
                    <span className="font-mono font-normal text-[#5B5B63]">
                      {mergeItems.reduce((s, m) => s + (m.pageCount || 0), 0)} pages
                    </span>
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={addMorePdfsRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      multiple
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0) void addMergeFiles(files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => addMorePdfsRef.current?.click()}
                      className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white shadow-surface text-[12.5px] font-medium text-[#111113] hover:bg-[#FAF9F7]"
                    >
                      <Plus size={14} />
                      <span>Add PDFs</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMergeItems([]);
                        if (mergeResult) releaseUrl(mergeResult.url);
                        setMergeResult(null);
                      }}
                      className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:text-[#C62828] hover:bg-[#FEF2F2]"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {mergeResult && (
                  <div
                    ref={downloadSectionRef}
                    className={[
                      'scroll-mt-24 scroll-mb-24 rounded-[14px] bg-[#F2FBF5] border border-[#C6EED2] px-5 py-4 flex flex-wrap items-center justify-between gap-3 animate-fade-in',
                      isDownloadHighlighted ? 'download-card-highlight' : '',
                    ].join(' ')}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <CheckCircle2 size={18} className="text-[#16A34A] shrink-0 mt-0.5 sm:mt-0" />
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#14532D] leading-snug">
                          Your file is ready
                        </p>
                        <p className="mt-0.5 font-mono text-[12px] text-[#166534] tabular-nums truncate">
                          <span className="font-sans font-medium text-[#14532D]">{mergeResult.filename}</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          <span className="font-semibold">PDF</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          {formatBytes(mergeResult.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadArtifact(mergeResult)}
                      className={[
                        'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                        isDownloadHighlighted ? 'download-btn-highlight' : '',
                      ].join(' ')}
                    >
                      <Download size={14} />
                      <span>Download PDF</span>
                    </button>
                  </div>
                )}

                <ul className="rounded-[16px] bg-white shadow-surface divide-y divide-black/[0.05] overflow-hidden">
                  {mergeItems.map((item, idx) => (
                    <li key={item.id} className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#FAF9F7] transition-colors">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span className="font-mono text-[11.5px] text-[#888891] w-5 text-right tabular-nums shrink-0">
                          {idx + 1}
                        </span>
                        <FileFormatIcon format="PDF" size="sm" />
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-medium text-[#111113] truncate">
                            {item.file.name}
                          </p>
                          {item.error ? (
                            <p className="text-[12px] text-[#C62828]">{item.error}</p>
                          ) : (
                            <p className="text-[11.5px] font-mono text-[#5B5B63] tabular-nums">
                              {item.pageCount} {item.pageCount === 1 ? 'page' : 'pages'} · {formatBytes(item.file.size)}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => setMergeItems((prev) => moveItem(prev, idx, idx - 1))}
                          aria-label="Move up"
                          className="p-1.5 rounded-[7px] text-[#5B5B63] hover:bg-black/[0.04] disabled:opacity-25"
                        >
                          <ArrowUp size={14.5} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === mergeItems.length - 1}
                          onClick={() => setMergeItems((prev) => moveItem(prev, idx, idx + 1))}
                          aria-label="Move down"
                          className="p-1.5 rounded-[7px] text-[#5B5B63] hover:bg-black/[0.04] disabled:opacity-25"
                        >
                          <ArrowDown size={14.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMergeItems((prev) => prev.filter((x) => x.id !== item.id))}
                          aria-label={`Remove ${item.file.name}`}
                          className="p-1.5 rounded-[7px] text-[#888891] hover:text-[#C62828] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 size={14.5} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <aside className="rounded-[18px] bg-white shadow-surface p-6 space-y-5 lg:sticky lg:top-[80px]">
                <div>
                  <label htmlFor="merge-filename" className="block text-[12.5px] font-semibold text-[#111113] mb-1.5">
                    Merged filename
                  </label>
                  <input
                    id="merge-filename"
                    type="text"
                    value={mergeFilename}
                    onChange={(e) => setMergeFilename(e.target.value)}
                    className="w-full rounded-[9px] border border-black/[0.12] px-3 py-2 text-[13px] focus:border-[#0057FF] outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={isWorking || mergeItems.filter((m) => !m.error).length < 2}
                  onClick={() => void handleRunMerge()}
                  className="press-scale w-full py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
                >
                  {isWorking ? `Merging (${progress}%)...` : 'Merge PDFs'}
                </button>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* TOOL 4: SPLIT PDF */}
      {activeTool === 'split-pdf' && (
        <div className="space-y-6">
          {!splitFile ? (
            <DropZone
              onFilesSelected={(files) => void loadSplitFile(files[0])}
              accept=".pdf,application/pdf"
              multiple={false}
              title="Drop a PDF to split or extract pages"
              subtitle="Split into single pages, extract specific pages, or divide by custom ranges."
              formatsHint="PDF · Local processing"
              buttonLabel="Select PDF"
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_336px] gap-6 items-start">
              <div className="space-y-5 min-w-0">
                <div className="rounded-[16px] bg-white shadow-surface p-4 sm:px-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <FileFormatIcon format="PDF" />
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#111113] truncate">
                        {splitFile.name}
                      </p>
                      <p className="text-[12px] font-mono text-[#5B5B63] tabular-nums mt-0.5">
                        {splitPageCount} {splitPageCount === 1 ? 'page' : 'pages'} · {formatBytes(splitFile.size)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      splitResults.forEach((r) => releaseUrl(r.url));
                      setSplitResults([]);
                      setSplitFile(null);
                    }}
                    className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:bg-black/[0.04]"
                  >
                    Change file
                  </button>
                </div>

                {splitResults.length > 0 && (
                  <div className="rounded-[16px] bg-white shadow-surface overflow-hidden animate-fade-in">
                    <div
                      ref={downloadSectionRef}
                      className={[
                        'scroll-mt-24 scroll-mb-24 px-5 py-4 border-b border-black/[0.06] bg-[#F2FBF5] flex flex-wrap items-center justify-between gap-3',
                        isDownloadHighlighted ? 'download-card-highlight' : '',
                      ].join(' ')}
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                        <CheckCircle2 size={18} className="text-[#16A34A] shrink-0 mt-0.5 sm:mt-0" />
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#14532D] leading-snug">
                            {splitResults.length === 1 ? 'Your file is ready' : 'Your files are ready'}
                          </p>
                          <p className="mt-0.5 font-mono text-[12px] text-[#166534] tabular-nums truncate">
                            {splitResults.length === 1 ? (
                              <>
                                <span className="font-sans font-medium text-[#14532D]">{splitResults[0].filename}</span>
                                <span className="text-[#15803D]/45 mx-1.5">·</span>
                                <span className="font-semibold">PDF</span>
                                <span className="text-[#15803D]/45 mx-1.5">·</span>
                                {formatBytes(splitResults[0].size)}
                              </>
                            ) : (
                              <>
                                {splitResults.length} PDF files · {formatBytes(splitResults.reduce((s, r) => s + r.size, 0))}
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      {splitResults.length === 1 ? (
                        <button
                          type="button"
                          onClick={() => downloadArtifact(splitResults[0])}
                          className={[
                            'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                            isDownloadHighlighted ? 'download-btn-highlight' : '',
                          ].join(' ')}
                        >
                          <Download size={14} />
                          <span>Download PDF</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isZipping}
                          onClick={() =>
                            void handleZipDownload(
                              splitResults,
                              `${splitFile.name.replace(/\.pdf$/i, '')}_split.zip`
                            )
                          }
                          className={[
                            'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap shrink-0 w-full sm:w-auto',
                            isDownloadHighlighted ? 'download-btn-highlight' : '',
                          ].join(' ')}
                        >
                          {isZipping ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Archive size={14} />
                          )}
                          <span>{isZipping ? 'Creating ZIP...' : 'Download all (.zip)'}</span>
                        </button>
                      )}
                    </div>
                    <ul className="divide-y divide-black/[0.05]">
                      {splitResults.map((res) => (
                        <li key={res.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F7]">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[#111113] truncate">
                              {res.filename}
                            </p>
                            <p className="text-[11.5px] font-mono text-[#888891] tabular-nums">
                              {formatBytes(res.size)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => downloadArtifact(res)}
                            className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#EEF4FF] text-[#0057FF] text-[12px] font-medium hover:bg-[#0057FF] hover:text-white transition-colors"
                          >
                            <Download size={13} />
                            <span>Download</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <aside className="rounded-[18px] bg-white shadow-surface p-6 space-y-5 lg:sticky lg:top-[80px]">
                <div className="space-y-1.5">
                  <label className="block text-[12.5px] font-semibold text-[#111113] mb-2">
                    Split mode
                  </label>
                  {([
                    ['every-page', 'Split every page into its own PDF'],
                    ['extract-single', 'Extract selected pages into one PDF'],
                    ['ranges', 'Split into separate files by ranges'],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSplitMode(mode)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-[10px] text-[12.5px] transition-all ${
                        splitMode === mode
                          ? 'bg-[#EEF4FF] text-[#0057FF] font-semibold shadow-[0_0_0_1px_rgba(0,87,255,0.3)]'
                          : 'bg-[#F6F5F2] text-[#111113] hover:bg-[#E9E8E4]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {splitMode !== 'every-page' && (
                  <div className="animate-fade-in">
                    <label htmlFor="split-range" className="block text-[12.5px] font-semibold text-[#111113] mb-1.5">
                      {splitMode === 'extract-single' ? 'Pages to extract' : 'Ranges (comma-separated)'}
                    </label>
                    <input
                      id="split-range"
                      type="text"
                      value={splitRangeInput}
                      onChange={(e) => setSplitRangeInput(e.target.value)}
                      placeholder={splitMode === 'extract-single' ? 'e.g., 1, 3-5' : 'e.g., 1-2, 3-4, 5'}
                      className="w-full rounded-[9px] border border-black/[0.12] px-3 py-2 font-mono text-[13px] focus:border-[#0057FF] outline-none"
                    />
                    <p className="mt-1.5 text-[11.5px] text-[#888891]">
                      Document has {splitPageCount} {splitPageCount === 1 ? 'page' : 'pages'}.
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => void handleRunSplit()}
                  className="press-scale w-full py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
                >
                  {isWorking ? `Splitting (${progress}%)...` : 'Split PDF'}
                </button>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* TOOL 5: ORGANIZE PDF */}
      {activeTool === 'organize-pdf' && (
        <div className="space-y-6">
          {!orgFile && !orgLoadingThumbs ? (
            <DropZone
              onFilesSelected={(files) => void loadOrgFile(files[0])}
              accept=".pdf,application/pdf"
              multiple={false}
              title="Drop a PDF to preview, rotate, delete, or reorder pages"
              subtitle="Every page thumbnail renders locally so you can rearrange and export cleanly."
              formatsHint="PDF · Interactive page organizer"
              buttonLabel="Select PDF"
            />
          ) : orgLoadingThumbs ? (
            <div className="rounded-[16px] bg-white shadow-surface p-12 text-center space-y-3">
              <Loader2 size={22} className="animate-spin text-[#0057FF] mx-auto" />
              <p className="text-[14px] font-medium text-[#111113] tabular-nums">
                Rendering page previews · {progress}%
              </p>
              <div className="max-w-xs mx-auto h-[4px] rounded-full bg-black/[0.06] overflow-hidden">
                <div
                  className="h-full w-full origin-left progress-bar-active rounded-full transition-transform duration-150 will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.06, Math.min(1, progress / 100))})` }}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-[16px] bg-white shadow-surface px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-[14px] font-semibold text-[#111113]">{orgFile?.name}</p>
                  <p className="text-[12px] font-mono text-[#5B5B63] tabular-nums mt-0.5">
                    {activeOrgPageCount} of {orgPages.length} pages kept
                    {orgPages[0] ? ` · ${orgPages[0].width}×${orgPages[0].height} pt` : ''}
                    {orgPages.some((p) => p.width !== orgPages[0]?.width || p.height !== orgPages[0]?.height)
                      ? ' (mixed sizes)'
                      : ''}
                    {' · Drag pages to reorder'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isWorking || activeOrgPageCount === 0}
                    onClick={() => {
                      if (!orgFile) return;
                      const keptNumbers = orgPages
                        .filter((p) => !p.deleted)
                        .map((p) => p.pageNumber)
                        .join(', ');
                      if (!keptNumbers) return;
                      setActiveTool('pdf-to-images');
                      setP2iFile(orgFile);
                      setP2iPageCount(orgPages.length);
                      setP2iOptions((prev) => ({
                        ...prev,
                        outputFormat: 'jpeg',
                        pageSelection: 'custom',
                        pageRange: keptNumbers,
                      }));
                      onNotify('info', 'Ready to export images', `Pre-filled pages: ${keptNumbers}`);
                    }}
                    className="press-scale px-3 py-2 rounded-[9px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0] disabled:opacity-50"
                  >
                    Export kept as JPG/PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      orgPages.forEach((p) => releaseUrl(p.thumbnailUrl));
                      if (orgResult) releaseUrl(orgResult.url);
                      setOrgFile(null);
                      setOrgPages([]);
                      setOrgResult(null);
                    }}
                    className="px-3 py-2 rounded-[9px] text-[12.5px] font-medium text-[#5B5B63] hover:bg-black/[0.04]"
                  >
                    Change file
                  </button>
                  <button
                    type="button"
                    disabled={isWorking || activeOrgPageCount === 0}
                    onClick={() => void handleRunOrganize()}
                    className="press-scale px-4 py-2 rounded-[9px] bg-[#0057FF] text-white text-[13px] font-semibold hover:bg-[#0046D5] disabled:opacity-60"
                  >
                    {isWorking ? 'Exporting...' : 'Export organized PDF'}
                  </button>
                </div>
              </div>

              {orgResult && (
                <div
                  ref={downloadSectionRef}
                  className={[
                    'scroll-mt-24 scroll-mb-24 rounded-[14px] bg-[#F2FBF5] border border-[#C6EED2] px-5 py-4 flex flex-wrap items-center justify-between gap-3 animate-fade-in',
                    isDownloadHighlighted ? 'download-card-highlight' : '',
                  ].join(' ')}
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <CheckCircle2 size={18} className="text-[#16A34A] shrink-0 mt-0.5 sm:mt-0" />
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#14532D] leading-snug">
                        Your file is ready
                      </p>
                      <p className="mt-0.5 font-mono text-[12px] text-[#166534] tabular-nums truncate">
                        <span className="font-sans font-medium text-[#14532D]">{orgResult.filename}</span>
                        <span className="text-[#15803D]/45 mx-1.5">·</span>
                        <span className="font-semibold">PDF</span>
                        <span className="text-[#15803D]/45 mx-1.5">·</span>
                        {formatBytes(orgResult.size)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadArtifact(orgResult)}
                    className={[
                      'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                      isDownloadHighlighted ? 'download-btn-highlight' : '',
                    ].join(' ')}
                  >
                    <Download size={14} />
                    <span>Download PDF</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {orgPages.map((pg, idx) => (
                  <div
                    key={pg.id}
                    draggable
                    onDragStart={() => setDraggedOrgIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverOrgIndex !== idx) setDragOverOrgIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverOrgIndex === idx) setDragOverOrgIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedOrgIndex !== null && draggedOrgIndex !== idx) {
                        setOrgPages((prev) => moveItem(prev, draggedOrgIndex, idx));
                      }
                      setDraggedOrgIndex(null);
                      setDragOverOrgIndex(null);
                    }}
                    onDragEnd={() => {
                      setDraggedOrgIndex(null);
                      setDragOverOrgIndex(null);
                    }}
                    className={`rounded-[14px] bg-white shadow-surface overflow-hidden flex flex-col transition-all cursor-grab active:cursor-grabbing ${
                      pg.deleted ? 'opacity-45' : ''
                    } ${
                      dragOverOrgIndex === idx && draggedOrgIndex !== idx
                        ? 'ring-2 ring-[#0057FF] scale-[1.01]'
                        : ''
                    }`}
                  >
                    <div className="aspect-[3/4] bg-[#F4F3F0] flex items-center justify-center p-3.5 overflow-hidden relative">
                      <img
                        src={pg.thumbnailUrl}
                        alt={`Page ${pg.pageNumber}`}
                        style={{ transform: `rotate(${pg.rotation}deg)` }}
                        className="max-h-full max-w-full object-contain rounded-[3px] shadow-[0_3px_12px_rgba(0,0,0,0.1)] bg-white transition-transform duration-150"
                      />
                      <span className="absolute top-2.5 left-2.5 px-1.5 py-0.5 rounded-[5px] bg-black/65 backdrop-blur-sm text-white font-mono text-[10.5px] tabular-nums">
                        {pg.pageNumber}
                      </span>
                      {pg.deleted && (
                        <span className="absolute inset-0 flex items-center justify-center bg-white/55 text-[12px] font-semibold text-[#C62828]">
                          Removed
                        </span>
                      )}
                    </div>

                    <div className="px-2 py-1.5 border-t border-black/[0.055] flex items-center justify-between gap-1 bg-white">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => setOrgPages((prev) => moveItem(prev, idx, idx - 1))}
                          title="Move left"
                          className="p-1.5 rounded-[6px] text-[#5B5B63] hover:bg-black/[0.045] disabled:opacity-25"
                        >
                          <ArrowLeft size={13.5} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === orgPages.length - 1}
                          onClick={() => setOrgPages((prev) => moveItem(prev, idx, idx + 1))}
                          title="Move right"
                          className="p-1.5 rounded-[6px] text-[#5B5B63] hover:bg-black/[0.045] disabled:opacity-25"
                        >
                          <ArrowRight size={13.5} />
                        </button>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOrgPages((prev) =>
                              prev.map((x) =>
                                x.id === pg.id
                                  ? { ...x, rotation: (((x.rotation - 90) % 360 + 360) % 360) as 0 | 90 | 180 | 270 }
                                  : x
                              )
                            )
                          }
                          title="Rotate left"
                          className="p-1.5 rounded-[6px] text-[#5B5B63] hover:bg-black/[0.045]"
                        >
                          <RotateCcw size={13.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOrgPages((prev) =>
                              prev.map((x) =>
                                x.id === pg.id
                                  ? { ...x, rotation: ((x.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
                                  : x
                              )
                            )
                          }
                          title="Rotate right"
                          className="p-1.5 rounded-[6px] text-[#5B5B63] hover:bg-black/[0.045]"
                        >
                          <RotateCw size={13.5} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOrgPages((prev) =>
                              prev.map((x) => (x.id === pg.id ? { ...x, deleted: !x.deleted } : x))
                            )
                          }
                          title={pg.deleted ? 'Restore page' : 'Delete page'}
                          className={`p-1.5 rounded-[6px] ${
                            pg.deleted
                              ? 'text-[#0057FF] hover:bg-[#EEF4FF]'
                              : 'text-[#888891] hover:text-[#C62828] hover:bg-[#FEF2F2]'
                          }`}
                        >
                          {pg.deleted ? <Undo2 size={13.5} /> : <Trash2 size={13.5} />}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOOL 6: OPTIMIZE / COMPRESS PDF */}
      {activeTool === 'compress-pdf' && (
        <div className="space-y-6">
          <div className="rounded-[14px] bg-[#F6F5F2] px-5 py-4 text-[13px] text-[#5B5B63] leading-relaxed">
            <span className="font-semibold text-[#111113]">Honest optimization note:</span>{' '}
            <strong className="text-[#111113]">Maximum Quality</strong> runs lossless structural cleanup via pdf-lib (keeps selectable text and sharpness).{' '}
            <strong className="text-[#111113]">Balanced</strong> and <strong className="text-[#111113]">Smallest File</strong> recompress pages as JPEG images — useful for scanned PDFs, though text becomes rasterized. We never report savings if the output is not smaller.
          </div>

          {!optFile ? (
            <DropZone
              onFilesSelected={(files) => void loadOptFile(files[0])}
              accept=".pdf,application/pdf"
              multiple={false}
              title="Drop a PDF to test structural optimization"
              subtitle="We compare the optimized byte size directly against your original file."
              formatsHint="PDF · Lossless structural pass"
              buttonLabel="Select PDF"
            />
          ) : (
            <div className="rounded-[18px] bg-white shadow-surface p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <FileFormatIcon format="PDF" />
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#111113] truncate">
                      {optFile.name}
                    </p>
                    <p className="text-[12px] font-mono text-[#5B5B63] tabular-nums mt-0.5">
                      Original size: {formatBytes(optFile.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (optResult?.artifact) releaseUrl(optResult.artifact.url);
                    setOptResult(null);
                    setOptFile(null);
                  }}
                  className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:bg-black/[0.04]"
                >
                  Change file
                </button>
              </div>

              {/* Compression Mode Selector */}
              <div className="space-y-2.5">
                <p className="text-[12.5px] font-semibold text-[#111113]">
                  Compression mode
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {([
                    {
                      id: 'best' as PdfCompressionMode,
                      title: 'Maximum Quality',
                      desc: 'Lossless structural pass · preserves text',
                    },
                    {
                      id: 'balanced' as PdfCompressionMode,
                      title: 'Balanced',
                      desc: '76% JPEG pages · max 1650 px edge',
                    },
                    {
                      id: 'smallest' as PdfCompressionMode,
                      title: 'Smallest File',
                      desc: '50% JPEG pages · max 1200 px edge',
                    },
                  ]).map((m) => {
                    const active = optMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={isWorking}
                        onClick={() => {
                          setOptMode(m.id);
                          if (optResult?.artifact) releaseUrl(optResult.artifact.url);
                          setOptResult(null);
                        }}
                        className={[
                          'press-scale text-left rounded-[11px] px-3.5 py-3 border transition-colors',
                          active
                            ? 'bg-[#EEF4FF] border-[#0057FF]/40'
                            : 'bg-[#FAF9F7] border-black/[0.07] hover:border-black/[0.15]',
                        ].join(' ')}
                      >
                        <p className="text-[13px] font-semibold text-[#111113]">{m.title}</p>
                        <p className="text-[11.5px] text-[#5B5B63] mt-0.5 leading-snug">{m.desc}</p>
                      </button>
                    );
                  })}
                </div>
                {optMode !== 'best' && (
                  <p className="text-[12px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[9px] px-3 py-2 leading-snug">
                    Image-based compression renders each page into a compressed JPEG and rebuilds the PDF. It works best on image-heavy or scanned PDFs; text will no longer be selectable.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 py-3 border-y border-black/[0.055]">
                <div>
                  <p className="text-[13.5px] font-medium text-[#111113]">
                    Strip optional document metadata
                  </p>
                  <p className="text-[12px] text-[#888891]">
                    Removes Author, Subject, Keywords, and Creator fields.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={optStripMetadata}
                  aria-label="Strip optional document metadata"
                  onClick={() => setOptStripMetadata((v) => !v)}
                  className={`relative inline-flex h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-200 ${
                    optStripMetadata ? 'bg-[#0057FF]' : 'bg-[#D5D4CF]'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)] transform transition-transform duration-200 mt-[2px] ${
                      optStripMetadata ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                disabled={isWorking}
                onClick={() => void handleRunOptimize()}
                className="press-scale px-5 py-2.5 rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28)]"
              >
                {isWorking ? `Optimizing (${progress}%)...` : 'Run optimization'}
              </button>

              {optResult && (
                <div
                  ref={downloadSectionRef}
                  className="scroll-mt-24 scroll-mb-24 space-y-3 animate-fade-in"
                >
                  <CompressionComparison
                    originalFilename={optFile.name}
                    originalFormat="PDF"
                    originalSize={optResult.originalSize}
                    outputFilename={optResult.artifact?.filename || optFile.name}
                    outputFormat="PDF"
                    outputSize={optResult.optimizedSize}
                    qualityLabel={
                      optResult.mode === 'best'
                        ? 'Maximum Quality'
                        : optResult.mode === 'balanced'
                        ? 'Balanced'
                        : 'Smallest File'
                    }
                    onDownloadOriginal={() => downloadBlob(optFile, optFile.name)}
                  />
                  <p className="text-[12.5px] text-[#5B5B63] leading-relaxed">
                    {optResult.explanation}
                  </p>
                  {optResult.artifact && (
                    <button
                      type="button"
                      onClick={() => optResult.artifact && downloadArtifact(optResult.artifact)}
                      className={[
                        'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                        isDownloadHighlighted ? 'download-btn-highlight' : '',
                      ].join(' ')}
                    >
                      <Download size={14} />
                      <span>Download optimized PDF</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <FileDecodingOverlay state={decodingState} />
    </div>
  );
};
