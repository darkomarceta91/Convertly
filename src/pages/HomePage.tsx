import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ClipboardPaste,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { CategoryCard } from '../components/CategoryCard';
import { FileFormatIcon } from '../components/FileFormatIcon';
import { FileRecognitionEvent } from '../components/FileRecognitionOverlay';
import {
  FileDecodingOverlay,
  FileDecodingState,
} from '../components/FileDecodingOverlay';
import { POPULAR_SHORTCUTS, TOOL_CATEGORIES } from '../data/catalog';
import {
  ConversionPreset,
  HistoryEntry,
  ImageOutputFormat,
  RouteId,
  RouteLaunchIntent,
} from '../types/conversion';
import {
  DetectedFileCategory,
  createId,
  formatBytes,
  isHeicFile,
  isTiffFile,
  safeRevokeUrl,
  sniffFileSignature,
} from '../utils/fileUtils';
import { createImagePreviewUrl } from '../services/imageConverter';
import { buildRecognitionEvent } from '../utils/recognition';
import {
  extractFilesFromClipboard,
  isEditableTarget,
  readImagesFromClipboardApi,
} from '../utils/clipboard';
import { buildRepeatIntent } from '../utils/historyRepeat';
import { EASE_OUT_EXPO } from '../utils/motion';

interface StagedFile {
  id: string;
  file: File;
  detectedFormat: string;
  category: DetectedFileCategory;
  previewUrl?: string;
}

interface HomePageProps {
  history: HistoryEntry[];
  onNavigate: (route: RouteId, intent?: RouteLaunchIntent) => void;
  onNavigatePath?: (path: string) => void;
  onFileDetected: (event: Omit<FileRecognitionEvent, 'id'>) => void;
}

function getSmartDefaultTarget(sourceFormat: string): ImageOutputFormat {
  const f = sourceFormat.toUpperCase();
  if (f === 'JPEG' || f === 'JPG') return 'png';
  if (f === 'PNG') return 'webp';
  if (f === 'WEBP') return 'jpeg';
  if (f === 'HEIC' || f === 'HEIF' || f === 'HIF') return 'jpeg';
  if (f === 'TIFF' || f === 'BMP' || f === 'GIF' || f === 'AVIF' || f === 'ICO') return 'png';
  return 'png';
}

export const HomePage: React.FC<HomePageProps> = ({
  history,
  onNavigate,
  onNavigatePath,
  onFileDetected,
}) => {
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [decodingState, setDecodingState] = useState<FileDecodingState | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const heroPickerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((url) => safeRevokeUrl(url));
      urls.clear();
    };
  }, []);

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setUploadError(null);

    const nonEmpty = files.filter((f) => f.size > 0);
    if (nonEmpty.length === 0) {
      setUploadError(
        'The selected file appears to be empty (0 bytes). Please choose a valid image, PDF, or ZIP archive.'
      );
      return;
    }

    // Sniff actual MIME type and file signature for every dropped file
    const sniffedResults = await Promise.all(
      nonEmpty.map(async (file) => ({
        file,
        ...(await sniffFileSignature(file)),
      }))
    );

    const unknownOnly = sniffedResults.every((r) => r.category === 'unknown');
    if (unknownOnly) {
      const sample = sniffedResults[0];
      const extLabel = sample.detectedFormat || 'unknown format';
      setUploadError(
        `Could not recognize "${sample.file.name}" (${extLabel}). Supported locally: Images, PDF, DOCX/TXT/HTML/RTF, Audio (MP3/WAV/OGG/FLAC/M4A/AAC), Video (MP4/WEBM/MOV/MKV/AVI), and ZIP.`
      );
      return;
    }

    const categories = new Set(sniffedResults.map((r) => r.category));

    // Automatic instant routing when dropped files belong to one clear category
    if (categories.size === 1) {
      const category = sniffedResults[0].category;
      const firstFormat = sniffedResults[0].detectedFormat || 'FILE';

      if (category === 'image') {
        const distinctFormats = new Set(sniffedResults.map((r) => r.detectedFormat || 'IMAGE'));
        const singleSource = distinctFormats.size === 1 ? firstFormat : 'IMAGE';
        const defaultTarget = getSmartDefaultTarget(singleSource);

        onFileDetected(
          buildRecognitionEvent({
            files,
            format: singleSource,
            subtitle: `Opening ${singleSource === 'IMAGE' ? 'image' : singleSource} conversion workspace`,
            tone: 'detected',
          })
        );
        onNavigate('images', {
          files,
          detectedSourceFormat: singleSource,
          imageTargetFormat: defaultTarget,
          timestamp: Date.now(),
        });
        return;
      }

      if (category === 'pdf') {
        const subTool = files.length > 1 ? 'merge-pdf' : 'pdf-to-images';
        onFileDetected(
          buildRecognitionEvent({
            files,
            format: 'PDF',
            subtitle: files.length > 1 ? 'Opening Merge PDF workspace' : 'Opening PDF conversion workspace',
            tone: 'detected',
          })
        );
        onNavigate('pdf', {
          files,
          pdfSubTool: subTool,
          detectedSourceFormat: 'PDF',
          timestamp: Date.now(),
        });
        return;
      }

      if (category === 'archive' && files.length === 1 && firstFormat === 'ZIP') {
        onFileDetected(
          buildRecognitionEvent({
            files,
            format: 'ZIP',
            subtitle: 'Opening Extract ZIP workspace',
            tone: 'detected',
          })
        );
        onNavigate('archives', {
          files,
          archiveSubTool: 'extract-zip',
          detectedSourceFormat: 'ZIP',
          timestamp: Date.now(),
        });
        return;
      }

      if (category === 'archive') {
        onFileDetected(
          buildRecognitionEvent({
            files,
            format: firstFormat,
            subtitle: 'Opening Archive Tools',
            tone: 'detected',
          })
        );
        onNavigate('archives', {
          files,
          archiveSubTool: 'create-zip',
          timestamp: Date.now(),
        });
        return;
      }

      if (category === 'document') {
        onFileDetected(
          buildRecognitionEvent({
            files,
            format: firstFormat,
            subtitle: 'Opening Document Converter workspace',
            tone: 'detected',
          })
        );
        onNavigate('documents', {
          files,
          detectedSourceFormat: firstFormat,
          timestamp: Date.now(),
        });
        return;
      }

      if (category === 'audio') {
        onFileDetected(
          buildRecognitionEvent({
            files,
            format: firstFormat,
            subtitle: 'Opening Audio Converter workspace',
            tone: 'detected',
          })
        );
        onNavigate('audio', {
          files,
          detectedSourceFormat: firstFormat,
          timestamp: Date.now(),
        });
        return;
      }

      if (category === 'video') {
        onFileDetected(
          buildRecognitionEvent({
            files,
            format: firstFormat,
            subtitle: 'Opening Video Converter workspace',
            tone: 'detected',
          })
        );
        onNavigate('video', {
          files,
          detectedSourceFormat: firstFormat,
          timestamp: Date.now(),
        });
        return;
      }
    }

    // Mixed file types: stage cleanly so user can route or bundle as ZIP
    const additions: StagedFile[] = [];
    try {
      for (let idx = 0; idx < sniffedResults.length; idx += 1) {
        const item = sniffedResults[idx];
        let previewUrl: string | undefined;
        if (item.category === 'image') {
          const fmt = (item.detectedFormat || 'IMAGE').toUpperCase();
          const needsLoader =
            isHeicFile(item.file) ||
            isTiffFile(item.file) ||
            ['HEIC', 'HEIF', 'HIF', 'TIFF', 'TIF'].includes(fmt);
          if (needsLoader) {
            setDecodingState({
              format: fmt,
              filename: item.file.name,
              fileSize: item.file.size,
              current: idx + 1,
              total: sniffedResults.length,
            });
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => window.setTimeout(resolve, 0));
            });
          }
          try {
            const preview = await createImagePreviewUrl(item.file);
            previewUrl = preview.url;
            previewUrlsRef.current.add(previewUrl);
          } catch {
            previewUrl = undefined;
          }
        }
        additions.push({
          id: createId('stage'),
          file: item.file,
          detectedFormat: item.detectedFormat || 'FILE',
          category: item.category,
          previewUrl,
        });
      }
    } finally {
      setDecodingState(null);
    }

    setStagedFiles((prev) => [...prev, ...additions]);
    onFileDetected(
      buildRecognitionEvent({
        files: additions.map((a) => a.file),
        format: 'FILES',
        subtitle: 'Choose a workspace below or create a ZIP',
        tone: 'mixed',
      })
    );
  };

  const removeStaged = (id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) {
        safeRevokeUrl(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((f) => f.id !== id);
    });
  };

  const clearStaged = () => {
    stagedFiles.forEach((f) => {
      if (f.previewUrl) {
        safeRevokeUrl(f.previewUrl);
        previewUrlsRef.current.delete(f.previewUrl);
      }
    });
    setStagedFiles([]);
  };

  const openStagedInTool = (
    target: RouteId,
    filterFn?: (s: StagedFile) => boolean,
    pdfSubTool?: RouteLaunchIntent['pdfSubTool'],
    archiveSubTool?: RouteLaunchIntent['archiveSubTool']
  ) => {
    const selected = filterFn ? stagedFiles.filter(filterFn) : stagedFiles;
    if (selected.length === 0) return;
    onNavigate(target, {
      files: selected.map((s) => s.file),
      detectedSourceFormat:
        selected.length === 1 || new Set(selected.map((s) => s.detectedFormat)).size === 1
          ? selected[0].detectedFormat
          : undefined,
      pdfSubTool,
      archiveSubTool,
      timestamp: Date.now(),
    });
  };

  const getPresetHref = (preset: ConversionPreset): string => {
    switch (preset.id) {
      case 'heic-to-jpg':
        return '/heic-to-jpg';
      case 'jpg-to-png':
        return '/jpg-to-png';
      case 'png-to-webp':
        return '/png-to-webp';
      case 'webp-to-jpg':
        return '/webp-to-jpg';
      case 'jpg-to-ico':
        return '/image-to-ico';
      case 'pdf-to-jpg':
        return '/pdf-to-jpg';
      case 'jpg-to-pdf':
        return '/images-to-pdf';
      case 'pdf-merge':
        return '/merge-pdf';
      case 'pdf-split':
        return '/split-pdf';
      default:
        return `/${preset.route}`;
    }
  };

  const handleShortcutClick = (e: React.MouseEvent<HTMLAnchorElement>, preset: ConversionPreset) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (onNavigatePath) {
      onNavigatePath(getPresetHref(preset));
      return;
    }
    onNavigate(preset.route, {
      imageTargetFormat: preset.imageTargetFormat,
      imageCompressFocus: preset.imageCompressMode,
      pdfSubTool: preset.pdfSubTool,
      timestamp: Date.now(),
    });
  };

  // Power user: clipboard paste (Ctrl/Cmd + V) and open picker (Ctrl/Cmd + O)
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const pasted = extractFilesFromClipboard(event);
      if (pasted.length === 0) return;
      event.preventDefault();
      void handleFilesSelected(pasted);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        heroPickerRef.current?.click();
      }
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  const lastRepeatable = history.length > 0 ? buildRepeatIntent(history[0]) : null;
  const imageCount = stagedFiles.filter((f) => f.category === 'image').length;
  const pdfCount = stagedFiles.filter((f) => f.category === 'pdf').length;

  return (
    <div className="space-y-12 sm:space-y-20 pb-12">
      {/* Hero & Universal Auto-Detect Upload Area */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: EASE_OUT_EXPO }}
      >
        <div className="max-w-2xl mb-6 sm:mb-9">
          <h1 className="text-[clamp(2rem,4.6vw,3.65rem)] font-bold tracking-[-0.042em] leading-[1.04] text-[#111113] text-balance">
            Every file. Any format. One place.
          </h1>
          <p className="mt-3 sm:mt-4 text-[15px] sm:text-[18px] leading-[1.52] text-[#5B5B63] max-w-[48ch] tracking-[-0.01em]">
            Convert your files in seconds. Simple, secure and effortless.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <input
              ref={heroPickerRef}
              type="file"
              multiple
              aria-label="Choose files to convert"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                if (picked.length > 0) void handleFilesSelected(picked);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => heroPickerRef.current?.click()}
              className="press-scale inline-flex items-center justify-center gap-2 rounded-[10px] bg-[#0057FF] px-5 min-h-[44px] text-[13.5px] font-semibold text-white shadow-[0_2px_10px_rgba(0,87,255,0.26)] hover:bg-[#0046D5] whitespace-nowrap shrink-0"
            >
              <Upload size={15} strokeWidth={2.2} />
              <span>Upload files</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('all-categories');
                el?.scrollIntoView({
                  behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                    ? 'auto'
                    : 'smooth',
                  block: 'start',
                });
              }}
              className="press-scale inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-white px-4 min-h-[44px] text-[13.5px] font-medium text-[#111113] shadow-surface hover:bg-[#F6F5F2] whitespace-nowrap shrink-0"
            >
              <span>Explore conversion tools</span>
              <ArrowDown size={14} strokeWidth={2} className="text-[#5B5B63]" />
            </button>
            {lastRepeatable && (
              <button
                type="button"
                onClick={() => onNavigate(lastRepeatable.route, lastRepeatable.intent)}
                className="press-scale inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-[#EEF4FF] px-3.5 min-h-[44px] text-[13px] font-medium text-[#0057FF] hover:bg-[#0057FF] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw size={13.5} />
                <span>Repeat last ({lastRepeatable.summary})</span>
              </button>
            )}
          </div>
        </div>

        <DropZone
          onFilesSelected={(files) => void handleFilesSelected(files)}
          title="Drop any file to detect and convert"
          subtitle="Real format detection happens instantly on your device. Paste with Ctrl/⌘ V."
          formatsHint="IMAGES · PDF · DOCX · TXT · HTML · RTF · MP3 · WAV · OGG · FLAC · MP4 · WEBM · MOV · ZIP"
          buttonLabel="Select files"
          invalidMessage={uploadError}
        />

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              void readImagesFromClipboardApi().then(({ files, error }) => {
                if (error) {
                  setUploadError(error);
                  return;
                }
                if (files.length > 0) void handleFilesSelected(files);
              });
            }}
            className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white border border-black/[0.09] text-[#111113] text-[12px] font-medium hover:bg-[#FAF9F7] shadow-control"
          >
            <ClipboardPaste size={13.5} className="text-[#0057FF]" />
            <span>Paste image from clipboard</span>
          </button>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="mt-4 flex items-start justify-between gap-3 rounded-[12px] bg-[#FEF2F2] border border-[#F8D7D7] px-4 py-3 text-[13px] text-[#991B1B] animate-fade-in"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#DC2626]" />
              <p className="leading-relaxed">{uploadError}</p>
            </div>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              aria-label="Dismiss error message"
              className="p-1 rounded-[6px] text-[#991B1B]/70 hover:text-[#991B1B] hover:bg-[#FEE2E2] shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Staged Mixed Files Tray */}
        {stagedFiles.length > 0 && (
          <div className="mt-5 rounded-[16px] bg-white shadow-surface overflow-hidden animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-black/[0.06] bg-[#FAF9F7]/70">
              <div className="flex items-center gap-2 text-[13px]">
                <span className="font-semibold text-[#111113] tabular-nums">
                  {stagedFiles.length} mixed files selected
                </span>
                <span className="text-black/20" aria-hidden="true">·</span>
                <span className="text-[#5B5B63] font-mono text-[12px] tabular-nums">
                  {formatBytes(stagedFiles.reduce((sum, f) => sum + f.file.size, 0))}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {imageCount > 0 && (
                  <button
                    type="button"
                    onClick={() => openStagedInTool('images', (s) => s.category === 'image')}
                    className="press-scale px-3 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12.5px] font-medium hover:bg-[#0046D5] whitespace-nowrap shrink-0"
                  >
                    Convert {imageCount} {imageCount === 1 ? 'image' : 'images'}
                  </button>
                )}
                {pdfCount > 0 && (
                  <button
                    type="button"
                    onClick={() => openStagedInTool('pdf', (s) => s.category === 'pdf', pdfCount > 1 ? 'merge-pdf' : 'pdf-to-images')}
                    className="press-scale px-3 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12.5px] font-medium hover:bg-[#0046D5] whitespace-nowrap shrink-0"
                  >
                    {pdfCount > 1 ? `Merge ${pdfCount} PDFs` : 'Convert PDF'}
                  </button>
                )}
                {stagedFiles.some((f) => f.category === 'document') && (
                  <button
                    type="button"
                    onClick={() => openStagedInTool('documents', (s) => s.category === 'document')}
                    className="press-scale px-3 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12.5px] font-medium hover:bg-[#0046D5] whitespace-nowrap shrink-0"
                  >
                    Convert docs
                  </button>
                )}
                {stagedFiles.some((f) => f.category === 'audio') && (
                  <button
                    type="button"
                    onClick={() => openStagedInTool('audio', (s) => s.category === 'audio')}
                    className="press-scale px-3 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12.5px] font-medium hover:bg-[#0046D5] whitespace-nowrap shrink-0"
                  >
                    Convert audio
                  </button>
                )}
                {stagedFiles.some((f) => f.category === 'video') && (
                  <button
                    type="button"
                    onClick={() => openStagedInTool('video', (s) => s.category === 'video')}
                    className="press-scale px-3 py-1.5 rounded-[8px] bg-[#0057FF] text-white text-[12.5px] font-medium hover:bg-[#0046D5] whitespace-nowrap shrink-0"
                  >
                    Convert video
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openStagedInTool('archives', undefined, undefined, 'create-zip')}
                  className="press-scale px-3 py-1.5 rounded-[8px] bg-white border border-black/[0.09] text-[#111113] text-[12.5px] font-medium hover:bg-[#F4F3F0] whitespace-nowrap shrink-0"
                >
                  Create ZIP
                </button>
                <button
                  type="button"
                  onClick={clearStaged}
                  className="p-1.5 ml-0.5 rounded-[8px] text-[#888891] hover:text-[#C62828] hover:bg-[#FEF2F2] transition-colors shrink-0"
                  title="Clear selected files"
                  aria-label="Clear selected files"
                >
                  <Trash2 size={14.5} />
                </button>
              </div>
            </div>

            <ul className="divide-y divide-black/[0.05]">
              <AnimatePresence initial={false}>
                {stagedFiles.map((item, idx) => (
                  <motion.li
                    key={item.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.14 } }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min(idx * 0.03, 0.18),
                      ease: EASE_OUT_EXPO,
                    }}
                    className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-[#FAF9F7] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {item.previewUrl ? (
                        <div className="w-10 h-10 rounded-[9px] shadow-[0_0_0_1px_rgba(0,0,0,0.08)] transparency-grid overflow-hidden shrink-0 flex items-center justify-center">
                          <img src={item.previewUrl} alt={item.file.name} className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <FileFormatIcon format={item.detectedFormat} size="sm" />
                      )}
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-[#111113] truncate">
                          {item.file.name}
                        </p>
                        <p className="text-[12px] text-[#5B5B63] font-mono tabular-nums mt-0.5">
                          {item.detectedFormat} · {formatBytes(item.file.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeStaged(item.id)}
                      aria-label={`Remove ${item.file.name}`}
                      className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-[8px] text-[#888891] hover:text-[#111113] hover:bg-black/[0.04] transition-colors shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </div>
        )}
      </motion.section>

      {/* Popular Conversion Shortcuts */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.36, delay: 0.05, ease: EASE_OUT_EXPO }}
      >
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h2 className="text-[18px] font-semibold tracking-[-0.022em] text-[#111113]">
            Popular conversions
          </h2>
          <p className="text-[12.5px] text-[#888891] hidden sm:block">
            Jump straight into a target format
          </p>
        </div>

        <div className="rounded-[16px] bg-white shadow-surface overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-black/[0.06]">
            {POPULAR_SHORTCUTS.map((preset) => (
              <a
                key={preset.id}
                href={getPresetHref(preset)}
                onClick={(e) => handleShortcutClick(e, preset)}
                className="group bg-white p-5 text-left hover:bg-[#F6F9FF] transition-colors duration-150 flex flex-col justify-between min-h-[118px]"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="font-mono text-[11px] font-medium text-[#888891] group-hover:text-[#0057FF] transition-colors tracking-[0.015em]">
                    {preset.from} → {preset.to}
                  </span>
                  <ArrowRight
                    size={13.5}
                    className="text-black/20 group-hover:text-[#0057FF] group-hover:translate-x-0.5 transition-all shrink-0"
                  />
                </div>
                <div>
                  <p className="text-[14px] font-semibold tracking-[-0.012em] text-[#111113]">
                    {preset.label}
                  </p>
                  <p className="mt-1 text-[12.5px] text-[#5B5B63] leading-snug">
                    {preset.description}
                  </p>
                </div>
              </a>
            ))}
          </div>
        </div>
      </motion.section>

      {/* All Categories */}
      <motion.section
        id="all-categories"
        className="scroll-mt-20"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, delay: 0.1, ease: EASE_OUT_EXPO }}
      >
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h2 className="text-[18px] font-semibold tracking-[-0.022em] text-[#111113]">
            All file categories
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('privacy')}
            className="text-[12.5px] font-medium text-[#0057FF] hover:text-[#0046D5] transition-colors whitespace-nowrap shrink-0"
          >
            How processing works
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 items-stretch">
          {TOOL_CATEGORIES.map((category, idx) => {
            const href = `/${category.id}`;
            return (
              <CategoryCard
                key={category.id}
                category={category}
                index={idx}
                href={href}
                onSelect={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  if (onNavigatePath) {
                    onNavigatePath(href);
                  } else {
                    onNavigate(category.id);
                  }
                }}
              />
            );
          })}
        </div>
      </motion.section>
      <FileDecodingOverlay state={decodingState} />
    </div>
  );
};
