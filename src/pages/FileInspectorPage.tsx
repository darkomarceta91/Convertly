import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  FileText,
  HelpCircle,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { FileFormatIcon } from '../components/FileFormatIcon';
import { FileRecognitionEvent } from '../components/FileRecognitionOverlay';
import { RouteId, RouteLaunchIntent } from '../types/conversion';
import { formatBytes, safeRevokeUrl } from '../utils/fileUtils';
import { buildRecognitionEvent } from '../utils/recognition';
import { formatDuration } from '../services/mediaEngine/mediaProbe';
import {
  INTEGRITY_LABELS,
  IntegrityStatus,
  UniversalInspectionReport,
  deepProbeMediaWithFFmpeg,
  inspectFileUniversally,
} from '../services/fileInspector';

interface FileInspectorPageProps {
  launchIntent: RouteLaunchIntent | null;
  onConsumeIntent: () => void;
  onNavigate: (route: RouteId, intent?: RouteLaunchIntent) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onFileDetected: (event: Omit<FileRecognitionEvent, 'id'>) => void;
}

const INTEGRITY_STYLES: Record<IntegrityStatus, { bg: string; text: string; border: string; Icon: React.FC<{ size?: number; className?: string }> }> = {
  valid: {
    bg: 'bg-[#F2FBF5]',
    text: 'text-[#15803D]',
    border: 'border-[#C6EED2]',
    Icon: CheckCircle2,
  },
  warning: {
    bg: 'bg-[#FFFBEB]',
    text: 'text-[#B45309]',
    border: 'border-[#FDE68A]',
    Icon: AlertTriangle,
  },
  invalid: {
    bg: 'bg-[#FEF2F2]',
    text: 'text-[#B91C1C]',
    border: 'border-[#F8D7D7]',
    Icon: AlertCircle,
  },
  unknown: {
    bg: 'bg-[#F2F1EE]',
    text: 'text-[#5B5B63]',
    border: 'border-black/[0.08]',
    Icon: HelpCircle,
  },
};

function MetaRow({
  label,
  value,
  mono = false,
  muted = false,
}: {
  label: string;
  value?: string | number | boolean | null;
  mono?: boolean;
  muted?: boolean;
}) {
  const display =
    value === undefined || value === null || value === ''
      ? 'Unavailable'
      : typeof value === 'boolean'
      ? value
        ? 'Yes'
        : 'No'
      : String(value);
  const isMissing = display === 'Unavailable';

  return (
    <div className="py-2.5 px-5 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 sm:gap-6">
      <dt className="text-[12.5px] font-medium text-[#6B6B74] shrink-0">{label}</dt>
      <dd
        className={[
          'text-[13px] sm:text-right break-words min-w-0',
          mono ? 'font-mono text-[12px]' : '',
          isMissing || muted ? 'text-[#888891] italic' : 'text-[#111113] font-medium',
        ].join(' ')}
      >
        {display}
      </dd>
    </div>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[16px] bg-white shadow-surface overflow-hidden">
      <div className="px-5 py-3.5 border-b border-black/[0.06] bg-[#FAF9F7]/70">
        <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#111113]">{title}</h2>
        {subtitle && <p className="text-[11.5px] text-[#76767F] mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

export const FileInspectorPage: React.FC<FileInspectorPageProps> = ({
  launchIntent,
  onConsumeIntent,
  onNavigate,
  onNotify,
  onFileDetected,
}) => {
  const [report, setReport] = useState<UniversalInspectionReport | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [stageLabel, setStageLabel] = useState('Detecting file signature…');
  const [isDeepProbing, setIsDeepProbing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const trackedUrlsRef = useRef<Set<string>>(new Set());

  const releaseUrls = useCallback((urls: string[]) => {
    for (const u of urls) {
      safeRevokeUrl(u);
      trackedUrlsRef.current.delete(u);
    }
  }, []);

  useEffect(() => {
    const urls = trackedUrlsRef.current;
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      urls.forEach((u) => safeRevokeUrl(u));
      urls.clear();
    };
  }, []);

  const handleAnalyzeFile = useCallback(
    async (file: File, silent = false) => {
      setErrorMsg(null);
      setCopiedHash(false);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (report?.previewUrls.length) {
        releaseUrls(report.previewUrls);
      }
      setReport(null);
      setIsAnalyzing(true);
      setStageLabel('Detecting file signature…');

      try {
        const result = await inspectFileUniversally(file, {
          signal: controller.signal,
          onStage: setStageLabel,
        });
        result.previewUrls.forEach((u) => trackedUrlsRef.current.add(u));
        setReport(result);

        if (!silent) {
          onFileDetected(
            buildRecognitionEvent({
              files: [file],
              format: result.detection.detectedFormat,
              subtitle: INTEGRITY_LABELS[result.integrityStatus],
              tone: 'detected',
            })
          );
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          onNotify('info', 'Analysis cancelled', 'Ready to inspect another file.');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to analyze this file.';
          setErrorMsg(msg);
          onNotify('error', 'Analysis failed', msg);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setIsAnalyzing(false);
      }
    },
    [report, releaseUrls, onFileDetected, onNotify]
  );

  useEffect(() => {
    if (!launchIntent) return;
    if (launchIntent.files && launchIntent.files.length > 0) {
      void handleAnalyzeFile(launchIntent.files[0], true);
    }
    onConsumeIntent();
  }, [launchIntent, onConsumeIntent, handleAnalyzeFile]);

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleReset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (report?.previewUrls.length) releaseUrls(report.previewUrls);
    setReport(null);
    setErrorMsg(null);
    setCopiedHash(false);
  };

  const handleDeepProbe = async () => {
    if (!report || isDeepProbing) return;
    setIsDeepProbing(true);
    try {
      const updated = await deepProbeMediaWithFFmpeg(report);
      setReport(updated);
      onNotify(
        'success',
        'Deep media probe complete',
        'Codec, frame rate, and track details updated using local FFmpeg.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Deep probe failed',
        err instanceof Error ? err.message : 'Could not probe media streams.'
      );
    } finally {
      setIsDeepProbing(false);
    }
  };

  const handleCopyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      onNotify('success', 'SHA-256 copied', 'Checksum copied to your clipboard.');
      window.setTimeout(() => setCopiedHash(false), 2000);
    } catch {
      onNotify('error', 'Copy failed', 'Select and copy the hash manually.');
    }
  };

  return (
    <div className="space-y-7 pb-12">
      <div>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
          File Inspector
        </h1>
        <p className="mt-1.5 text-[15px] text-[#5B5B63] max-w-2xl">
          Inspect real magic bytes, internal structure, metadata, integrity, and SHA-256 checksums locally before converting. Zero uploads.
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B]"
        >
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
          <p className="break-words min-w-0">{errorMsg}</p>
        </div>
      )}

      {!report && !isAnalyzing && (
        <DropZone
          onFilesSelected={(files) => {
            if (files[0]) void handleAnalyzeFile(files[0]);
          }}
          multiple={false}
          title="Drop any file to inspect its true format and metadata"
          subtitle="Analyzes signatures, dimensions, EXIF, PDF pages, media streams, DOCX/HTML/TXT/RTF structure, ZIP contents, and SHA-256 locally."
          formatsHint="Any file type accepted · Processed 100% locally in your browser"
          buttonLabel="Select file to inspect"
        />
      )}

      {isAnalyzing && (
        <div className="rounded-[16px] bg-white shadow-surface p-10 sm:p-12 text-center space-y-4">
          <Loader2 size={22} className="animate-spin text-[#0057FF] mx-auto" />
          <div className="space-y-1">
            <p className="text-[14px] font-semibold text-[#111113]">{stageLabel}</p>
            <p className="text-[12px] text-[#76767F]">All inspection runs locally in browser memory.</p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="press-scale inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[8px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0]"
          >
            <X size={13.5} />
            <span>Cancel</span>
          </button>
        </div>
      )}

      {report && !isAnalyzing && (() => {
        const { detection, integrityStatus, integrityFindings, sha256 } = report;
        const intStyle = INTEGRITY_STYLES[integrityStatus];
        const IntIcon = intStyle.Icon;

        return (
          <div className="space-y-5 animate-fade-in">
            {/* Summary Header */}
            <div className="rounded-[18px] bg-white shadow-surface p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <FileFormatIcon format={detection.detectedFormat} size="md" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[16px] sm:text-[18px] font-bold tracking-[-0.02em] text-[#111113] break-all leading-snug">
                      {report.file.name}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] font-mono text-[#5B5B63] tabular-nums">
                      <span className="font-semibold text-[#111113]">
                        {detection.detectedFormat}
                      </span>
                      <span className="text-black/20">·</span>
                      <span>{formatBytes(detection.fileSize)}</span>
                      <span className="text-black/20">·</span>
                      <span>{detection.detectedMime}</span>
                      <span className="text-black/20">·</span>
                      <span>{report.elapsedMs} ms</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleReset}
                  className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0] shrink-0"
                >
                  <RotateCcw size={13.5} />
                  <span>Inspect another file</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border text-[12.5px] font-semibold ${intStyle.bg} ${intStyle.text} ${intStyle.border}`}
                >
                  <IntIcon size={14} className="shrink-0" />
                  <span>{INTEGRITY_LABELS[integrityStatus]}</span>
                </span>

                <span className="inline-flex items-center px-2.5 py-1.5 rounded-[8px] bg-[#FAF9F7] border border-black/[0.08] text-[12px] font-medium text-[#5B5B63]">
                  Confidence:{' '}
                  <strong className="ml-1 text-[#111113] capitalize">
                    {detection.confidence}
                  </strong>
                </span>

                <span className="inline-flex items-center px-2.5 py-1.5 rounded-[8px] bg-[#FAF9F7] border border-black/[0.08] text-[12px] font-medium text-[#5B5B63]">
                  Convertly:{' '}
                  <strong
                    className={`ml-1 ${
                      detection.isSupportedByConvertly ? 'text-[#15803D]' : 'text-[#5B5B63]'
                    }`}
                  >
                    {detection.isSupportedByConvertly ? 'Supported' : 'Not supported'}
                  </strong>
                </span>
              </div>

              {/* Extension / MIME Mismatch Banner */}
              {detection.mismatchWarning && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[11px] bg-[#FFFBEB] border border-[#FDE68A] px-4 py-3 text-[12.5px] text-[#92400E]"
                >
                  <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#D97706]" />
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold">Extension / content mismatch detected</p>
                    <p className="leading-relaxed">{detection.mismatchWarning}</p>
                  </div>
                </div>
              )}

              {/* Smart Actions */}
              {report.actions.length > 0 && (
                <div className="pt-2 border-t border-black/[0.06] flex flex-wrap items-center gap-2.5">
                  {report.actions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => onNavigate(action.route, action.intent)}
                      className={[
                        'press-scale inline-flex items-center gap-2 px-4 py-2 rounded-[9px] text-[13px] font-semibold transition-colors',
                        action.primary
                          ? 'bg-[#0057FF] text-white hover:bg-[#0046D5]'
                          : 'bg-[#EEF4FF] text-[#0057FF] hover:bg-[#DCE8FF]',
                      ].join(' ')}
                    >
                      <span>{action.label}</span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Two-column layout for preview + details on wide viewports */}
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-5 items-start">
              {/* Left Column: Preview + SHA-256 + Findings */}
              <div className="space-y-5 min-w-0">
                {/* Preview Card */}
                {report.image?.previewUrl && (
                  <SectionCard title="Image Preview" subtitle="Original file displayed without modification">
                    <div className="p-4 flex items-center justify-center bg-[#F3F2EF] min-h-[180px]">
                      <img
                        src={report.image.previewUrl}
                        alt={report.file.name}
                        className="max-h-[340px] max-w-full rounded-[8px] object-contain shadow-sm"
                      />
                    </div>
                  </SectionCard>
                )}

                {report.pdf?.previewUrl && (
                  <SectionCard title="PDF Page 1 Preview" subtitle="Rendered locally via PDF.js">
                    <div className="p-4 flex items-center justify-center bg-[#F3F2EF]">
                      <img
                        src={report.pdf.previewUrl}
                        alt={`Page 1 preview of ${report.file.name}`}
                        className="max-h-[360px] max-w-full rounded-[6px] shadow-md bg-white"
                      />
                    </div>
                  </SectionCard>
                )}

                {report.audio?.previewUrl && (
                  <SectionCard title="Audio Preview" subtitle="Native browser playback">
                    <div className="p-5">
                      <audio controls preload="metadata" src={report.audio.previewUrl} className="w-full" />
                    </div>
                  </SectionCard>
                )}

                {report.video?.previewUrl && (
                  <SectionCard title="Video Preview" subtitle="Native browser playback">
                    <div className="p-4 bg-[#111113]">
                      <video
                        controls
                        preload="metadata"
                        playsInline
                        src={report.video.previewUrl}
                        className="w-full max-h-[320px] rounded-[6px] mx-auto"
                      />
                    </div>
                  </SectionCard>
                )}

                {report.document?.textPreview && (
                  <SectionCard
                    title={
                      report.document.kind === 'html'
                        ? 'Document Snippet'
                        : 'Extracted Plain-Text Preview'
                    }
                    subtitle="Displayed as plain text — never executed or rendered as HTML"
                  >
                    <pre className="p-4 text-[12px] font-mono leading-relaxed text-[#2C2C32] bg-[#FAF9F7] overflow-x-auto max-h-[260px] whitespace-pre-wrap break-words">
                      {report.document.textPreview}
                    </pre>
                  </SectionCard>
                )}

                {!report.image?.previewUrl &&
                  !report.pdf?.previewUrl &&
                  !report.audio?.previewUrl &&
                  !report.video?.previewUrl &&
                  !report.document?.textPreview &&
                  !report.archive && (
                    <SectionCard title="Preview">
                      <div className="p-6 text-center space-y-2 text-[#6B6B74]">
                        <FileText size={22} className="mx-auto text-[#A0A0A8]" />
                        <p className="text-[13px]">
                          No visual preview is available for {detection.detectedFormat} files.
                        </p>
                      </div>
                    </SectionCard>
                  )}

                {/* SHA-256 Checksum */}
                <SectionCard
                  title="SHA-256 Checksum"
                  subtitle="Cryptographic fingerprint identifying the exact file bytes"
                >
                  <div className="p-5 space-y-3">
                    {sha256.status === 'computed' && sha256.hash ? (
                      <>
                        <div className="flex items-start gap-2 rounded-[10px] bg-[#FAF9F7] border border-black/[0.08] p-3">
                          <code className="font-mono text-[11.5px] leading-relaxed text-[#111113] break-all flex-1 select-all">
                            {sha256.hash}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyHash(sha256.hash!)}
                            aria-label="Copy SHA-256 hash"
                            className="press-scale p-1.5 rounded-[7px] bg-white border border-black/[0.08] text-[#5B5B63] hover:text-[#0057FF] shrink-0"
                          >
                            {copiedHash ? <Check size={14} className="text-[#15803D]" /> : <Copy size={14} />}
                          </button>
                        </div>
                        <p className="text-[11.5px] text-[#76767F] leading-relaxed">
                          Computed locally via Web Crypto API in {sha256.elapsedMs ?? 0} ms. Changing even one bit of this file produces a completely different SHA-256 hash.
                        </p>
                      </>
                    ) : (
                      <p className="text-[12.5px] text-[#6B6B74] leading-relaxed">
                        {sha256.reason || 'SHA-256 checksum unavailable.'}
                      </p>
                    )}
                  </div>
                </SectionCard>

                {/* Integrity Findings */}
                <SectionCard
                  title="Integrity & Structural Findings"
                  subtitle="Structural checks do not guarantee that a file is safe to execute or open in external apps"
                >
                  {integrityFindings.length === 0 ? (
                    <div className="p-5 text-[13px] text-[#5B5B63] flex items-start gap-2.5">
                      <CheckCircle2 size={16} className="text-[#15803D] shrink-0 mt-0.5" />
                      <p>No structural anomalies or header mismatches were detected for this file.</p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-black/[0.05]">
                      {integrityFindings.map((f, idx) => (
                        <li key={idx} className="px-5 py-3.5 flex items-start gap-2.5">
                          {f.level === 'error' ? (
                            <AlertCircle size={15} className="text-[#DC2626] shrink-0 mt-0.5" />
                          ) : f.level === 'warning' ? (
                            <AlertTriangle size={15} className="text-[#D97706] shrink-0 mt-0.5" />
                          ) : (
                            <HelpCircle size={15} className="text-[#0057FF] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#111113]">{f.title}</p>
                            <p className="text-[12px] text-[#5B5B63] mt-0.5 leading-relaxed">{f.detail}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </SectionCard>
              </div>

              {/* Right Column: File Detection + Category Technical Metadata */}
              <div className="space-y-5 min-w-0">
                <SectionCard title="File Detection & Identity" subtitle="Determined from magic bytes & internal markers">
                  <dl className="divide-y divide-black/[0.05]">
                    <MetaRow label="Detected format" value={detection.detectedFormat} mono />
                    <MetaRow label="Detected MIME" value={detection.detectedMime} mono />
                    <MetaRow label="Filename extension" value={detection.extension ? `.${detection.extension}` : 'None'} mono />
                    <MetaRow label="Browser-reported MIME" value={detection.browserMime || 'Not provided'} mono muted={!detection.browserMime} />
                    <MetaRow
                      label="Extension matches signature"
                      value={detection.extensionMatches === null ? 'Not applicable' : detection.extensionMatches}
                    />
                    <MetaRow
                      label="MIME matches signature"
                      value={detection.mimeMatches === null ? 'Not applicable' : detection.mimeMatches}
                    />
                    <MetaRow label="File size" value={`${formatBytes(detection.fileSize)} (${detection.fileSize.toLocaleString()} bytes)`} mono />
                    <MetaRow label="Magic bytes (hex)" value={detection.signatureHex} mono />
                    <MetaRow label="Matched signature" value={detection.signatureLabel} />
                    <MetaRow label="Confidence reason" value={detection.confidenceReason} />
                    {detection.internalMarkers.length > 0 && (
                      <MetaRow label="Internal markers" value={detection.internalMarkers.join(' · ')} />
                    )}
                  </dl>
                </SectionCard>

                {/* Image Metadata */}
                {report.image && (
                  <>
                    <SectionCard title="Image Properties">
                      <dl className="divide-y divide-black/[0.05]">
                        <MetaRow
                          label="Dimensions"
                          value={
                            report.image.width && report.image.height
                              ? `${report.image.width} × ${report.image.height} px`
                              : undefined
                          }
                          mono
                        />
                        <MetaRow label="Aspect ratio" value={report.image.aspectRatio} mono />
                        <MetaRow label="Color space" value={report.image.colorSpace} />
                        <MetaRow
                          label="Bit depth"
                          value={report.image.bitDepth ? `${report.image.bitDepth}-bit` : undefined}
                        />
                        <MetaRow label="Transparency (alpha)" value={report.image.hasTransparency} />
                        <MetaRow
                          label="Animation"
                          value={
                            report.image.isAnimated === undefined
                              ? undefined
                              : report.image.isAnimated
                              ? 'Animated'
                              : 'Static'
                          }
                        />
                        <MetaRow label="Frame count" value={report.image.frameCount} mono />
                        <MetaRow label="Resolution / DPI" value={report.image.dpi} />
                        <MetaRow label="ICC Profile" value={report.image.iccProfileName} />
                      </dl>
                      {report.image.notes.length > 0 && (
                        <div className="px-5 py-3 border-t border-black/[0.05] bg-[#FAF9F7]/60 space-y-1">
                          {report.image.notes.map((n, i) => (
                            <p key={i} className="text-[11.5px] text-[#6B6B74]">{n}</p>
                          ))}
                        </div>
                      )}
                    </SectionCard>

                    <SectionCard
                      title="EXIF Metadata"
                      subtitle={report.image.exifAvailable ? 'Extracted locally from APP1 segment' : 'Not present or unavailable'}
                    >
                      {report.image.exif ? (
                        <dl className="divide-y divide-black/[0.05]">
                          <MetaRow label="Camera make" value={report.image.exif.make} />
                          <MetaRow label="Camera model" value={report.image.exif.model} />
                          <MetaRow label="Orientation" value={report.image.exif.orientation} />
                          <MetaRow label="Date taken" value={report.image.exif.dateTimeOriginal || report.image.exif.dateTime} mono />
                          <MetaRow label="Software" value={report.image.exif.software} />
                          <MetaRow label="Exposure" value={report.image.exif.exposureTime} mono />
                          <MetaRow label="Aperture" value={report.image.exif.fNumber} mono />
                          <MetaRow label="ISO" value={report.image.exif.iso} mono />
                          <MetaRow label="Focal length" value={report.image.exif.focalLength} mono />
                          <MetaRow
                            label="GPS coordinates"
                            value={
                              report.image.exif.gpsLatitude !== undefined && report.image.exif.gpsLongitude !== undefined
                                ? `${report.image.exif.gpsLatitude}, ${report.image.exif.gpsLongitude}`
                                : undefined
                            }
                            mono
                          />
                          {report.image.exif.gpsAltitude !== undefined && (
                            <MetaRow label="GPS altitude" value={`${report.image.exif.gpsAltitude} m`} mono />
                          )}
                        </dl>
                      ) : (
                        <div className="p-5 text-[12.5px] text-[#76767F]">
                          EXIF metadata unavailable for this image.
                        </div>
                      )}
                    </SectionCard>
                  </>
                )}

                {/* PDF Metadata */}
                {report.pdf && (
                  <SectionCard title="PDF Document Details" subtitle="Inspected read-only via PDF.js and pdf-lib">
                    <dl className="divide-y divide-black/[0.05]">
                      <MetaRow label="PDF version" value={report.pdf.pdfVersion} mono />
                      <MetaRow label="Page count" value={report.pdf.pageCount} mono />
                      <MetaRow
                        label="Orientation distribution"
                        value={
                          report.pdf.portraitCount !== undefined
                            ? `${report.pdf.portraitCount} portrait · ${report.pdf.landscapeCount ?? 0} landscape${
                                report.pdf.squareCount ? ` · ${report.pdf.squareCount} square` : ''
                              }`
                            : undefined
                        }
                      />
                      {report.pdf.pages && report.pdf.pages.length > 0 && (
                        <MetaRow
                          label="Page 1 dimensions"
                          value={`${report.pdf.pages[0].widthPt} × ${report.pdf.pages[0].heightPt} pt`}
                          mono
                        />
                      )}
                      <MetaRow label="Encrypted / password-protected" value={report.pdf.encrypted} />
                      <MetaRow label="Selectable text detected" value={report.pdf.hasSelectableText} />
                      <MetaRow label="Embedded image draw ops" value={report.pdf.embeddedImageCount} mono />
                      <MetaRow label="Title" value={report.pdf.title} />
                      <MetaRow label="Author" value={report.pdf.author} />
                      <MetaRow label="Subject" value={report.pdf.subject} />
                      <MetaRow label="Creator" value={report.pdf.creator} />
                      <MetaRow label="Producer" value={report.pdf.producer} />
                      <MetaRow label="Creation date" value={report.pdf.creationDate} mono />
                      <MetaRow label="Modification date" value={report.pdf.modificationDate} mono />
                      <MetaRow label="EOF trailer marker" value={report.pdf.hasEofMarker} />
                    </dl>
                    {report.pdf.textSample && (
                      <div className="px-5 py-3 border-t border-black/[0.05] bg-[#FAF9F7]/60">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#76767F] mb-1">
                          Text sample
                        </p>
                        <p className="text-[12px] text-[#42424A] line-clamp-3">{report.pdf.textSample}</p>
                      </div>
                    )}
                    {report.pdf.notes.length > 0 && (
                      <div className="px-5 py-3 border-t border-black/[0.05] bg-[#FAF9F7]/60 space-y-1">
                        {report.pdf.notes.map((n, i) => (
                          <p key={i} className="text-[11.5px] text-[#6B6B74]">{n}</p>
                        ))}
                      </div>
                    )}
                  </SectionCard>
                )}

                {/* Audio Metadata */}
                {report.audio && (
                  <SectionCard
                    title="Audio Stream Details"
                    subtitle={
                      report.audio.probedWithFfmpeg
                        ? 'Probed via local FFmpeg.wasm'
                        : 'Binary headers & native browser API (no FFmpeg loaded)'
                    }
                  >
                    <dl className="divide-y divide-black/[0.05]">
                      <MetaRow label="Container" value={report.audio.container} mono />
                      <MetaRow label="Codec" value={report.audio.codec} />
                      <MetaRow
                        label="Duration"
                        value={
                          report.audio.durationSec !== undefined
                            ? formatDuration(report.audio.durationSec)
                            : undefined
                        }
                        mono
                      />
                      <MetaRow
                        label="Bitrate"
                        value={report.audio.bitrateKbps ? `${report.audio.bitrateKbps} kbps` : undefined}
                        mono
                      />
                      <MetaRow
                        label="Sample rate"
                        value={report.audio.sampleRate ? `${report.audio.sampleRate.toLocaleString()} Hz` : undefined}
                        mono
                      />
                      <MetaRow label="Channels" value={report.audio.channels} mono />
                      <MetaRow label="Channel layout" value={report.audio.channelLayout} />
                      {report.audio.bitDepth !== undefined && (
                        <MetaRow label="Bit depth" value={`${report.audio.bitDepth}-bit`} mono />
                      )}
                      <MetaRow label="Natively playable" value={report.audio.playable} />
                    </dl>
                    <div className="px-5 py-3.5 border-t border-black/[0.05] bg-[#FAF9F7]/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        {report.audio.notes.map((n, i) => (
                          <p key={i} className="text-[11.5px] text-[#6B6B74]">{n}</p>
                        ))}
                      </div>
                      {!report.audio.probedWithFfmpeg && (
                        <button
                          type="button"
                          disabled={isDeepProbing}
                          onClick={() => void handleDeepProbe()}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white border border-black/[0.1] text-[12px] font-medium text-[#111113] hover:border-[#0057FF]/40 hover:text-[#0057FF] disabled:opacity-60 shrink-0"
                        >
                          {isDeepProbing ? <Loader2 size={13} className="animate-spin" /> : <Cpu size={13} />}
                          <span>{isDeepProbing ? 'Probing…' : 'Deep probe with FFmpeg'}</span>
                        </button>
                      )}
                    </div>
                  </SectionCard>
                )}

                {/* Video Metadata */}
                {report.video && (
                  <SectionCard
                    title="Video Container & Stream Details"
                    subtitle={
                      report.video.probedWithFfmpeg
                        ? 'Probed via local FFmpeg.wasm'
                        : 'Native browser API & container scan (no FFmpeg loaded)'
                    }
                  >
                    <dl className="divide-y divide-black/[0.05]">
                      <MetaRow label="Container" value={report.video.container} mono />
                      <MetaRow
                        label="Duration"
                        value={
                          report.video.durationSec !== undefined
                            ? formatDuration(report.video.durationSec)
                            : undefined
                        }
                        mono
                      />
                      <MetaRow
                        label="Dimensions"
                        value={
                          report.video.width && report.video.height
                            ? `${report.video.width} × ${report.video.height} px`
                            : undefined
                        }
                        mono
                      />
                      <MetaRow label="Resolution label" value={report.video.resolutionLabel} />
                      <MetaRow label="Video codec" value={report.video.videoCodec} mono />
                      <MetaRow
                        label="Frame rate"
                        value={report.video.fps ? `${report.video.fps} fps` : undefined}
                        mono
                      />
                      <MetaRow
                        label="Bitrate"
                        value={report.video.bitrateKbps ? `${report.video.bitrateKbps} kbps` : undefined}
                        mono
                      />
                      <MetaRow
                        label="Audio track present"
                        value={
                          report.video.hasAudio === undefined
                            ? 'Run FFmpeg probe to verify'
                            : report.video.hasAudio
                        }
                      />
                      <MetaRow label="Audio codec" value={report.video.audioCodec} mono />
                      <MetaRow
                        label="Audio sample rate"
                        value={
                          report.video.audioSampleRate
                            ? `${report.video.audioSampleRate.toLocaleString()} Hz`
                            : undefined
                        }
                        mono
                      />
                      <MetaRow label="Audio channels" value={report.video.audioChannels} mono />
                      {report.video.hasMoovAtom !== undefined && (
                        <MetaRow label="MP4/MOV moov atom" value={report.video.hasMoovAtom ? 'Present' : 'Missing'} />
                      )}
                      <MetaRow label="Natively playable" value={report.video.playable} />
                    </dl>
                    <div className="px-5 py-3.5 border-t border-black/[0.05] bg-[#FAF9F7]/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        {report.video.notes.map((n, i) => (
                          <p key={i} className="text-[11.5px] text-[#6B6B74]">{n}</p>
                        ))}
                      </div>
                      {!report.video.probedWithFfmpeg && (
                        <button
                          type="button"
                          disabled={isDeepProbing}
                          onClick={() => void handleDeepProbe()}
                          className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white border border-black/[0.1] text-[12px] font-medium text-[#111113] hover:border-[#0057FF]/40 hover:text-[#0057FF] disabled:opacity-60 shrink-0"
                        >
                          {isDeepProbing ? <Loader2 size={13} className="animate-spin" /> : <Cpu size={13} />}
                          <span>{isDeepProbing ? 'Probing…' : 'Deep probe with FFmpeg'}</span>
                        </button>
                      )}
                    </div>
                  </SectionCard>
                )}

                {/* Document Metadata */}
                {report.document && (
                  <SectionCard title="Document Structure & Properties">
                    <dl className="divide-y divide-black/[0.05]">
                      <MetaRow label="Encoding" value={report.document.encoding} mono />
                      {report.document.title !== undefined && (
                        <MetaRow label="Title" value={report.document.title} />
                      )}
                      {report.document.kind === 'docx' && (
                        <>
                          <MetaRow label="Author" value={report.document.author} />
                          <MetaRow label="Subject" value={report.document.subject} />
                          <MetaRow label="Application" value={report.document.application} />
                          <MetaRow label="Created" value={report.document.createdDate} mono />
                          <MetaRow label="Modified" value={report.document.modifiedDate} mono />
                          <MetaRow label="Paragraphs" value={report.document.paragraphCount} mono />
                          <MetaRow label="Tables" value={report.document.tableCount} mono />
                          <MetaRow label="Embedded images" value={report.document.embeddedImageCount} mono />
                          {report.document.declaredPageCount !== undefined && (
                            <MetaRow label="Pages (core metadata)" value={report.document.declaredPageCount} mono />
                          )}
                        </>
                      )}
                      {report.document.characterCount !== undefined && (
                        <MetaRow label="Characters" value={report.document.characterCount.toLocaleString()} mono />
                      )}
                      {report.document.wordCount !== undefined && (
                        <MetaRow label="Words" value={report.document.wordCount.toLocaleString()} mono />
                      )}
                      {report.document.lineCount !== undefined && (
                        <MetaRow label="Lines" value={report.document.lineCount.toLocaleString()} mono />
                      )}
                      {report.document.lineEndings && (
                        <MetaRow label="Line endings" value={report.document.lineEndings} />
                      )}
                      {report.document.kind === 'html' && (
                        <>
                          <MetaRow label="Headings" value={report.document.headingCount} mono />
                          <MetaRow label="Paragraphs" value={report.document.paragraphCount} mono />
                          <MetaRow label="Tables" value={report.document.tableCount} mono />
                          <MetaRow label="Links" value={report.document.linkCount} mono />
                          <MetaRow label="Script tags" value={report.document.scriptTagCount} mono />
                          <MetaRow label="Iframe tags" value={report.document.iframeTagCount} mono />
                        </>
                      )}
                      {report.document.kind === 'rtf' && report.document.paragraphCount !== undefined && (
                        <MetaRow label="Paragraph blocks" value={report.document.paragraphCount} mono />
                      )}
                    </dl>
                    {report.document.externalResources && report.document.externalResources.length > 0 && (
                      <div className="px-5 py-3 border-t border-black/[0.05] bg-[#FAF9F7]/60 space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#76767F]">
                          External resource references ({report.document.externalResources.length})
                        </p>
                        <ul className="space-y-0.5 text-[11.5px] font-mono text-[#5B5B63] max-h-[120px] overflow-y-auto">
                          {report.document.externalResources.map((u, idx) => (
                            <li key={idx} className="truncate" title={u}>{u}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {report.document.notes.length > 0 && (
                      <div className="px-5 py-3 border-t border-black/[0.05] bg-[#FAF9F7]/60 space-y-1">
                        {report.document.notes.map((n, i) => (
                          <p key={i} className="text-[11.5px] text-[#6B6B74]">{n}</p>
                        ))}
                      </div>
                    )}
                  </SectionCard>
                )}

                {/* Archive Summary (Reuses ArchiveToolsPage Inspector) */}
                {report.archive && (
                  <SectionCard
                    title="ZIP Archive Summary"
                    subtitle="Analyzed by Convertly's shared Archive Inspector with path-traversal & ZIP-bomb checks"
                  >
                    <dl className="divide-y divide-black/[0.05]">
                      <MetaRow label="Files" value={report.archive.fileCount} mono />
                      <MetaRow label="Folders" value={report.archive.directoryCount} mono />
                      <MetaRow label="Total compressed" value={formatBytes(report.archive.totalCompressedBytes)} mono />
                      <MetaRow label="Total uncompressed" value={formatBytes(report.archive.totalUncompressedBytes)} mono />
                      <MetaRow
                        label="Overall compression ratio"
                        value={
                          report.archive.overallCompressionRatio
                            ? `${report.archive.overallCompressionRatio}:1`
                            : undefined
                        }
                        mono
                      />
                      <MetaRow label="Blocked unsafe entries" value={report.archive.suspiciousCount} mono />
                      <MetaRow label="Executable/script files" value={report.archive.dangerousCount} mono />
                      <MetaRow label="Duplicate paths" value={report.archive.duplicateCount} mono />
                      <MetaRow label="Oversized (>100 MB) entries" value={report.archive.oversizedCount} mono />
                    </dl>
                    <div className="px-5 py-3.5 border-t border-black/[0.05] bg-[#FAF9F7]/60 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[12px] text-[#5B5B63]">
                        Open the full folder tree to search, select, and extract files.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate('archives', {
                            files: [report.file],
                            archiveSubTool: 'extract-zip',
                            timestamp: Date.now(),
                          })
                        }
                        className="press-scale inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12px] font-semibold hover:bg-[#0046D5]"
                      >
                        <span>Open Archive Inspector</span>
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  </SectionCard>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
