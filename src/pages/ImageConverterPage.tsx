import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ClipboardPaste,
  Crop,
  Download,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { StatusIndicator } from '../components/StatusIndicator';
import { ImageCompareModal } from '../components/ImageCompareModal';
import { ImageCropPreview } from '../components/ImageCropPreview';
import { FormatSelector } from '../components/FormatSelector';
import { ConversionProcessVisual } from '../components/ConversionProcessVisual';
import { ConvertlyLogoMark } from '../components/ConvertlyLogoMark';
import { FileFormatIcon } from '../components/FileFormatIcon';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { Tooltip } from '../components/Tooltip';
import {
  ConversionInspector,
  InspectedConversionJob,
} from '../components/ConversionInspector';
import { FileRecognitionEvent } from '../components/FileRecognitionOverlay';
import {
  FileDecodingOverlay,
  FileDecodingState,
} from '../components/FileDecodingOverlay';
import {
  MultiFormatExportPanel,
  MultiFormatResultRow,
} from '../components/MultiFormatExportPanel';
import { CompatibilityAndMetadataPanel } from '../components/CompatibilityAndMetadataPanel';
import { useScrollToDownload } from '../hooks/useScrollToDownload';
import { buildRecognitionEvent } from '../utils/recognition';
import {
  extractFilesFromClipboard,
  isEditableTarget,
  readImagesFromClipboardApi,
} from '../utils/clipboard';
import {
  COMPRESSION_MODE_LIST,
  COMPRESSION_PRESETS,
  QuickPreset,
  RECOMMENDATION_GOALS,
  detectDefaultGoal,
  getQuickPresets,
  getSmartRecommendation,
  matchCompressionMode,
} from '../utils/recommendations';
import {
  ImageMetadataReport,
  inspectImageMetadata,
} from '../utils/metadata';
import { buildImageCompatibilityDiagnostics } from '../utils/diagnostics';
import { EASE_OUT_EXPO, SPRING_CONTROL } from '../utils/motion';
import { IMAGE_RESIZE_PRESETS } from '../data/catalog';
import {
  CompressionMode,
  ConversionJob,
  ConversionResultArtifact,
  HistoryEntry,
  ImageConversionOptions,
  ImageCropMode,
  ImageOutputFormat,
  ImageRotation,
  RecommendationGoal,
  RouteLaunchIntent,
  UserPreferences,
} from '../types/conversion';
import {
  FILE_SIZE_LIMITS,
  createId,
  formatBytes,
  formatPercentDelta,
  getFormatLabel,
  isHeicFile,
  isSupportedImageFile,
  isTiffFile,
  safeRevokeUrl,
  sniffFileSignature,
} from '../utils/fileUtils';
import {
  IMAGE_OUTPUT_FORMATS,
  computeImageOutputPlan,
  convertImageFile,
  createImagePreviewUrl,
  getImageFormatMeta,
  getOrientedDimensions,
} from '../services/imageConverter';
import { probeBrowserCanvasEncoder } from '../utils/imageEncoders';
import { downloadArtifact, downloadArtifactsAsZip, downloadBlob } from '../services/conversionManager';

interface ImageConverterPageProps {
  preferences: UserPreferences;
  launchIntent: RouteLaunchIntent | null;
  onConsumeIntent: () => void;
  onAddHistory: (entry: Omit<HistoryEntry, 'id' | 'convertedAt'>) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onFileDetected: (event: Omit<FileRecognitionEvent, 'id'>) => void;
  hideHeading?: boolean;
}

type ExtendedImageJob = InspectedConversionJob;

export const ImageConverterPage: React.FC<ImageConverterPageProps> = ({
  preferences,
  launchIntent,
  onConsumeIntent,
  onAddHistory,
  onNotify,
  onFileDetected,
  hideHeading = false,
}) => {
  const [jobs, setJobs] = useState<ExtendedImageJob[]>([]);
  const [avifSupported, setAvifSupported] = useState<boolean | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [decodingState, setDecodingState] = useState<FileDecodingState | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [compareJob, setCompareJob] = useState<ExtendedImageJob | null>(null);
  const [inspectedJobId, setInspectedJobId] = useState<string | null>(null);
  const [recGoal, setRecGoal] = useState<RecommendationGoal>('web');
  const [hasUserPickedGoal, setHasUserPickedGoal] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const [targetSizeEnabled, setTargetSizeEnabled] = useState(false);
  const [targetSizeInput, setTargetSizeInput] = useState('1.0');
  const [exportMode, setExportMode] = useState<'single' | 'multi'>('single');
  const [multiFormats, setMultiFormats] = useState<ImageOutputFormat[]>(['jpeg', 'png', 'webp']);
  const [multiQuality, setMultiQuality] = useState<Partial<Record<ImageOutputFormat, number>>>({
    jpeg: 82,
    webp: 82,
    avif: 68,
  });
  const [multiResults, setMultiResults] = useState<Record<string, MultiFormatResultRow | undefined>>({});
  const [isMultiRunning, setIsMultiRunning] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [metadataByJobId, setMetadataByJobId] = useState<Record<string, ImageMetadataReport>>({});
  const [stripGps, setStripGps] = useState(true);
  const [stripMetadata, setStripMetadata] = useState(true);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const cancelRequestedRef = useRef(false);
  const dragDepthRef = useRef(0);
  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const entranceDelaysRef = useRef<Map<string, number>>(new Map());
  const {
    downloadSectionRef,
    downloadButtonRef,
    isHighlighted: isDownloadHighlighted,
    triggerScrollToDownload,
    resetHighlight,
  } = useScrollToDownload();

  const [dimensionAnchor, setDimensionAnchor] = useState<'both' | 'width' | 'height'>('both');
  const [editVersion, setEditVersion] = useState(0);
  const [lastConvertedEditVersion, setLastConvertedEditVersion] = useState(-1);

  const [options, setOptions] = useState<ImageConversionOptions>({
    outputFormat: preferences.defaultImageFormat,
    quality: preferences.defaultImageQuality,
    resizeMode: 'original',
    maintainAspectRatio: true,
    percentage: 75,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    cropMode: 'cover',
    cropFocusX: 0.5,
    cropFocusY: 0.5,
    icoSize: 256,
    preserveTransparency: true,
    stripGps: true,
    stripMetadata: true,
  });

  const patchImageOptions = useCallback(
    (updater: (prev: ImageConversionOptions) => ImageConversionOptions) => {
      setOptions(updater);
      setEditVersion((v) => v + 1);
    },
    []
  );

  // Probe real native AVIF encoder capability once on mount
  useEffect(() => {
    let active = true;
    void probeBrowserCanvasEncoder('image/avif').then((ok) => {
      if (active) setAvifSupported(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const urls = trackedUrlsRef.current;
    return () => {
      urls.forEach((url) => safeRevokeUrl(url));
      urls.clear();
    };
  }, []);

  const addFiles = useCallback(
    async (incoming: File[], silent = false) => {
      const accepted: ExtendedImageJob[] = [];
      let rejectedCount = 0;
      setUploadError(null);

      const totalIncoming = incoming.length;
      try {
        for (let idx = 0; idx < totalIncoming; idx += 1) {
          const file = incoming[idx];
          if (file.size === 0) {
            setUploadError(`"${file.name}" is empty (0 bytes) and cannot be converted.`);
            rejectedCount += 1;
            continue;
          }
          if (file.size > FILE_SIZE_LIMITS.imageBytes) {
            const msg = `${file.name} exceeds the ${formatBytes(FILE_SIZE_LIMITS.imageBytes)} browser limit.`;
            setUploadError(msg);
            onNotify('error', `${file.name} is too large`, `Maximum image size is ${formatBytes(FILE_SIZE_LIMITS.imageBytes)}.`);
            rejectedCount += 1;
            continue;
          }

          const sniffed = await sniffFileSignature(file);
          const valid = isSupportedImageFile(file) || sniffed.category === 'image';
          if (!valid) {
            rejectedCount += 1;
            continue;
          }

          const origFormat =
            sniffed.detectedFormat ||
            getFormatLabel(file.type || file.name.split('.').pop() || '');
          const needsLoader =
            isHeicFile(file) ||
            isTiffFile(file) ||
            ['HEIC', 'HEIF', 'HIF', 'TIFF', 'TIF'].includes(origFormat.toUpperCase());
          let previewUrl: string | undefined;
          let width: number | undefined;
          let height: number | undefined;
          let hasTransparency = false;
          let note: string | undefined;

          if (needsLoader) {
            setDecodingState({
              format: origFormat.toUpperCase(),
              filename: file.name,
              fileSize: file.size,
              current: idx + 1,
              total: totalIncoming,
            });
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => window.setTimeout(resolve, 0));
            });
          }

          try {
            const preview = await createImagePreviewUrl(file);
            previewUrl = preview.url;
            width = preview.width;
            height = preview.height;
            hasTransparency = preview.hasTransparency;
            note = preview.note;
            trackedUrlsRef.current.add(previewUrl);
          } catch (err) {
            note = err instanceof Error ? err.message : undefined;
          }

          const targetLabel = getImageFormatMeta(options.outputFormat).label;
          const jobId = createId('job');
          accepted.push({
            id: jobId,
            file,
            originalName: file.name,
            originalFormat: origFormat,
            originalSize: file.size,
            targetFormat: targetLabel,
            status: 'waiting',
            progress: 0,
            previewUrl,
            width,
            height,
            hasTransparency,
            note,
            createdAt: Date.now(),
          });
          // Inspect EXIF/GPS/DPI/color mode asynchronously in the background
          void inspectImageMetadata(file).then((report) => {
            setMetadataByJobId((prev) => ({ ...prev, [jobId]: report }));
          });
        }
      } finally {
        setDecodingState(null);
      }

      if (rejectedCount > 0 && accepted.length === 0) {
        setUploadError((prev) =>
          prev || 'Unsupported file type. Please upload JPG, JPEG, PNG, WEBP, AVIF, HEIC, BMP, TIFF, ICO, or GIF images.'
        );
        onNotify(
          'warning',
          'Unsupported file type',
          'Upload JPG, JPEG, PNG, WEBP, AVIF, HEIC, BMP, TIFF, ICO, or GIF images.'
        );
      } else if (rejectedCount > 0) {
        onNotify(
          'warning',
          `Skipped ${rejectedCount} unsupported ${rejectedCount === 1 ? 'file' : 'files'}`,
          'Only image files were added to this workspace.'
        );
      }

      if (accepted.length > 0) {
        // Assign staggered delays per uploaded batch, capped so large batches stay crisp
        const step = accepted.length > 10 ? 0.018 : 0.032;
        accepted.forEach((item, i) => {
          entranceDelaysRef.current.set(item.id, Math.min(i * step, 0.21));
        });
        setJobs((prev) => [...prev, ...accepted]);
        if (!silent) {
          const formats = new Set(accepted.map((j) => j.originalFormat));
          const detectedFmt = formats.size === 1 ? accepted[0].originalFormat : 'IMAGE';
          onFileDetected(
            buildRecognitionEvent({
              files: accepted.map((j) => j.file),
              format: detectedFmt,
              subtitle: `Ready to convert to ${getImageFormatMeta(options.outputFormat).label}`,
              tone: 'detected',
            })
          );
        }
      }
    },
    [onNotify, onFileDetected, options.outputFormat]
  );

  // Consume auto-detected navigation or history-repeat intent
  useEffect(() => {
    if (!launchIntent) return;
    if (launchIntent.imageOptions || launchIntent.imageTargetFormat || launchIntent.compressionMode) {
      const presetQuality = launchIntent.compressionMode
        ? COMPRESSION_PRESETS[launchIntent.compressionMode].quality
        : undefined;
      setOptions((prev) => ({
        ...prev,
        ...(launchIntent.imageOptions
          ? Object.fromEntries(
              Object.entries(launchIntent.imageOptions).filter(([, v]) => v !== undefined)
            )
          : {}),
        outputFormat:
          launchIntent.imageTargetFormat ??
          launchIntent.imageOptions?.outputFormat ??
          prev.outputFormat,
        quality:
          launchIntent.imageOptions?.quality ??
          presetQuality ??
          (launchIntent.imageCompressFocus ? COMPRESSION_PRESETS.smallest.quality : prev.quality),
      }));
      if (launchIntent.imageOptions?.targetSizeMB && launchIntent.imageOptions.targetSizeMB > 0) {
        setTargetSizeEnabled(true);
        setTargetSizeInput(String(launchIntent.imageOptions.targetSizeMB));
      }
    }
    if (launchIntent.files && launchIntent.files.length > 0) {
      void addFiles(launchIntent.files, true);
    }
    onConsumeIntent();
  }, [launchIntent, addFiles, onConsumeIntent]);

  // Automatically pick the most useful recommendation goal when new files are loaded
  useEffect(() => {
    if (jobs.length === 0) {
      setHasUserPickedGoal(false);
      setInspectedJobId(null);
      return;
    }
    if (!hasUserPickedGoal) {
      setRecGoal(detectDefaultGoal(jobs));
    }
  }, [jobs, hasUserPickedGoal]);

  // Keep targetFormat label in sync for waiting jobs when user switches output format
  useEffect(() => {
    const label = getImageFormatMeta(options.outputFormat).label;
    setJobs((prev) =>
      prev.map((j) => (j.status === 'waiting' ? { ...j, targetFormat: label } : j))
    );
  }, [options.outputFormat]);

  const removeJob = (id: string) => {
    entranceDelaysRef.current.delete(id);
    setJobs((prev) => {
      const target = prev.find((j) => j.id === id);
      if (target?.previewUrl) {
        safeRevokeUrl(target.previewUrl);
        trackedUrlsRef.current.delete(target.previewUrl);
      }
      if (target?.result?.url) {
        safeRevokeUrl(target.result.url);
        trackedUrlsRef.current.delete(target.result.url);
      }
      const next = prev.filter((j) => j.id !== id);
      if (next.length !== 1) {
        setExportMode('single');
      }
      return next;
    });
    setMetadataByJobId((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setMultiResults((prev) => {
      const entries = Object.values(prev);
      if (entries.length === 0) return prev;
      entries.forEach((row) => {
        if (row?.artifact?.url) {
          safeRevokeUrl(row.artifact.url);
          trackedUrlsRef.current.delete(row.artifact.url);
        }
      });
      return {};
    });
    setInspectedJobId((cur) => (cur === id ? null : cur));
  };

  const clearAllJobs = () => {
    entranceDelaysRef.current.clear();
    jobs.forEach((j) => {
      if (j.previewUrl) {
        safeRevokeUrl(j.previewUrl);
        trackedUrlsRef.current.delete(j.previewUrl);
      }
      if (j.result?.url) {
        safeRevokeUrl(j.result.url);
        trackedUrlsRef.current.delete(j.result.url);
      }
    });
    Object.values(multiResults).forEach((row) => {
      if (row?.artifact?.url) {
        safeRevokeUrl(row.artifact.url);
        trackedUrlsRef.current.delete(row.artifact.url);
      }
    });
    setMultiResults({});
    setMetadataByJobId({});
    setExportMode('single');
    setJobs([]);
    setInspectedJobId(null);
    setHasUserPickedGoal(false);
    resetHighlight();
  };

  const runConversionForJobs = async (targetIds: string[]) => {
    if (targetIds.length === 0 || isProcessing) return;
    cancelRequestedRef.current = false;
    setIsCancelling(false);
    setIsProcessing(true);
    const runEditVersion = editVersion;

    const parsedTargetMB = targetSizeEnabled ? parseFloat(targetSizeInput) : undefined;
    const effectiveOptions: ImageConversionOptions = {
      ...options,
      targetSizeMB:
        parsedTargetMB && Number.isFinite(parsedTargetMB) && parsedTargetMB > 0
          ? parsedTargetMB
          : undefined,
    };

    const meta = getImageFormatMeta(effectiveOptions.outputFormat);
    const activeCompressionMode = meta.supportsQuality
      ? matchCompressionMode(effectiveOptions.quality)
      : null;
    const repeatSettings = {
      route: 'images' as const,
      imageOutputFormat: effectiveOptions.outputFormat,
      imageQuality: meta.supportsQuality ? effectiveOptions.quality : undefined,
      compressionMode: activeCompressionMode ?? undefined,
      resizeMode: effectiveOptions.resizeMode,
      width: effectiveOptions.width,
      height: effectiveOptions.height,
      percentage: effectiveOptions.percentage,
      maintainAspectRatio: effectiveOptions.maintainAspectRatio,
      icoSize: effectiveOptions.outputFormat === 'ico' ? effectiveOptions.icoSize : undefined,
      targetSizeMB: effectiveOptions.targetSizeMB,
    };

    let successCount = 0;
    let failCount = 0;
    let cancelled = false;
    let lastCompletedId: string | null = null;
    let lastCompletedJob: ExtendedImageJob | null = null;

    for (const id of targetIds) {
      if (cancelRequestedRef.current) {
        cancelled = true;
        break;
      }
      const job = jobs.find((j) => j.id === id);
      if (!job) continue;

      if (job.result?.url) {
        safeRevokeUrl(job.result.url);
        trackedUrlsRef.current.delete(job.result.url);
      }

      setJobs((prev) =>
        prev.map((j) =>
          j.id === id
            ? {
                ...j,
                status: 'processing',
                progress: 5,
                error: undefined,
                targetFormat: meta.label,
                result: undefined,
              }
            : j
        )
      );

      try {
        const outcome = await convertImageFile(job.file, effectiveOptions, (pct) => {
          setJobs((prev) =>
            prev.map((j) => (j.id === id ? { ...j, progress: pct } : j))
          );
        });

        trackedUrlsRef.current.add(outcome.artifact.url);

        setJobs((prev) =>
          prev.map((j) =>
            j.id === id
              ? {
                  ...j,
                  status: 'completed',
                  progress: 100,
                  result: outcome.artifact,
                  note: outcome.note ?? j.note,
                  hasTransparency: outcome.hadTransparency,
                  appliedQuality: meta.supportsQuality ? effectiveOptions.quality : undefined,
                  appliedCompressionMode: activeCompressionMode,
                }
              : j
          )
        );

        onAddHistory({
          originalName: job.originalName,
          sourceFormat: job.originalFormat,
          targetFormat: outcome.artifact.format,
          status: 'completed',
          originalSize: job.originalSize,
          resultSize: outcome.artifact.size,
          tool: `${job.originalFormat} Conversion`,
          compressionMode: activeCompressionMode ?? undefined,
          settings: repeatSettings,
        });

        const completedJob: ExtendedImageJob = {
          ...job,
          status: 'completed',
          progress: 100,
          targetFormat: meta.label,
          result: outcome.artifact,
          note: outcome.note ?? job.note,
          hasTransparency: outcome.hadTransparency,
          appliedQuality: meta.supportsQuality ? effectiveOptions.quality : undefined,
          appliedCompressionMode: activeCompressionMode,
        };

        lastCompletedId = id;
        lastCompletedJob = completedJob;
        successCount += 1;

        if (preferences.autoDownloadSingle && targetIds.length === 1) {
          downloadArtifact(outcome.artifact);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Conversion failed unexpectedly.';
        setJobs((prev) =>
          prev.map((j) =>
            j.id === id ? { ...j, status: 'failed', progress: 0, error: message } : j
          )
        );

        onAddHistory({
          originalName: job.originalName,
          sourceFormat: job.originalFormat,
          targetFormat: meta.label,
          status: 'failed',
          originalSize: job.originalSize,
          tool: `${job.originalFormat} Conversion`,
          errorMessage: message,
          compressionMode: activeCompressionMode ?? undefined,
          settings: repeatSettings,
        });

        failCount += 1;
      }
    }

    setIsProcessing(false);
    setIsCancelling(false);
    cancelRequestedRef.current = false;

    if (successCount > 0) {
      setLastConvertedEditVersion(runEditVersion);
      if (lastCompletedId) {
        setInspectedJobId(lastCompletedId);
      }
      const canPreviewInModal =
        lastCompletedJob?.previewUrl &&
        lastCompletedJob.result &&
        lastCompletedJob.result.mimeType.startsWith('image/') &&
        lastCompletedJob.result.mimeType !== 'image/tiff';

      if (canPreviewInModal && lastCompletedJob) {
        setCompareJob(lastCompletedJob);
      } else {
        triggerScrollToDownload();
      }
    }

    if (cancelled) {
      onNotify(
        'info',
        'Conversion cancelled',
        successCount > 0
          ? `${successCount} completed file${successCount === 1 ? ' is' : 's are'} ready to download.`
          : 'Remaining files were left in the queue.'
      );
    } else if (successCount > 0 && failCount === 0) {
      onNotify(
        'success',
        `Converted ${successCount} ${successCount === 1 ? 'file' : 'files'}`,
        `Saved as ${meta.label}. Ready to download.`
      );
    } else if (successCount > 0 && failCount > 0) {
      onNotify(
        'warning',
        `${successCount} completed, ${failCount} failed`,
        'Review errors and retry any failed files.'
      );
    } else if (failCount > 0) {
      onNotify('error', 'Conversion failed', 'Inspect the error message on the affected file.');
    }
  };

  const handleDownloadAllZip = async () => {
    const completed = jobs
      .filter((j) => j.status === 'completed' && j.result)
      .map((j) => j.result!);
    if (completed.length === 0 || isZipping) return;
    setIsZipping(true);
    try {
      const zipArtifact = await downloadArtifactsAsZip(completed, 'convertly_images.zip');
      safeRevokeUrl(zipArtifact.url);
      onNotify('success', 'ZIP downloaded', `Bundled ${completed.length} converted files.`);
    } catch {
      onNotify('error', 'ZIP export failed', 'Could not package converted files.');
    } finally {
      setIsZipping(false);
    }
  };

  // Power user: clipboard paste (Ctrl/Cmd + V)
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const files = extractFilesFromClipboard(event);
      if (files.length === 0) return;
      event.preventDefault();
      void addFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  // Power user: workspace keyboard shortcuts (Ctrl/Cmd + Enter convert, Ctrl/Cmd + O add files, Esc close inspector)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        filePickerRef.current?.click();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        if (!isProcessing && jobs.length > 0) {
          event.preventDefault();
          const pendingIds = jobs.filter((j) => j.status === 'waiting').map((j) => j.id);
          void runConversionForJobs(pendingIds.length > 0 ? pendingIds : jobs.map((j) => j.id));
        }
        return;
      }
      if (event.key === 'Escape' && inspectedJobId && !compareJob) {
        setInspectedJobId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Power user: full-window drag-and-drop so users can drop extra files anywhere
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      if (jobs.length > 0) setIsWindowDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsWindowDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsWindowDragging(false);
      // Only handle window drop here when workspace already has files; empty state uses DropZone
      if (jobs.length > 0) {
        const dropped = Array.from(e.dataTransfer?.files || []);
        if (dropped.length > 0) void addFiles(dropped);
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [jobs.length, addFiles]);

  // Detect uniform source format to title the workspace (e.g., "JPEG Conversion", "PNG Conversion")
  const distinctFormats = Array.from(new Set(jobs.map((j) => j.originalFormat)));
  const workspaceTitle =
    distinctFormats.length === 1 ? `${distinctFormats[0]} Conversion` : 'Image Conversion';

  const currentMeta = getImageFormatMeta(options.outputFormat);
  const completedJobs = jobs.filter((j) => j.status === 'completed' && j.result);
  const failedJobs = jobs.filter((j) => j.status === 'failed');
  const waitingJobs = jobs.filter((j) => j.status === 'waiting');
  const activeProcessingJob = jobs.find((j) => j.status === 'processing') || null;
  const activeProcessingIndex = activeProcessingJob
    ? completedJobs.length + failedJobs.length + 1
    : 0;
  const anyHasTransparency = jobs.some((j) => j.hasTransparency);
  const alphaWarning = !currentMeta.supportsTransparency && anyHasTransparency;
  const supportsTargetSize = ['jpeg', 'webp', 'png'].includes(options.outputFormat);
  const activeCompressionMode: CompressionMode | null = currentMeta.supportsQuality
    ? matchCompressionMode(options.quality)
    : null;
  const recommendation = getSmartRecommendation(jobs, recGoal, avifSupported);
  const quickPresets = getQuickPresets(avifSupported);
  const activeQuickPreset = quickPresets.find(
    (p) =>
      options.outputFormat === p.outputFormat &&
      options.resizeMode === p.resizeMode &&
      (!getImageFormatMeta(p.outputFormat).supportsQuality || options.quality === p.quality) &&
      (p.targetSizeMB
        ? targetSizeEnabled && parseFloat(targetSizeInput) === p.targetSizeMB
        : !targetSizeEnabled)
  );
  const isRecommendationApplied =
    options.outputFormat === recommendation.format &&
    (recommendation.quality === undefined ||
      !getImageFormatMeta(recommendation.format).supportsQuality ||
      options.quality === recommendation.quality);
  const hasImageTransform =
    (options.rotation ?? 0) !== 0 ||
    Boolean(options.flipHorizontal) ||
    Boolean(options.flipVertical);
  const rotateImageBy = (delta: 90 | -90 | 180) => {
    patchImageOptions((prev) => {
      const current = prev.rotation ?? 0;
      const next = ((((current + delta) % 360) + 360) % 360) as ImageRotation;
      return { ...prev, rotation: next };
    });
  };
  const openCropMode = () => {
    setShowAdvanced(true);
    patchImageOptions((prev) => {
      if (prev.cropWidth && prev.cropHeight) {
        return { ...prev, resizeMode: 'crop' };
      }
      const refJob = jobs[0];
      if (refJob?.width && refJob?.height) {
        const oriented = getOrientedDimensions(refJob.width, refJob.height, prev.rotation ?? 0);
        const side = Math.min(oriented.width, oriented.height);
        return {
          ...prev,
          resizeMode: 'crop',
          cropWidth: side,
          cropHeight: side,
          cropFocusX: prev.cropFocusX ?? 0.5,
          cropFocusY: prev.cropFocusY ?? 0.5,
        };
      }
      return {
        ...prev,
        resizeMode: 'crop',
        cropWidth: 1080,
        cropHeight: 1080,
        cropFocusX: prev.cropFocusX ?? 0.5,
        cropFocusY: prev.cropFocusY ?? 0.5,
      };
    });
  };
  const applyCropAspectPreset = (ratioW: number, ratioH: number, fixedW?: number, fixedH?: number) => {
    const refJob = jobs[0];
    if (fixedW && fixedH) {
      patchImageOptions((prev) => ({
        ...prev,
        resizeMode: 'crop',
        cropWidth: fixedW,
        cropHeight: fixedH,
      }));
      return;
    }
    if (refJob?.width && refJob?.height) {
      const oriented = getOrientedDimensions(refJob.width, refJob.height, options.rotation ?? 0);
      const scale = Math.min(oriented.width / ratioW, oriented.height / ratioH);
      const cw = Math.max(1, Math.round(ratioW * scale));
      const ch = Math.max(1, Math.round(ratioH * scale));
      patchImageOptions((prev) => ({
        ...prev,
        resizeMode: 'crop',
        cropWidth: cw,
        cropHeight: ch,
      }));
      return;
    }
    const base = 1080;
    const cw = ratioW >= ratioH ? base : Math.round((base * ratioW) / ratioH);
    const ch = ratioH >= ratioW ? base : Math.round((base * ratioH) / ratioW);
    patchImageOptions((prev) => ({
      ...prev,
      resizeMode: 'crop',
      cropWidth: cw,
      cropHeight: ch,
    }));
  };
  const advancedSummary = [
    currentMeta.supportsQuality ? `${options.quality}%` : 'Lossless',
    targetSizeEnabled && supportsTargetSize ? `max ${targetSizeInput} MB` : null,
    (options.rotation ?? 0) !== 0 ? `${options.rotation}°` : null,
    options.flipHorizontal ? 'Flip H' : null,
    options.flipVertical ? 'Flip V' : null,
    options.resizeMode === 'original'
      ? 'Original size'
      : options.resizeMode === 'percentage'
      ? `${options.percentage}% scale`
      : options.resizeMode === 'crop'
      ? `Crop ${options.cropWidth || '?'}×${options.cropHeight || '?'}`
      : options.width || options.height
      ? `${options.width || 'auto'}×${options.height || 'auto'}`
      : 'Custom size',
  ]
    .filter(Boolean)
    .join(' · ');
  const inspectedJob =
    completedJobs.find((j) => j.id === inspectedJobId) ||
    (completedJobs.length === 1 ? completedJobs[0] : null);

  const totalOrigBytes = completedJobs.reduce((sum, j) => sum + j.originalSize, 0);
  const totalOutBytes = completedJobs.reduce((sum, j) => sum + (j.result?.size || 0), 0);
  const overallDelta = formatPercentDelta(totalOrigBytes, totalOutBytes);
  const qualityProgress = `${((options.quality - 10) / 90) * 100}%`;
  const scaleProgress = `${(((options.percentage ?? 75) - 10) / 190) * 100}%`;

  const canPreviewFormat = (fmt?: string) =>
    Boolean(fmt && ['JPG', 'JPEG', 'PNG', 'WEBP', 'AVIF', 'GIF', 'BMP', 'ICO'].includes(fmt.toUpperCase()));

  const applyQuickPreset = (preset: QuickPreset) => {
    setHasUserPickedGoal(true);
    setOptions((prev) => ({
      ...prev,
      outputFormat: preset.outputFormat,
      quality: preset.quality,
      resizeMode: preset.resizeMode,
    }));
    if (preset.targetSizeMB) {
      setTargetSizeEnabled(true);
      setTargetSizeInput(String(preset.targetSizeMB));
    } else {
      setTargetSizeEnabled(false);
    }
  };

  const applyRecommendation = () => {
    setHasUserPickedGoal(true);
    setOptions((prev) => ({
      ...prev,
      outputFormat: recommendation.format,
      quality:
        recommendation.quality !== undefined ? recommendation.quality : prev.quality,
    }));
    setTargetSizeEnabled(false);
    onNotify(
      'info',
      `Suggested format applied: ${recommendation.label}`,
      recommendation.compressionMode
        ? `${COMPRESSION_PRESETS[recommendation.compressionMode].label} (${recommendation.quality}% quality).`
        : recommendation.reason
    );
  };

  return (
    <div className={`space-y-6 sm:space-y-8 relative ${jobs.length > 0 ? 'pb-24 sm:pb-10' : 'pb-10'}`}>
      {isWindowDragging && (
        <div
          aria-hidden="true"
          className="fixed inset-4 z-50 rounded-[20px] border-2 border-dashed border-[#0057FF] bg-[#EEF4FF]/85 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 pointer-events-none"
        >
          <div className="w-12 h-12 rounded-[14px] bg-[#0057FF] text-white flex items-center justify-center shadow-lg">
            <Upload size={22} />
          </div>
          <p className="text-[16px] font-semibold text-[#111113]">Drop images to add to batch</p>
          <p className="text-[13px] text-[#5B5B63]">Shared output settings will apply to queued files</p>
        </div>
      )}

      {/* Hidden file picker accessible from shortcuts even when queue is empty */}
      <input
        ref={filePickerRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.bmp,.gif,.ico,.tif,.tiff,image/heic,image/heif,image/*"
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) void addFiles(files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Header */}
      {(!hideHeading || jobs.length > 0) && (
      <div className={`flex flex-wrap items-end gap-4 ${hideHeading ? 'justify-end' : 'justify-between'}`}>
        {!hideHeading && (
          <div>
            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
              {workspaceTitle}
            </h1>
            <p className="mt-1.5 text-[15px] text-[#5B5B63] max-w-xl">
              Convert images to PNG, JPG, WEBP, AVIF, BMP, TIFF, PDF, ICO, or GIF directly in your browser.
            </p>
          </div>
        )}

        {jobs.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => filePickerRef.current?.click()}
              className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-white shadow-surface text-[13px] font-medium text-[#111113] hover:bg-[#FAF9F7] whitespace-nowrap shrink-0"
            >
              <Plus size={14.5} />
              <span>Add files</span>
            </button>
            <button
              type="button"
              onClick={clearAllJobs}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[9px] text-[13px] font-medium text-[#5B5B63] hover:text-[#C62828] hover:bg-[#FEF2F2] transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 size={14} />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>
      )}

      {uploadError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B] animate-fade-in"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
            <p className="leading-relaxed">{uploadError}</p>
          </div>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded-[6px] text-[#991B1B]/70 hover:text-[#991B1B] hover:bg-[#FEE2E2] shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="space-y-3">
          <DropZone
            onFilesSelected={(files) => void addFiles(files)}
            accept=".jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.bmp,.gif,.ico,.tif,.tiff,image/heic,image/heif,image/*"
            title="Drop images to start converting"
            subtitle="Format, dimensions, and transparency are detected automatically. Convert single files or entire batches."
            formatsHint="Input: JPEG · PNG · WEBP · AVIF · HEIC · BMP · TIFF · GIF · ICO"
            buttonLabel="Select images"
            invalidMessage={uploadError}
          />
          <div className="flex flex-wrap items-center justify-center gap-2.5 text-[12px] text-[#888891]">
            <button
              type="button"
              onClick={() => {
                void readImagesFromClipboardApi().then(({ files, error }) => {
                  if (error) {
                    setUploadError(error);
                    onNotify('info', 'Clipboard', error);
                    return;
                  }
                  if (files.length > 0) void addFiles(files);
                });
              }}
              className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white border border-black/[0.09] text-[#111113] text-[12px] font-medium hover:bg-[#FAF9F7] shadow-control"
            >
              <ClipboardPaste size={13.5} className="text-[#0057FF]" />
              <span>Paste image from clipboard</span>
            </button>
            <span>
              or press{' '}
              <kbd className="px-1.5 py-0.5 rounded-[5px] bg-black/[0.05] font-mono text-[11px] text-[#5B5B63]">
                Ctrl/⌘ V
              </kbd>{' '}
              /{' '}
              <kbd className="px-1.5 py-0.5 rounded-[5px] bg-black/[0.05] font-mono text-[11px] text-[#5B5B63]">
                Ctrl/⌘ O
              </kbd>
            </span>
          </div>
        </div>
      ) : (
        <div className="max-w-[780px] mx-auto space-y-5">
          {/* Unified Central Conversion Card */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
            className="rounded-[16px] bg-white border border-black/[0.085] shadow-[0_1px_2px_rgba(17,17,19,0.025),0_12px_32px_rgba(17,17,19,0.035)] overflow-hidden divide-y divide-black/[0.06]"
          >
            {/* Live branded transformation indicator bound to real engine progress */}
            <AnimatePresence>
              {activeProcessingJob && (
                <div className="p-5 sm:p-6 bg-[#F8FAFF]">
                  <ConversionProcessVisual
                    key="live-process-visual"
                    filename={activeProcessingJob.originalName}
                    sourceFormat={activeProcessingJob.originalFormat}
                    targetFormat={activeProcessingJob.targetFormat}
                    progress={activeProcessingJob.progress}
                    currentIndex={activeProcessingIndex}
                    totalCount={jobs.length}
                    embedded
                  />
                </div>
              )}
            </AnimatePresence>

            {completedJobs.length > 0 && (
              <motion.div
                ref={downloadSectionRef}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
                className={[
                  'scroll-mt-24 scroll-mb-24 flex flex-wrap items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-[#F2FBF5]',
                  isDownloadHighlighted ? 'download-card-highlight' : '',
                ].join(' ')}
              >
                <div className="flex items-center gap-3.5 text-[13px] text-[#14532D] min-w-0 flex-1">
                  {completedJobs.length === 1 && completedJobs[0].result ? (
                    <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
                      <FileFormatIcon format={completedJobs[0].originalFormat} size="sm" />
                      <ArrowRight size={13} className="text-[#16A34A]" strokeWidth={2.4} />
                      <FileFormatIcon format={completedJobs[0].result.format} size="sm" />
                    </div>
                  ) : (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#16A34A"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="9.5" strokeOpacity="0.28" />
                      <path d="M8 12.2l2.8 2.8L16.5 9" className="status-check-draw" />
                    </svg>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[14px] text-[#14532D] leading-snug inline-flex items-center gap-1.5">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#16A34A"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M5 12.5l4.2 4.2L19 7" className="status-check-draw" />
                      </svg>
                      <span>{completedJobs.length === 1 ? 'Conversion complete' : `${completedJobs.length} files ready`}</span>
                    </p>
                    <p className="mt-0.5 font-mono text-[12px] text-[#166534] tabular-nums truncate">
                      {completedJobs.length === 1 && completedJobs[0].result ? (
                        <>
                          <span className="font-sans font-medium text-[#14532D]">
                            {completedJobs[0].result.filename}
                          </span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          <span className="font-semibold">{completedJobs[0].result.format}</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          <span>
                            {formatBytes(totalOrigBytes)} → {formatBytes(totalOutBytes)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            {completedJobs.length} files · {formatBytes(totalOrigBytes)} → {formatBytes(totalOutBytes)}
                          </span>
                        </>
                      )}
                      {overallDelta.direction !== 'same' && (
                        <span
                          className={`ml-2 font-semibold ${
                            overallDelta.direction === 'smaller' ? 'text-[#15803D]' : 'text-[#B45309]'
                          }`}
                        >
                          {overallDelta.label}
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {completedJobs.length === 1 && completedJobs[0].result ? (
                  <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                    {completedJobs[0].previewUrl && canPreviewFormat(completedJobs[0].result.format) && (
                      <button
                        type="button"
                        onClick={() => setCompareJob(completedJobs[0])}
                        className="press-scale inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-[9px] bg-white border border-[#C6EED2] text-[#14532D] text-[13px] font-medium hover:bg-[#E7F8EC] whitespace-nowrap shrink-0 flex-1 sm:flex-none"
                      >
                        <Eye size={14} />
                        <span>Before / After</span>
                      </button>
                    )}
                    <button
                      ref={downloadButtonRef}
                      type="button"
                      onClick={() => completedJobs[0].result && downloadArtifact(completedJobs[0].result)}
                      className={[
                        'press-scale inline-flex items-center justify-center gap-1.5 px-4 min-h-[42px] rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#15803D] whitespace-nowrap shrink-0 flex-1 sm:flex-none',
                        isDownloadHighlighted ? 'download-btn-highlight' : '',
                      ].join(' ')}
                    >
                      <Download size={14.5} />
                      <span>Download {completedJobs[0].result.format}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    ref={downloadButtonRef}
                    type="button"
                    disabled={isZipping}
                    onClick={() => void handleDownloadAllZip()}
                    className={[
                      'press-scale inline-flex items-center justify-center gap-1.5 px-4 min-h-[42px] rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#15803D] disabled:opacity-60 whitespace-nowrap shrink-0 w-full sm:w-auto',
                      isDownloadHighlighted ? 'download-btn-highlight' : '',
                    ].join(' ')}
                  >
                    <Archive size={14.5} />
                    <span>{isZipping ? 'Creating ZIP...' : 'Download all (.zip)'}</span>
                  </button>
                )}
              </motion.div>
            )}

            {completedJobs.length === 1 &&
              completedJobs[0].result &&
              totalOutBytes >= totalOrigBytes && (
                <div className="mx-5 sm:mx-6 mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[11px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12px] text-[#92400E]">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#D97706]" />
                    <span>
                      The converted file ({formatBytes(totalOutBytes)}) is{' '}
                      {totalOutBytes > totalOrigBytes ? 'larger than' : 'the same size as'} your original ({formatBytes(totalOrigBytes)}). Consider keeping the original or switching to WEBP/JPG with lower quality.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadBlob(completedJobs[0].file, completedJobs[0].originalName)}
                    className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-white border border-[#F59E0B]/40 text-[#92400E] text-[11.5px] font-semibold hover:bg-[#FEF3C7] shrink-0"
                  >
                    <Download size={12} />
                    <span>Keep original</span>
                  </button>
                </div>
              )}

            {/* Batch status bar with Retry failed & Convert pending */}
            {jobs.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 sm:px-6 py-3 bg-[#F7F6F3] text-[12px] text-[#5B5B63]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums">
                  <span className="font-sans font-semibold text-[#111113]">
                    {jobs.length} files
                  </span>
                  {completedJobs.length > 0 && (
                    <span className="text-[#15803D]">{completedJobs.length} completed</span>
                  )}
                  {failedJobs.length > 0 && (
                    <span className="text-[#C62828]">{failedJobs.length} failed</span>
                  )}
                  {waitingJobs.length > 0 && (
                    <span>{waitingJobs.length} waiting</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {failedJobs.length > 0 && (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void runConversionForJobs(failedJobs.map((j) => j.id))}
                      className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-[#FEF2F2] text-[#C62828] font-medium hover:bg-[#FEE2E2] disabled:opacity-60"
                    >
                      <RefreshCw size={12} />
                      <span>Retry failed ({failedJobs.length})</span>
                    </button>
                  )}
                  {waitingJobs.length > 0 && completedJobs.length > 0 && (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void runConversionForJobs(waitingJobs.map((j) => j.id))}
                      className="press-scale px-2.5 py-1 rounded-[7px] bg-white shadow-control text-[#111113] font-medium hover:bg-[#FAF9F7] disabled:opacity-60"
                    >
                      Convert pending ({waitingJobs.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Featured single-file preview strip inside the central card */}
            {jobs.length === 1 && jobs[0].previewUrl && (
              <div>
                {jobs[0].result &&
                canPreviewFormat(jobs[0].result.format) &&
                editVersion === lastConvertedEditVersion ? (
                  <div className="h-[240px] sm:h-[300px] transparency-grid flex items-center justify-center p-5">
                    <img
                      src={jobs[0].result.url}
                      alt={jobs[0].result.filename}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain rounded-[4px] shadow-[0_2px_12px_rgba(0,0,0,0.06)]"
                    />
                  </div>
                ) : (
                  <ImageCropPreview
                    src={jobs[0].previewUrl}
                    alt={jobs[0].originalName}
                    rawWidth={jobs[0].width}
                    rawHeight={jobs[0].height}
                    options={options}
                    onChangeFocus={(fx, fy) =>
                      patchImageOptions((prev) => ({
                        ...prev,
                        cropFocusX: fx,
                        cropFocusY: fy,
                      }))
                    }
                  />
                )}
              </div>
            )}

            {/* Quick Rotate, Flip, Resize & Crop toolbar */}
            {jobs.length > 0 && (
              <div className="px-4 sm:px-5 py-2.5 bg-[#FAF9F7]/85 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => rotateImageBy(-90)}
                    title="Rotate 90° left (CCW)"
                    className="press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white border border-black/[0.08] text-[11.5px] font-medium text-[#111113] hover:bg-[#F3F2EF] disabled:opacity-40"
                  >
                    <RotateCcw size={13} />
                    <span className="font-mono">-90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => rotateImageBy(90)}
                    title="Rotate 90° right (CW)"
                    className="press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white border border-black/[0.08] text-[11.5px] font-medium text-[#111113] hover:bg-[#F3F2EF] disabled:opacity-40"
                  >
                    <RotateCw size={13} />
                    <span className="font-mono">+90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => rotateImageBy(180)}
                    title="Rotate 180°"
                    className={`press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                      options.rotation === 180
                        ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                        : 'bg-white border-black/[0.08] text-[#111113] hover:bg-[#F3F2EF]'
                    }`}
                  >
                    <span className="font-mono">180°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    aria-pressed={Boolean(options.flipHorizontal)}
                    onClick={() =>
                      patchImageOptions((prev) => ({
                        ...prev,
                        flipHorizontal: !prev.flipHorizontal,
                      }))
                    }
                    title="Flip horizontally"
                    className={`press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                      options.flipHorizontal
                        ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                        : 'bg-white border-black/[0.08] text-[#111113] hover:bg-[#F3F2EF]'
                    }`}
                  >
                    <FlipHorizontal2 size={13} />
                    <span className="hidden sm:inline">Flip H</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    aria-pressed={Boolean(options.flipVertical)}
                    onClick={() =>
                      patchImageOptions((prev) => ({
                        ...prev,
                        flipVertical: !prev.flipVertical,
                      }))
                    }
                    title="Flip vertically"
                    className={`press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                      options.flipVertical
                        ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                        : 'bg-white border-black/[0.08] text-[#111113] hover:bg-[#F3F2EF]'
                    }`}
                  >
                    <FlipVertical2 size={13} />
                    <span className="hidden sm:inline">Flip V</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  {options.outputFormat !== 'ico' && (
                    <>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => {
                          setShowAdvanced(true);
                          patchImageOptions((prev) => ({ ...prev, resizeMode: 'dimensions' }));
                        }}
                        className={`press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                          options.resizeMode === 'dimensions'
                            ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                            : 'bg-white border-black/[0.08] text-[#111113] hover:bg-[#F3F2EF]'
                        }`}
                      >
                        <Maximize2 size={12.5} />
                        <span>Resize</span>
                      </button>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={openCropMode}
                        className={`press-scale inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                          options.resizeMode === 'crop'
                            ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                            : 'bg-white border-black/[0.08] text-[#111113] hover:bg-[#F3F2EF]'
                        }`}
                      >
                        <Crop size={12.5} />
                        <span>Crop</span>
                      </button>
                    </>
                  )}
                  {(hasImageTransform || options.resizeMode === 'crop') && (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() =>
                        patchImageOptions((prev) => ({
                          ...prev,
                          rotation: 0,
                          flipHorizontal: false,
                          flipVertical: false,
                          resizeMode: prev.resizeMode === 'crop' ? 'original' : prev.resizeMode,
                          cropFocusX: 0.5,
                          cropFocusY: 0.5,
                        }))
                      }
                      className="px-2 py-1.5 rounded-[8px] text-[11.5px] font-semibold text-[#5B5B63] hover:text-[#111113] disabled:opacity-40"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Clean Staggered File List */}
            <div className="divide-y divide-black/[0.055]">
              <AnimatePresence initial={false}>
              {jobs.map((job) => {
                const delta = job.result ? formatPercentDelta(job.originalSize, job.result.size) : null;
                const canCompare = Boolean(
                  job.status === 'completed' &&
                    job.result &&
                    job.previewUrl &&
                    canPreviewFormat(job.result.format)
                );
                const entranceDelay = entranceDelaysRef.current.get(job.id) ?? 0;

                return (
                  <motion.div
                    key={job.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.985, y: -4, transition: { duration: 0.15 } }}
                    transition={{ duration: 0.22, delay: entranceDelay, ease: EASE_OUT_EXPO }}
                    className="p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4 hover:bg-[#FAF9F7] transition-colors"
                  >
                    {jobs.length > 1 && (
                      <div className="w-16 h-16 rounded-[10px] shadow-[0_0_0_1px_rgba(0,0,0,0.08)] transparency-grid overflow-hidden shrink-0 flex items-center justify-center">
                        {job.result &&
                        canPreviewFormat(job.result.format) &&
                        editVersion === lastConvertedEditVersion ? (
                          <img src={job.result.url} alt={job.result.filename} className="w-full h-full object-contain p-1" />
                        ) : job.previewUrl ? (
                          <img
                            src={job.previewUrl}
                            alt={job.originalName}
                            style={
                              hasImageTransform
                                ? {
                                    transform: `scale(${options.flipHorizontal ? -1 : 1}, ${
                                      options.flipVertical ? -1 : 1
                                    }) rotate(${options.rotation ?? 0}deg)`,
                                  }
                                : undefined
                            }
                            className="w-full h-full object-contain p-1 transition-transform duration-150"
                          />
                        ) : (
                          <span className="font-mono text-[10px] text-[#888891]">{job.originalFormat}</span>
                        )}
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[14px] font-semibold text-[#111113] truncate max-w-[380px] tracking-[-0.01em]">
                          {job.originalName}
                        </p>
                        <StatusIndicator status={job.status} progress={job.progress} />
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#5B5B63] font-mono tabular-nums">
                        <span className="text-[#111113] font-medium">
                          {job.originalFormat} → {job.result ? job.result.format : job.targetFormat}
                        </span>
                        <span className="text-black/20" aria-hidden="true">·</span>
                        <span>{formatBytes(job.originalSize)}</span>
                        {job.result && (
                          <>
                            <span>→</span>
                            <span className="text-[#111113] font-medium">
                              {formatBytes(job.result.size)}
                            </span>
                            {delta && delta.direction !== 'same' && (
                              <span
                                className={
                                  delta.direction === 'smaller'
                                    ? 'text-[#15803D] font-semibold'
                                    : 'text-[#B45309] font-semibold'
                                }
                              >
                                {delta.label}
                              </span>
                            )}
                          </>
                        )}
                        {job.width && job.height && (
                          <>
                            <span className="text-black/20" aria-hidden="true">·</span>
                            <span className="text-[#888891]">
                              {job.width}×{job.height}
                              {job.result?.width &&
                              job.result?.height &&
                              (job.result.width !== job.width || job.result.height !== job.height)
                                ? ` → ${job.result.width}×${job.result.height}`
                                : ''}
                            </span>
                          </>
                        )}
                      </div>

                      {job.status === 'processing' && (
                        <div className="mt-2.5 h-[4px] w-full rounded-full bg-black/[0.06] overflow-hidden">
                          <div
                            className="h-full w-full origin-left progress-bar-active rounded-full transition-transform duration-150 will-change-transform"
                            style={{ transform: `scaleX(${Math.max(0.05, Math.min(1, job.progress / 100))})` }}
                          />
                        </div>
                      )}

                      {job.error && (
                        <p className="mt-1.5 text-[12.5px] text-[#C62828]">{job.error}</p>
                      )}

                      {job.note && !job.error && (
                        <p className="mt-1.5 text-[12px] text-[#5B5B63] leading-snug">{job.note}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {job.status === 'completed' && job.result && (
                        <>
                          {jobs.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setInspectedJobId((cur) => (cur === job.id ? null : job.id))
                              }
                              title="Inspect conversion details"
                              className={`press-scale inline-flex items-center justify-center gap-1.5 px-3 sm:px-2.5 min-h-[40px] sm:min-h-[32px] rounded-[8px] text-[12px] font-medium whitespace-nowrap ${
                                inspectedJobId === job.id
                                  ? 'bg-[#EEF4FF] text-[#0057FF]'
                                  : 'bg-[#F2F1EE] text-[#111113] hover:bg-[#E6E5E0]'
                              }`}
                            >
                              <SlidersHorizontal size={13} />
                              <span>Inspect</span>
                            </button>
                          )}
                          {canCompare && (
                            <button
                              type="button"
                              onClick={() => setCompareJob(job)}
                              title="Compare original and converted"
                              className="press-scale inline-flex items-center justify-center gap-1.5 px-3 sm:px-2.5 min-h-[40px] sm:min-h-[32px] rounded-[8px] bg-[#F2F1EE] text-[#111113] text-[12px] font-medium hover:bg-[#E6E5E0] whitespace-nowrap"
                            >
                              <Eye size={13.5} />
                              <span>Compare</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => job.result && downloadArtifact(job.result)}
                            className="press-scale group inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-3 min-h-[40px] sm:min-h-[32px] rounded-[8px] bg-[#0057FF] text-white text-[12px] font-medium hover:bg-[#0046D5] whitespace-nowrap"
                          >
                            <Download size={13.5} className="group-hover:translate-y-[1px] transition-transform" />
                            <span>Download</span>
                          </button>
                        </>
                      )}

                      {job.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => void runConversionForJobs([job.id])}
                          disabled={isProcessing}
                          className="press-scale group inline-flex items-center justify-center gap-1.5 px-3 sm:px-2.5 min-h-[40px] sm:min-h-[32px] rounded-[8px] bg-[#FEF2F2] text-[#C62828] text-[12px] font-medium hover:bg-[#FEE2E2] whitespace-nowrap"
                        >
                          <RefreshCw size={13} className="group-hover:rotate-45 transition-transform duration-200" />
                          <span>Retry</span>
                        </button>
                      )}

                      <Tooltip content="Remove file" side="top">
                        <button
                          type="button"
                          onClick={() => removeJob(job.id)}
                          aria-label={`Remove ${job.originalName}`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-[8px] text-[#888891] hover:text-[#C62828] hover:bg-[#FEF2F2] transition-colors"
                        >
                          <Trash2 size={14.5} />
                        </button>
                      </Tooltip>
                    </div>
                  </motion.div>
                );
              })}
              </AnimatePresence>
            </div>

          {/* Central Source → Target Summary Strip */}
          {!activeProcessingJob && (
            <div className="px-5 sm:px-6 py-3.5 bg-[#FAF9F7]/75 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileFormatIcon
                  format={
                    new Set(jobs.map((j) => j.originalFormat)).size === 1
                      ? jobs[0].originalFormat
                      : 'IMG'
                  }
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#76767F] uppercase tracking-[0.04em]">
                    Source
                  </p>
                  <p className="font-mono text-[12.5px] font-semibold text-[#111113] truncate">
                    {new Set(jobs.map((j) => j.originalFormat)).size === 1
                      ? jobs[0].originalFormat
                      : `${jobs.length} images`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0" aria-hidden="true">
                <span className="hidden sm:block w-8 h-px bg-black/[0.1]" />
                <ConvertlyLogoMark size={30} mode="idle" />
                <span className="hidden sm:block w-8 h-px bg-black/[0.1]" />
              </div>

              <div className="flex items-center gap-2.5 min-w-0 text-right">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#0057FF] uppercase tracking-[0.04em]">
                    Target
                  </p>
                  <p className="font-mono text-[12.5px] font-semibold text-[#0057FF]">
                    {currentMeta.label}
                  </p>
                </div>
                <FileFormatIcon format={currentMeta.label} size="sm" />
              </div>
            </div>
          )}

          {/* Format Selection, Presets & Primary Action */}
          <div className="p-5 sm:p-6 space-y-5">
            {/* Quick Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[12.5px] font-semibold text-[#111113]">
                  Quick preset
                </label>
                {activeQuickPreset && (
                  <span className="font-mono text-[11px] text-[#0057FF]">
                    {activeQuickPreset.description}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickPresets.map((preset) => {
                  const active = activeQuickPreset?.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyQuickPreset(preset)}
                      title={preset.description}
                      className={`press-scale min-h-[34px] px-3 rounded-[9px] text-[12px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#111113] text-white'
                          : 'bg-[#F2F1EE] text-[#42424A] hover:bg-[#E6E5E0] hover:text-[#111113]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Smart Conversion Assistant */}
            <div className="pt-4 border-t border-black/[0.06] space-y-2.5">
              <button
                type="button"
                aria-expanded={showAssistant}
                onClick={() => setShowAssistant((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left py-0.5 group"
              >
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#111113] group-hover:text-[#0057FF] transition-colors">
                  <Sparkles size={13.5} className="text-[#0057FF]" />
                  <span>Smart conversion assistant</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#888891]">
                  <span>Goal: {RECOMMENDATION_GOALS.find((g) => g.id === recGoal)?.label || recGoal}</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform duration-200 ${showAssistant ? 'rotate-180' : ''}`}
                  />
                </span>
              </button>

              <AnimatePresence initial={false}>
                {showAssistant && (
                  <motion.div
                    key="smart-assistant-panel"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                    className="rounded-[12px] bg-[#FAF9F7] border border-black/[0.06] p-3.5 space-y-3"
                  >
                    <p className="text-[12px] text-[#5B5B63]">
                      What do you want to achieve with this file?
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {RECOMMENDATION_GOALS.map((g) => {
                        const active = recGoal === g.id;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => {
                              setHasUserPickedGoal(true);
                              setRecGoal(g.id);
                            }}
                            className={`press-scale px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium transition-colors ${
                              active
                                ? 'bg-[#0057FF] text-white'
                                : 'bg-white border border-black/[0.08] text-[#42424A] hover:border-black/[0.16]'
                            }`}
                          >
                            {g.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-[10px] bg-white border border-[#0057FF]/22 p-3.5 space-y-2.5">
                      <div className="space-y-1 min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-[0.07em] text-[#0057FF]">
                          Recommended for you
                        </p>
                        <p className="text-[13px] font-semibold text-[#111113]">
                          <span className="font-mono text-[#0057FF]">{recommendation.label}</span>
                          {recommendation.quality ? ` · ${recommendation.quality}% quality` : ' · Lossless'}
                        </p>
                        <p className="text-[11.5px] text-[#5B5B63] leading-snug">
                          {recommendation.reason}
                        </p>
                        {recommendation.warning && (
                          <p className="text-[11px] text-[#B45309] leading-snug">
                            {recommendation.warning}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setExportMode('single');
                            applyRecommendation();
                          }}
                          className="press-scale px-3 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12px] font-semibold hover:bg-[#0046D5] transition-colors whitespace-nowrap shrink-0"
                        >
                          Use recommendation
                        </button>
                        {jobs.length === 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setExportMode('multi');
                              setShowAssistant(false);
                            }}
                            className="press-scale px-3 py-1.5 rounded-[8px] bg-[#EEF4FF] text-[#0057FF] text-[12px] font-semibold hover:bg-[#DCE9FF] transition-colors whitespace-nowrap shrink-0"
                          >
                            Export multiple formats
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowAssistant(false)}
                          className="px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium text-[#5B5B63] hover:text-[#111113]"
                        >
                          Choose manually
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Output Format Selector: Single vs Multiple Formats */}
            <div className="pt-4 border-t border-black/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <label className="text-[12.5px] font-semibold text-[#111113]">
                  Convert to
                </label>

                <div className="flex items-center gap-2">
                  {jobs.length === 1 && (
                    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[#F2F1EE] text-[11.5px]">
                      <button
                        type="button"
                        onClick={() => setExportMode('single')}
                        className={`px-2.5 py-1 rounded-[6px] font-medium transition-colors ${
                          exportMode === 'single'
                            ? 'bg-white text-[#111113] shadow-control'
                            : 'text-[#5B5B63] hover:text-[#111113]'
                        }`}
                      >
                        Single
                      </button>
                      <button
                        type="button"
                        onClick={() => setExportMode('multi')}
                        className={`px-2.5 py-1 rounded-[6px] font-medium transition-colors ${
                          exportMode === 'multi'
                            ? 'bg-white text-[#111113] shadow-control'
                            : 'text-[#5B5B63] hover:text-[#111113]'
                        }`}
                      >
                        Multiple formats
                      </button>
                    </div>
                  )}

                  {exportMode === 'single' && !isRecommendationApplied && (
                    <button
                      type="button"
                      onClick={applyRecommendation}
                      title={recommendation.reason}
                      className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0057FF] hover:text-[#0046D5] transition-colors whitespace-nowrap"
                    >
                      <span>Suggest {recommendation.label}</span>
                      <ArrowRight size={11.5} strokeWidth={2.2} />
                    </button>
                  )}
                </div>
              </div>

              {exportMode === 'multi' && jobs.length === 1 ? (
                <MultiFormatExportPanel
                  sourceWidth={jobs[0].width}
                  sourceHeight={jobs[0].height}
                  originalSize={jobs[0].originalSize}
                  selectedFormats={multiFormats}
                  qualityByFormat={multiQuality}
                  avifSupported={avifSupported}
                  results={multiResults}
                  isRunning={isMultiRunning}
                  isZipping={isZipping}
                  onToggleFormat={(fmt) => {
                    setMultiFormats((prev) =>
                      prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]
                    );
                    setMultiResults((prev) => {
                      const next = { ...prev };
                      delete next[fmt];
                      return next;
                    });
                  }}
                  onSelectAllSupported={() => {
                    const all = IMAGE_OUTPUT_FORMATS.filter(
                      (f) => !(f.id === 'avif' && avifSupported === false)
                    ).map((f) => f.id);
                    setMultiFormats(all);
                  }}
                  onClearSelection={() => setMultiFormats([])}
                  onChangeFormatQuality={(fmt, q) =>
                    setMultiQuality((prev) => ({ ...prev, [fmt]: q }))
                  }
                  onRunExport={() => {
                    const targetJob = jobs[0];
                    if (!targetJob || isMultiRunning || multiFormats.length === 0) return;
                    setIsMultiRunning(true);
                    void (async () => {
                      try {
                        for (const fmt of multiFormats) {
                          const existing = multiResults[fmt];
                          if (existing?.artifact?.url) {
                            safeRevokeUrl(existing.artifact.url);
                            trackedUrlsRef.current.delete(existing.artifact.url);
                          }
                          setMultiResults((prev) => ({
                            ...prev,
                            [fmt]: { format: fmt, status: 'processing', progress: 10 },
                          }));
                          try {
                            const perFormatOptions: ImageConversionOptions = {
                              ...options,
                              outputFormat: fmt,
                              quality: multiQuality[fmt] ?? options.quality,
                              stripGps,
                              stripMetadata,
                            };
                            const outcome = await convertImageFile(
                              targetJob.file,
                              perFormatOptions,
                              (pct) => {
                                setMultiResults((prev) => ({
                                  ...prev,
                                  [fmt]: { format: fmt, status: 'processing', progress: pct },
                                }));
                              }
                            );
                            trackedUrlsRef.current.add(outcome.artifact.url);
                            setMultiResults((prev) => ({
                              ...prev,
                              [fmt]: {
                                format: fmt,
                                status: 'completed',
                                progress: 100,
                                artifact: outcome.artifact,
                              },
                            }));
                            onAddHistory({
                              originalName: targetJob.originalName,
                              sourceFormat: targetJob.originalFormat,
                              targetFormat: outcome.artifact.format,
                              status: 'completed',
                              originalSize: targetJob.originalSize,
                              resultSize: outcome.artifact.size,
                              tool: 'Multi-Format Export',
                            });
                          } catch (err) {
                            const msg =
                              err instanceof Error ? err.message : 'Conversion failed.';
                            setMultiResults((prev) => ({
                              ...prev,
                              [fmt]: {
                                format: fmt,
                                status: 'failed',
                                progress: 0,
                                error: msg,
                              },
                            }));
                          }
                        }
                        onNotify(
                          'success',
                          'Multi-format export complete',
                          'Download individual files or bundle everything into a ZIP.'
                        );
                      } finally {
                        setIsMultiRunning(false);
                      }
                    })();
                  }}
                  onDownloadOne={(artifact) => downloadArtifact(artifact)}
                  onDownloadAllZip={() => {
                    const artifacts = multiFormats
                      .map((fmt) => multiResults[fmt]?.artifact)
                      .filter((a): a is ConversionResultArtifact => Boolean(a));
                    if (artifacts.length === 0 || isZipping) return;
                    setIsZipping(true);
                    const base = jobs[0].originalName.replace(/\.[^.]+$/, '');
                    void downloadArtifactsAsZip(artifacts, `${base}_all_formats.zip`)
                      .then((zip) => safeRevokeUrl(zip.url))
                      .catch((err) => {
                        onNotify(
                          'error',
                          'ZIP failed',
                          err instanceof Error ? err.message : 'Unable to bundle ZIP.'
                        );
                      })
                      .finally(() => setIsZipping(false));
                  }}
                />
              ) : (
                <>
                  <FormatSelector
                    formats={IMAGE_OUTPUT_FORMATS}
                    value={options.outputFormat}
                    avifSupported={avifSupported}
                    hasTransparentSource={anyHasTransparency}
                    onChange={(nextFmt) => setOptions((prev) => ({ ...prev, outputFormat: nextFmt }))}
                  />

                  {avifSupported === false && (
                    <p className="mt-2.5 text-[11.5px] text-[#888891]">
                      AVIF encoding is unavailable in this browser engine. All other formats work locally.
                    </p>
                  )}

                  {alphaWarning ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12px] text-[#92400E] leading-relaxed">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#D97706]" />
                        <p>
                          {currentMeta.label} cannot preserve transparency; transparent areas will be filled with white.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOptions((prev) => ({ ...prev, outputFormat: 'webp' }))}
                        className="press-scale px-2.5 py-1 rounded-[7px] bg-white border border-[#F5DDA3] text-[#92400E] text-[11.5px] font-semibold hover:bg-[#FEF3C7] whitespace-nowrap shrink-0"
                      >
                        Switch to WEBP
                      </button>
                    </div>
                  ) : options.outputFormat === 'gif' ? (
                    <div className="mt-3 flex items-start gap-2 rounded-[10px] bg-[#FAF9F7] border border-black/[0.07] px-3.5 py-2.5 text-[12px] text-[#5B5B63] leading-relaxed">
                      <AlertTriangle size={13.5} className="shrink-0 mt-0.5 text-[#D97706]" />
                      <p>GIF reduces images to a 256-color palette, which can simplify photographic gradients.</p>
                    </div>
                  ) : options.outputFormat === 'ico' ? (
                    <p className="mt-2.5 text-[12px] text-[#6B6B74]">
                      Output will be scaled down to fit inside {options.icoSize || 256}×{options.icoSize || 256} px for icon compatibility.
                    </p>
                  ) : options.outputFormat === 'bmp' ? (
                    <p className="mt-2.5 text-[12px] text-[#6B6B74]">
                      BMP is uncompressed, so output files are typically much larger than JPG or WEBP.
                    </p>
                  ) : (
                    <p className="mt-2.5 text-[12px] text-[#888891]">{currentMeta.note}</p>
                  )}
                </>
              )}
            </div>

            {/* Compatibility Checker & Metadata Privacy Panel */}
            {jobs.length > 0 && (
              <CompatibilityAndMetadataPanel
                originalFormat={jobs[0].originalFormat}
                mimeType={jobs[0].file.type || 'unknown'}
                width={jobs[0].width}
                height={jobs[0].height}
                hasTransparency={jobs[0].hasTransparency}
                metadata={metadataByJobId[jobs[0].id] || null}
                diagnostics={buildImageCompatibilityDiagnostics({
                  filename: jobs[0].originalName,
                  originalFormat: jobs[0].originalFormat,
                  originalSize: jobs[0].originalSize,
                  width: jobs[0].width,
                  height: jobs[0].height,
                  hasTransparency: jobs[0].hasTransparency,
                  metadata: metadataByJobId[jobs[0].id] || null,
                  outputFormat: options.outputFormat,
                  targetSupportsTransparency: currentMeta.supportsTransparency,
                  resizeMode: options.resizeMode,
                  targetWidth: options.width,
                  targetHeight: options.height,
                  percentage: options.percentage,
                  maintainAspectRatio: options.maintainAspectRatio,
                  printGoalSelected: recGoal === 'print',
                })}
                stripGps={stripGps}
                stripMetadata={stripMetadata}
                onChangeStripGps={(next) => {
                  setStripGps(next);
                  setOptions((prev) => ({ ...prev, stripGps: next }));
                }}
                onChangeStripMetadata={(next) => {
                  setStripMetadata(next);
                  setOptions((prev) => ({ ...prev, stripMetadata: next }));
                }}
              />
            )}

            {/* Collapsible Advanced Settings (Progressive Disclosure) */}
            <div className="pt-4 border-t border-black/[0.06]">
              <button
                type="button"
                aria-expanded={showAdvanced || options.outputFormat === 'ico'}
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left py-1 group"
              >
                <span className="text-[12.5px] font-semibold text-[#111113] group-hover:text-[#0057FF] transition-colors">
                  Advanced settings
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-mono text-[#888891]">
                  <span>{options.outputFormat === 'ico' ? `Max ${options.icoSize || 256}px` : advancedSummary}</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform duration-200 ${
                      showAdvanced || options.outputFormat === 'ico' ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              <AnimatePresence initial={false}>
              {(showAdvanced || options.outputFormat === 'ico') && (
                <motion.div
                  key="advanced-settings-panel"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  className="pt-4 space-y-5"
                >
                  {/* ICO Size Selector */}
                  {options.outputFormat === 'ico' && (
                    <div className="space-y-2.5">
                      <label className="block text-[12.5px] font-semibold text-[#111113]">
                        Icon size (max)
                      </label>
                      <div className="grid grid-cols-4 gap-1 p-1 bg-[#F2F1EE] rounded-[10px]">
                        {([32, 64, 128, 256] as const).map((sz) => {
                          const active = (options.icoSize || 256) === sz;
                          return (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => setOptions((prev) => ({ ...prev, icoSize: sz }))}
                              className={`relative py-1.5 rounded-[7px] font-mono text-[12px] font-medium transition-colors ${
                                active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="ico-size-pill"
                                  transition={SPRING_CONTROL}
                                  className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="relative z-10">{sz}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Smart Compression & Quality */}
                  {(currentMeta.supportsQuality || supportsTargetSize) && (
                    <div className="space-y-4">
                {currentMeta.supportsQuality ? (
                  <>
                    <div className="space-y-2">
                      <label className="block text-[12.5px] font-semibold text-[#111113]">
                        Compression mode
                      </label>
                      <div className="grid grid-cols-3 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px]">
                        {COMPRESSION_MODE_LIST.map((preset) => {
                          const active = activeCompressionMode === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                setOptions((prev) => ({ ...prev, quality: preset.quality }))
                              }
                              title={preset.description}
                              className={`relative py-1.5 rounded-[7px] text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                                active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="compression-mode-pill"
                                  transition={SPRING_CONTROL}
                                  className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="relative z-10">{preset.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11.5px] text-[#888891] leading-snug">
                        {activeCompressionMode
                          ? COMPRESSION_PRESETS[activeCompressionMode].description
                          : `Custom quality setting (${options.quality}%).`}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label htmlFor="img-quality" className="text-[12.5px] font-semibold text-[#111113]">
                          Quality
                        </label>
                        <span className="font-mono text-[12px] text-[#0057FF] font-semibold tabular-nums">
                          {options.quality}%
                        </span>
                      </div>
                      <input
                        id="img-quality"
                        type="range"
                        min={10}
                        max={100}
                        step={1}
                        value={options.quality}
                        style={{ '--range-progress': qualityProgress } as React.CSSProperties}
                        onChange={(e) => setOptions((prev) => ({ ...prev, quality: Number(e.target.value) }))}
                        className="convertly-slider w-full"
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-[12px] text-[#888891] leading-relaxed">
                    {currentMeta.label} is lossless, so quality presets do not shrink it. Choose WEBP or JPG for smaller files.
                  </p>
                )}

                {supportsTargetSize && (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[12.5px] text-[#42424A]">Target max file size</span>
                      <ToggleSwitch
                        size="sm"
                        checked={targetSizeEnabled}
                        onChange={setTargetSizeEnabled}
                        label="Toggle target maximum file size"
                      />
                    </div>

                    {targetSizeEnabled && (
                      <div className="flex items-center gap-2.5 animate-fade-in">
                        <div className="relative flex-1">
                          <input
                            type="number"
                            min={0.05}
                            max={50}
                            step={0.1}
                            value={targetSizeInput}
                            onChange={(e) => setTargetSizeInput(e.target.value)}
                            aria-label="Target file size in megabytes"
                            className="w-full rounded-[9px] border border-black/[0.12] px-3 py-1.5 pr-10 font-mono text-[13px] tabular-nums focus:border-[#0057FF] outline-none"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11.5px] text-[#888891]">
                            MB
                          </span>
                        </div>
                        <span className="text-[12px] text-[#888891] whitespace-nowrap">max / file</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Output Dimensions & Crop */}
            {options.outputFormat !== 'ico' && (
              <div className="pt-5 border-t border-black/[0.06] space-y-3">
                <label className="block text-[12.5px] font-semibold text-[#111113]">
                  Output dimensions &amp; crop
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-0.5 p-1 bg-[#F2F1EE] rounded-[10px] text-[12px]">
                  {([
                    ['original', 'Original'],
                    ['dimensions', 'Resize'],
                    ['crop', 'Crop'],
                    ['percentage', 'Scale %'],
                    ['preset', 'Preset'],
                  ] as const).map(([mode, label]) => {
                    const active = options.resizeMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          if (mode === 'crop') {
                            openCropMode();
                          } else {
                            patchImageOptions((prev) => ({ ...prev, resizeMode: mode }));
                          }
                        }}
                        className={`relative py-1.5 rounded-[7px] font-medium transition-colors whitespace-nowrap ${
                          active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="resize-mode-pill"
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

                {options.resizeMode === 'dimensions' && (() => {
                  const refJob = jobs[0];
                  const oriented =
                    refJob?.width && refJob?.height
                      ? getOrientedDimensions(refJob.width, refJob.height, options.rotation ?? 0)
                      : null;
                  const ratio = oriented ? oriented.width / oriented.height : null;
                  const autoH =
                    ratio && options.width ? Math.max(1, Math.round(options.width / ratio)) : undefined;
                  const autoW =
                    ratio && options.height ? Math.max(1, Math.round(options.height * ratio)) : undefined;

                  return (
                    <div className="space-y-3 pt-1 animate-fade-in">
                      <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#FAF9F7] border border-black/[0.06] rounded-[9px] text-[11.5px]">
                        {([
                          ['width', 'By width'],
                          ['height', 'By height'],
                          ['both', 'W × H'],
                        ] as const).map(([anchor, label]) => (
                          <button
                            key={anchor}
                            type="button"
                            onClick={() => {
                              setDimensionAnchor(anchor);
                              if (anchor === 'width') {
                                patchImageOptions((prev) => ({
                                  ...prev,
                                  height: undefined,
                                  maintainAspectRatio: true,
                                }));
                              } else if (anchor === 'height') {
                                patchImageOptions((prev) => ({
                                  ...prev,
                                  width: undefined,
                                  maintainAspectRatio: true,
                                }));
                              }
                            }}
                            className={`py-1.5 rounded-[7px] font-medium transition-colors ${
                              dimensionAnchor === anchor
                                ? 'bg-white text-[#111113] shadow-sm font-semibold'
                                : 'text-[#5B5B63] hover:text-[#111113]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-medium text-[#888891]">
                            W
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={12000}
                            disabled={dimensionAnchor === 'height'}
                            placeholder={
                              dimensionAnchor === 'height' && autoW ? `${autoW} (auto)` : 'Auto'
                            }
                            aria-label="Width in pixels"
                            value={dimensionAnchor === 'height' ? '' : options.width ?? ''}
                            onChange={(e) =>
                              patchImageOptions((prev) => ({
                                ...prev,
                                width: e.target.value ? Number(e.target.value) : undefined,
                                ...(dimensionAnchor === 'width'
                                  ? { height: undefined, maintainAspectRatio: true }
                                  : {}),
                              }))
                            }
                            className="w-full rounded-[9px] border border-black/[0.12] pl-7 pr-2.5 py-1.5 font-mono text-[13px] tabular-nums focus:border-[#0057FF] outline-none disabled:bg-[#F3F2EF] disabled:text-[#888891]"
                          />
                        </div>
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-medium text-[#888891]">
                            H
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={12000}
                            disabled={dimensionAnchor === 'width'}
                            placeholder={
                              dimensionAnchor === 'width' && autoH ? `${autoH} (auto)` : 'Auto'
                            }
                            aria-label="Height in pixels"
                            value={dimensionAnchor === 'width' ? '' : options.height ?? ''}
                            onChange={(e) =>
                              patchImageOptions((prev) => ({
                                ...prev,
                                height: e.target.value ? Number(e.target.value) : undefined,
                                ...(dimensionAnchor === 'height'
                                  ? { width: undefined, maintainAspectRatio: true }
                                  : {}),
                              }))
                            }
                            className="w-full rounded-[9px] border border-black/[0.12] pl-7 pr-2.5 py-1.5 font-mono text-[13px] tabular-nums focus:border-[#0057FF] outline-none disabled:bg-[#F3F2EF] disabled:text-[#888891]"
                          />
                        </div>
                      </div>

                      {dimensionAnchor === 'both' ? (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[12.5px] text-[#42424A]">Lock aspect ratio</span>
                          <ToggleSwitch
                            size="sm"
                            checked={options.maintainAspectRatio}
                            onChange={(next) =>
                              patchImageOptions((prev) => ({ ...prev, maintainAspectRatio: next }))
                            }
                            label="Maintain aspect ratio"
                          />
                        </div>
                      ) : (
                        <p className="text-[11.5px] text-[#76767F]">
                          {dimensionAnchor === 'width'
                            ? 'Height scales automatically to keep the original proportions.'
                            : 'Width scales automatically to keep the original proportions.'}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {options.resizeMode === 'crop' && (() => {
                  const cropMode: ImageCropMode = options.cropMode ?? 'cover';
                  const fx = options.cropFocusX ?? 0.5;
                  const fy = options.cropFocusY ?? 0.5;
                  const anchorStops = [0, 0.5, 1];
                  return (
                    <div className="space-y-3.5 pt-1 animate-fade-in">
                      {/* Quick crop aspect & dimension presets */}
                      <div className="flex flex-wrap gap-1.5">
                        {([
                          { label: '1:1', rw: 1, rh: 1 },
                          { label: '4:3', rw: 4, rh: 3 },
                          { label: '16:9', rw: 16, rh: 9 },
                          { label: '9:16', rw: 9, rh: 16 },
                          { label: '4:5', rw: 4, rh: 5 },
                          { label: '1200×630', rw: 1200, rh: 630, fw: 1200, fh: 630 },
                        ] as Array<{ label: string; rw: number; rh: number; fw?: number; fh?: number }>).map(
                          (p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => applyCropAspectPreset(p.rw, p.rh, p.fw, p.fh)}
                              className="press-scale px-2.5 py-1 rounded-[7px] bg-[#F2F1EE] hover:bg-[#E6E5E0] text-[#111113] font-mono text-[11px] font-medium"
                            >
                              {p.label}
                            </button>
                          )
                        )}
                      </div>

                      {/* Exact crop W × H with swap button */}
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-medium text-[#888891]">
                            W
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={12000}
                            placeholder="Width"
                            aria-label="Crop width in pixels"
                            value={options.cropWidth ?? ''}
                            onChange={(e) =>
                              patchImageOptions((prev) => ({
                                ...prev,
                                cropWidth: e.target.value ? Math.max(1, Number(e.target.value)) : undefined,
                              }))
                            }
                            className="w-full rounded-[9px] border border-black/[0.12] pl-7 pr-2.5 py-1.5 font-mono text-[13px] tabular-nums focus:border-[#0057FF] outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          title="Swap width and height"
                          onClick={() =>
                            patchImageOptions((prev) => ({
                              ...prev,
                              cropWidth: prev.cropHeight,
                              cropHeight: prev.cropWidth,
                            }))
                          }
                          className="press-scale shrink-0 w-9 h-9 rounded-[9px] bg-[#F2F1EE] hover:bg-[#E6E5E0] flex items-center justify-center text-[#5B5B63] hover:text-[#111113]"
                        >
                          <ArrowLeftRight size={14} />
                        </button>
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-medium text-[#888891]">
                            H
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={12000}
                            placeholder="Height"
                            aria-label="Crop height in pixels"
                            value={options.cropHeight ?? ''}
                            onChange={(e) =>
                              patchImageOptions((prev) => ({
                                ...prev,
                                cropHeight: e.target.value ? Math.max(1, Number(e.target.value)) : undefined,
                              }))
                            }
                            className="w-full rounded-[9px] border border-black/[0.12] pl-7 pr-2.5 py-1.5 font-mono text-[13px] tabular-nums focus:border-[#0057FF] outline-none"
                          />
                        </div>
                      </div>

                      {/* Crop mode + 3x3 anchor grid */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[180px] space-y-1.5">
                          <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-[#FAF9F7] border border-black/[0.06] rounded-[9px] text-[11.5px]">
                            <button
                              type="button"
                              onClick={() =>
                                patchImageOptions((prev) => ({ ...prev, cropMode: 'cover' }))
                              }
                              className={`py-1.5 rounded-[7px] font-medium transition-colors ${
                                cropMode === 'cover'
                                  ? 'bg-white text-[#111113] shadow-sm font-semibold'
                                  : 'text-[#5B5B63] hover:text-[#111113]'
                              }`}
                            >
                              Fill &amp; crop
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                patchImageOptions((prev) => ({ ...prev, cropMode: 'exact' }))
                              }
                              className={`py-1.5 rounded-[7px] font-medium transition-colors ${
                                cropMode === 'exact'
                                  ? 'bg-white text-[#111113] shadow-sm font-semibold'
                                  : 'text-[#5B5B63] hover:text-[#111113]'
                              }`}
                            >
                              Exact cut
                            </button>
                          </div>
                          <p className="text-[11px] text-[#76767F] leading-snug">
                            {cropMode === 'cover'
                              ? 'Scales proportionally to fill the exact W×H, trimming excess edges.'
                              : 'Cuts an exact W×H pixel area without resizing. Drag the frame above.'}
                          </p>
                        </div>

                        {/* 3x3 anchor selector */}
                        <div className="shrink-0 space-y-1">
                          <span className="block text-[10px] font-semibold uppercase tracking-[0.05em] text-[#888891] text-center">
                            Position
                          </span>
                          <div className="grid grid-cols-3 gap-1 p-1 rounded-[9px] bg-[#FAF9F7] border border-black/[0.06]">
                            {anchorStops.flatMap((ay) =>
                              anchorStops.map((ax) => {
                                const active = Math.abs(fx - ax) < 0.08 && Math.abs(fy - ay) < 0.08;
                                return (
                                  <button
                                    key={`${ax}-${ay}`}
                                    type="button"
                                    title="Set crop position"
                                    onClick={() =>
                                      patchImageOptions((prev) => ({
                                        ...prev,
                                        cropFocusX: ax,
                                        cropFocusY: ay,
                                      }))
                                    }
                                    className={`w-5 h-5 rounded-[4px] flex items-center justify-center transition-colors ${
                                      active ? 'bg-[#0057FF]' : 'bg-white hover:bg-[#E6E5E0]'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        active ? 'bg-white' : 'bg-[#9999A2]'
                                      }`}
                                    />
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {options.resizeMode === 'percentage' && (
                  <div className="space-y-2.5 pt-1 animate-fade-in">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-[#5B5B63]">Scale factor</span>
                      <span className="font-mono font-semibold text-[#0057FF] tabular-nums">
                        {options.percentage}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={200}
                      step={5}
                      value={options.percentage ?? 75}
                      style={{ '--range-progress': scaleProgress } as React.CSSProperties}
                      onChange={(e) =>
                        patchImageOptions((prev) => ({ ...prev, percentage: Number(e.target.value) }))
                      }
                      className="convertly-slider w-full"
                    />
                  </div>
                )}

                {options.resizeMode === 'preset' && (
                  <div className="space-y-3 pt-1 animate-fade-in">
                    {(['Instagram', 'Facebook', 'YouTube', 'Website'] as const).map((group) => (
                      <div key={group} className="space-y-1">
                        <p className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#888891] px-1">
                          {group}
                        </p>
                        {IMAGE_RESIZE_PRESETS.filter((p) => p.group === group).map((preset) => {
                          const active =
                            options.width === preset.width && options.height === preset.height;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                patchImageOptions((prev) => ({
                                  ...prev,
                                  width: preset.width,
                                  height: preset.height,
                                }))
                              }
                              className={`w-full flex items-center justify-between px-3 py-2 rounded-[9px] text-[12.5px] transition-all ${
                                active
                                  ? 'bg-[#EEF4FF] text-[#0057FF] font-semibold shadow-[0_0_0_1px_rgba(0,87,255,0.28)]'
                                  : 'text-[#111113] hover:bg-[#F4F3F0]'
                              }`}
                            >
                              <span className="font-mono tabular-nums">{preset.label}</span>
                              <span className="text-[11.5px] font-normal text-[#888891]">{preset.note}</span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}

                {jobs[0]?.width && jobs[0]?.height && (options.resizeMode !== 'original' || hasImageTransform) && (() => {
                  const plan = computeImageOutputPlan(jobs[0].width!, jobs[0].height!, options);
                  const upscaling =
                    options.resizeMode === 'crop'
                      ? plan.width > plan.sw || plan.height > plan.sh
                      : plan.width > plan.orientedWidth || plan.height > plan.orientedHeight;
                  return (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-[11.5px] font-mono text-[#5B5B63] tabular-nums">
                        {plan.orientedWidth}×{plan.orientedHeight} →{' '}
                        <strong className={upscaling ? 'text-[#B45309]' : 'text-[#0057FF]'}>
                          {plan.width}×{plan.height} px
                        </strong>
                        {options.resizeMode === 'crop' && (
                          <span className="text-[#888891]">
                            {' '}
                            (crop {Math.round(plan.sw)}×{Math.round(plan.sh)})
                          </span>
                        )}
                      </p>
                      {plan.clampedCrop && (
                        <p className="flex items-start gap-1.5 text-[11.5px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[8px] px-2.5 py-1.5">
                          <AlertTriangle size={12.5} className="shrink-0 mt-0.5 text-[#D97706]" />
                          <span>Requested exact cut is larger than the image and will be capped to {plan.width}×{plan.height}.</span>
                        </p>
                      )}
                      {upscaling && !plan.clampedCrop && (
                        <p className="flex items-start gap-1.5 text-[11.5px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[8px] px-2.5 py-1.5">
                          <AlertTriangle size={12.5} className="shrink-0 mt-0.5 text-[#D97706]" />
                          <span>Enlarging beyond original resolution may reduce sharpness.</span>
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
                </motion.div>
              )}
              </AnimatePresence>
            </div>

            {/* Convert CTA (hidden when Multi-Format panel owns its own export button) */}
            {!(exportMode === 'multi' && jobs.length === 1) && (
            <div className="pt-2 space-y-2">
              <button
                type="button"
                disabled={isProcessing || jobs.length === 0}
                onClick={() => void runConversionForJobs(jobs.map((j) => j.id))}
                className="press-scale w-full min-h-[46px] py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
              >
                {isProcessing
                  ? isCancelling
                    ? 'Cancelling...'
                    : 'Converting...'
                  : completedJobs.length === jobs.length && jobs.length > 0
                  ? `Reconvert ${jobs.length === 1 ? 'to' : `${jobs.length} files to`} ${currentMeta.label}`
                  : `Convert ${jobs.length === 1 ? 'to' : `${jobs.length} files to`} ${currentMeta.label}`}
              </button>
              {isProcessing && jobs.length > 1 && (
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => {
                    cancelRequestedRef.current = true;
                    setIsCancelling(true);
                  }}
                  className="press-scale w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-[9px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0] disabled:opacity-60"
                >
                  <Square size={11} className="fill-current" />
                  <span>{isCancelling ? 'Stopping after current file...' : 'Cancel remaining files'}</span>
                </button>
              )}
              {!isProcessing && (
                <p className="text-[11px] text-[#888891] text-center">
                  Shortcut:{' '}
                  <kbd className="px-1 py-0.5 rounded-[4px] bg-black/[0.045] font-mono text-[10.5px] text-[#5B5B63]">
                    Ctrl/⌘ Enter
                  </kbd>{' '}
                  to convert ·{' '}
                  <kbd className="px-1 py-0.5 rounded-[4px] bg-black/[0.045] font-mono text-[10.5px] text-[#5B5B63]">
                    Ctrl/⌘ V
                  </kbd>{' '}
                  paste
                </p>
              )}
            </div>
            )}
          </div>
          </motion.section>

          {/* Conversion Inspector tucked cleanly beneath the central card */}
          {inspectedJob && inspectedJob.result && (
            <ConversionInspector
              job={inspectedJob}
              canCompare={Boolean(
                inspectedJob.previewUrl && canPreviewFormat(inspectedJob.result.format)
              )}
              onCompare={() => setCompareJob(inspectedJob)}
              onClose={jobs.length > 1 ? () => setInspectedJobId(null) : undefined}
            />
          )}
        </div>
      )}

      {/* Compact safe-area sticky mobile action bar (keeps total sticky height <= 15% of viewport) */}
      <AnimatePresence>
        {jobs.length > 0 && !compareJob && (
          <motion.div
            key="mobile-sticky-action"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
            className="sm:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-black/[0.08] px-4 pt-2.5 pb-safe-bar shadow-[0_-6px_24px_rgba(17,17,19,0.06)]"
          >
            {completedJobs.length > 0 && waitingJobs.length === 0 && !isProcessing ? (
              completedJobs.length === 1 && completedJobs[0].result ? (
                <div className="flex items-center gap-2">
                  {completedJobs[0].previewUrl && canPreviewFormat(completedJobs[0].result.format) && (
                    <button
                      type="button"
                      onClick={() => setCompareJob(completedJobs[0])}
                      className="press-scale inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] rounded-[10px] bg-[#F2F1EE] text-[#111113] text-[13px] font-medium whitespace-nowrap shrink-0"
                    >
                      <Eye size={14} />
                      <span>Compare</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => completedJobs[0].result && downloadArtifact(completedJobs[0].result)}
                    className="press-scale flex-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-[10px] bg-[#15803D] text-white text-[13.5px] font-semibold shadow-[0_2px_10px_rgba(21,128,61,0.22)] whitespace-nowrap"
                  >
                    <Download size={14.5} />
                    <span>Download {completedJobs[0].result.format}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isZipping}
                  onClick={() => void handleDownloadAllZip()}
                  className="press-scale w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-[10px] bg-[#15803D] text-white text-[13.5px] font-semibold disabled:opacity-60 shadow-[0_2px_10px_rgba(21,128,61,0.22)]"
                >
                  <Archive size={14.5} />
                  <span>{isZipping ? 'Creating ZIP...' : `Download ${completedJobs.length} files (.zip)`}</span>
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={isProcessing || jobs.length === 0}
                onClick={() => void runConversionForJobs(jobs.map((j) => j.id))}
                className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold shadow-[0_2px_10px_rgba(0,87,255,0.24)] disabled:opacity-65"
              >
                <span>
                  {isProcessing
                    ? isCancelling
                      ? 'Cancelling...'
                      : 'Converting...'
                    : `Convert ${jobs.length === 1 ? 'to' : `${jobs.length} files to`} ${currentMeta.label}`}
                </span>
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <ImageCompareModal
        job={compareJob}
        hasTransparency={Boolean(compareJob?.hasTransparency)}
        onClose={() => setCompareJob(null)}
      />

      <FileDecodingOverlay state={decodingState} />
    </div>
  );
};
