import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { FileFormatIcon } from '../components/FileFormatIcon';
import { FileRecognitionEvent } from '../components/FileRecognitionOverlay';
import { SmartAssistantCard } from '../components/SmartAssistantCard';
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
  createId,
  FILE_SIZE_LIMITS,
  formatBytes,
  formatPercentDelta,
  getExtension,
  safeRevokeUrl,
} from '../utils/fileUtils';
import {
  ZIP_SAFETY_LIMITS,
  ZipInspectionReport,
  createZipArchive,
  extractSelectedZipEntries,
  inspectZipArchive,
  isAbortError,
} from '../services/archiveConverter';
import {
  ARCHIVE_CREATE_GOALS,
  ARCHIVE_INSPECT_GOALS,
  ArchiveAssistantPatch,
  SmartAssistantRecommendation,
  getArchiveCreateRecommendation,
  getArchiveInspectRecommendation,
} from '../services/smartAssistant/index';
import { downloadArtifact, downloadArtifactsAsZip, downloadBlob } from '../services/conversionManager';

type EntrySortField = 'name' | 'size' | 'type';

interface QueuedArchiveFile {
  id: string;
  file: File;
  relativePath: string;
}

interface TreeNode {
  key: string; // full normalized folder path (no trailing slash) or entry path
  name: string;
  isFolder: boolean;
  entry?: ExtractedZipEntry;
  children: TreeNode[];
  safeFilePaths: string[]; // all non-blocked, non-oversized file paths under this node
  totalBytes: number;
}

const ALREADY_COMPRESSED_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'heic', 'heif',
  'mp4', 'mov', 'webm', 'mkv', 'mp3', 'aac', 'm4a', 'ogg', 'flac',
  'zip', 'gz', '7z', 'rar', 'pdf', 'docx', 'xlsx', 'pptx',
]);

function getRelativePath(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return rel && rel.trim().length > 0 ? rel : file.name;
}

function buildZipTree(
  entries: ExtractedZipEntry[],
  sortField: EntrySortField
): { roots: TreeNode[]; allFolderKeys: string[] } {
  const folderMap = new Map<string, TreeNode>();
  const allFolderKeys: string[] = [];
  const rootChildren: TreeNode[] = [];

  const ensureFolder = (folderPath: string): TreeNode => {
    const clean = folderPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    const existing = folderMap.get(clean);
    if (existing) return existing;

    const parts = clean.split('/').filter(Boolean);
    const name = parts[parts.length - 1] || clean;
    const node: TreeNode = {
      key: clean,
      name,
      isFolder: true,
      children: [],
      safeFilePaths: [],
      totalBytes: 0,
    };
    folderMap.set(clean, node);
    allFolderKeys.push(clean);

    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      if (!parent.children.some((c) => c.isFolder && c.key === node.key)) {
        parent.children.push(node);
      }
    } else {
      rootChildren.push(node);
    }
    return node;
  };

  for (const entry of entries) {
    // Keep unsafe/blocked entries visible at root level so users can clearly see them
    if (entry.isSuspiciousPath) {
      rootChildren.push({
        key: entry.id,
        name: entry.path,
        isFolder: entry.isDirectory,
        entry,
        children: [],
        safeFilePaths: [],
        totalBytes: entry.size,
      });
      continue;
    }

    const norm = entry.path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    if (entry.isDirectory) {
      if (norm) ensureFolder(norm);
      continue;
    }

    const parts = norm.split('/').filter(Boolean);
    const fileNode: TreeNode = {
      key: entry.id,
      name: entry.name,
      isFolder: false,
      entry,
      children: [],
      safeFilePaths: !entry.isOversized ? [entry.path] : [],
      totalBytes: entry.size,
    };

    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      parent.children.push(fileNode);
    } else {
      rootChildren.push(fileNode);
    }
  }

  const finalize = (node: TreeNode): void => {
    if (!node.isFolder) return;
    let total = 0;
    const safePaths: string[] = [];
    for (const child of node.children) {
      finalize(child);
      total += child.totalBytes;
      safePaths.push(...child.safeFilePaths);
    }
    node.totalBytes = total;
    node.safeFilePaths = safePaths;
    node.children.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      if (!a.isFolder && !b.isFolder) {
        if (sortField === 'size') return b.totalBytes - a.totalBytes || a.name.localeCompare(b.name);
        if (sortField === 'type') {
          const extA = a.entry?.extension || '';
          const extB = b.entry?.extension || '';
          return extA.localeCompare(extB) || a.name.localeCompare(b.name);
        }
      }
      return a.name.localeCompare(b.name);
    });
  };

  for (const root of rootChildren) finalize(root);
  rootChildren.sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    if (!a.isFolder && !b.isFolder) {
      if (sortField === 'size') return b.totalBytes - a.totalBytes || a.name.localeCompare(b.name);
      if (sortField === 'type') {
        const extA = a.entry?.extension || '';
        const extB = b.entry?.extension || '';
        return extA.localeCompare(extB) || a.name.localeCompare(b.name);
      }
    }
    return a.name.localeCompare(b.name);
  });

  return { roots: rootChildren, allFolderKeys };
}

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
  const [workingLabel, setWorkingLabel] = useState('Processing archive');
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sourceItems, setSourceItems] = useState<QueuedArchiveFile[]>([]);
  const [archiveName, setArchiveName] = useState('convertly_archive.zip');
  const [compressionLevel, setCompressionLevel] = useState(6);
  const [zipResult, setZipResult] = useState<ConversionResultArtifact | null>(null);
  const [createGoal, setCreateGoal] = useState('create-zip');
  const addMoreRef = useRef<HTMLInputElement | null>(null);
  const addFolderRef = useRef<HTMLInputElement | null>(null);

  const [zipSourceFile, setZipSourceFile] = useState<File | null>(null);
  const [zipReport, setZipReport] = useState<ZipInspectionReport | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [entryFilter, setEntryFilter] = useState('');
  const [sortField, setSortField] = useState<EntrySortField>('name');
  const [extractedEntries, setExtractedEntries] = useState<ExtractedZipEntry[]>([]);
  const [inspectGoal, setInspectGoal] = useState('inspect');
  const inspectorRef = useRef<HTMLDivElement | null>(null);

  const trackedUrlsRef = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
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
      abortRef.current?.abort();
      abortRef.current = null;
      urls.forEach((u) => safeRevokeUrl(u));
      urls.clear();
    };
  }, []);

  const handleCancelOperation = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const appendFiles = useCallback((files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg(null);
    setSourceItems((prev) => [
      ...prev,
      ...files.map((file) => ({
        id: createId('qfile'),
        file,
        relativePath: getRelativePath(file),
      })),
    ]);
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

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      extractedEntries.forEach((entry) => releaseUrl(entry.url));
      setExtractedEntries([]);
      setZipReport(null);
      setSelectedPaths(new Set());
      setExpandedFolders(new Set());
      setEntryFilter('');
      setZipSourceFile(file);
      setWorkingLabel('Inspecting archive');
      setIsWorking(true);
      setProgress(25);

      try {
        const report = await inspectZipArchive(file, { signal: controller.signal });
        setZipReport(report);
        // Auto-select safe, non-dangerous, non-oversized files only
        const safeInitial = report.entries
          .filter(
            (e) =>
              !e.isDirectory &&
              !e.isSuspiciousPath &&
              !e.isDangerousExtension &&
              !e.isOversized
          )
          .map((e) => e.path);
        setSelectedPaths(new Set(safeInitial));

        // Expand top-level folders by default so users see structure immediately
        const topFolders = new Set<string>();
        for (const entry of report.entries) {
          if (entry.isSuspiciousPath) continue;
          const parts = entry.path.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
          if (parts.length > 1 || entry.isDirectory) {
            topFolders.add(parts[0]);
          }
        }
        setExpandedFolders(topFolders);

        setProgress(100);
        const flagged =
          report.suspiciousCount > 0 ||
          report.dangerousCount > 0 ||
          report.oversizedCount > 0 ||
          report.duplicateCount > 0;
        onNotify(
          flagged ? 'warning' : 'success',
          `Inspected ${report.fileCount} ${report.fileCount === 1 ? 'file' : 'files'}`,
          flagged
            ? 'Review flagged or blocked entries before extracting.'
            : 'Select specific files or extract the full archive.'
        );
      } catch (err) {
        if (isAbortError(err)) {
          setZipSourceFile(null);
          onNotify('info', 'Inspection cancelled', 'Ready to open another ZIP archive.');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to read archive.';
          setErrorMsg(msg);
          setZipSourceFile(null);
          onNotify('error', 'Inspection failed', msg);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setIsWorking(false);
      }
    },
    [extractedEntries, onNotify, onFileDetected, releaseUrl]
  );

  const handleExtractPaths = useCallback(
    async (paths: string[]) => {
      if (!zipSourceFile || paths.length === 0 || isWorking) return;
      setErrorMsg(null);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setWorkingLabel('Extracting selected files');
      setIsWorking(true);
      setProgress(0);
      extractedEntries.forEach((e) => releaseUrl(e.url));
      setExtractedEntries([]);

      try {
        const entries = await extractSelectedZipEntries(
          zipSourceFile,
          paths,
          (pct) => setProgress(pct),
          { signal: controller.signal }
        );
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
        if (isAbortError(err)) {
          onNotify('info', 'Extraction cancelled', 'No partial files were kept in memory.');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to extract selected files.';
          setErrorMsg(msg);
          onNotify('error', 'Extraction failed', msg);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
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
        appendFiles(launchIntent.files);
      }
    }
    onConsumeIntent();
  }, [launchIntent, onConsumeIntent, handleInspectZip, appendFiles]);

  const handleCreateZip = async () => {
    if (sourceItems.length === 0 || isWorking) return;
    setErrorMsg(null);
    const totalOrig = sourceItems.reduce((s, item) => s + item.file.size, 0);
    if (totalOrig > ZIP_SAFETY_LIMITS.maxUncompressedBytes) {
      setErrorMsg(
        `Combined file size (${formatBytes(totalOrig)}) exceeds the ${formatBytes(ZIP_SAFETY_LIMITS.maxUncompressedBytes)} browser limit.`
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setWorkingLabel('Compressing ZIP archive');
    setIsWorking(true);
    setProgress(0);
    if (zipResult) releaseUrl(zipResult.url);
    setZipResult(null);

    try {
      const artifact = await createZipArchive(
        sourceItems.map((i) => i.file),
        archiveName,
        compressionLevel,
        (pct) => setProgress(pct),
        {
          signal: controller.signal,
          relativePaths: sourceItems.map((i) => i.relativePath),
        }
      );
      trackedUrlsRef.current.add(artifact.url);
      setZipResult(artifact);
      triggerScrollToDownload();
      onAddHistory({
        originalName: `${sourceItems.length} ${sourceItems.length === 1 ? 'file' : 'files'}`,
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
      if (isAbortError(err)) {
        onNotify('info', 'ZIP creation cancelled', 'Your queued files are still ready.');
      } else {
        const msg = err instanceof Error ? err.message : 'Could not create ZIP archive.';
        setErrorMsg(msg);
        onNotify('error', 'ZIP creation failed', msg);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setIsWorking(false);
    }
  };

  const totalSourceBytes = useMemo(
    () => sourceItems.reduce((s, item) => s + item.file.size, 0),
    [sourceItems]
  );

  const hasMostlyCompressed = useMemo(() => {
    if (sourceItems.length === 0) return false;
    const compressedBytes = sourceItems.reduce((sum, item) => {
      const ext = getExtension(item.file.name);
      return ALREADY_COMPRESSED_EXTS.has(ext) ? sum + item.file.size : sum;
    }, 0);
    return totalSourceBytes > 0 && compressedBytes / totalSourceBytes >= 0.7;
  }, [sourceItems, totalSourceBytes]);

  const createRec = useMemo(
    () =>
      getArchiveCreateRecommendation(
        sourceItems.length,
        totalSourceBytes,
        createGoal,
        hasMostlyCompressed
      ),
    [sourceItems.length, totalSourceBytes, createGoal, hasMostlyCompressed]
  );

  const inspectRec = useMemo(
    () =>
      zipReport
        ? getArchiveInspectRecommendation(
            {
              fileCount: zipReport.fileCount,
              directoryCount: zipReport.directoryCount,
              suspiciousCount: zipReport.suspiciousCount,
              dangerousCount: zipReport.dangerousCount,
              oversizedCount: zipReport.oversizedCount,
              duplicateCount: zipReport.duplicateCount,
              zipBombWarning: zipReport.zipBombWarning,
              totalUncompressedBytes: zipReport.totalUncompressedBytes,
              selectedCount: selectedPaths.size,
            },
            inspectGoal
          )
        : null,
    [zipReport, selectedPaths.size, inspectGoal]
  );

  const handleUseCreateRec = (rec: SmartAssistantRecommendation<ArchiveAssistantPatch>) => {
    if (typeof rec.patch?.compressionLevel === 'number') {
      setCompressionLevel(rec.patch.compressionLevel);
      onNotify(
        'info',
        'Compression level updated',
        rec.patch.compressionLevel === 0
          ? 'Set to Store mode (level 0) for instant packaging.'
          : `Set to DEFLATE level ${rec.patch.compressionLevel}.`
      );
    }
  };

  const handleUseInspectRec = (rec: SmartAssistantRecommendation<ArchiveAssistantPatch>) => {
    if (!zipReport) return;
    if (rec.patch?.action === 'extract-all') {
      const safeAll = zipReport.entries
        .filter((e) => !e.isDirectory && !e.isSuspiciousPath && !e.isOversized)
        .map((e) => e.path);
      void handleExtractPaths(safeAll);
    } else if (rec.patch?.action === 'extract-selected') {
      if (selectedPaths.size > 0) {
        void handleExtractPaths(Array.from(selectedPaths));
      } else {
        inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const compressionProgress = `${(compressionLevel / 9) * 100}%`;

  const visibleZipEntries = useMemo(() => {
    if (!zipReport) return [];
    const needle = entryFilter.trim().toLowerCase();
    if (!needle) return zipReport.entries;
    return zipReport.entries.filter(
      (e) =>
        e.path.toLowerCase().includes(needle) ||
        e.extension.toLowerCase().includes(needle)
    );
  }, [zipReport, entryFilter]);

  const { roots: treeRoots, allFolderKeys } = useMemo(
    () => buildZipTree(visibleZipEntries, sortField),
    [visibleZipEntries, sortField]
  );

  const safeAllPaths = useMemo(
    () =>
      zipReport
        ? zipReport.entries
            .filter((e) => !e.isDirectory && !e.isSuspiciousPath && !e.isOversized)
            .map((e) => e.path)
        : [],
    [zipReport]
  );

  const safeCleanPaths = useMemo(
    () =>
      zipReport
        ? zipReport.entries
            .filter(
              (e) =>
                !e.isDirectory &&
                !e.isSuspiciousPath &&
                !e.isOversized &&
                !e.isDangerousExtension
            )
            .map((e) => e.path)
        : [],
    [zipReport]
  );

  const toggleFolderExpanded = (folderKey: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderKey)) next.delete(folderKey);
      else next.add(folderKey);
      return next;
    });
  };

  const toggleFolderSelection = (safePathsInFolder: string[]) => {
    if (safePathsInFolder.length === 0) return;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      const allSelected = safePathsInFolder.every((p) => next.has(p));
      if (allSelected) {
        safePathsInFolder.forEach((p) => next.delete(p));
      } else {
        safePathsInFolder.forEach((p) => next.add(p));
      }
      return next;
    });
  };

  const toggleSingleEntry = (entryPath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(entryPath)) next.delete(entryPath);
      else next.add(entryPath);
      return next;
    });
  };

  const renderTreeNodes = (nodes: TreeNode[], depth = 0): React.ReactNode => {
    const isSearching = entryFilter.trim().length > 0;
    return nodes.map((node) => {
      const padLeft = Math.min(depth * 18, 90) + 16;

      if (node.isFolder && !node.entry) {
        const isExpanded = isSearching || expandedFolders.has(node.key);
        const totalSafe = node.safeFilePaths.length;
        const selectedInFolder = node.safeFilePaths.filter((p) => selectedPaths.has(p)).length;
        const allChecked = totalSafe > 0 && selectedInFolder === totalSafe;
        const someChecked = selectedInFolder > 0 && selectedInFolder < totalSafe;

        return (
          <React.Fragment key={`folder:${node.key}`}>
            <li
              className="py-2.5 pr-4 flex items-center justify-between gap-2.5 hover:bg-[#FAF9F7] transition-colors"
              style={{ paddingLeft: `${padLeft}px` }}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  disabled={totalSafe === 0}
                  aria-label={`Select folder ${node.name}`}
                  aria-pressed={allChecked}
                  onClick={() => toggleFolderSelection(node.safeFilePaths)}
                  className={[
                    'w-[18px] h-[18px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors',
                    totalSafe === 0
                      ? 'border border-black/[0.08] bg-black/[0.03] cursor-not-allowed'
                      : allChecked || someChecked
                      ? 'bg-[#0057FF] text-white'
                      : 'border border-black/[0.2] bg-white',
                  ].join(' ')}
                >
                  {allChecked && <Check size={12} strokeWidth={3} />}
                  {someChecked && !allChecked && <Minus size={12} strokeWidth={3} />}
                </button>

                <button
                  type="button"
                  onClick={() => toggleFolderExpanded(node.key)}
                  aria-expanded={isExpanded}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left"
                >
                  {isExpanded ? (
                    <ChevronDown size={14} className="text-[#888891] shrink-0" />
                  ) : (
                    <ChevronRight size={14} className="text-[#888891] shrink-0" />
                  )}
                  <div className="w-7 h-7 rounded-[6px] bg-[#F2F1EE] text-[#5B5B63] flex items-center justify-center shrink-0">
                    {isExpanded ? <FolderOpen size={14} /> : <Folder size={14} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-[#111113] truncate">
                      {node.name}
                    </p>
                    <p className="text-[11px] font-mono text-[#76767F] tabular-nums">
                      {totalSafe} {totalSafe === 1 ? 'file' : 'files'}
                      {node.totalBytes > 0 ? ` · ${formatBytes(node.totalBytes)}` : ''}
                    </p>
                  </div>
                </button>
              </div>
            </li>
            {isExpanded && node.children.length > 0 && renderTreeNodes(node.children, depth + 1)}
          </React.Fragment>
        );
      }

      const entry = node.entry!;
      const checked = selectedPaths.has(entry.path);
      const blocked = Boolean(entry.isSuspiciousPath || entry.isOversized);

      return (
        <li
          key={entry.id}
          className={`py-2.5 pr-4 flex items-center justify-between gap-3 transition-colors ${
            blocked ? 'bg-[#FEF2F2]/60' : 'hover:bg-[#FAF9F7]'
          }`}
          style={{ paddingLeft: `${padLeft + (entry.isSuspiciousPath ? 0 : 20)}px` }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {!entry.isDirectory ? (
              <button
                type="button"
                disabled={blocked}
                aria-pressed={checked}
                aria-label={`Select ${entry.path}`}
                onClick={() => toggleSingleEntry(entry.path)}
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
                {blocked && <X size={11} className="text-[#DC2626]" strokeWidth={2.5} />}
              </button>
            ) : (
              <span className="w-[18px] shrink-0" aria-hidden="true" />
            )}

            {entry.isDirectory ? (
              <div className="w-7 h-8 rounded-[6px] bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0">
                <Folder size={14} />
              </div>
            ) : (
              <FileFormatIcon format={entry.extension} size="sm" />
            )}

            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[#111113] truncate" title={entry.isSuspiciousPath ? (entry.name.length >= entry.path.length ? entry.name : entry.path) : entry.path}>
                {entry.isSuspiciousPath
                  ? (entry.name.length >= entry.path.length ? entry.name : entry.path).replace(/\0/g, '\\0')
                  : entry.name}
              </p>
              <p className="text-[11px] font-mono text-[#5B5B63] tabular-nums">
                {entry.isDirectory
                  ? 'Folder (blocked)'
                  : `${entry.extension} · ${entry.size > 0 ? formatBytes(entry.size) : '0 B'}${
                      entry.compressedSize && entry.compressedSize > 0
                        ? ` (${formatBytes(entry.compressedSize)} zipped${
                            entry.compressionRatio && entry.compressionRatio > 1
                              ? ` · ${entry.compressionRatio}:1`
                              : ''
                          })`
                        : ''
                    }`}
              </p>
              {entry.warningReason && (
                <p
                  className={`mt-0.5 inline-flex items-center gap-1 text-[11px] ${
                    blocked ? 'text-[#B91C1C] font-medium' : 'text-[#B45309]'
                  }`}
                >
                  <AlertTriangle size={11} className="shrink-0" />
                  <span className="break-words">{entry.warningReason}</span>
                </p>
              )}
            </div>
          </div>
        </li>
      );
    });
  };

  return (
    <div className="space-y-8 pb-10">
      {!hideHeading && (
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
            Archive Tools
          </h1>
          <p className="mt-1.5 text-[15px] text-[#5B5B63] max-w-xl">
            Inspect ZIP archives, extract selected files or folders, and create compressed ZIP bundles locally in your browser.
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
          <p className="break-words min-w-0">{errorMsg}</p>
        </div>
      )}

      {activeTab === 'create-zip' && (
        <div className="space-y-6">
          {sourceItems.length === 0 ? (
            <div className="space-y-3">
              <DropZone
                onFilesSelected={(files) => {
                  appendFiles(files);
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
                subtitle="Add any combination of documents, images, or project files. Preserves Unicode filenames."
                formatsHint="Output format: .zip (DEFLATE or Store)"
                buttonLabel="Select files"
              />
              <div className="flex items-center justify-center">
                <input
                  ref={addFolderRef}
                  type="file"
                  multiple
                  {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    if (files.length > 0) {
                      appendFiles(files);
                      onFileDetected(
                        buildRecognitionEvent({
                          files,
                          format: 'FOLDER',
                          subtitle: `Queued ${files.length} files with folder paths`,
                          tone: 'detected',
                        })
                      );
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => addFolderRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-white shadow-surface text-[12.5px] font-medium text-[#5B5B63] hover:text-[#111113] hover:bg-[#FAF9F7] transition-colors"
                >
                  <FolderPlus size={14} />
                  <span>Or add an entire folder</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {sourceItems.length >= 2 && (
                <SmartAssistantCard<ArchiveAssistantPatch>
                  goals={ARCHIVE_CREATE_GOALS}
                  selectedGoal={createGoal}
                  onSelectGoal={setCreateGoal}
                  recommendation={createRec}
                  isApplied={createRec.patch?.compressionLevel === compressionLevel}
                  onUseRecommendation={handleUseCreateRec}
                  defaultOpen={false}
                />
              )}

              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_328px] gap-6 items-start">
                <div className="space-y-4 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[13.5px] font-semibold text-[#111113] tabular-nums">
                      {sourceItems.length} {sourceItems.length === 1 ? 'file' : 'files'} ·{' '}
                      <span className="font-mono font-normal text-[#5B5B63]">
                        {formatBytes(totalSourceBytes)}
                      </span>
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={addMoreRef}
                        type="file"
                        multiple
                        onChange={(e) => {
                          appendFiles(Array.from(e.target.files || []));
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                      <input
                        ref={addFolderRef}
                        type="file"
                        multiple
                        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                        onChange={(e) => {
                          appendFiles(Array.from(e.target.files || []));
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
                        onClick={() => addFolderRef.current?.click()}
                        className="press-scale inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white shadow-surface text-[12.5px] font-medium text-[#111113] hover:bg-[#FAF9F7]"
                      >
                        <FolderPlus size={14} />
                        <span>Add folder</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSourceItems([]);
                          if (zipResult) releaseUrl(zipResult.url);
                          setZipResult(null);
                          setErrorMsg(null);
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
                      {sourceItems.map((item, idx) => {
                        const { file, relativePath } = item;
                        const ext = file.name.includes('.')
                          ? file.name.split('.').pop()?.toUpperCase() || 'FILE'
                          : 'FILE';
                        return (
                          <motion.li
                            key={item.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.14 } }}
                            transition={{
                              duration: 0.2,
                              delay: Math.min(idx * 0.02, 0.16),
                              ease: EASE_OUT_EXPO,
                            }}
                            className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F7] transition-colors"
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <FileFormatIcon format={ext} size="sm" />
                              <div className="min-w-0">
                                <p className="text-[13.5px] font-medium text-[#111113] truncate" title={relativePath}>
                                  {relativePath}
                                </p>
                                <p className="text-[11.5px] font-mono text-[#5B5B63] tabular-nums">
                                  {ext} · {formatBytes(file.size)}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSourceItems((prev) => prev.filter((q) => q.id !== item.id))}
                              aria-label={`Remove ${relativePath}`}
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

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => void handleCreateZip()}
                      className="press-scale w-full py-3 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-60 shadow-[0_1px_3px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.2)]"
                    >
                      {isWorking ? `Compressing (${progress}%)...` : 'Create ZIP archive'}
                    </button>

                    {isWorking && (
                      <button
                        type="button"
                        onClick={handleCancelOperation}
                        className="press-scale w-full py-2 rounded-[9px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0]"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-[#888891] leading-relaxed">
                    Max {ZIP_SAFETY_LIMITS.maxEntries.toLocaleString()} entries ·{' '}
                    {formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} per file ·{' '}
                    {formatBytes(ZIP_SAFETY_LIMITS.maxUncompressedBytes)} total. Processed 100% locally.
                  </p>
                </aside>
              </div>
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
              subtitle="Inspect folders, sizes, compression ratio, and safety warnings before extracting. Zero uploads."
              formatsHint="Supported locally: .zip (safe inspection enabled)"
              buttonLabel="Select ZIP file"
            />
          ) : isWorking ? (
            <div className="rounded-[16px] bg-white shadow-surface p-10 sm:p-12 text-center space-y-4">
              <Loader2 size={22} className="animate-spin text-[#0057FF] mx-auto" />
              <p className="text-[14px] font-medium text-[#111113] tabular-nums">
                {workingLabel} · {progress}%
              </p>
              <div className="max-w-xs mx-auto h-[4px] rounded-full bg-black/[0.06] overflow-hidden">
                <div
                  className="h-full w-full origin-left progress-bar-active rounded-full transition-transform duration-150 will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.06, Math.min(1, progress / 100))})` }}
                />
              </div>
              <button
                type="button"
                onClick={handleCancelOperation}
                className="press-scale inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[8px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0]"
              >
                <X size={13.5} />
                <span>Cancel</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4 animate-fade-in">
              {/* Archive Summary Card */}
              <div className="rounded-[16px] bg-white shadow-surface px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#111113] truncate">
                    {zipSourceFile?.name}
                  </p>
                  <p className="text-[12px] font-mono text-[#5B5B63] tabular-nums mt-0.5 break-words">
                    {zipReport ? `${zipReport.fileCount} files · ${zipReport.directoryCount} folders · ` : ''}
                    Compressed {formatBytes(zipSourceFile?.size || 0)}
                    {zipReport && zipReport.totalUncompressedBytes > 0
                      ? ` · Expanded ~${formatBytes(zipReport.totalUncompressedBytes)}`
                      : ''}
                    {zipReport?.overallCompressionRatio
                      ? ` · Ratio ${zipReport.overallCompressionRatio}:1`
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
                    setExpandedFolders(new Set());
                    setEntryFilter('');
                    setErrorMsg(null);
                    setZipSourceFile(null);
                  }}
                  className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:bg-black/[0.04]"
                >
                  Open another ZIP
                </button>
              </div>

              {/* Smart Assistant */}
              {zipReport && inspectRec && (
                <SmartAssistantCard<ArchiveAssistantPatch>
                  goals={ARCHIVE_INSPECT_GOALS}
                  selectedGoal={inspectGoal}
                  onSelectGoal={setInspectGoal}
                  recommendation={inspectRec}
                  onUseRecommendation={handleUseInspectRec}
                  defaultOpen={false}
                />
              )}

              {/* Safety Warnings / Blocked Entries */}
              {zipReport &&
                (zipReport.suspiciousCount > 0 ||
                  zipReport.dangerousCount > 0 ||
                  zipReport.oversizedCount > 0 ||
                  zipReport.duplicateCount > 0 ||
                  zipReport.zipBombWarning) && (
                  <div className="rounded-[12px] bg-[#FFFBEB] border border-[#FDE68A] px-4 py-3 text-[12.5px] text-[#92400E] flex items-start gap-2.5">
                    <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#D97706]" />
                    <div className="space-y-1.5 min-w-0">
                      {zipReport.suspiciousCount > 0 && (
                        <p>
                          <strong>{zipReport.suspiciousCount}</strong> unsafe{' '}
                          {zipReport.suspiciousCount === 1 ? 'entry' : 'entries'} blocked from extraction (path traversal, null byte, or absolute/drive path).
                        </p>
                      )}
                      {zipReport.oversizedCount > 0 && (
                        <p>
                          <strong>{zipReport.oversizedCount}</strong>{' '}
                          {zipReport.oversizedCount === 1 ? 'file exceeds' : 'files exceed'} the{' '}
                          {formatBytes(ZIP_SAFETY_LIMITS.maxSingleFileBytes)} per-file limit and cannot be extracted in the browser.
                        </p>
                      )}
                      {zipReport.dangerousCount > 0 && (
                        <p>
                          <strong>{zipReport.dangerousCount}</strong> executable/script{' '}
                          {zipReport.dangerousCount === 1 ? 'file' : 'files'} unchecked by default. Extract only if you trust the source.
                        </p>
                      )}
                      {zipReport.duplicateCount > 0 && (
                        <p>
                          <strong>{zipReport.duplicateCount}</strong> duplicate{' '}
                          {zipReport.duplicateCount === 1 ? 'path' : 'paths'} detected. Extracted filenames are disambiguated automatically to prevent overwrites.
                        </p>
                      )}
                      {zipReport.zipBombWarning && (
                        <p>
                          High compression ratio (&gt;{ZIP_SAFETY_LIMITS.maxCompressionRatio}:1) or large expanded size detected. Extract selectively to protect device memory.
                        </p>
                      )}
                      {zipReport.blockedEntries.length > 0 && (
                        <ul className="mt-1.5 pt-1.5 border-t border-[#FDE68A]/80 space-y-0.5 text-[11.5px] font-mono text-[#991B1B]">
                          {zipReport.blockedEntries.slice(0, 8).map((b, i) => (
                            <li key={`${b.path}-${i}`} className="break-all">
                              Blocked: {b.path.replace(/\0/g, '\\0')} — {b.reason}
                            </li>
                          ))}
                          {zipReport.blockedEntries.length > 8 && (
                            <li>…and {zipReport.blockedEntries.length - 8} more blocked entries</li>
                          )}
                        </ul>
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
                            <p className="text-[13px] font-medium text-[#111113] truncate" title={entry.path}>
                              {entry.name}
                            </p>
                            <p className="text-[11px] font-mono text-[#5B5B63] tabular-nums truncate">
                              {entry.extension} · {formatBytes(entry.size)}
                              {entry.path !== entry.name ? ` · from ${entry.path}` : ''}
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

              {/* Folder Hierarchy Inspector */}
              {zipReport && zipReport.entries.length > 0 ? (
                <div ref={inspectorRef} className="rounded-[16px] bg-white shadow-surface overflow-hidden">
                  <div className="px-4 py-3 border-b border-black/[0.06] bg-[#FAF9F7]/70 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="relative flex-1 min-w-[180px] max-w-xs">
                        <Search size={13.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#888891]" />
                        <input
                          type="text"
                          value={entryFilter}
                          onChange={(e) => setEntryFilter(e.target.value)}
                          placeholder="Search files or types..."
                          aria-label="Search files inside ZIP"
                          className="w-full rounded-[8px] border border-black/[0.1] bg-white pl-8 pr-3 py-1.5 text-[12.5px] outline-none focus:border-[#0057FF]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor="zip-sort" className="sr-only">Sort entries</label>
                        <select
                          id="zip-sort"
                          value={sortField}
                          onChange={(e) => setSortField(e.target.value as EntrySortField)}
                          className="rounded-[8px] border border-black/[0.1] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#42424A] outline-none focus:border-[#0057FF]"
                        >
                          <option value="name">Sort: Name</option>
                          <option value="size">Sort: Size</option>
                          <option value="type">Sort: Type</option>
                        </select>

                        {allFolderKeys.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setExpandedFolders(new Set(allFolderKeys))}
                              className="px-2 py-1.5 rounded-[7px] text-[11.5px] font-medium text-[#5B5B63] hover:bg-black/[0.05]"
                            >
                              Expand all
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedFolders(new Set())}
                              className="px-2 py-1.5 rounded-[7px] text-[11.5px] font-medium text-[#5B5B63] hover:bg-black/[0.05]"
                            >
                              Collapse
                            </button>
                          </>
                        )}
                      </div>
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
                      <div className="flex-1" />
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
                        disabled={safeAllPaths.length === 0}
                        onClick={() => void handleExtractPaths(safeAllPaths)}
                        className="press-scale px-3 py-1.5 rounded-[8px] bg-[#F2F1EE] text-[#111113] text-[12px] font-medium hover:bg-[#E6E5E0] disabled:opacity-50"
                      >
                        Extract all safe
                      </button>
                    </div>
                  </div>

                  {treeRoots.length > 0 ? (
                    <ul className="divide-y divide-black/[0.05] max-h-[460px] overflow-y-auto">
                      {renderTreeNodes(treeRoots, 0)}
                    </ul>
                  ) : (
                    <div className="p-8 text-center text-[13px] text-[#5B5B63]">
                      No files match &ldquo;{entryFilter}&rdquo;.
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-[16px] bg-white shadow-surface p-8 text-center text-[13.5px] text-[#5B5B63]">
                  This ZIP archive is empty (contains no files or folders).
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
