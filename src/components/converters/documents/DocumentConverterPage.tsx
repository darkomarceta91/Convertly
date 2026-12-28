import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileArchive,
  FileText,
  Info,
  Loader2,
  Lock,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { DropZone } from '../../DropZone';
import { FileFormatIcon } from '../../FileFormatIcon';
import { FileRecognitionEvent } from '../../FileRecognitionOverlay';
import {
  DOCUMENT_ACCEPT,
  DOCUMENT_FORMAT_LABELS,
  DocumentConversionResult,
  DocumentInputFormat,
  DocumentOutputFormat,
  convertDocumentFile,
  detectDocumentInputFormat,
  getSupportedDocumentTargets,
  inspectDocumentPreview,
} from '../../../services/documentConverter/index';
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

interface DocJob {
  id: string;
  file: File;
  inputFormat: DocumentInputFormat;
  targetFormat: DocumentOutputFormat;
  status: JobStatus;
  progress: number;
  phase?: string;
  error?: string;
  pageCount?: number;
  wordCount?: number;
  snippet?: string;
  inspectError?: string;
  results: DocumentConversionResult[];
}

interface DocumentConverterPageProps {
  launchIntent?: RouteLaunchIntent | null;
  onConsumeIntent?: () => void;
  onAddHistory: (entry: Omit<HistoryEntry, 'id' | 'convertedAt'>) => void;
  onNotify: (type: ToastMessage['type'], title: string, description?: string) => void;
  onFileDetected?: (event: Omit<FileRecognitionEvent, 'id'>) => void;
  hideHeading?: boolean;
}

const CONVERSION_TABLE: Array<{ from: string; to: string; detail: string }> = [
  { from: 'DOCX', to: 'PDF, TXT, HTML', detail: 'Local Word parsing via Mammoth + PDF layout' },
  { from: 'TXT', to: 'PDF, DOCX', detail: 'Generate real selectable PDF or editable Word file' },
  { from: 'HTML', to: 'PDF, TXT', detail: 'Safe DOM parsing for clean text or PDF output' },
  { from: 'RTF', to: 'TXT, HTML, PDF', detail: 'Real RTF tokenizer preserving bold/italic/breaks' },
  { from: 'PDF', to: 'JPG, PNG', detail: 'Uses existing local PDF.js page rendering engine' },
];

export const DocumentConverterPage: React.FC<DocumentConverterPageProps> = ({
  launchIntent,
  onConsumeIntent,
  onAddHistory,
  onNotify,
  onFileDetected,
  hideHeading = false,
}) => {
  const [jobs, setJobs] = useState<DocJob[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [pdfScale, setPdfScale] = useState<number>(2);
  const [pdfQuality, setPdfQuality] = useState<number>(0.9);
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
      urls.forEach((url) => safeRevokeUrl(url));
      urls.clear();
    };
  }, []);

  const addFiles = async (incoming: File[]) => {
    setUploadError(null);
    const valid: DocJob[] = [];
    const rejected: string[] = [];

    for (const file of incoming) {
      if (file.size === 0) {
        rejected.push(`${file.name} (empty file)`);
        continue;
      }
      const detected = detectDocumentInputFormat(file.name, file.type);
      if (!detected) {
        rejected.push(file.name);
        continue;
      }
      const targets = getSupportedDocumentTargets(detected);
      const preferredTarget =
        launchIntent?.documentTargetFormat &&
        targets.includes(launchIntent.documentTargetFormat)
          ? launchIntent.documentTargetFormat
          : targets[0];

      valid.push({
        id: createId('docjob'),
        file,
        inputFormat: detected,
        targetFormat: preferredTarget,
        status: 'waiting',
        progress: 0,
        results: [],
      });
    }

    if (rejected.length > 0 && valid.length === 0) {
      setUploadError(
        `Unsupported document format (${rejected.slice(0, 2).join(', ')}). Supported locally: DOCX, TXT, HTML, RTF, and PDF.`
      );
      return;
    }

    if (rejected.length > 0) {
      onNotify(
        'warning',
        'Some files skipped',
        `Unsupported: ${rejected.slice(0, 3).join(', ')}`
      );
    }

    if (valid.length === 0) return;

    setJobs((prev) => [...prev, ...valid]);
    if (onFileDetected) {
      const fmts = new Set(valid.map((j) => j.inputFormat.toUpperCase()));
      onFileDetected(
        buildRecognitionEvent({
          files: valid.map((j) => j.file),
          format: fmts.size === 1 ? valid[0].inputFormat.toUpperCase() : 'DOCS',
          subtitle: 'Ready to convert locally in your browser',
          tone: 'detected',
        })
      );
    }

    // Background inspection for PDF page count / text preview
    for (const job of valid) {
      void inspectDocumentPreview(job.file).then((info) => {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  pageCount: info.pageCount,
                  wordCount: info.wordCount,
                  snippet: info.snippet,
                  inspectError: info.error,
                }
              : j
          )
        );
      });
    }
  };

  useEffect(() => {
    if (!launchIntent) return;
    if (launchIntent.files && launchIntent.files.length > 0) {
      void addFiles(launchIntent.files);
    }
    onConsumeIntent?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchIntent?.timestamp]);

  const updateJobTarget = (id: string, target: DocumentOutputFormat) => {
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== id) return j;
        j.results.forEach((r) => {
          safeRevokeUrl(r.url);
          trackedUrlsRef.current.delete(r.url);
        });
        return {
          ...j,
          targetFormat: target,
          status: 'waiting',
          progress: 0,
          phase: undefined,
          error: undefined,
          results: [],
        };
      })
    );
  };

  const removeJob = (id: string) => {
    setJobs((prev) => {
      const target = prev.find((j) => j.id === id);
      target?.results.forEach((r) => {
        safeRevokeUrl(r.url);
        trackedUrlsRef.current.delete(r.url);
      });
      return prev.filter((j) => j.id !== id);
    });
  };

  const clearAll = () => {
    jobs.forEach((j) =>
      j.results.forEach((r) => {
        safeRevokeUrl(r.url);
        trackedUrlsRef.current.delete(r.url);
      })
    );
    setJobs([]);
    setUploadError(null);
    resetHighlight();
  };

  const runConversion = async (targetIds: string[]) => {
    if (isProcessing || targetIds.length === 0) return;
    setIsProcessing(true);
    let succeeded = 0;

    try {
      for (const id of targetIds) {
        const current = jobs.find((j) => j.id === id);
        if (!current) continue;

        current.results.forEach((r) => {
          safeRevokeUrl(r.url);
          trackedUrlsRef.current.delete(r.url);
        });

        setJobs((prev) =>
          prev.map((j) =>
            j.id === id
              ? { ...j, status: 'processing', progress: 5, phase: 'Starting', error: undefined, results: [] }
              : j
          )
        );

        try {
          const results = await convertDocumentFile(current.file, {
            targetFormat: current.targetFormat,
            pdfScale,
            pdfQuality,
            onProgress: (pct, phase) => {
              setJobs((prev) =>
                prev.map((j) => (j.id === id ? { ...j, progress: pct, phase } : j))
              );
            },
          });

          results.forEach((r) => trackedUrlsRef.current.add(r.url));
          const totalOutSize = results.reduce((sum, r) => sum + r.size, 0);

          setJobs((prev) =>
            prev.map((j) =>
              j.id === id
                ? { ...j, status: 'completed', progress: 100, phase: 'Done', results }
                : j
            )
          );

          onAddHistory({
            originalName: current.file.name,
            sourceFormat: current.inputFormat.toUpperCase(),
            targetFormat: current.targetFormat.toUpperCase(),
            status: 'completed',
            originalSize: current.file.size,
            resultSize: totalOutSize,
            tool: 'Document Converter',
            settings: {
              route: 'documents',
              documentTargetFormat: current.targetFormat,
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
              j.id === id ? { ...j, status: 'failed', progress: 0, phase: undefined, error: msg } : j
            )
          );
          onAddHistory({
            originalName: current.file.name,
            sourceFormat: current.inputFormat.toUpperCase(),
            targetFormat: current.targetFormat.toUpperCase(),
            status: 'failed',
            originalSize: current.file.size,
            tool: 'Document Converter',
            errorMessage: msg,
            settings: {
              route: 'documents',
              documentTargetFormat: current.targetFormat,
            },
          });
        }
      }

      if (succeeded > 0) {
        onNotify(
          'success',
          succeeded === 1 ? 'Document converted' : `${succeeded} documents converted`,
          'Ready to download locally.'
        );
        triggerScroll();
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const allCompletedResults = jobs.flatMap((j) => j.results);
  const waitingIds = jobs.filter((j) => j.status === 'waiting' || j.status === 'failed').map((j) => j.id);
  const hasPdfToImageJob = jobs.some((j) => j.inputFormat === 'pdf');

  const handleDownloadAllZip = async () => {
    if (allCompletedResults.length < 2 || isZipping) return;
    setIsZipping(true);
    try {
      const artifacts: ConversionResultArtifact[] = allCompletedResults.map((r) => ({
        id: createId('doczip'),
        filename: r.filename,
        blob: r.blob,
        url: r.url,
        size: r.size,
        mimeType: r.mimeType,
        format: r.format,
      }));
      const zip = await downloadArtifactsAsZip(artifacts, 'convertly_documents.zip');
      safeRevokeUrl(zip.url);
    } catch {
      onNotify('error', 'ZIP export failed', 'Please download the converted files individually.');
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
            <span>100% local browser processing · No uploads · No limits</span>
          </div>
          <h1 className="text-[clamp(1.75rem,3.4vw,2.5rem)] font-bold tracking-[-0.036em] leading-[1.1] text-[#111113]">
            Document Converter
          </h1>
          <p className="text-[15px] text-[#5B5B63] leading-relaxed">
            Convert DOCX, TXT, HTML, RTF, and PDF documents directly in your browser using real parsing and PDF generation engines.
          </p>
        </motion.header>
      )}

      {jobs.length === 0 ? (
        <div className="space-y-6">
          <DropZone
            onFilesSelected={(files) => void addFiles(files)}
            accept={DOCUMENT_ACCEPT}
            multiple
            title="Drop documents here to convert"
            subtitle="DOCX, TXT, HTML, RTF, and PDF files are processed privately in your browser."
            formatsHint="DOCX · TXT · HTML · RTF · PDF"
            buttonLabel="Choose documents"
            invalidMessage={uploadError}
          />

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B]"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
              <p className="flex-1">{uploadError}</p>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                aria-label="Dismiss error"
                className="p-0.5 rounded hover:bg-[#FEE2E2]"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Supported conversions matrix */}
          <div className="rounded-[16px] bg-white shadow-surface overflow-hidden">
            <div className="px-5 py-3.5 border-b border-black/[0.06] bg-[#FAF9F7]/70 flex items-center justify-between gap-3">
              <h2 className="text-[13.5px] font-semibold text-[#111113]">
                Supported local conversions
              </h2>
              <span className="font-mono text-[11px] text-[#76767F]">Free · Zero uploads</span>
            </div>
            <div className="divide-y divide-black/[0.05]">
              {CONVERSION_TABLE.map((row) => (
                <div
                  key={row.from}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4 text-[13px]"
                >
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono font-semibold text-[#111113] min-w-[44px]">
                      {row.from}
                    </span>
                    <span className="text-[#888891]">→</span>
                    <span className="font-mono font-medium text-[#0057FF]">{row.to}</span>
                  </div>
                  <p className="text-[12.5px] text-[#5B5B63] sm:text-right">{row.detail}</p>
                </div>
              ))}
            </div>
            <div className="px-5 py-3.5 border-t border-black/[0.06] bg-[#FAF9F7]/60 flex items-start gap-2.5 text-[12px] text-[#5B5B63] leading-relaxed">
              <Info size={14} className="shrink-0 mt-0.5 text-[#76767F]" />
              <p>
                <strong className="text-[#111113]">Honest limitations:</strong>{' '}
                Browser DOCX-to-PDF simplifies complex Word headers, footers, footnotes, floating objects, and embedded custom fonts.
                <strong className="text-[#111113]"> PDF to DOCX</strong> and legacy binary <strong className="text-[#111113]">.doc</strong> are not offered because reliable layout reconstruction requires a server-side office engine.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-white px-4 py-3 shadow-surface">
            <div className="flex items-center gap-2.5 text-[13px]">
              <FileText size={15} className="text-[#0057FF]" />
              <span className="font-semibold text-[#111113] tabular-nums">
                {jobs.length} {jobs.length === 1 ? 'document' : 'documents'}
              </span>
              <span className="text-black/20">·</span>
              <span className="font-mono text-[12px] text-[#5B5B63] tabular-nums">
                {formatBytes(jobs.reduce((s, j) => s + j.file.size, 0))}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={addMoreRef}
                type="file"
                accept={DOCUMENT_ACCEPT}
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
              <button
                type="button"
                disabled={isProcessing || waitingIds.length === 0}
                onClick={() => void runConversion(waitingIds)}
                className="press-scale inline-flex items-center gap-2 px-4 min-h-[38px] rounded-[9px] bg-[#0057FF] text-white text-[13px] font-semibold hover:bg-[#0046D5] shadow-[0_2px_8px_rgba(0,87,255,0.22)] disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Converting...</span>
                  </>
                ) : (
                  <span>
                    Convert {waitingIds.length > 1 ? `all (${waitingIds.length})` : 'document'}
                  </span>
                )}
              </button>
            </div>
          </div>

          {hasPdfToImageJob && (
            <div className="flex flex-wrap items-center gap-4 rounded-[12px] bg-[#FAF9F7] border border-black/[0.06] px-4 py-3 text-[12.5px]">
              <span className="font-semibold text-[#111113]">PDF → Image settings:</span>
              <label className="flex items-center gap-2 text-[#5B5B63]">
                <span>Scale</span>
                <select
                  value={pdfScale}
                  onChange={(e) => setPdfScale(Number(e.target.value))}
                  className="rounded-[7px] bg-white border border-black/[0.1] px-2 py-1 font-mono text-[12px] text-[#111113]"
                >
                  <option value={1}>1×</option>
                  <option value={1.5}>1.5×</option>
                  <option value={2}>2×</option>
                  <option value={3}>3×</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-[#5B5B63]">
                <span>JPG quality</span>
                <input
                  type="range"
                  min={50}
                  max={100}
                  value={Math.round(pdfQuality * 100)}
                  onChange={(e) => setPdfQuality(Number(e.target.value) / 100)}
                  className="w-24 accent-[#0057FF]"
                />
                <span className="font-mono text-[12px] text-[#111113] tabular-nums w-9">
                  {Math.round(pdfQuality * 100)}%
                </span>
              </label>
            </div>
          )}

          {/* Document queue */}
          <div className="space-y-3">
            {jobs.map((job) => {
              const targets = getSupportedDocumentTargets(job.inputFormat);
              return (
                <div
                  key={job.id}
                  className="rounded-[16px] bg-white shadow-surface overflow-hidden"
                >
                  <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <FileFormatIcon format={job.inputFormat.toUpperCase()} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold text-[#111113] truncate">
                          {job.file.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11.5px] text-[#5B5B63] tabular-nums flex flex-wrap items-center gap-x-2">
                          <span>{job.inputFormat.toUpperCase()}</span>
                          <span className="text-black/20">·</span>
                          <span>{formatBytes(job.file.size)}</span>
                          {job.pageCount !== undefined && (
                            <>
                              <span className="text-black/20">·</span>
                              <span>
                                {job.pageCount} {job.pageCount === 1 ? 'page' : 'pages'}
                              </span>
                            </>
                          )}
                          {job.wordCount !== undefined && (
                            <>
                              <span className="text-black/20">·</span>
                              <span>{job.wordCount.toLocaleString()} words</span>
                            </>
                          )}
                        </p>
                        {job.snippet && job.status === 'waiting' && (
                          <p className="mt-2 text-[12px] text-[#76767F] line-clamp-2 leading-relaxed bg-[#FAF9F7] rounded-[8px] px-2.5 py-1.5">
                            {job.snippet}
                          </p>
                        )}
                        {job.inspectError && (
                          <p className="mt-1.5 text-[12px] text-[#B45309]">{job.inspectError}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <label className="flex items-center gap-2 text-[12.5px] text-[#5B5B63]">
                        <span>To</span>
                        <select
                          aria-label={`Output format for ${job.file.name}`}
                          value={job.targetFormat}
                          disabled={job.status === 'processing'}
                          onChange={(e) =>
                            updateJobTarget(job.id, e.target.value as DocumentOutputFormat)
                          }
                          className="rounded-[9px] bg-[#F3F2EF] border border-black/[0.08] px-3 min-h-[38px] font-mono text-[12.5px] font-semibold text-[#111113] focus:outline-none focus:ring-2 focus:ring-[#0057FF]"
                        >
                          {targets.map((t) => (
                            <option key={t} value={t}>
                              {DOCUMENT_FORMAT_LABELS[t] || t.toUpperCase()}
                            </option>
                          ))}
                        </select>
                      </label>

                      {job.status !== 'completed' && (
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => void runConversion([job.id])}
                          className="press-scale px-3 min-h-[38px] rounded-[9px] bg-[#111113] text-white text-[12.5px] font-medium hover:bg-[#0057FF] disabled:opacity-50"
                        >
                          {job.status === 'failed' ? 'Retry' : 'Convert'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={job.status === 'processing'}
                        onClick={() => removeJob(job.id)}
                        aria-label={`Remove ${job.file.name}`}
                        className="p-2 rounded-[8px] text-[#888891] hover:text-[#111113] hover:bg-black/[0.05] disabled:opacity-40"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>

                  {job.status === 'processing' && (
                    <div className="px-5 pb-4 space-y-1.5">
                      <div className="flex items-center justify-between text-[12px] text-[#5B5B63]">
                        <span>{job.phase || 'Converting locally...'}</span>
                        <span className="font-mono tabular-nums">{job.progress}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#F3F2EF] overflow-hidden">
                        <div
                          className="h-full bg-[#0057FF] transition-all duration-200 rounded-full"
                          style={{ width: `${Math.max(6, job.progress)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {job.status === 'failed' && job.error && (
                    <div className="px-5 pb-4">
                      <div className="flex items-start gap-2 rounded-[10px] bg-[#FEF2F2] border border-[#F8D7D7] px-3.5 py-2.5 text-[12.5px] text-[#991B1B]">
                        <AlertCircle size={15} className="shrink-0 mt-0.5 text-[#DC2626]" />
                        <span>{job.error}</span>
                      </div>
                    </div>
                  )}

                  {job.status === 'completed' && job.results.length > 0 && (
                    <div className="border-t border-black/[0.06] bg-[#F4FBF6]/70 px-4 sm:px-5 py-3.5 space-y-2.5">
                      {job.results.map((res, idx) => (
                        <div
                          key={`${job.id}_res_${idx}`}
                          className="flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CheckCircle2 size={16} className="text-[#16A34A] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold text-[#111113] truncate">
                                {res.filename}
                              </p>
                              <p className="font-mono text-[11.5px] text-[#5B5B63] tabular-nums">
                                {res.format} · {formatBytes(res.size)}
                                {res.pageCount && res.format === 'PDF'
                                  ? ` · ${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => downloadBlob(res.blob, res.filename)}
                            className="press-scale inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-[9px] bg-[#111113] text-white text-[12.5px] font-semibold hover:bg-[#0057FF]"
                          >
                            <Download size={14} />
                            <span>Download</span>
                          </button>
                        </div>
                      ))}

                      {job.results[0]?.notes.map((note, idx) => (
                        <p key={idx} className="flex items-start gap-1.5 text-[11.5px] text-[#5B5B63] leading-relaxed">
                          <Info size={12.5} className="shrink-0 mt-0.5 text-[#76767F]" />
                          <span>{note}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Summary download bar */}
          {allCompletedResults.length > 0 && (
            <div
              ref={downloadRef}
              className={[
                'rounded-[16px] bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 transition-all duration-300',
                downloadHighlight
                  ? 'shadow-[0_0_0_2px_#0057FF,0_12px_32px_rgba(0,87,255,0.14)]'
                  : 'shadow-surface',
              ].join(' ')}
            >
              <div className="space-y-0.5">
                <p className="text-[14px] font-semibold text-[#111113]">
                  {allCompletedResults.length === 1
                    ? 'Your converted document is ready'
                    : `${allCompletedResults.length} output files ready`}
                </p>
                <p className="text-[12.5px] text-[#5B5B63] font-mono tabular-nums">
                  Total output size: {formatBytes(allCompletedResults.reduce((s, r) => s + r.size, 0))}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {allCompletedResults.length === 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      downloadBlob(allCompletedResults[0].blob, allCompletedResults[0].filename)
                    }
                    className="press-scale inline-flex items-center gap-2 px-5 min-h-[44px] rounded-[10px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5]"
                  >
                    <Download size={15} />
                    <span>Download {allCompletedResults[0].format}</span>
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
            </div>
          )}
        </div>
      )}
    </div>
  );
};
