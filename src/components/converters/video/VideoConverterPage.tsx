import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Info,
  Loader2,
  Lock,
  Rewind,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DropZone } from '../../DropZone';
import { FileFormatIcon } from '../../FileFormatIcon';
import { FileRecognitionEvent } from '../../FileRecognitionOverlay';
import { SmartAssistantCard } from '../../SmartAssistantCard';
import { CompressionComparison } from '../../CompressionComparison';
import { ToggleSwitch } from '../../ToggleSwitch';
import { CompactAudioPlayer } from '../audio/CompactAudioPlayer';
import { CompactVideoPlayer } from './CompactVideoPlayer';
import {
  SmartAssistantRecommendation,
  VIDEO_GOALS,
  VideoAssistantPatch,
  getVideoRecommendation,
} from '../../../services/smartAssistant/index';
import {
  VIDEO_ACCEPT,
  VIDEO_OUTPUT_FORMATS,
  VIDEO_RESOLUTIONS,
  VideoAudioMode,
  VideoConversionOptions,
  VideoConversionResult,
  VideoFpsPreset,
  VideoInputFormat,
  VideoMetadata,
  VideoOutputFormat,
  VideoQualityPreset,
  VideoResolutionPreset,
  VideoRotation,
  convertVideoFile,
  detectVideoInputFormat,
  extractAudioFromVideo,
  getResolutionMaxHeight,
  getVideoFormatMeta,
} from '../../../services/videoConverter/index';
import {
  MediaEnginePhase,
  estimateMemoryWarning,
  isMediaEngineBusy,
  probeFileWithFFmpeg,
} from '../../../services/mediaEngine/ffmpegService';
import { formatDuration, probeVideoNative } from '../../../services/mediaEngine/mediaProbe';
import { downloadArtifactsAsZip, downloadBlob } from '../../../services/conversionManager';
import {
  ConversionResultArtifact,
  HistoryEntry,
  JobStatus,
  RouteLaunchIntent,
  ToastMessage,
} from '../../../types/conversion';
import { createId, formatBytes, safeRevokeUrl } from '../../../utils/fileUtils';
import { buildRecognitionEvent } from '../../../utils/recognition';
import { useScrollToDownload } from '../../../hooks/useScrollToDownload';
import { EASE_OUT_EXPO } from '../../../utils/motion';

interface VideoConverterPageProps {
  launchIntent?: RouteLaunchIntent | null;
  onConsumeIntent?: () => void;
  onAddHistory: (entry: Omit<HistoryEntry, 'id' | 'convertedAt'>) => void;
  onNotify: (type: ToastMessage['type'], title: string, description?: string) => void;
  onFileDetected?: (event: Omit<FileRecognitionEvent, 'id'>) => void;
  hideHeading?: boolean;
}

const PHASE_LABELS: Record<MediaEnginePhase, string> = {
  idle: 'Ready',
  'loading-engine': 'Loading engine',
  preparing: 'Preparing',
  converting: 'Converting',
  finalizing: 'Finalizing',
};

export const VideoConverterPage: React.FC<VideoConverterPageProps> = ({
  launchIntent,
  onConsumeIntent,
  onAddHistory,
  onNotify,
  onFileDetected,
  hideHeading = false,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [inputFormat, setInputFormat] = useState<VideoInputFormat | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [isDeepProbing, setIsDeepProbing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [status, setStatus] = useState<JobStatus>('waiting');
  const [phase, setPhase] = useState<MediaEnginePhase>('idle');
  const [phaseDetail, setPhaseDetail] = useState<string>('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VideoConversionResult | null>(null);
  const [lastResultLabel, setLastResultLabel] = useState<string>('');

  const [assistantGoal, setAssistantGoal] = useState<string>('compatibility');
  const [assistantAppliedKey, setAssistantAppliedKey] = useState<string | null>(null);
  const [exportMode, setExportMode] = useState<'single' | 'multi'>('single');
  const [multiFormats, setMultiFormats] = useState<VideoOutputFormat[]>(['mp4', 'webm']);
  const [multiResults, setMultiResults] = useState<
    Record<
      string,
      | {
          status: JobStatus;
          phase?: MediaEnginePhase;
          phaseDetail?: string;
          progress: number | null;
          result?: VideoConversionResult;
          error?: string;
        }
      | undefined
    >
  >({});
  const [isMultiRunning, setIsMultiRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);

  const [options, setOptions] = useState<VideoConversionOptions>({
    outputFormat: 'mp4',
    resolution: 'original',
    quality: 'balanced',
    fps: 'original',
    audioMode: 'keep',
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    reverse: false,
    gifStartSec: 0,
    gifDurationSec: 5,
    gifWidth: 480,
    gifFps: 10,
  });

  const abortRef = useRef<AbortController | null>(null);
  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const {
    downloadSectionRef: downloadRef,
    isHighlighted: downloadHighlight,
    triggerScrollToDownload: triggerScroll,
    resetHighlight,
  } = useScrollToDownload();

  useEffect(() => {
    const urls = trackedUrlsRef.current;
    return () => {
      abortRef.current?.abort();
      urls.forEach((url) => safeRevokeUrl(url));
      urls.clear();
    };
  }, []);

  const clearMultiResults = () => {
    setMultiResults((prev) => {
      Object.values(prev).forEach((entry) => {
        if (entry?.result?.url) {
          safeRevokeUrl(entry.result.url);
          trackedUrlsRef.current.delete(entry.result.url);
        }
      });
      return {};
    });
  };

  const clearCurrentFile = () => {
    abortRef.current?.abort();
    if (previewUrl) {
      safeRevokeUrl(previewUrl);
      trackedUrlsRef.current.delete(previewUrl);
    }
    if (result?.url) {
      safeRevokeUrl(result.url);
      trackedUrlsRef.current.delete(result.url);
    }
    clearMultiResults();
    setFile(null);
    setInputFormat(null);
    setPreviewUrl(null);
    setMetadata(null);
    setStatus('waiting');
    setPhase('idle');
    setPhaseDetail('');
    setProgress(null);
    setError(null);
    setResult(null);
    setLastResultLabel('');
    setExportMode('single');
    setAssistantAppliedKey(null);
    setUploadError(null);
    resetHighlight();
  };

  const resetResultOnly = () => {
    setAssistantAppliedKey(null);
    if (result?.url) {
      safeRevokeUrl(result.url);
      trackedUrlsRef.current.delete(result.url);
    }
    setResult(null);
    setLastResultLabel('');
    setStatus('waiting');
    setError(null);
    setProgress(null);
  };

  const handleSelectFile = async (incoming: File[]) => {
    const candidate = incoming[0];
    if (!candidate) return;
    setUploadError(null);

    if (candidate.size === 0) {
      setUploadError('The selected video file is empty (0 bytes).');
      return;
    }

    const detected = detectVideoInputFormat(candidate.name, candidate.type);
    if (!detected) {
      setUploadError(
        `Unsupported video format "${candidate.name}". Supported locally: MP4, WEBM, MOV, MKV, and AVI.`
      );
      return;
    }

    if (previewUrl) {
      safeRevokeUrl(previewUrl);
      trackedUrlsRef.current.delete(previewUrl);
    }
    if (result?.url) {
      safeRevokeUrl(result.url);
      trackedUrlsRef.current.delete(result.url);
    }
    clearMultiResults();

    const url = URL.createObjectURL(candidate);
    trackedUrlsRef.current.add(url);

    setFile(candidate);
    setInputFormat(detected);
    setPreviewUrl(url);
    setMetadata({ format: detected.toUpperCase(), playable: true });
    setResult(null);
    setLastResultLabel('');
    setExportMode('single');
    setAssistantAppliedKey(null);
    setStatus('waiting');
    setError(null);
    setProgress(null);
    setOptions((prev) => ({
      ...prev,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      reverse: false,
    }));

    if (launchIntent?.videoTargetFormat) {
      setOptions((prev) => ({ ...prev, outputFormat: launchIntent.videoTargetFormat! }));
    } else if (detected === 'mp4') {
      setOptions((prev) => ({ ...prev, outputFormat: 'webm' }));
    } else {
      setOptions((prev) => ({ ...prev, outputFormat: 'mp4' }));
    }

    onFileDetected?.(
      buildRecognitionEvent({
        files: [candidate],
        format: detected.toUpperCase(),
        subtitle: 'Ready to transcode locally in your browser',
        tone: 'detected',
      })
    );

    const native = await probeVideoNative(candidate);
    setMetadata({
      format: detected.toUpperCase(),
      durationSec: native.durationSec,
      width: native.width,
      height: native.height,
      playable: native.playable,
    });
    if (native.durationSec && native.durationSec < 5) {
      setOptions((prev) => ({
        ...prev,
        gifDurationSec: Math.max(1, Math.floor(native.durationSec!)),
      }));
    }
  };

  useEffect(() => {
    if (!launchIntent) return;
    if (launchIntent.videoTargetFormat) {
      setOptions((prev) => ({ ...prev, outputFormat: launchIntent.videoTargetFormat! }));
    }
    if (launchIntent.files && launchIntent.files.length > 0) {
      void handleSelectFile(launchIntent.files);
    }
    onConsumeIntent?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchIntent?.timestamp]);

  const handleDeepProbe = async () => {
    if (!file || !inputFormat || isDeepProbing || status === 'processing') return;
    if (isMediaEngineBusy()) {
      onNotify('warning', 'Engine busy', 'Wait for the active conversion before inspecting codecs.');
      return;
    }
    setIsDeepProbing(true);
    try {
      const probed = await probeFileWithFFmpeg(file, inputFormat);
      if (probed.probeSkippedReason) {
        onNotify('info', 'Pre-inspection skipped', probed.probeSkippedReason);
        return;
      }
      setMetadata((prev) => ({
        format: inputFormat.toUpperCase(),
        playable: prev?.playable ?? true,
        durationSec: probed.durationSec ?? prev?.durationSec,
        width: probed.width ?? prev?.width,
        height: probed.height ?? prev?.height,
        fps: probed.fps ?? prev?.fps,
        videoCodec: probed.videoCodec ?? prev?.videoCodec,
        audioCodec: probed.audioCodec ?? prev?.audioCodec,
        hasAudio: probed.hasAudio,
        bitrateKbps: probed.bitrateKbps ?? prev?.bitrateKbps,
      }));
    } finally {
      setIsDeepProbing(false);
    }
  };

  const handleConvert = async () => {
    if (!file || !inputFormat || status === 'processing') return;
    if (isMediaEngineBusy()) {
      onNotify(
        'warning',
        'Media engine busy',
        'Another audio or video conversion is already running. Wait or cancel it first.'
      );
      return;
    }

    resetResultOnly();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('processing');
    setPhase('loading-engine');
    setPhaseDetail('Loading local FFmpeg.wasm engine…');
    setProgress(null);

    try {
      const output = await convertVideoFile(file, options, {
        sourceDurationSec: metadata?.durationSec,
        sourceWidth: metadata?.width,
        sourceHeight: metadata?.height,
        sourceHasAudio: metadata?.hasAudio,
        signal: controller.signal,
        onPhase: (nextPhase, detail) => {
          setPhase(nextPhase);
          if (detail) setPhaseDetail(detail);
        },
        onProgress: (pct) => setProgress(pct),
      });

      const activeEffects: string[] = [];
      if ((options.rotation ?? 0) !== 0) activeEffects.push(`${options.rotation}°`);
      if (options.flipHorizontal) activeEffects.push('Flip H');
      if (options.flipVertical) activeEffects.push('Flip V');
      if (options.reverse) activeEffects.push('Reversed');
      if (options.outputFormat !== 'gif' && options.audioMode === 'remove') activeEffects.push('Muted');
      const effectsSuffix = activeEffects.length > 0 ? ` · ${activeEffects.join(' · ')}` : '';

      trackedUrlsRef.current.add(output.url);
      setResult(output);
      setLastResultLabel(
        (options.outputFormat === 'gif'
          ? `GIF · ${options.gifWidth} px · ${options.gifFps} FPS`
          : `${options.outputFormat.toUpperCase()} · ${
              options.quality === 'high'
                ? 'Maximum Quality'
                : options.quality === 'smaller'
                ? 'Smallest File'
                : 'Balanced'
            } · ${options.resolution === 'original' ? 'Original res' : options.resolution}`) + effectsSuffix
      );
      setStatus('completed');
      setPhase('idle');
      setProgress(100);

      onAddHistory({
        originalName: file.name,
        sourceFormat: inputFormat.toUpperCase(),
        targetFormat: output.format,
        status: 'completed',
        originalSize: file.size,
        resultSize: output.size,
        tool: 'Video Converter',
        settings: {
          route: 'video',
          videoTargetFormat: options.outputFormat,
        },
      });

      onNotify('success', 'Video converted', `${output.filename} is ready to download.`);
      triggerScroll();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Conversion failed. Your original file has not been modified.';
      setError(msg);
      setStatus('failed');
      setPhase('idle');
      setProgress(null);
      if (!controller.signal.aborted) {
        onAddHistory({
          originalName: file.name,
          sourceFormat: inputFormat.toUpperCase(),
          targetFormat: options.outputFormat.toUpperCase(),
          status: 'failed',
          originalSize: file.size,
          tool: 'Video Converter',
          errorMessage: msg,
          settings: {
            route: 'video',
            videoTargetFormat: options.outputFormat,
          },
        });
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleExtractAudio = async () => {
    if (!file || !inputFormat || status === 'processing' || isMultiRunning) return;
    if (isMediaEngineBusy()) {
      onNotify(
        'warning',
        'Media engine busy',
        'Another audio or video conversion is already running. Wait or cancel it first.'
      );
      return;
    }

    setExportMode('single');
    resetResultOnly();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('processing');
    setPhase('loading-engine');
    setPhaseDetail('Loading local FFmpeg.wasm engine…');
    setProgress(null);

    try {
      const output = await extractAudioFromVideo(file, {
        sourceDurationSec: metadata?.durationSec,
        signal: controller.signal,
        onPhase: (nextPhase, detail) => {
          setPhase(nextPhase);
          if (detail) setPhaseDetail(detail);
        },
        onProgress: (pct) => setProgress(pct),
      });

      trackedUrlsRef.current.add(output.url);
      setResult(output);
      setLastResultLabel('Extracted MP3 · 192 kbps');
      setStatus('completed');
      setPhase('idle');
      setProgress(100);

      onAddHistory({
        originalName: file.name,
        sourceFormat: inputFormat.toUpperCase(),
        targetFormat: 'MP3',
        status: 'completed',
        originalSize: file.size,
        resultSize: output.size,
        tool: 'Video Converter',
        settings: {
          route: 'video',
        },
      });

      onNotify('success', 'Audio extracted', `${output.filename} is ready to play and download.`);
      triggerScroll();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Audio extraction failed. This clip may not contain an audio track.';
      setError(msg);
      setStatus('failed');
      setPhase('idle');
      setProgress(null);
    } finally {
      abortRef.current = null;
    }
  };

  const runMultiExport = async () => {
    if (!file || !inputFormat || isMultiRunning || status === 'processing' || multiFormats.length === 0) {
      return;
    }
    if (isMediaEngineBusy()) {
      onNotify(
        'warning',
        'Media engine busy',
        'Another audio or video conversion is already running. Wait or cancel it first.'
      );
      return;
    }

    clearMultiResults();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsMultiRunning(true);
    let succeeded = 0;

    try {
      for (const fmt of multiFormats) {
        if (controller.signal.aborted) break;
        setMultiResults((prev) => ({
          ...prev,
          [fmt]: {
            status: 'processing',
            phase: 'loading-engine',
            phaseDetail: 'Preparing local media engine…',
            progress: null,
          },
        }));

        try {
          const output = await convertVideoFile(
            file,
            { ...options, outputFormat: fmt },
            {
              sourceDurationSec: metadata?.durationSec,
              sourceWidth: metadata?.width,
              sourceHeight: metadata?.height,
              sourceHasAudio: metadata?.hasAudio,
              signal: controller.signal,
              onPhase: (nextPhase, detail) => {
                setMultiResults((prev) => ({
                  ...prev,
                  [fmt]: {
                    ...(prev[fmt] ?? { status: 'processing', progress: null }),
                    phase: nextPhase,
                    phaseDetail: detail,
                  },
                }));
              },
              onProgress: (pct) => {
                setMultiResults((prev) => ({
                  ...prev,
                  [fmt]: {
                    ...(prev[fmt] ?? { status: 'processing', progress: null }),
                    progress: pct,
                  },
                }));
              },
            }
          );

          trackedUrlsRef.current.add(output.url);
          setMultiResults((prev) => ({
            ...prev,
            [fmt]: { status: 'completed', phase: 'idle', progress: 100, result: output },
          }));

          onAddHistory({
            originalName: file.name,
            sourceFormat: inputFormat.toUpperCase(),
            targetFormat: output.format,
            status: 'completed',
            originalSize: file.size,
            resultSize: output.size,
            tool: 'Video Converter',
            settings: {
              route: 'video',
              videoTargetFormat: fmt,
            },
          });
          succeeded += 1;
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Export failed. Your original file has not been modified.';
          setMultiResults((prev) => ({
            ...prev,
            [fmt]: { status: 'failed', phase: 'idle', progress: null, error: msg },
          }));
        }
      }

      if (succeeded > 0 && !controller.signal.aborted) {
        onNotify(
          'success',
          `${succeeded} format${succeeded === 1 ? '' : 's'} exported`,
          'Ready to download individually or as a ZIP archive.'
        );
        triggerScroll();
      }
    } finally {
      abortRef.current = null;
      setIsMultiRunning(false);
    }
  };

  const completedMultiResults = multiFormats
    .map((f) => multiResults[f]?.result)
    .filter((r): r is VideoConversionResult => Boolean(r));

  const handleDownloadMultiZip = async () => {
    if (completedMultiResults.length < 2 || isZipping) return;
    setIsZipping(true);
    try {
      const artifacts: ConversionResultArtifact[] = completedMultiResults.map((r) => ({
        id: createId('vidzip'),
        filename: r.filename,
        blob: r.blob,
        url: r.url,
        size: r.size,
        mimeType: r.mimeType,
        format: r.format,
      }));
      const zip = await downloadArtifactsAsZip(artifacts, 'convertly_video.zip');
      safeRevokeUrl(zip.url);
    } catch {
      onNotify('error', 'ZIP export failed', 'Please download the converted files individually.');
    } finally {
      setIsZipping(false);
    }
  };

  const toggleMultiFormat = (fmt: VideoOutputFormat) => {
    setMultiFormats((prev) =>
      prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]
    );
  };

  const assistantRecommendation =
    file && inputFormat
      ? getVideoRecommendation(inputFormat, file.size, assistantGoal, metadata ?? undefined)
      : null;

  const handleUseAssistantRecommendation = (
    rec: SmartAssistantRecommendation<VideoAssistantPatch>
  ) => {
    if (rec.actionKind === 'multi-export') {
      setExportMode('multi');
      setAssistantAppliedKey(`${assistantGoal}:multi`);
      return;
    }
    if (rec.actionKind === 'extract-audio') {
      setAssistantAppliedKey(`${assistantGoal}:mp3`);
      void handleExtractAudio();
      return;
    }
    if (rec.patch) {
      setExportMode('single');
      setOptions((prev) => ({
        ...prev,
        outputFormat: rec.patch!.outputFormat,
        ...(rec.patch!.resolution !== undefined ? { resolution: rec.patch!.resolution } : {}),
        ...(rec.patch!.quality !== undefined ? { quality: rec.patch!.quality } : {}),
        ...(rec.patch!.audioMode !== undefined ? { audioMode: rec.patch!.audioMode } : {}),
        ...(rec.patch!.gifDurationSec !== undefined
          ? { gifDurationSec: rec.patch!.gifDurationSec }
          : {}),
        ...(rec.patch!.gifWidth !== undefined ? { gifWidth: rec.patch!.gifWidth } : {}),
        ...(rec.patch!.gifFps !== undefined ? { gifFps: rec.patch!.gifFps } : {}),
      }));
      resetResultOnly();
      setAssistantAppliedKey(`${assistantGoal}:${rec.outputFormat}`);
    }
  };

  const formatMeta = getVideoFormatMeta(options.outputFormat);
  const isBusy = status === 'processing' || isMultiRunning;
  const selectedMaxH = getResolutionMaxHeight(options.resolution);
  const isSideways = options.rotation === 90 || options.rotation === 270;
  const effectiveSourceHeight = isSideways ? metadata?.width : metadata?.height;
  const wouldUpscale =
    options.outputFormat !== 'gif' &&
    selectedMaxH !== null &&
    effectiveSourceHeight !== undefined &&
    selectedMaxH > effectiveSourceHeight;
  const hasAnyTransform =
    (options.rotation ?? 0) !== 0 ||
    Boolean(options.flipHorizontal) ||
    Boolean(options.flipVertical) ||
    Boolean(options.reverse);
  const rotateBy = (delta: 90 | -90 | 180) => {
    setOptions((prev) => {
      const current = prev.rotation ?? 0;
      const next = (((current + delta) % 360) + 360) % 360 as VideoRotation;
      return { ...prev, rotation: next };
    });
    resetResultOnly();
  };
  const resetTransforms = () => {
    setOptions((prev) => ({
      ...prev,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      reverse: false,
    }));
    resetResultOnly();
  };
  const memoryWarning = file ? estimateMemoryWarning(file.size, 'video') : null;

  return (
    <div className="space-y-8 pb-12">
      {!hideHeading && (
        <motion.header
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
          className="space-y-2.5 max-w-2xl"
        >
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#5B5B63]">
            <Lock size={13} className="text-[#0057FF]" />
            <span>100% local browser processing · Powered by FFmpeg.wasm · No uploads</span>
          </div>
          <h1 className="text-[clamp(1.75rem,3.4vw,2.5rem)] font-bold tracking-[-0.036em] leading-[1.1] text-[#111113]">
            Video Converter
          </h1>
          <p className="text-[15px] text-[#5B5B63] leading-relaxed">
            Convert MP4, WEBM, MOV, MKV, and AVI videos locally inside a Web Worker. Create H.264 MP4, VP8 WEBM, or trimmed animated GIF clips.
          </p>
        </motion.header>
      )}

      {!file ? (
        <div className="space-y-6">
          <DropZone
            onFilesSelected={(files) => void handleSelectFile(files)}
            accept={VIDEO_ACCEPT}
            multiple={false}
            title="Drop a video file here to convert"
            subtitle="Heavy processing runs in a dedicated Web Worker so the interface stays responsive."
            formatsHint="MP4 · WEBM · MOV · MKV · AVI"
            buttonLabel="Choose video"
            invalidMessage={uploadError}
          />

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B]"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
              <p className="flex-1">{uploadError}</p>
            </div>
          )}

          <div className="rounded-[16px] bg-white shadow-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13.5px] font-semibold text-[#111113]">Verified video output engines</h2>
              <span className="font-mono text-[11px] text-[#76767F]">Single-threaded WASM</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {VIDEO_OUTPUT_FORMATS.map((fmt) => (
                <div key={fmt.id} className="rounded-[11px] bg-[#FAF9F7] border border-black/[0.05] p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[13px] font-bold text-[#111113]">{fmt.label}</span>
                    <span className="font-mono text-[10.5px] text-[#76767F] truncate">{fmt.videoCodec}</span>
                  </div>
                  <p className="text-[12px] text-[#5B5B63] leading-snug">{fmt.description}</p>
                </div>
              ))}
            </div>
            <p className="text-[11.5px] text-[#76767F] flex items-start gap-1.5 pt-1">
              <Info size={13} className="shrink-0 mt-0.5" />
              <span>
                First video conversion downloads the self-hosted FFmpeg.wasm core (~34 MB) from this app. Large or high-resolution videos take longer in single-threaded WebAssembly; MP4 uses H.264/AAC and WEBM uses VP8/Vorbis for reliable speed.
              </span>
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {assistantRecommendation && (
            <SmartAssistantCard<VideoAssistantPatch>
              goals={VIDEO_GOALS}
              selectedGoal={assistantGoal}
              onSelectGoal={setAssistantGoal}
              recommendation={assistantRecommendation}
              isApplied={
                assistantAppliedKey === `${assistantGoal}:${assistantRecommendation.outputFormat}`
              }
              onUseRecommendation={handleUseAssistantRecommendation}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          {/* Left column: Preview & file info */}
          <div className="lg:col-span-3 space-y-4">
            <div className="rounded-[16px] bg-white shadow-surface p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <FileFormatIcon format={(inputFormat || 'VIDEO').toUpperCase()} size="md" />
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-semibold text-[#111113] truncate">{file.name}</p>
                    <p className="font-mono text-[11.5px] text-[#5B5B63] tabular-nums mt-0.5">
                      {(inputFormat || 'VIDEO').toUpperCase()} · {formatBytes(file.size)}
                      {metadata?.durationSec !== undefined ? ` · ${formatDuration(metadata.durationSec)}` : ''}
                      {metadata?.width && metadata?.height ? ` · ${metadata.width}×${metadata.height}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={status === 'processing'}
                  onClick={clearCurrentFile}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium text-[#5B5B63] hover:text-[#C62828] hover:bg-[#FEF2F2] disabled:opacity-40 shrink-0"
                >
                  <Trash2 size={13.5} />
                  <span>Change</span>
                </button>
              </div>

              {previewUrl && (
                <CompactVideoPlayer
                  src={previewUrl}
                  width={metadata?.width}
                  height={metadata?.height}
                  durationSec={metadata?.durationSec}
                  rotation={options.rotation ?? 0}
                  flipHorizontal={Boolean(options.flipHorizontal)}
                  flipVertical={Boolean(options.flipVertical)}
                  reverse={Boolean(options.reverse)}
                  muted={options.outputFormat !== 'gif' && options.audioMode === 'remove'}
                />
              )}

              {/* Metadata grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[12px]">
                <div className="rounded-[9px] bg-[#FAF9F7] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-[0.04em] text-[#76767F]">Resolution</p>
                  <p className="font-mono font-semibold text-[#111113] mt-0.5 tabular-nums">
                    {metadata?.width && metadata?.height ? `${metadata.width} × ${metadata.height}` : '—'}
                  </p>
                </div>
                <div className="rounded-[9px] bg-[#FAF9F7] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-[0.04em] text-[#76767F]">Duration</p>
                  <p className="font-mono font-semibold text-[#111113] mt-0.5 tabular-nums">
                    {formatDuration(metadata?.durationSec)}
                  </p>
                </div>
                <div className="rounded-[9px] bg-[#FAF9F7] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-[0.04em] text-[#76767F]">Video codec</p>
                  <p className="font-mono font-semibold text-[#111113] mt-0.5">
                    {metadata?.videoCodec || '—'}
                  </p>
                </div>
                <div className="rounded-[9px] bg-[#FAF9F7] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-[0.04em] text-[#76767F]">Audio stream</p>
                  <p className="font-mono font-semibold text-[#111113] mt-0.5">
                    {metadata?.hasAudio === undefined
                      ? '—'
                      : metadata.hasAudio
                      ? metadata.audioCodec || 'Present'
                      : 'None'}
                  </p>
                </div>
                <div className="rounded-[9px] bg-[#FAF9F7] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-[0.04em] text-[#76767F]">Frame rate</p>
                  <p className="font-mono font-semibold text-[#111113] mt-0.5 tabular-nums">
                    {metadata?.fps ? `${metadata.fps} fps` : '—'}
                  </p>
                </div>
                <div className="rounded-[9px] bg-[#FAF9F7] px-3 py-2 flex items-center justify-center">
                  <button
                    type="button"
                    disabled={isDeepProbing || status === 'processing'}
                    onClick={() => void handleDeepProbe()}
                    className="text-[11.5px] font-semibold text-[#0057FF] hover:text-[#0046D5] disabled:opacity-50"
                  >
                    {isDeepProbing ? 'Inspecting…' : metadata?.videoCodec ? 'Re-inspect codecs' : 'Inspect codecs'}
                  </button>
                </div>
              </div>

              {memoryWarning && (
                <div className="flex items-start gap-2 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12.5px] text-[#92400E]">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#D97706]" />
                  <span>{memoryWarning}</span>
                </div>
              )}
            </div>
          </div>

          {/* Right column: Settings & action */}
          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-[16px] bg-white shadow-surface p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111113]">
                  <Film size={15} className="text-[#15803D]" />
                  <span>Conversion settings</span>
                </div>
                <div className="inline-flex rounded-[9px] bg-[#F3F2EF] p-0.5 border border-black/[0.04]">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setExportMode('single')}
                    className={[
                      'px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors',
                      exportMode === 'single'
                        ? 'bg-white text-[#111113] shadow-sm'
                        : 'text-[#5B5B63] hover:text-[#111113]',
                    ].join(' ')}
                  >
                    Single
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setExportMode('multi')}
                    className={[
                      'px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors',
                      exportMode === 'multi'
                        ? 'bg-white text-[#111113] shadow-sm'
                        : 'text-[#5B5B63] hover:text-[#111113]',
                    ].join(' ')}
                  >
                    Multiple
                  </button>
                </div>
              </div>

              {exportMode === 'single' ? (
                /* Output format */
                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                    Output format
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[10px] bg-[#F3F2EF]">
                    {VIDEO_OUTPUT_FORMATS.map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setOptions((prev) => ({ ...prev, outputFormat: fmt.id as VideoOutputFormat }));
                          resetResultOnly();
                        }}
                        className={[
                          'py-2 rounded-[7px] font-mono text-[12.5px] font-semibold transition-colors',
                          options.outputFormat === fmt.id
                            ? 'bg-white text-[#111113] shadow-sm'
                            : 'text-[#5B5B63] hover:text-[#111113]',
                        ].join(' ')}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11.5px] text-[#76767F]">
                    Encoder: {formatMeta.videoCodec}
                    {formatMeta.audioCodec && options.audioMode === 'keep' ? ` + ${formatMeta.audioCodec}` : ''}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Select formats
                    </span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setMultiFormats(VIDEO_OUTPUT_FORMATS.map((f) => f.id as VideoOutputFormat))
                      }
                      className="text-[11.5px] font-semibold text-[#0057FF] hover:text-[#0046D5] disabled:opacity-50"
                    >
                      Select all
                    </button>
                  </div>
                  <div className="space-y-2">
                    {VIDEO_OUTPUT_FORMATS.map((fmt) => {
                      const checked = multiFormats.includes(fmt.id as VideoOutputFormat);
                      const entry = multiResults[fmt.id];
                      return (
                        <label
                          key={fmt.id}
                          className={[
                            'block rounded-[10px] border p-2.5 cursor-pointer transition-colors space-y-1.5',
                            checked
                              ? 'bg-[#EEF4FF]/70 border-[#0057FF]/40'
                              : 'bg-[#FAF9F7] border-black/[0.06] hover:border-black/[0.14]',
                          ].join(' ')}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isBusy}
                                onChange={() => toggleMultiFormat(fmt.id as VideoOutputFormat)}
                                className="w-4 h-4 rounded accent-[#0057FF]"
                              />
                              <span className="font-mono text-[12.5px] font-bold text-[#111113]">
                                {fmt.label}
                              </span>
                            </span>
                            <span className="font-mono text-[10.5px] text-[#76767F]">
                              .{fmt.id}
                            </span>
                          </div>
                          {entry?.status === 'processing' && (
                            <div className="space-y-1">
                              <p className="text-[11px] font-mono text-[#0057FF] tabular-nums">
                                {entry.phase ? PHASE_LABELS[entry.phase] : 'Working'}
                                {entry.progress !== null ? ` · ${entry.progress}%` : '…'}
                              </p>
                              <div className="h-1 rounded-full bg-white overflow-hidden">
                                <div
                                  className={`h-full bg-[#0057FF] rounded-full ${entry.progress === null ? 'w-2/5 animate-pulse' : 'transition-all duration-200'}`}
                                  style={entry.progress !== null ? { width: `${Math.max(4, entry.progress)}%` } : undefined}
                                />
                              </div>
                            </div>
                          )}
                          {entry?.status === 'completed' && entry.result && (
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-black/[0.06]">
                              <span className="font-mono text-[11px] font-semibold text-[#15803D] tabular-nums">
                                {formatBytes(entry.result.size)}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  downloadBlob(entry.result!.blob, entry.result!.filename);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#111113] text-white text-[11px] font-semibold hover:bg-[#0057FF]"
                              >
                                <Download size={11} />
                                <span>Save</span>
                              </button>
                            </div>
                          )}
                          {entry?.status === 'failed' && (
                            <p className="text-[11px] text-[#B91C1C] leading-snug">
                              {entry.error || 'Export failed'}
                            </p>
                          )}
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-[#76767F] flex items-start gap-1.5">
                    <Info size={12.5} className="shrink-0 mt-0.5" />
                    <span>
                      Sequential export reuses the single FFmpeg.wasm worker. Encoding multiple video formats takes longer in WebAssembly.
                    </span>
                  </p>
                </div>
              )}

              {(exportMode === 'multi'
                ? multiFormats.some((f) => f !== 'gif')
                : options.outputFormat !== 'gif') && (
                <>
                  {/* Resolution */}
                  <label className="space-y-1.5 block">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Resolution
                    </span>
                    <select
                      value={options.resolution}
                      disabled={isBusy}
                      onChange={(e) => {
                        setOptions((prev) => ({
                          ...prev,
                          resolution: e.target.value as VideoResolutionPreset,
                        }));
                        resetResultOnly();
                      }}
                      className="w-full min-h-[40px] rounded-[10px] bg-[#F3F2EF] border border-black/[0.06] px-3 text-[13px] text-[#111113]"
                    >
                      {VIDEO_RESOLUTIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {wouldUpscale && (
                    <div className="flex items-start gap-2 rounded-[9px] bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-[11.5px] text-[#92400E]">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#D97706]" />
                      <span>
                        Selected resolution is larger than the source ({metadata?.height}p). Original resolution will be kept — CONVERTLY never upscales automatically.
                      </span>
                    </div>
                  )}

                  {/* Quality / Smart Compression */}
                  <div className="space-y-1.5">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Compression mode
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-[#F3F2EF]">
                      {(
                        [
                          { id: 'high' as VideoQualityPreset, label: 'Max Quality' },
                          { id: 'balanced' as VideoQualityPreset, label: 'Balanced' },
                          { id: 'smaller' as VideoQualityPreset, label: 'Smallest' },
                        ] as const
                      ).map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setOptions((prev) => ({ ...prev, quality: q.id }));
                            resetResultOnly();
                          }}
                          className={[
                            'py-1.5 rounded-[7px] text-[11.5px] font-medium transition-colors',
                            options.quality === q.id
                              ? 'bg-white text-[#111113] shadow-sm font-semibold'
                              : 'text-[#5B5B63] hover:text-[#111113]',
                          ].join(' ')}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Frame rate */}
                  <label className="space-y-1.5 block">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Frame rate
                    </span>
                    <select
                      value={options.fps}
                      disabled={isBusy}
                      onChange={(e) => {
                        const v = e.target.value;
                        setOptions((prev) => ({
                          ...prev,
                          fps: (v === 'original' ? 'original' : Number(v)) as VideoFpsPreset,
                        }));
                        resetResultOnly();
                      }}
                      className="w-full min-h-[40px] rounded-[10px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                    >
                      <option value="original">Original</option>
                      <option value="60">60 FPS</option>
                      <option value="30">30 FPS</option>
                      <option value="24">24 FPS</option>
                    </select>
                  </label>

                  {/* Audio / Mute */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 rounded-[10px] bg-[#FAF9F7] border border-black/[0.06] px-3 py-2.5">
                      <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[#111113]">
                        {options.audioMode === 'remove' ? (
                          <VolumeX size={15} className="text-[#0057FF]" />
                        ) : (
                          <Volume2 size={15} className="text-[#5B5B63]" />
                        )}
                        <span>Mute audio (remove sound)</span>
                      </span>
                      <ToggleSwitch
                        size="sm"
                        checked={options.audioMode === 'remove'}
                        disabled={isBusy}
                        onChange={(muted) => {
                          setOptions((prev) => ({
                            ...prev,
                            audioMode: (muted ? 'remove' : 'keep') as VideoAudioMode,
                          }));
                          resetResultOnly();
                        }}
                        label="Mute video audio"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Transform & Reverse (applies to MP4, WEBM, and GIF) */}
              <div className="pt-3 border-t border-black/[0.06] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                    Rotate, flip &amp; reverse
                  </span>
                  {hasAnyTransform && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={resetTransforms}
                      className="text-[11.5px] font-semibold text-[#0057FF] hover:text-[#0046D5] disabled:opacity-40"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => rotateBy(-90)}
                    title="Rotate 90° left (CCW)"
                    className="press-scale flex flex-col items-center justify-center gap-1 py-2 rounded-[9px] bg-[#F3F2EF] hover:bg-[#E7E6E2] text-[#111113] disabled:opacity-40"
                  >
                    <RotateCcw size={14} />
                    <span className="text-[10.5px] font-medium font-mono">-90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => rotateBy(90)}
                    title="Rotate 90° right (CW)"
                    className="press-scale flex flex-col items-center justify-center gap-1 py-2 rounded-[9px] bg-[#F3F2EF] hover:bg-[#E7E6E2] text-[#111113] disabled:opacity-40"
                  >
                    <RotateCw size={14} />
                    <span className="text-[10.5px] font-medium font-mono">+90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => rotateBy(180)}
                    title="Rotate 180°"
                    className={[
                      'press-scale flex flex-col items-center justify-center gap-1 py-2 rounded-[9px] border transition-colors disabled:opacity-40',
                      options.rotation === 180
                        ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                        : 'bg-[#F3F2EF] border-transparent hover:bg-[#E7E6E2] text-[#111113]',
                    ].join(' ')}
                  >
                    <RotateCw size={14} className="rotate-90" />
                    <span className="text-[10.5px] font-medium font-mono">180°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={Boolean(options.flipHorizontal)}
                    onClick={() => {
                      setOptions((prev) => ({
                        ...prev,
                        flipHorizontal: !prev.flipHorizontal,
                      }));
                      resetResultOnly();
                    }}
                    title="Flip horizontally (mirror)"
                    className={[
                      'press-scale flex flex-col items-center justify-center gap-1 py-2 rounded-[9px] border transition-colors disabled:opacity-40',
                      options.flipHorizontal
                        ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                        : 'bg-[#F3F2EF] border-transparent hover:bg-[#E7E6E2] text-[#111113]',
                    ].join(' ')}
                  >
                    <FlipHorizontal2 size={14} />
                    <span className="text-[10.5px] font-medium">Flip H</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={Boolean(options.flipVertical)}
                    onClick={() => {
                      setOptions((prev) => ({
                        ...prev,
                        flipVertical: !prev.flipVertical,
                      }));
                      resetResultOnly();
                    }}
                    title="Flip vertically"
                    className={[
                      'press-scale flex flex-col items-center justify-center gap-1 py-2 rounded-[9px] border transition-colors disabled:opacity-40',
                      options.flipVertical
                        ? 'bg-[#EEF4FF] border-[#0057FF]/35 text-[#0057FF]'
                        : 'bg-[#F3F2EF] border-transparent hover:bg-[#E7E6E2] text-[#111113]',
                    ].join(' ')}
                  >
                    <FlipVertical2 size={14} />
                    <span className="text-[10.5px] font-medium">Flip V</span>
                  </button>
                </div>

                {(options.rotation ?? 0) !== 0 && (
                  <p className="text-[11.5px] font-mono text-[#0057FF]">
                    Active rotation: {options.rotation}° clockwise
                  </p>
                )}

                <div className="flex items-center justify-between gap-3 rounded-[10px] bg-[#FAF9F7] border border-black/[0.06] px-3 py-2.5">
                  <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[#111113]">
                    <Rewind size={15} className={options.reverse ? 'text-[#0057FF]' : 'text-[#5B5B63]'} />
                    <span>Reverse video</span>
                  </span>
                  <ToggleSwitch
                    size="sm"
                    checked={Boolean(options.reverse)}
                    disabled={isBusy}
                    onChange={(next) => {
                      setOptions((prev) => ({ ...prev, reverse: next }));
                      resetResultOnly();
                    }}
                    label="Reverse video playback"
                  />
                </div>

                {options.reverse && (
                  <div className="flex items-start gap-2 rounded-[9px] bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-[11.5px] text-[#92400E] leading-snug">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#D97706]" />
                    <span>
                      Reversing buffers decoded frames in browser memory{metadata?.durationSec && metadata.durationSec > 30 ? ` (this clip is ${Math.round(metadata.durationSec)}s)` : ''}. Best for short clips or lower resolutions like 480p–720p.
                    </span>
                  </div>
                )}
              </div>

              {(exportMode === 'multi'
                ? multiFormats.includes('gif')
                : options.outputFormat === 'gif') && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                        GIF start (sec)
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        max={metadata?.durationSec ?? 3600}
                        value={options.gifStartSec}
                        disabled={isBusy}
                        onChange={(e) => {
                          setOptions((prev) => ({
                            ...prev,
                            gifStartSec: Math.max(0, Number(e.target.value) || 0),
                          }));
                          resetResultOnly();
                        }}
                        className="w-full min-h-[38px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                        GIF duration (sec)
                      </span>
                      <input
                        type="number"
                        min={0.5}
                        max={30}
                        step={0.5}
                        value={options.gifDurationSec}
                        disabled={isBusy}
                        onChange={(e) => {
                          setOptions((prev) => ({
                            ...prev,
                            gifDurationSec: Math.min(30, Math.max(0.5, Number(e.target.value) || 1)),
                          }));
                          resetResultOnly();
                        }}
                        className="w-full min-h-[38px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                        GIF max width
                      </span>
                      <select
                        value={options.gifWidth}
                        disabled={isBusy}
                        onChange={(e) => {
                          setOptions((prev) => ({
                            ...prev,
                            gifWidth: Number(e.target.value) as 320 | 480 | 640 | 800,
                          }));
                          resetResultOnly();
                        }}
                        className="w-full min-h-[38px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                      >
                        <option value={320}>320 px</option>
                        <option value={480}>480 px</option>
                        <option value={640}>640 px</option>
                        <option value={800}>800 px</option>
                      </select>
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                        GIF FPS
                      </span>
                      <select
                        value={options.gifFps}
                        disabled={isBusy}
                        onChange={(e) => {
                          setOptions((prev) => ({
                            ...prev,
                            gifFps: Number(e.target.value) as 8 | 10 | 12 | 15,
                          }));
                          resetResultOnly();
                        }}
                        className="w-full min-h-[38px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                      >
                        <option value={8}>8 FPS</option>
                        <option value={10}>10 FPS</option>
                        <option value={12}>12 FPS</option>
                        <option value={15}>15 FPS</option>
                      </select>
                    </label>
                  </div>

                  <p className="text-[11.5px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-[9px] px-3 py-2 leading-snug">
                    Animated GIFs are uncompressed per-frame palettes and can become very large quickly. Keep duration short and width at 480 px or lower for smaller files.
                  </p>
                </div>
              )}

              {/* Actions */}
              <div className="pt-2 space-y-2.5">
                {exportMode === 'multi' ? (
                  isMultiRunning ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[42px] rounded-[10px] bg-[#FEF2F2] text-[#991B1B] border border-[#F8D7D7] text-[13px] font-semibold hover:bg-[#FEE2E2]"
                    >
                      <Square size={12} fill="currentColor" />
                      <span>Cancel export</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={multiFormats.length === 0}
                      onClick={() => void runMultiExport()}
                      className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] shadow-[0_2px_10px_rgba(0,87,255,0.24)] disabled:opacity-50"
                    >
                      <span>
                        Export {multiFormats.length} format{multiFormats.length === 1 ? '' : 's'}
                      </span>
                    </button>
                  )
                ) : status === 'processing' ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px] text-[#5B5B63]">
                        <span className="font-medium">{PHASE_LABELS[phase]}</span>
                        <span className="font-mono tabular-nums">
                          {progress !== null ? `${progress}%` : 'Working…'}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#F3F2EF] overflow-hidden">
                        {progress !== null ? (
                          <div
                            className="h-full bg-[#0057FF] rounded-full transition-all duration-200"
                            style={{ width: `${Math.max(4, progress)}%` }}
                          />
                        ) : (
                          <div className="h-full w-2/5 bg-[#0057FF] rounded-full animate-pulse" />
                        )}
                      </div>
                      {phaseDetail && (
                        <p className="text-[11.5px] text-[#76767F]">{phaseDetail}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[42px] rounded-[10px] bg-[#FEF2F2] text-[#991B1B] border border-[#F8D7D7] text-[13px] font-semibold hover:bg-[#FEE2E2]"
                    >
                      <Square size={12} fill="currentColor" />
                      <span>Cancel conversion</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleConvert()}
                    className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] shadow-[0_2px_10px_rgba(0,87,255,0.24)]"
                  >
                    {status === 'failed' ? (
                      <span>Retry conversion</span>
                    ) : (
                      <span>Convert to {formatMeta.label}</span>
                    )}
                  </button>
                )}

                {exportMode === 'single' && status === 'failed' && error && (
                  <div className="flex items-start gap-2 rounded-[10px] bg-[#FEF2F2] border border-[#F8D7D7] px-3.5 py-2.5 text-[12.5px] text-[#991B1B]">
                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-[#DC2626]" />
                    <span>{error}</span>
                  </div>
                )}

                {exportMode === 'multi' && completedMultiResults.length >= 2 && (
                  <button
                    type="button"
                    disabled={isZipping}
                    onClick={() => void handleDownloadMultiZip()}
                    className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[42px] rounded-[10px] bg-[#111113] text-white text-[13px] font-semibold hover:bg-[#0057FF] disabled:opacity-60"
                  >
                    {isZipping ? <Loader2 size={14} className="animate-spin" /> : <FileArchive size={15} />}
                    <span>
                      {isZipping
                        ? 'Creating ZIP...'
                        : `Download all ${completedMultiResults.length} (.zip)`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Download result card */}
            {exportMode === 'single' && status === 'completed' && result && (
              <div
                ref={downloadRef}
                className={[
                  'rounded-[16px] bg-white border border-black/[0.08] p-4 sm:p-5 space-y-3 transition-all duration-300',
                  downloadHighlight ? 'shadow-[0_0_0_2px_#16A34A]' : 'shadow-surface',
                ].join(' ')}
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 size={18} className="text-[#16A34A] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-[#111113] truncate">
                      {result.filename}
                    </p>
                    <p className="font-mono text-[11.5px] text-[#5B5B63] tabular-nums">
                      {result.format} · {formatBytes(result.size)}
                    </p>
                  </div>
                </div>
                <CompressionComparison
                  compact
                  originalFilename={file.name}
                  originalFormat={(inputFormat || 'VIDEO').toUpperCase()}
                  originalSize={file.size}
                  outputFilename={result.filename}
                  outputFormat={result.format}
                  outputSize={result.size}
                  qualityLabel={lastResultLabel || result.format}
                  onDownloadOriginal={() => downloadBlob(file, file.name)}
                />
                {result.format === 'GIF' ? (
                  <img
                    src={result.url}
                    alt={result.filename}
                    className="w-full rounded-[10px] border border-black/[0.08] bg-white max-h-[260px] object-contain"
                  />
                ) : result.format === 'MP3' ? (
                  <CompactAudioPlayer src={result.url} label={result.filename} />
                ) : (
                  <video
                    src={result.url}
                    controls
                    playsInline
                    className="w-full rounded-[10px] bg-[#111113] max-h-[220px]"
                  />
                )}
                <button
                  type="button"
                  onClick={() => downloadBlob(result.blob, result.filename)}
                  className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-[10px] bg-[#111113] text-white text-[13.5px] font-semibold hover:bg-[#0057FF]"
                >
                  <Download size={15} />
                  <span>Download {result.format}</span>
                </button>
              </div>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
};
