import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  Info,
  Loader2,
  Lock,
  Music,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { DropZone } from '../../DropZone';
import { FileFormatIcon } from '../../FileFormatIcon';
import { FileRecognitionEvent } from '../../FileRecognitionOverlay';
import { CompactAudioPlayer } from './CompactAudioPlayer';
import {
  AUDIO_ACCEPT,
  AUDIO_BITRATES,
  AUDIO_OUTPUT_FORMATS,
  AUDIO_SAMPLE_RATES,
  AudioBitrateKbps,
  AudioChannelMode,
  AudioConversionOptions,
  AudioConversionResult,
  AudioInputFormat,
  AudioMetadata,
  AudioOutputFormat,
  AudioSampleRate,
  convertAudioFile,
  detectAudioInputFormat,
  getAudioFormatMeta,
} from '../../../services/audioConverter/index';
import {
  MediaEnginePhase,
  estimateMemoryWarning,
  isMediaEngineBusy,
} from '../../../services/mediaEngine/ffmpegService';
import { formatDuration, probeAudioNative } from '../../../services/mediaEngine/mediaProbe';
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

interface AudioJob {
  id: string;
  file: File;
  inputFormat: AudioInputFormat;
  previewUrl: string;
  metadata?: AudioMetadata;
  status: JobStatus;
  phase?: MediaEnginePhase;
  phaseDetail?: string;
  progress: number | null;
  error?: string;
  result?: AudioConversionResult;
}

interface AudioConverterPageProps {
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

export const AudioConverterPage: React.FC<AudioConverterPageProps> = ({
  launchIntent,
  onConsumeIntent,
  onAddHistory,
  onNotify,
  onFileDetected,
  hideHeading = false,
}) => {
  const [jobs, setJobs] = useState<AudioJob[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [options, setOptions] = useState<AudioConversionOptions>({
    outputFormat: 'mp3',
    bitrateKbps: 192,
    sampleRate: 'original',
    channels: 'original',
  });
  const abortRef = useRef<AbortController | null>(null);
  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const addMoreRef = useRef<HTMLInputElement | null>(null);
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

  const addFiles = async (incoming: File[]) => {
    setUploadError(null);
    const valid: AudioJob[] = [];
    const rejected: string[] = [];

    for (const file of incoming) {
      if (file.size === 0) {
        rejected.push(`${file.name} (empty file)`);
        continue;
      }
      const detected = detectAudioInputFormat(file.name, file.type);
      if (!detected) {
        rejected.push(file.name);
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      trackedUrlsRef.current.add(previewUrl);
      valid.push({
        id: createId('aud'),
        file,
        inputFormat: detected,
        previewUrl,
        status: 'waiting',
        progress: null,
      });
    }

    if (rejected.length > 0 && valid.length === 0) {
      setUploadError(
        `Unsupported audio format (${rejected.slice(0, 2).join(', ')}). Supported locally: MP3, WAV, OGG, FLAC, M4A, and AAC.`
      );
      return;
    }

    if (rejected.length > 0) {
      onNotify('warning', 'Some files skipped', `Unsupported: ${rejected.slice(0, 3).join(', ')}`);
    }

    if (valid.length === 0) return;

    // Pick a smart non-identical default output format when adding the first file
    if (jobs.length === 0) {
      const firstFmt = valid[0].inputFormat;
      if (launchIntent?.audioTargetFormat) {
        setOptions((prev) => ({ ...prev, outputFormat: launchIntent.audioTargetFormat! }));
      } else if (firstFmt === 'mp3') {
        setOptions((prev) => ({ ...prev, outputFormat: 'wav' }));
      } else {
        setOptions((prev) => ({ ...prev, outputFormat: 'mp3' }));
      }
    }

    setJobs((prev) => [...prev, ...valid]);

    if (onFileDetected) {
      const fmts = new Set(valid.map((j) => j.inputFormat.toUpperCase()));
      onFileDetected(
        buildRecognitionEvent({
          files: valid.map((j) => j.file),
          format: fmts.size === 1 ? valid[0].inputFormat.toUpperCase() : 'AUDIO',
          subtitle: 'Ready to convert locally with FFmpeg.wasm',
          tone: 'detected',
        })
      );
    }

    // Fast zero-WASM metadata inspection
    for (const job of valid) {
      void probeAudioNative(job.file).then((info) => {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  metadata: {
                    format: job.inputFormat.toUpperCase(),
                    durationSec: info.durationSec,
                    sampleRate: info.sampleRate,
                    channels: info.channels,
                    bitrateKbps: info.bitrateKbps,
                    playable: info.playable,
                  },
                }
              : j
          )
        );
      });
    }
  };

  useEffect(() => {
    if (!launchIntent) return;
    if (launchIntent.audioTargetFormat) {
      setOptions((prev) => ({ ...prev, outputFormat: launchIntent.audioTargetFormat! }));
    }
    if (launchIntent.files && launchIntent.files.length > 0) {
      void addFiles(launchIntent.files);
    }
    onConsumeIntent?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchIntent?.timestamp]);

  const removeJob = (id: string) => {
    setJobs((prev) => {
      const target = prev.find((j) => j.id === id);
      if (target) {
        safeRevokeUrl(target.previewUrl);
        trackedUrlsRef.current.delete(target.previewUrl);
        if (target.result?.url) {
          safeRevokeUrl(target.result.url);
          trackedUrlsRef.current.delete(target.result.url);
        }
      }
      return prev.filter((j) => j.id !== id);
    });
  };

  const clearAll = () => {
    abortRef.current?.abort();
    jobs.forEach((j) => {
      safeRevokeUrl(j.previewUrl);
      trackedUrlsRef.current.delete(j.previewUrl);
      if (j.result?.url) {
        safeRevokeUrl(j.result.url);
        trackedUrlsRef.current.delete(j.result.url);
      }
    });
    setJobs([]);
    setUploadError(null);
    resetHighlight();
  };

  const resetResultsOnSettingChange = () => {
    setJobs((prev) =>
      prev.map((j) => {
        if (j.status === 'processing' || j.status === 'waiting') return j;
        if (j.result?.url) {
          safeRevokeUrl(j.result.url);
          trackedUrlsRef.current.delete(j.result.url);
        }
        return { ...j, status: 'waiting', progress: null, phase: undefined, error: undefined, result: undefined };
      })
    );
  };

  const cancelActive = () => {
    abortRef.current?.abort();
  };

  const runConversion = async (targetIds: string[]) => {
    if (isProcessing || targetIds.length === 0) return;
    if (isMediaEngineBusy()) {
      onNotify(
        'warning',
        'Media engine busy',
        'Another audio or video conversion is already active. Please wait or cancel it first.'
      );
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
    let succeeded = 0;

    try {
      for (const id of targetIds) {
        if (controller.signal.aborted) break;
        const current = jobs.find((j) => j.id === id);
        if (!current) continue;

        if (current.result?.url) {
          safeRevokeUrl(current.result.url);
          trackedUrlsRef.current.delete(current.result.url);
        }

        setJobs((prev) =>
          prev.map((j) =>
            j.id === id
              ? {
                  ...j,
                  status: 'processing',
                  phase: 'loading-engine',
                  phaseDetail: 'Preparing local media engine…',
                  progress: null,
                  error: undefined,
                  result: undefined,
                }
              : j
          )
        );

        try {
          const result = await convertAudioFile(current.file, options, {
            expectedDurationSec: current.metadata?.durationSec,
            signal: controller.signal,
            onPhase: (phase, detail) => {
              setJobs((prev) =>
                prev.map((j) => (j.id === id ? { ...j, phase, phaseDetail: detail } : j))
              );
            },
            onProgress: (pct) => {
              setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, progress: pct } : j)));
            },
          });

          trackedUrlsRef.current.add(result.url);
          setJobs((prev) =>
            prev.map((j) =>
              j.id === id
                ? { ...j, status: 'completed', phase: 'idle', progress: 100, result }
                : j
            )
          );

          onAddHistory({
            originalName: current.file.name,
            sourceFormat: current.inputFormat.toUpperCase(),
            targetFormat: result.format,
            status: 'completed',
            originalSize: current.file.size,
            resultSize: result.size,
            tool: 'Audio Converter',
            settings: {
              route: 'audio',
              audioTargetFormat: options.outputFormat,
            },
          });
          succeeded += 1;
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Conversion failed. Your original file has not been modified.';
          setJobs((prev) =>
            prev.map((j) =>
              j.id === id
                ? { ...j, status: 'failed', phase: 'idle', progress: null, error: msg }
                : j
            )
          );
          if (!controller.signal.aborted) {
            onAddHistory({
              originalName: current.file.name,
              sourceFormat: current.inputFormat.toUpperCase(),
              targetFormat: options.outputFormat.toUpperCase(),
              status: 'failed',
              originalSize: current.file.size,
              tool: 'Audio Converter',
              errorMessage: msg,
              settings: {
                route: 'audio',
                audioTargetFormat: options.outputFormat,
              },
            });
          }
        }
      }

      if (succeeded > 0 && !controller.signal.aborted) {
        onNotify(
          'success',
          succeeded === 1 ? 'Audio converted' : `${succeeded} audio files converted`,
          'Ready to preview and download locally.'
        );
        triggerScroll();
      }
    } finally {
      abortRef.current = null;
      setIsProcessing(false);
    }
  };

  const formatMeta = getAudioFormatMeta(options.outputFormat);
  const completedResults = jobs.map((j) => j.result).filter((r): r is AudioConversionResult => Boolean(r));
  const waitingIds = jobs.filter((j) => j.status === 'waiting' || j.status === 'failed').map((j) => j.id);
  const memoryWarning = jobs.map((j) => estimateMemoryWarning(j.file.size, 'audio')).find(Boolean);

  const handleDownloadAllZip = async () => {
    if (completedResults.length < 2 || isZipping) return;
    setIsZipping(true);
    try {
      const artifacts: ConversionResultArtifact[] = completedResults.map((r) => ({
        id: createId('audzip'),
        filename: r.filename,
        blob: r.blob,
        url: r.url,
        size: r.size,
        mimeType: r.mimeType,
        format: r.format,
      }));
      const zip = await downloadArtifactsAsZip(artifacts, 'convertly_audio.zip');
      safeRevokeUrl(zip.url);
    } catch {
      onNotify('error', 'ZIP export failed', 'Please download the converted tracks individually.');
    } finally {
      setIsZipping(false);
    }
  };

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
            Audio Converter
          </h1>
          <p className="text-[15px] text-[#5B5B63] leading-relaxed">
            Transcode MP3, WAV, OGG, FLAC, M4A, and AAC files locally in a Web Worker with bitrate, sample rate, and channel controls.
          </p>
        </motion.header>
      )}

      {jobs.length === 0 ? (
        <div className="space-y-6">
          <DropZone
            onFilesSelected={(files) => void addFiles(files)}
            accept={AUDIO_ACCEPT}
            multiple
            title="Drop audio files here to convert"
            subtitle="The local FFmpeg engine loads lazily only when you start your first conversion."
            formatsHint="MP3 · WAV · OGG · FLAC · M4A · AAC"
            buttonLabel="Choose audio files"
            invalidMessage={uploadError}
          />

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B]"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
              <p className="flex-1">{uploadError}</p>
              <button type="button" onClick={() => setUploadError(null)} aria-label="Dismiss error">
                <X size={14} />
              </button>
            </div>
          )}

          <div className="rounded-[16px] bg-white shadow-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13.5px] font-semibold text-[#111113]">Verified output encoders</h2>
              <span className="font-mono text-[11px] text-[#76767F]">Single-threaded WASM</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {AUDIO_OUTPUT_FORMATS.map((fmt) => (
                <div key={fmt.id} className="rounded-[11px] bg-[#FAF9F7] border border-black/[0.05] p-3.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[13px] font-bold text-[#111113]">{fmt.label}</span>
                    <span className="font-mono text-[10.5px] text-[#76767F]">{fmt.encoder}</span>
                  </div>
                  <p className="text-[12px] text-[#5B5B63] leading-snug">{fmt.description}</p>
                </div>
              ))}
            </div>
            <p className="text-[11.5px] text-[#76767F] flex items-start gap-1.5 pt-1">
              <Info size={13} className="shrink-0 mt-0.5" />
              <span>
                First audio conversion fetches the self-hosted FFmpeg.wasm core (~34 MB) from this app and caches it for the session. Audio files never leave your device. Licensed under GPL-2.0-or-later (@ffmpeg/core).
              </span>
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Output settings panel */}
          <div className="rounded-[16px] bg-white shadow-surface p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111113]">
                <Music size={15} className="text-[#C2410C]" />
                <span>Output settings</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={addMoreRef}
                  type="file"
                  accept={AUDIO_ACCEPT}
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []);
                    if (picked.length > 0) void addFiles(picked);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => addMoreRef.current?.click()}
                  className="press-scale inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-[9px] bg-[#F3F2EF] text-[#111113] text-[12.5px] font-medium hover:bg-[#E7E5E0] disabled:opacity-50"
                >
                  <Plus size={14} />
                  <span>Add files</span>
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={clearAll}
                  className="press-scale inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-[9px] text-[#5B5B63] text-[12.5px] font-medium hover:text-[#C62828] hover:bg-[#FEF2F2] disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Format */}
              <div className="space-y-1.5">
                <label className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                  Output format
                </label>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-[10px] bg-[#F3F2EF]">
                  {AUDIO_OUTPUT_FORMATS.map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        setOptions((prev) => ({ ...prev, outputFormat: fmt.id as AudioOutputFormat }));
                        resetResultsOnSettingChange();
                      }}
                      className={[
                        'py-1.5 rounded-[7px] font-mono text-[12px] font-semibold transition-colors',
                        options.outputFormat === fmt.id
                          ? 'bg-white text-[#111113] shadow-sm'
                          : 'text-[#5B5B63] hover:text-[#111113]',
                      ].join(' ')}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Bitrate (only shown when lossy encoder supports it) */}
              {formatMeta.supportsBitrate ? (
                <label className="space-y-1.5 block">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                    Bitrate
                  </span>
                  <select
                    value={options.bitrateKbps}
                    disabled={isProcessing}
                    onChange={(e) => {
                      setOptions((prev) => ({
                        ...prev,
                        bitrateKbps: Number(e.target.value) as AudioBitrateKbps,
                      }));
                      resetResultsOnSettingChange();
                    }}
                    className="w-full min-h-[38px] rounded-[10px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                  >
                    {AUDIO_BITRATES.map((b) => (
                      <option key={b} value={b}>
                        {b} kbps
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                    Compression
                  </span>
                  <div className="min-h-[38px] rounded-[10px] bg-[#FAF9F7] border border-black/[0.05] px-3 flex items-center text-[12.5px] text-[#5B5B63]">
                    Lossless ({formatMeta.label} ignores bitrate)
                  </div>
                </div>
              )}

              {/* Sample rate */}
              <label className="space-y-1.5 block">
                <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                  Sample rate
                </span>
                <select
                  value={options.sampleRate}
                  disabled={isProcessing}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOptions((prev) => ({
                      ...prev,
                      sampleRate: (val === 'original' ? 'original' : Number(val)) as AudioSampleRate,
                    }));
                    resetResultsOnSettingChange();
                  }}
                  className="w-full min-h-[38px] rounded-[10px] bg-[#F3F2EF] border border-black/[0.06] px-3 font-mono text-[12.5px] text-[#111113]"
                >
                  {AUDIO_SAMPLE_RATES.map((sr) => (
                    <option key={String(sr)} value={String(sr)}>
                      {sr === 'original' ? 'Original' : `${sr.toLocaleString()} Hz`}
                    </option>
                  ))}
                </select>
              </label>

              {/* Channels */}
              <label className="space-y-1.5 block">
                <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                  Channels
                </span>
                <select
                  value={options.channels}
                  disabled={isProcessing}
                  onChange={(e) => {
                    setOptions((prev) => ({
                      ...prev,
                      channels: e.target.value as AudioChannelMode,
                    }));
                    resetResultsOnSettingChange();
                  }}
                  className="w-full min-h-[38px] rounded-[10px] bg-[#F3F2EF] border border-black/[0.06] px-3 text-[12.5px] text-[#111113]"
                >
                  <option value="original">Original</option>
                  <option value="mono">Mono (1 ch)</option>
                  <option value="stereo">Stereo (2 ch)</option>
                </select>
              </label>
            </div>

            {memoryWarning && (
              <div className="flex items-start gap-2 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12.5px] text-[#92400E]">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#D97706]" />
                <span>{memoryWarning}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-black/[0.05]">
              <p className="text-[12px] text-[#76767F]">
                Target: <strong className="text-[#111113] font-mono">{formatMeta.label}</strong> ({formatMeta.encoder})
                {formatMeta.supportsBitrate ? ` · ${options.bitrateKbps} kbps` : ' · Lossless'}
              </p>
              <div className="flex items-center gap-2">
                {isProcessing && (
                  <button
                    type="button"
                    onClick={cancelActive}
                    className="press-scale inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-[9px] bg-[#FEF2F2] text-[#991B1B] border border-[#F8D7D7] text-[12.5px] font-semibold hover:bg-[#FEE2E2]"
                  >
                    <Square size={12} fill="currentColor" />
                    <span>Cancel</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isProcessing || waitingIds.length === 0}
                  onClick={() => void runConversion(waitingIds)}
                  className="press-scale inline-flex items-center gap-2 px-5 min-h-[40px] rounded-[10px] bg-[#0057FF] text-white text-[13px] font-semibold hover:bg-[#0046D5] shadow-[0_2px_8px_rgba(0,87,255,0.22)] disabled:opacity-50"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Converting...</span>
                    </>
                  ) : (
                    <span>
                      Convert {waitingIds.length > 1 ? `all (${waitingIds.length})` : `to ${formatMeta.label}`}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Audio queue */}
          <div className="space-y-3">
            {jobs.map((job) => (
              <div key={job.id} className="rounded-[16px] bg-white shadow-surface overflow-hidden">
                <div className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <FileFormatIcon format={job.inputFormat.toUpperCase()} size="md" />
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#111113] truncate">
                          {job.file.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11.5px] text-[#5B5B63] tabular-nums flex flex-wrap items-center gap-x-2">
                          <span>{job.inputFormat.toUpperCase()}</span>
                          <span className="text-black/20">·</span>
                          <span>{formatBytes(job.file.size)}</span>
                          {job.metadata?.durationSec !== undefined && (
                            <>
                              <span className="text-black/20">·</span>
                              <span>{formatDuration(job.metadata.durationSec)}</span>
                            </>
                          )}
                          {job.metadata?.sampleRate && (
                            <>
                              <span className="text-black/20">·</span>
                              <span>{job.metadata.sampleRate.toLocaleString()} Hz</span>
                            </>
                          )}
                          {job.metadata?.channels && (
                            <>
                              <span className="text-black/20">·</span>
                              <span>{job.metadata.channels === 1 ? 'Mono' : job.metadata.channels === 2 ? 'Stereo' : `${job.metadata.channels} ch`}</span>
                            </>
                          )}
                          {job.metadata?.bitrateKbps && (
                            <>
                              <span className="text-black/20">·</span>
                              <span>~{job.metadata.bitrateKbps} kbps</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={job.status === 'processing'}
                      onClick={() => removeJob(job.id)}
                      aria-label={`Remove ${job.file.name}`}
                      className="p-2 rounded-[8px] text-[#888891] hover:text-[#111113] hover:bg-black/[0.05] disabled:opacity-40 shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  <CompactAudioPlayer src={job.previewUrl} label={job.file.name} />

                  {job.status === 'processing' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px] text-[#5B5B63]">
                        <span>
                          {job.phase ? PHASE_LABELS[job.phase] : 'Working'}
                          {job.phaseDetail ? ` — ${job.phaseDetail}` : ''}
                        </span>
                        <span className="font-mono tabular-nums">
                          {job.progress !== null ? `${job.progress}%` : 'Processing…'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#F3F2EF] overflow-hidden">
                        {job.progress !== null ? (
                          <div
                            className="h-full bg-[#0057FF] transition-all duration-200 rounded-full"
                            style={{ width: `${Math.max(4, job.progress)}%` }}
                          />
                        ) : (
                          <div className="h-full w-2/5 bg-[#0057FF] rounded-full animate-pulse" />
                        )}
                      </div>
                    </div>
                  )}

                  {job.status === 'failed' && job.error && (
                    <div className="flex items-start gap-2 rounded-[10px] bg-[#FEF2F2] border border-[#F8D7D7] px-3.5 py-2.5 text-[12.5px] text-[#991B1B]">
                      <AlertCircle size={15} className="shrink-0 mt-0.5 text-[#DC2626]" />
                      <span>{job.error}</span>
                    </div>
                  )}
                </div>

                {job.status === 'completed' && job.result && (
                  <div className="border-t border-black/[0.06] bg-[#F4FBF6]/75 px-4 sm:px-5 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2 size={16} className="text-[#16A34A] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[#111113] truncate">
                            {job.result.filename}
                          </p>
                          <p className="font-mono text-[11.5px] text-[#5B5B63] tabular-nums">
                            {job.result.format} · {formatBytes(job.result.size)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadBlob(job.result!.blob, job.result!.filename)}
                        className="press-scale inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-[9px] bg-[#111113] text-white text-[12.5px] font-semibold hover:bg-[#0057FF]"
                      >
                        <Download size={14} />
                        <span>Download</span>
                      </button>
                    </div>
                    <CompactAudioPlayer src={job.result.url} label={job.result.filename} />
                  </div>
                )}
              </div>
            ))}
          </div>

          {completedResults.length > 0 && (
            <div
              ref={downloadRef}
              className={[
                'rounded-[16px] bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 transition-all duration-300',
                downloadHighlight
                  ? 'shadow-[0_0_0_2px_#0057FF,0_12px_32px_rgba(0,87,255,0.14)]'
                  : 'shadow-surface',
              ].join(' ')}
            >
              <div>
                <p className="text-[14px] font-semibold text-[#111113]">
                  {completedResults.length === 1
                    ? 'Your converted audio is ready'
                    : `${completedResults.length} audio files ready`}
                </p>
                <p className="font-mono text-[12px] text-[#5B5B63] tabular-nums">
                  Total output size: {formatBytes(completedResults.reduce((s, r) => s + r.size, 0))}
                </p>
              </div>
              {completedResults.length === 1 ? (
                <button
                  type="button"
                  onClick={() => downloadBlob(completedResults[0].blob, completedResults[0].filename)}
                  className="press-scale inline-flex items-center gap-2 px-5 min-h-[44px] rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5]"
                >
                  <Download size={15} />
                  <span>Download {completedResults[0].format}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isZipping}
                  onClick={() => void handleDownloadAllZip()}
                  className="press-scale inline-flex items-center gap-2 px-5 min-h-[44px] rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60"
                >
                  <FileArchive size={15} />
                  <span>{isZipping ? 'Creating ZIP...' : 'Download all (.zip)'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
