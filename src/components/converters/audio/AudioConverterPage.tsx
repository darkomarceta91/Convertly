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
import { SmartAssistantCard } from '../../SmartAssistantCard';
import { CompressionComparison } from '../../CompressionComparison';
import {
  AUDIO_GOALS,
  AudioAssistantPatch,
  SmartAssistantRecommendation,
  getAudioRecommendation,
} from '../../../services/smartAssistant/index';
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
  const [assistantGoal, setAssistantGoal] = useState<string>('compatibility');
  const [assistantAppliedKey, setAssistantAppliedKey] = useState<string | null>(null);
  const [exportMode, setExportMode] = useState<'single' | 'multi'>('single');
  const [multiFormats, setMultiFormats] = useState<AudioOutputFormat[]>(['mp3', 'ogg']);
  const [multiResults, setMultiResults] = useState<
    Record<
      string,
      | {
          status: JobStatus;
          phase?: MediaEnginePhase;
          phaseDetail?: string;
          progress: number | null;
          result?: AudioConversionResult;
          error?: string;
        }
      | undefined
    >
  >({});
  const [compressionPreset, setCompressionPreset] = useState<'best' | 'balanced' | 'smallest' | null>('balanced');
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
    clearMultiResults();
    setJobs([]);
    setExportMode('single');
    setAssistantAppliedKey(null);
    setUploadError(null);
    resetHighlight();
  };

  const resetResultsOnSettingChange = () => {
    setAssistantAppliedKey(null);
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

  const runMultiExport = async (targetJob: AudioJob) => {
    if (isProcessing || multiFormats.length === 0) return;
    if (isMediaEngineBusy()) {
      onNotify(
        'warning',
        'Media engine busy',
        'Another audio or video conversion is already active. Please wait or cancel it first.'
      );
      return;
    }

    clearMultiResults();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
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
          const result = await convertAudioFile(
            targetJob.file,
            {
              outputFormat: fmt,
              bitrateKbps: options.bitrateKbps,
              sampleRate: options.sampleRate,
              channels: options.channels,
            },
            {
              expectedDurationSec: targetJob.metadata?.durationSec,
              signal: controller.signal,
              onPhase: (phase, detail) => {
                setMultiResults((prev) => ({
                  ...prev,
                  [fmt]: {
                    ...(prev[fmt] ?? { status: 'processing', progress: null }),
                    phase,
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

          trackedUrlsRef.current.add(result.url);
          setMultiResults((prev) => ({
            ...prev,
            [fmt]: { status: 'completed', phase: 'idle', progress: 100, result },
          }));
          onAddHistory({
            originalName: targetJob.file.name,
            sourceFormat: targetJob.inputFormat.toUpperCase(),
            targetFormat: result.format,
            status: 'completed',
            originalSize: targetJob.file.size,
            resultSize: result.size,
            tool: 'Audio Converter',
            settings: {
              route: 'audio',
              audioTargetFormat: fmt,
            },
          });
          succeeded += 1;
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Conversion failed. Your original file has not been modified.';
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
          'Ready to download individually or as a ZIP bundle.'
        );
        triggerScroll();
      }
    } finally {
      abortRef.current = null;
      setIsProcessing(false);
    }
  };

  const applyCompressionPreset = (preset: 'best' | 'balanced' | 'smallest') => {
    setCompressionPreset(preset);
    if (preset === 'best') {
      setOptions((prev) => ({
        ...prev,
        outputFormat: 'flac',
        sampleRate: 'original',
        channels: 'original',
      }));
    } else if (preset === 'balanced') {
      setOptions((prev) => ({
        ...prev,
        outputFormat: getAudioFormatMeta(prev.outputFormat).supportsBitrate ? prev.outputFormat : 'mp3',
        bitrateKbps: 192,
        sampleRate: 'original',
      }));
    } else {
      setOptions((prev) => ({
        ...prev,
        outputFormat: 'mp3',
        bitrateKbps: 96,
        sampleRate: 44100,
      }));
    }
    resetResultsOnSettingChange();
  };

  const toggleMultiFormat = (fmt: AudioOutputFormat) => {
    setMultiFormats((prev) =>
      prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]
    );
  };

  const primaryJob = jobs[0];
  const activeExportMode: 'single' | 'multi' = jobs.length === 1 ? exportMode : 'single';
  const assistantRecommendation = primaryJob
    ? getAudioRecommendation(
        primaryJob.inputFormat,
        primaryJob.file.size,
        assistantGoal,
        primaryJob.metadata
      )
    : null;

  const handleUseAssistantRecommendation = (
    rec: SmartAssistantRecommendation<AudioAssistantPatch>
  ) => {
    if (rec.actionKind === 'multi-export') {
      if (jobs.length === 1) {
        setExportMode('multi');
        setAssistantAppliedKey(`${assistantGoal}:multi`);
      } else {
        onNotify(
          'info',
          'Single-track feature',
          'Keep 1 audio file in the queue to export it to multiple formats at once.'
        );
      }
      return;
    }

    if (rec.patch) {
      setExportMode('single');
      setOptions((prev) => ({
        ...prev,
        outputFormat: rec.patch!.outputFormat,
        ...(rec.patch!.bitrateKbps !== undefined ? { bitrateKbps: rec.patch!.bitrateKbps } : {}),
        ...(rec.patch!.sampleRate !== undefined ? { sampleRate: rec.patch!.sampleRate } : {}),
        ...(rec.patch!.channels !== undefined ? { channels: rec.patch!.channels } : {}),
      }));
      setCompressionPreset(
        rec.goal === 'quality'
          ? 'best'
          : rec.goal === 'reduce-size'
          ? 'smallest'
          : rec.goal === 'compatibility'
          ? 'balanced'
          : null
      );
      resetResultsOnSettingChange();
      setAssistantAppliedKey(`${assistantGoal}:${rec.outputFormat}`);
    }
  };

  const formatMeta = getAudioFormatMeta(options.outputFormat);
  const completedSingleResults = jobs
    .map((j) => j.result)
    .filter((r): r is AudioConversionResult => Boolean(r));
  const completedMultiResults = multiFormats
    .map((f) => multiResults[f]?.result)
    .filter((r): r is AudioConversionResult => Boolean(r));
  const completedResults =
    activeExportMode === 'multi' ? completedMultiResults : completedSingleResults;
  const waitingIds = jobs.filter((j) => j.status === 'waiting' || j.status === 'failed').map((j) => j.id);
  const memoryWarning = jobs.map((j) => estimateMemoryWarning(j.file.size, 'audio')).find(Boolean);
  const currentQualityLabel = formatMeta.supportsBitrate
    ? `${formatMeta.label} · ${options.bitrateKbps} kbps`
    : `${formatMeta.label} · Lossless`;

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
          {primaryJob && assistantRecommendation && (
            <SmartAssistantCard<AudioAssistantPatch>
              goals={AUDIO_GOALS}
              selectedGoal={assistantGoal}
              onSelectGoal={setAssistantGoal}
              recommendation={assistantRecommendation}
              isApplied={
                assistantAppliedKey === `${assistantGoal}:${assistantRecommendation.outputFormat}`
              }
              onUseRecommendation={handleUseAssistantRecommendation}
            />
          )}

          {/* Output settings panel */}
          <div className="rounded-[16px] bg-white shadow-surface p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#111113]">
                  <Music size={15} className="text-[#C2410C]" />
                  <span>Output settings</span>
                </div>
                {jobs.length === 1 && (
                  <div className="inline-flex rounded-[9px] bg-[#F3F2EF] p-0.5 border border-black/[0.04]">
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setExportMode('single')}
                      className={[
                        'px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors',
                        activeExportMode === 'single'
                          ? 'bg-white text-[#111113] shadow-sm'
                          : 'text-[#5B5B63] hover:text-[#111113]',
                      ].join(' ')}
                    >
                      Single
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setExportMode('multi')}
                      className={[
                        'px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors',
                        activeExportMode === 'multi'
                          ? 'bg-white text-[#111113] shadow-sm'
                          : 'text-[#5B5B63] hover:text-[#111113]',
                      ].join(' ')}
                    >
                      Multiple formats
                    </button>
                  </div>
                )}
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

            {activeExportMode === 'single' ? (
              <>
                {/* Smart Compression quick presets */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Compression mode
                    </span>
                    <span className="text-[11px] text-[#76767F]">
                      Actual size depends on source codec & length
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'best' as const,
                          label: 'Maximum Quality',
                          desc: 'FLAC lossless · Original sample rate',
                        },
                        {
                          id: 'balanced' as const,
                          label: 'Balanced',
                          desc: '192 kbps lossy · Clean everyday playback',
                        },
                        {
                          id: 'smallest' as const,
                          label: 'Smallest File',
                          desc: 'MP3 · 96 kbps · 44.1 kHz',
                        },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => applyCompressionPreset(mode.id)}
                        className={[
                          'press-scale text-left rounded-[10px] px-3 py-2 border transition-colors',
                          compressionPreset === mode.id
                            ? 'bg-[#EEF4FF] border-[#0057FF]/40 text-[#111113]'
                            : 'bg-[#FAF9F7] border-black/[0.06] text-[#4A4A52] hover:border-black/[0.14]',
                        ].join(' ')}
                      >
                        <p className="text-[12.5px] font-semibold text-[#111113]">{mode.label}</p>
                        <p className="text-[11px] text-[#6B6B74] mt-0.5">{mode.desc}</p>
                      </button>
                    ))}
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
                            setCompressionPreset(null);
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
                          setCompressionPreset(null);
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
                        setCompressionPreset(null);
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
                        setCompressionPreset(null);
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
              </>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12.5px] text-[#5B5B63]">
                    Select output formats to export from{' '}
                    <strong className="text-[#111113]">{primaryJob?.file.name}</strong>.
                  </p>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() =>
                      setMultiFormats(AUDIO_OUTPUT_FORMATS.map((f) => f.id as AudioOutputFormat))
                    }
                    className="text-[12px] font-semibold text-[#0057FF] hover:text-[#0046D5] disabled:opacity-50"
                  >
                    Select all
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {AUDIO_OUTPUT_FORMATS.map((fmt) => {
                    const checked = multiFormats.includes(fmt.id as AudioOutputFormat);
                    const entry = multiResults[fmt.id];
                    return (
                      <label
                        key={fmt.id}
                        className={[
                          'rounded-[11px] border p-3 cursor-pointer transition-colors space-y-1.5',
                          checked
                            ? 'bg-[#EEF4FF]/70 border-[#0057FF]/40'
                            : 'bg-[#FAF9F7] border-black/[0.06] hover:border-black/[0.15]',
                        ].join(' ')}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isProcessing}
                              onChange={() => toggleMultiFormat(fmt.id as AudioOutputFormat)}
                              className="w-4 h-4 rounded accent-[#0057FF]"
                            />
                            <span className="font-mono text-[13px] font-bold text-[#111113]">
                              {fmt.label}
                            </span>
                          </span>
                          <span className="font-mono text-[10.5px] text-[#76767F]">.{fmt.id}</span>
                        </div>
                        <p className="text-[11px] text-[#5B5B63]">
                          {fmt.supportsBitrate ? `Lossy · ${options.bitrateKbps} kbps` : 'Lossless'} · {fmt.encoder}
                        </p>
                        {entry?.status === 'processing' && (
                          <div className="space-y-1 pt-1">
                            <p className="text-[11px] text-[#0057FF] font-mono tabular-nums">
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
                          <p className="text-[11px] text-[#B91C1C] leading-snug pt-1">
                            {entry.error || 'Export failed'}
                          </p>
                        )}
                      </label>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Lossy bitrate (MP3/OGG)
                    </span>
                    <select
                      value={options.bitrateKbps}
                      disabled={isProcessing}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          bitrateKbps: Number(e.target.value) as AudioBitrateKbps,
                        }))
                      }
                      className="w-full min-h-[36px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-2.5 font-mono text-[12px] text-[#111113]"
                    >
                      {AUDIO_BITRATES.map((b) => (
                        <option key={b} value={b}>
                          {b} kbps
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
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
                      }}
                      className="w-full min-h-[36px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-2.5 font-mono text-[12px] text-[#111113]"
                    >
                      {AUDIO_SAMPLE_RATES.map((sr) => (
                        <option key={String(sr)} value={String(sr)}>
                          {sr === 'original' ? 'Original' : `${sr.toLocaleString()} Hz`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#76767F]">
                      Channels
                    </span>
                    <select
                      value={options.channels}
                      disabled={isProcessing}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          channels: e.target.value as AudioChannelMode,
                        }))
                      }
                      className="w-full min-h-[36px] rounded-[9px] bg-[#F3F2EF] border border-black/[0.06] px-2.5 text-[12px] text-[#111113]"
                    >
                      <option value="original">Original</option>
                      <option value="mono">Mono (1 ch)</option>
                      <option value="stereo">Stereo (2 ch)</option>
                    </select>
                  </label>
                </div>

                <p className="text-[11.5px] text-[#76767F] flex items-start gap-1.5">
                  <Info size={13} className="shrink-0 mt-0.5" />
                  <span>
                    Formats export sequentially using the single shared FFmpeg.wasm worker to keep browser memory stable. A failed format does not stop the remaining exports.
                  </span>
                </p>
              </div>
            )}

            {memoryWarning && (
              <div className="flex items-start gap-2 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12.5px] text-[#92400E]">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#D97706]" />
                <span>{memoryWarning}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-black/[0.05]">
              {activeExportMode === 'multi' ? (
                <p className="text-[12px] text-[#76767F]">
                  Selected:{' '}
                  <strong className="text-[#111113] font-mono">
                    {multiFormats.length > 0
                      ? multiFormats.map((f) => f.toUpperCase()).join(', ')
                      : 'None'}
                  </strong>{' '}
                  · Sequential export
                </p>
              ) : (
                <p className="text-[12px] text-[#76767F]">
                  Target: <strong className="text-[#111113] font-mono">{formatMeta.label}</strong> ({formatMeta.encoder})
                  {formatMeta.supportsBitrate ? ` · ${options.bitrateKbps} kbps` : ' · Lossless'}
                </p>
              )}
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
                {activeExportMode === 'multi' ? (
                  <button
                    type="button"
                    disabled={isProcessing || !primaryJob || multiFormats.length === 0}
                    onClick={() => primaryJob && void runMultiExport(primaryJob)}
                    className="press-scale inline-flex items-center gap-2 px-5 min-h-[40px] rounded-[10px] bg-[#0057FF] text-white text-[13px] font-semibold hover:bg-[#0046D5] shadow-[0_2px_8px_rgba(0,87,255,0.22)] disabled:opacity-50"
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Exporting...</span>
                      </>
                    ) : (
                      <span>
                        Export {multiFormats.length} format{multiFormats.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </button>
                ) : (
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
                )}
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

                {activeExportMode === 'single' && job.status === 'completed' && job.result && (
                  <div className="border-t border-black/[0.06] bg-[#FAF9F7] px-4 sm:px-5 py-3.5 space-y-3">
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
                    <CompressionComparison
                      compact
                      originalFilename={job.file.name}
                      originalFormat={job.inputFormat.toUpperCase()}
                      originalSize={job.file.size}
                      outputFilename={job.result.filename}
                      outputFormat={job.result.format}
                      outputSize={job.result.size}
                      qualityLabel={currentQualityLabel}
                      onDownloadOriginal={() => downloadBlob(job.file, job.file.name)}
                    />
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
