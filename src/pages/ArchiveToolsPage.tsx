import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Download,
  Folder,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { FileFormatIcon } from '../components/FileFormatIcon';
import { FileRecognitionEvent } from '../components/FileRecognitionOverlay';
import { useScrollToDownload } from '../hooks/useScrollToDownload';
import { buildRecognitionEvent } from '../utils/recognition';
import { EASE_OUT_EXPO, SPRING_CONTROL } from '../utils/motion';
import { UNSUPPORTED_ARCHIVE_FORMATS } from '../data/catalog';
import {
  ArchiveSubTool,
  ConversionResultArtifact,
  ExtractedZipEntry,
  HistoryEntry,
  RouteLaunchIntent,
} from '../types/conversion';
import {
  FILE_SIZE_LIMITS,
  formatBytes,
  formatPercentDelta,
  safeRevokeUrl,
} from '../utils/fileUtils';
import {
  ZipInspectionReport,
  createZipArchive,
  extractSelectedZipEntries,
  inspectZipArchive,
} from '../services/archiveConverter';
import { downloadArtifact, downloadArtifactsAsZip, downloadBlob } from '../services/conversionManager';

interface ArchiveToolsPageProps {
  launchIntent: RouteLaunchIntent | null;
  onConsumeIntent: () => void;
  onAddHistory: (entry: Omit<HistoryEntry, 'id' | 'convertedAt'>) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onFileDetected: (event: Omit<FileRecognitionEvent, 'id'>) => void;
  hideHeading?: boolean;
}

export const ArchiveToolsPage: React.FC<ArchiveToolsPageProps> = ({
  launchIntent,
  onConsumeIntent,
  onAddHistory,
  onNotify,
  onFileDetected,
  hideHeading = false,
}) => {
  const [activeTab, setActiveTab] = useState<ArchiveSubTool>('create-zip');
  const [isWorking, setIsWorking] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [archiveName, setArchiveName] = useState('convertly_archive.zip');
  const [compressionLevel, setCompressionLevel] = useState(6);
  const [zipResult, setZipResult] = useState<ConversionResultArtifact | null>(null);
  const addMoreRef = useRef<HTMLInputElement | null>(null);

  const [zipSourceFile, setZipSourceFile] = useState<File | null>(null);
  const [zipReport, setZipReport] = useState<ZipInspectionReport | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [entryFilter, setEntryFilter] = useState('');
  const [extractedEntries, setExtractedEntries] = useState<ExtractedZipEntry[]>([]);

  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const {
    downloadSectionRef,
    isHighlighted: isDownloadHighlighted,
    triggerScrollToDownload,
    resetHighlight,
  } = useScrollToDownload();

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

  const handleInspectZip = useCallback(
    async (file: File, silent = false) => {
      setErrorMsg(null);
      if (file.size === 0) {
        setErrorMsg(`"${file.name}" is empty (0 bytes) and cannot be opened.`);
        return;
      }
      if (file.size > FILE_SIZE_LIMITS.archiveBytes) {
        setErrorMsg(`Archive exceeds the ${formatBytes(FILE_SIZE_LIMITS.archiveBytes)} local limit.`);
        return;
      }

      if (!silent) {
        onFileDetected(
          buildRecognitionEvent({
            files: [file],
            format: 'ZIP',
            subtitle: 'Inspecting archive contents safely',
            tone: 'detected',
          })
        );
      }

      extractedEntries.forEach((entry) => releaseUrl(entry.url));
      setExtractedEntries([]);
      setZipReport(null);
      setSelectedPaths(new Set());
      setEntryFilter('');
      setZipSourceFile(file);
      setIsWorking(true);
      setProgress(25);

      try {
        const report = await inspectZipArchive(file);
        setZipReport(report);
        // Auto-select safe, non-dangerous files only
        const safeInitial = report.entries
          .filter((e) => !e.isDirectory && !e.isSuspiciousPath && !e.isDangerousExtension)
          .map((e) => e.path);
        setSelectedPaths(new Set(safeInitial));
        setProgress(100);
        onNotify(
          'success',
          `Inspected ${report.fileCount} ${report.fileCount === 1 ? 'file' : 'files'}`,
          report.suspiciousCount > 0 || report.dangerousCount > 0
            ? 'Review flagged entries before extracting.'
            : 'Select specific files or extract the full archive.'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to read archive.';
        setErrorMsg(msg);
        setZipSourceFile(null);
        onNotify('error', 'Inspection failed', msg);
      } finally {
        setIsWorking(false);
      }
    },
    [extractedEntries, onNotify, onFileDetected, releaseUrl]
  );

  const handleExtractPaths = useCallback(
    async (paths: string[]) => {
      if (!zipSourceFile || paths.length === 0 || isWorking) return;
      setErrorMsg(null);
      setIsWorking(true);
      setProgress(0);
      extractedEntries.forEach((e) => releaseUrl(e.url));
      setExtractedEntries([]);

      try {
        const entries = await extractSelectedZipEntries(zipSourceFile, paths, (pct) => setProgress(pct));
        entries.forEach((e) => {
          if (e.url) trackedUrlsRef.current.add(e.url);
        });
        setExtractedEntries(entries);
        triggerScrollToDownload();
        onAddHistory({
          originalName: zipSourceFile.name,
          sourceFormat: 'ZIP',
          targetFormat: 'FILES',
          status: 'completed',
          originalSize: zipSourceFile.size,
          resultSize: entries.reduce((s, e) => s + e.size, 0),
          tool: 'ZIP Extract',
          settings: { route: 'archives', archiveSubTool: 'extract-zip' },
        });
        onNotify(
          'success',
          `Extracted ${entries.length} ${entries.length === 1 ? 'file' : 'files'}`,
          'Download individual items or re-bundle selected files.'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to extract selected files.';
        setErrorMsg(msg);
        onNotify('error', 'Extraction failed', msg);
      } finally {
        setIsWorking(false);
      }
    },
    [zipSourceFile, isWorking, extractedEntries, releaseUrl, triggerScrollToDownload, onAddHistory, onNotify]
  );

  useEffect(() => {
    if (!launchIntent) return;
    const sub = launchIntent.archiveSubTool || 'create-zip';
    setActiveTab(sub);
    if (launchIntent.files && launchIntent.files.length > 0) {
      if (sub === 'extract-zip') {
        void handleInspectZip(launchIntent.files[0], true);
      } else {
        setSourceFiles((prev) => [...prev, ...launchIntent.files!]);
      }
    }
    onConsumeIntent();
  }, [launchIntent, onConsumeIntent, handleInspectZip]);

  const handleCreateZip = async () => {
    if (sourceFiles.length === 0 || isWorking) return;
    setErrorMsg(null);
    const totalOrig = sourceFiles.reduce((s, f) => s + f.size, 0);
    if (totalOrig > FILE_SIZE_LIMITS.archiveBytes) {
      setErrorMsg(
        `Combined file size (${formatBytes(totalOrig)}) exceeds the ${formatBytes(FILE_SIZE_LIMITS.archiveBytes)} browser limit.`
      );
      return;
    }

    setIsWorking(true);
    setProgress(0);
    if (zipResult) releaseUrl(zipResult.url);
    setZipResult(null);

    try {
      const artifact = await createZipArchive(
        sourceFiles,
        archiveName,
        compressionLevel,
        (pct) => setProgress(pct)
      );
      trackedUrlsRef.current.add(artifact.url);
      setZipResult(artifact);
      triggerScrollToDownload();
      onAddHistory({
        originalName: `${sourceFiles.length} ${sourceFiles.length === 1 ? 'file' : 'files'}`,
        sourceFormat: 'FILES',
        targetFormat: 'ZIP',
        status: 'completed',
        originalSize: totalOrig,
        resultSize: artifact.size,
        tool: 'ZIP Create',
        settings: { route: 'archives', archiveSubTool: 'create-zip' },
      });
      onNotify('success', 'ZIP archive ready', `${artifact.filename} created successfully.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create ZIP archive.';
      setErrorMsg(msg);
      onNotify('error', 'ZIP creation failed', msg);
    } finally {
      setIsWorking(false);
    }
  };

  const totalSourceBytes = sourceFiles.reduce((s, f) => s + f.size, 0);
  const compressionProgress = `${(compressionLevel / 9) * 100}%`;

  return (
    <div className="space-y-8 pb-10">
      {!hideHeading && (
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
            Archive Tools
          </h1>
          <p className="mt-1.5 text-[15px] text-[#5B5B63] max-w-xl">
            Create compressed ZIP archives from multiple files or extract ZIP contents directly in your browser.
          </p>
        </div>
      )}

      <div className="inline-flex items-center gap-0.5 p-1 rounded-[11px] bg-[#F2F1EE]">
        {([
          ['create-zip', 'Create ZIP'],
          ['extract-zip', 'Extract ZIP'],
        ] as const).map(([id, label]) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                setErrorMsg(null);
                resetHighlight();
              }}
              className={`relative px-4 py-[7px] rounded-[8px] text-[13px] transition-colors whitespace-nowrap ${
                active
                  ? 'text-[#111113] font-semibold'
                  : 'text-[#5B5B63] font-medium hover:text-[#111113]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="archive-tab-pill"
                  transition={SPRING_CONTROL}
                  className="absolute inset-0 rounded-[8px] bg-white shadow-control"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10">{label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B]"
        >
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
          <p>{errorMsg}</p>
        </div>
      )}

      {activeTab === 'create-zip' && (
        <div className="space-y-6">
          {sourceFiles.length === 0 ? (
            <DropZone
              onFilesSelected={(files) => {
                setErrorMsg(null);
                setSourceFiles((prev) => [...prev, ...files]);
                if (files.length > 0) {
                  const firstExt = files[0].name.includes('.')
                    ? files[0].name.split('.').pop()?.toUpperCase() || 'FILE'
                    : 'FILE';
                  onFileDetected(
                    buildRecognitionEvent({
                      files,
                      format: files.length === 1 ? firstExt : 'FILES',
                      subtitle: 'Ready to bundle into a ZIP archive',
                      tone: 'detected',
                    })
                  );
                }
              }}
              title="Drop files to bundle into a ZIP archive"
              subtitle="Add any combination of documents, images, or project files."
              formatsHint="Output format: .zip (DEFLATE compression)"
              buttonLabel="Select files"
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_328px] gap-6 items-start">
              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[13.5px] font-semibold text-[#111113] tabular-nums">
                    {sourceFiles.length} {sourceFiles.length === 1 ? 'file' : 'files'} ·{' '}
                    <span className="font-mono font-normal text-[#5B5B63]">
                      {formatBytes(totalSourceBytes)}
                    </span>
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={addMoreRef}
                      type="file"
                      multiple
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0) setSourceFiles((prev) => [...prev, ...files]);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => addMoreRef.current?.click()}
                      className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white shadow-surface text-[12.5px] font-medium text-[#111113] hover:bg-[#FAF9F7]"
                    >
                      <Plus size={14} />
                      <span>Add files</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceFiles([]);
                        if (zipResult) releaseUrl(zipResult.url);
                        setZipResult(null);
                      }}
                      className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:text-[#C62828] hover:bg-[#FEF2F2]"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {zipResult && (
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
                          <span className="font-sans font-medium text-[#14532D]">{zipResult.filename}</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          <span className="font-semibold">ZIP</span>
                          <span className="text-[#15803D]/45 mx-1.5">·</span>
                          {formatBytes(zipResult.size)} ({formatPercentDelta(totalSourceBytes, zipResult.size).label})
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadArtifact(zipResult)}
                      className={[
                        'press-scale inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[9px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] whitespace-nowrap shrink-0 w-full sm:w-auto',
                        isDownloadHighlighted ? 'download-btn-highlight' : '',
                      ].join(' ')}
                    >
                      <Download size={14} />
                      <span>Download ZIP</span>
                    </button>
                  </div>
                )}

                <ul className="rounded-[16px] bg-white shadow-surface divide-y divide-black/[0.05] overflow-hidden">
                  <AnimatePresence initial={false}>
                    {sourceFiles.map((file, idx) => {
                      const ext = file.name.includes('.')
                        ? file.name.split('.').pop()?.toUpperCase() || 'FILE'
                        : 'FILE';
                      return (
                        <motion.li
                          key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.14 } }}
                          transition={{
                            duration: 0.2,
                            delay: Math.min(idx * 0.025, 0.18),
                            ease: EASE_OUT_EXPO,
                          }}
                          className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F7] transition-colors"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <FileFormatIcon format={ext} size="sm" />
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-medium text-[#111113] truncate">
                                {file.name}
                              </p>
                              <p className="text-[11.5px] font-mono text-[#5B5B63] tabular-nums">
                                {ext} · {formatBytes(file.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSourceFiles((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label={`Remove ${file.name}`}
                            className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-[7px] text-[#888891] hover:text-[#C62828] hover:bg-[#FEF2F2] transition-colors"
                          >
                            <Trash2 size={14.5} />
                          </button>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              </div>

              <aside className="rounded-[18px] bg-white shadow-surface p-6 space-y-5 lg:sticky lg:top-[80px]">
                <div>
                  <label htmlFor="zip-name" className="block text-[12.5px] font-semibold text-[#111113] mb-1.5">
                    Archive filename
                  </label>
                  <input
                    id="zip-name"
                    type="text"
                    value={archiveName}
                    onChange={(e) => setArchiveName(e.target.value)}
                    className="w-full rounded-[9px] border border-black/[0.12] px-3 py-2 text-[13px] focus:border-[#0057FF] outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label htmlFor="zip-level" className="text-[12.5px] font-semibold text-[#111113]">
                      Compression level
                    </label>
                    <span className="font-mono text-[12px] text-[#0057FF] font-semibold tabular-nums">
                      {compressionLevel === 0 ? 'Store' : `Level ${compressionLevel}`}
                    </span>
                  </div>
                  <input
                    id="zip-level"
                    type="range"
                    min={0}
                    max={9}
                    step={1}
                    value={compressionLevel}
                    style={{ '--range-progress': compressionProgress } as React.CSSProperties}
                    onChange={(e) => setCompressionLevel(Number(e.target.value))}
                    className="convertly-slider w-full"
                  />
                  <div className="flex justify-between text-[11px] text-[#888891] mt-1.5">
                    <span>Faster</span>
                    <span>Smaller</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => void handleCreateZip()}
                  className="press-scale w-full py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
                >
                  {isWorking ? `Compressing (${progress}%)...` : 'Create ZIP archive'}
                </button>
              </aside>
            </div>
          )}
        </div>
      )}

      {activeTab === 'extract-zip' && (
        <div className="space-y-6">
          {!zipSourceFile && !isWorking ? (
            <DropZone
              onFilesSelected={(files) => void handleInspectZip(files[0])}
              accept=".zip,application/zip,application/x-zip-compressed"
              multiple={false}
              title="Drop a ZIP archive to preview and extract"
              subtitle="Inspect contained filenames, sizes, and safety warnings before extracting. Zero uploads."
              formatsHint="Supported locally: .zip (safe inspection enabled)"
              buttonLabel="Select ZIP file"
            />
          ) : isWorking ? (
            <div className="rounded-[16px] bg-white shadow-surface p-12 text-center space-y-3">
              <Loader2 size={22} className="animate-spin text-[#0057FF] mx-auto" />
              <p className="text-[14px] font-medium text-[#111113] tabular-nums">
                Processing archive · {progress}%
              </p>
              <div className="max-w-xs mx-auto h-[4px] rounded-full bg-black/[0.06] overflow-hidden">
                <div
                  className="h-full w-full origin-left progress-bar-active rounded-full transition-transform duration-150 will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.06, Math.min(1, progress / 100))})` }}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4 animate-fade-in">
              <div className="rounded-[16px] bg-white shadow-surface px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-[14px] font-semibold text-[#111113]">
                    {zipSourceFile?.name}
                  </p>
                  <p className="text-[12px] font-mono text-[#5B5B63] tabular-nums mt-0.5">
                    {zipReport ? `${zipReport.fileCount} files · ${zipReport.directoryCount} folders · ` : ''}
                    Compressed {formatBytes(zipSourceFile?.size || 0)}
                    {zipReport && zipReport.totalUncompressedBytes > 0
                      ? ` · Expanded ~${formatBytes(zipReport.totalUncompressedBytes)}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    extractedEntries.forEach((e) => releaseUrl(e.url));
                    setExtractedEntries([]);
                    setZipReport(null);
                    setSelectedPaths(new Set());
                    setZipSourceFile(null);
                  }}
                  className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:bg-black/[0.04]"
                >
                  Open another ZIP
                </button>
              </div>

              {/* Safety warnings if flagged */}
              {zipReport && (zipReport.suspiciousCount > 0 || zipReport.dangerousCount > 0 || zipReport.zipBombWarning) && (
                <div className="rounded-[12px] bg-[#FFFBEB] border border-[#FDE68A] px-4 py-3 text-[12.5px] text-[#92400E] flex items-start gap-2.5">
                  <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#D97706]" />
                  <div className="space-y-1">
                    {zipReport.suspiciousCount > 0 && (
                      <p>
                        <strong>{zipReport.suspiciousCount}</strong> path traversal {zipReport.suspiciousCount === 1 ? 'entry' : 'entries'} blocked from extraction.
                      </p>
                    )}
                    {zipReport.dangerousCount > 0 && (
                      <p>
                        <strong>{zipReport.dangerousCount}</strong> executable/script {zipReport.dangerousCount === 1 ? 'file' : 'files'} unchecked by default. Extract only if you trust the source.
                      </p>
                    )}
                    {zipReport.zipBombWarning && (
                      <p>
                        High compression ratio or large expanded size detected. Extract selectively to protect device memory.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Extracted Ready Banner */}
              {extractedEntries.length > 0 && (
                <div
                  ref={downloadSectionRef}
                  className={[
                    'scroll-mt-24 scroll-mb-24 rounded-[14px] bg-[#F2FBF5] border border-[#C6EED2] px-5 py-4 space-y-3',
                    isDownloadHighlighted ? 'download-card-highlight' : '',
                  ].join(' ')}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 size={18} className="text-[#16A34A] shrink-0" />
                      <p className="text-[13.5px] font-semibold text-[#14532D]">
                        Extracted {extractedEntries.length} {extractedEntries.length === 1 ? 'file' : 'files'}
                      </p>
                    </div>
                    {extractedEntries.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const artifacts: ConversionResultArtifact[] = extractedEntries
                            .filter((e) => Boolean(e.blob))
                            .map((e) => ({
                              id: e.id,
                              filename: e.name,
                              blob: e.blob!,
                              url: e.url || '',
                              size: e.size,
                              mimeType: e.mimeType,
                              format: e.extension,
                            }));
                          void downloadArtifactsAsZip(artifacts, 'extracted_selected.zip').then((z) =>
                            safeRevokeUrl(z.url)
                          );
                        }}
                        className="press-scale inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[8px] bg-[#15803D] text-white text-[12px] font-semibold hover:bg-[#166534]"
                      >
                        <Archive size={13.5} />
                        <span>Download selected as ZIP</span>
                      </button>
                    )}
                  </div>

                  <ul className="divide-y divide-[#16A34A]/15 rounded-[10px] bg-white/80 overflow-hidden">
                    {extractedEntries.map((entry) => (
                      <li key={entry.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-2.5">
                          <FileFormatIcon format={entry.extension} size="sm" />
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[#111113] truncate">{entry.name}</p>
                            <p className="text-[11px] font-mono text-[#5B5B63] tabular-nums">
                              {entry.extension} · {formatBytes(entry.size)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => entry.blob && downloadBlob(entry.blob, entry.name)}
                          className="press-scale inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-[#EEF4FF] text-[#0057FF] text-[12px] font-medium hover:bg-[#0057FF] hover:text-white transition-colors shrink-0"
                        >
                          <Download size={12.5} />
                          <span>Save</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview Table with Checkboxes & Selective Controls */}
              {zipReport && zipReport.entries.length > 0 ? (() => {
                const needle = entryFilter.trim().toLowerCase();
                const visibleEntries = needle
                  ? zipReport.entries.filter((e) => e.path.toLowerCase().includes(needle))
                  : zipReport.entries;
                const safeFilePaths = zipReport.entries
                  .filter((e) => !e.isDirectory && !e.isSuspiciousPath)
                  .map((e) => e.path);
                const safeCleanPaths = zipReport.entries
                  .filter((e) => !e.isDirectory && !e.isSuspiciousPath && !e.isDangerousExtension)
                  .map((e) => e.path);

                return (
                  <div className="rounded-[16px] bg-white shadow-surface overflow-hidden">
                    <div className="px-4 py-3 border-b border-black/[0.06] bg-[#FAF9F7]/70 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="relative flex-1 min-w-[180px] max-w-xs">
                        <Search size={13.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#888891]" />
                        <input
                          type="text"
                          value={entryFilter}
                          onChange={(e) => setEntryFilter(e.target.value)}
                          placeholder="Filter files..."
                          aria-label="Filter files inside ZIP"
                          className="w-full rounded-[8px] border border-black/[0.1] bg-white pl-8 pr-3 py-1.5 text-[12.5px] outline-none focus:border-[#0057FF]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedPaths(new Set(safeCleanPaths))}
                          className="px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-medium text-[#5B5B63] hover:bg-black/[0.05]"
                        >
                          Select safe ({safeCleanPaths.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedPaths(new Set())}
                          className="px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-medium text-[#5B5B63] hover:bg-black/[0.05]"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          disabled={selectedPaths.size === 0}
                          onClick={() => void handleExtractPaths(Array.from(selectedPaths))}
                          className="press-scale px-3.5 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12px] font-semibold hover:bg-[#0046D5] disabled:opacity-50"
                        >
                          Extract selected ({selectedPaths.size})
                        </button>
                        <button
                          type="button"
                          disabled={safeFilePaths.length === 0}
                          onClick={() => void handleExtractPaths(safeFilePaths)}
                          className="press-scale px-3 py-1.5 rounded-[8px] bg-[#F2F1EE] text-[#111113] text-[12px] font-medium hover:bg-[#E6E5E0] disabled:opacity-50"
                        >
                          Extract all safe
                        </button>
                      </div>
                    </div>

                    <ul className="divide-y divide-black/[0.05] max-h-[420px] overflow-y-auto">
                      {visibleEntries.map((entry) => {
                        const checked = selectedPaths.has(entry.path);
                        const blocked = Boolean(entry.isSuspiciousPath);
                        return (
                          <li
                            key={entry.id}
                            className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                              blocked ? 'bg-[#FEF2F2]/50 opacity-75' : 'hover:bg-[#FAF9F7]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {!entry.isDirectory ? (
                                <button
                                  type="button"
                                  disabled={blocked}
                                  aria-pressed={checked}
                                  aria-label={`Select ${entry.path}`}
                                  onClick={() => {
                                    setSelectedPaths((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(entry.path)) next.delete(entry.path);
                                      else next.add(entry.path);
                                      return next;
                                    });
                                  }}
                                  className={[
                                    'w-[18px] h-[18px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors',
                                    blocked
                                      ? 'border border-[#FCA5A5] bg-[#FEE2E2] cursor-not-allowed'
                                      : checked
                                      ? 'bg-[#0057FF] text-white'
                                      : 'border border-black/[0.2] bg-white',
                                  ].join(' ')}
                                >
                                  {checked && !blocked && <Check size={12} strokeWidth={3} />}
                                </button>
                              ) : (
                                <span className="w-[18px] shrink-0" aria-hidden="true" />
                              )}

                              {entry.isDirectory ? (
                                <div className="w-7 h-8 rounded-[6px] bg-[#F2F1EE] text-[#5B5B63] flex items-center justify-center shrink-0">
                                  <Folder size={14} />
                                </div>
                              ) : (
                                <FileFormatIcon format={entry.extension} size="sm" />
                              )}

                              <div className="min-w-0">
                                <p className="text-[13px] font-medium text-[#111113] truncate">
                                  {entry.path}
                                </p>
                                <p className="text-[11px] font-mono text-[#5B5B63] tabular-nums">
                                  {entry.isDirectory
                                    ? 'Folder'
                                    : `${entry.extension} · ${entry.size > 0 ? formatBytes(entry.size) : 'Unknown size'}${
                                        entry.compressedSize && entry.compressedSize > 0
                                          ? ` (${formatBytes(entry.compressedSize)} zipped)`
                                          : ''
                                      }`}
                                </p>
                                {entry.warningReason && (
                                  <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[#B45309]">
                                    <AlertTriangle size={11} className="shrink-0" />
                                    <span>{entry.warningReason}</span>
                                  </p>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })() : (
                <div className="rounded-[16px] bg-white shadow-surface p-8 text-center text-[13.5px] text-[#5B5B63]">
                  This ZIP archive contains no previewable files.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="pt-5 border-t border-black/[0.06]">
        <p className="text-[12.5px] text-[#888891] leading-relaxed">
          <span className="font-semibold text-[#5B5B63]">Unsupported archive formats:</span>{' '}
          {UNSUPPORTED_ARCHIVE_FORMATS.join(', ')} are not currently decoded locally in the browser. Only standard unencrypted .zip archives are supported.
        </p>
      </div>
    </div>
  );
};
