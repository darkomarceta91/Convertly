import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  Info,
  Loader2,
  Lock,
  Square,
  Trash2,
} from 'lucide-react';
import { DropZone } from '../../DropZone';
import { FileFormatIcon } from '../../FileFormatIcon';
import { FileRecognitionEvent } from '../../FileRecognitionOverlay';
import { CompactVideoPlayer } from './CompactVideoPlayer';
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
  convertVideoFile,
  detectVideoInputFormat,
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
import { downloadBlob } from '../../../services/conversionManager';
import {
  HistoryEntry,
  JobStatus,
  RouteLaunchIntent,
  ToastMessage,
} from '../../../types/conversion';
import { formatBytes, safeRevokeUrl } from '../../../utils/fileUtils';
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

  const [options, setOptions] = useState<VideoConversionOptions>({
    outputFormat: 'mp4',
    resolution: 'original',
    quality: 'balanced',
    fps: 'original',
    audioMode: 'keep',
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
    setUploadError(null);
    resetHighlight();
  };

  const resetResultOnly = () => {
    if (result?.url) {
      safeRevokeUrl(result.url);
      trackedUrlsRef.current.delete(result.url);
    }
    setResult(null);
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

    const url = URL.createObjectURL(candidate);
    trackedUrlsRef.current.add(url);

    setFile(candidate);
    setInputFormat(detected);
    setPreviewUrl(url);
    setMetadata({ format: detected.toUpperCase(), playable: true });
    setResult(null);
    setStatus('waiting');
    setError(null);
    setProgress(null);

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
        sourceHeight: metadata?.height,
        signal: controller.signal,
        onPhase: (nextPhase, detail) => {
          setPhase(nextPhase);
          if (detail) setPhaseDetail(detail);
        },
        onProgress: (pct) => setProgress(pct),
      });

      trackedUrlsRef.current.add(output.url);
      setResult(output);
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

  const formatMeta = getVideoFormatMeta(options.outputFormat);
  const selectedMaxH = getResolutionMaxHeight(options.resolution);
  const wouldUpscale =
    options.outputFormat !== 'gif' &&
    selectedMaxH !== null &&
    metadata?.height !== undefined &&
    selectedMaxH > metadata.height;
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
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111113]">
                <Film size={15} className="text-[#15803D]" />
                <span>Conversion settings</span>
              </div>

              {/* Output format */}
              <div className="space-y-1.5">
                <label className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                  Output format
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[10px] bg-[#F3F2EF]">
                  {VIDEO_OUTPUT_FORMATS.map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={status === 'processing'}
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

              {options.outputFormat !== 'gif' ? (
                <>
                  {/* Resolution */}
                  <label className="space-y-1.5 block">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Resolution
                    </span>
                    <select
                      value={options.resolution}
                      disabled={status === 'processing'}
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

                  {/* Quality */}
                  <div className="space-y-1.5">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Quality
                    </span>
                    <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[10px] bg-[#F3F2EF]">
                      {(['high', 'balanced', 'smaller'] as VideoQualityPreset[]).map((q) => (
                        <button
                          key={q}
                          type="button"
                          disabled={status === 'processing'}
                          onClick={() => {
                            setOptions((prev) => ({ ...prev, quality: q }));
                            resetResultOnly();
                          }}
                          className={[
                            'py-1.5 rounded-[7px] text-[12px] font-medium capitalize transition-colors',
                            options.quality === q
                              ? 'bg-white text-[#111113] shadow-sm font-semibold'
                              : 'text-[#5B5B63] hover:text-[#111113]',
                          ].join(' ')}
                        >
                          {q === 'smaller' ? 'Smaller' : q}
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
                      disabled={status === 'processing'}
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

                  {/* Audio */}
                  <label className="space-y-1.5 block">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Audio track
                    </span>
                    <select
                      value={options.audioMode}
                      disabled={status === 'processing'}
                      onChange={(e) => {
                        setOptions((prev) => ({
                          ...prev,
                          audioMode: e.target.value as VideoAudioMode,
                        }));
                        resetResultOnly();
                      }}
                      className="w-full min-h-[40px] rounded-[10px] bg-[#F3F2EF] border border-black/[0.06] px-3 text-[13px] text-[#111113]"
                    >
                      <option value="keep">Keep audio (re-encoded for target)</option>
                      <option value="remove">Remove audio (silent video)</option>
                    </select>
                  </label>
                </>
              ) : (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                        Start (sec)
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        max={metadata?.durationSec ?? 3600}
                        value={options.gifStartSec}
                        disabled={status === 'processing'}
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
                        Duration (sec)
                      </span>
                      <input
                        type="number"
                        min={0.5}
                        max={30}
                        step={0.5}
                        value={options.gifDurationSec}
                        disabled={status === 'processing'}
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
                        Max width
                      </span>
                      <select
                        value={options.gifWidth}
                        disabled={status === 'processing'}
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
                        disabled={status === 'processing'}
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
                {status === 'processing' ? (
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

                {status === 'failed' && error && (
                  <div className="flex items-start gap-2 rounded-[10px] bg-[#FEF2F2] border border-[#F8D7D7] px-3.5 py-2.5 text-[12.5px] text-[#991B1B]">
                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-[#DC2626]" />
                    <span>{error}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Download result card */}
            {status === 'completed' && result && (
              <div
                ref={downloadRef}
                className={[
                  'rounded-[16px] bg-[#F4FBF6] border border-[#BBF7D0] p-4 sm:p-5 space-y-3 transition-all duration-300',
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
                {result.format === 'GIF' ? (
                  <img
                    src={result.url}
                    alt={result.filename}
                    className="w-full rounded-[10px] border border-black/[0.08] bg-white max-h-[260px] object-contain"
                  />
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
      )}
    </div>
  );
};
