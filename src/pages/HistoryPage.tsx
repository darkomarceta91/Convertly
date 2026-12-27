import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { HistoryEntry, RouteId, RouteLaunchIntent } from '../types/conversion';
import { formatBytes, formatPercentDelta, formatTimestamp } from '../utils/fileUtils';
import { buildRepeatIntent } from '../utils/historyRepeat';
import { COMPRESSION_PRESETS } from '../utils/recommendations';
import { SPRING_CONTROL } from '../utils/motion';

interface HistoryPageProps {
  history: HistoryEntry[];
  onRemoveEntry: (id: string) => void;
  onClearHistory: () => void;
  onNavigate: (route: RouteId, intent?: RouteLaunchIntent) => void;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  history,
  onRemoveEntry,
  onClearHistory,
  onNavigate,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'failed'>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.originalName.toLowerCase().includes(q) ||
        item.sourceFormat.toLowerCase().includes(q) ||
        item.targetFormat.toLowerCase().includes(q) ||
        item.tool.toLowerCase().includes(q)
      );
    });
  }, [history, query, statusFilter]);

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
            Conversion History
          </h1>
          <p className="mt-1.5 text-[15px] text-[#5B5B63]">
            Local record of recent conversions stored solely in your browser.
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {confirmClear ? (
              <>
                <span className="text-[12.5px] text-[#5B5B63]">Clear all entries?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="press-scale px-3 py-1.5 rounded-[8px] bg-[#DC2626] text-white text-[12.5px] font-semibold hover:bg-[#B91C1C]"
                >
                  Confirm clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[#5B5B63] hover:bg-black/[0.04]"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-white shadow-surface text-[13px] font-medium text-[#5B5B63] hover:text-[#C62828]"
              >
                <Trash2 size={14} />
                <span>Clear history</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="rounded-[13px] bg-[#F6F5F2] px-5 py-3.5 text-[13px] text-[#5B5B63] leading-relaxed">
        Original and converted file contents are never persisted in browser or cloud storage. Download converted files before closing or refreshing your browser session.
      </div>

      {history.length === 0 ? (
        <div className="rounded-[16px] bg-white shadow-surface px-6 py-16 text-center space-y-4">
          <div>
            <p className="text-[15.5px] font-semibold text-[#111113]">
              No conversion history yet
            </p>
            <p className="mt-1 text-[13.5px] text-[#5B5B63] max-w-md mx-auto">
              Whenever you convert images, manipulate PDFs, or build ZIP archives, a summary row will appear here automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('images')}
            className="press-scale px-4 py-2 rounded-[9px] bg-[#0057FF] text-white text-[13px] font-medium hover:bg-[#0046D5]"
          >
            Convert your first image
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search size={14.5} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#888891]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search filenames or formats..."
                aria-label="Search conversion history"
                className="w-full rounded-[10px] bg-white shadow-surface pl-9 pr-3 py-2 text-[13px] text-[#111113] placeholder:text-[#888891] focus:outline-none focus:ring-2 focus:ring-[#0057FF]/40"
              />
            </div>

            <div className="inline-flex items-center gap-0.5 p-1 rounded-[10px] bg-[#F2F1EE]">
              {(['all', 'completed', 'failed'] as const).map((status) => {
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`relative px-3 py-1.5 rounded-[7px] text-[12.5px] font-medium capitalize transition-colors ${
                      active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="history-filter-pill"
                        transition={SPRING_CONTROL}
                        className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{status}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-[16px] bg-white shadow-surface overflow-hidden">
            {filtered.length === 0 ? (
              <p className="py-12 text-center text-[13.5px] text-[#5B5B63]">
                No entries match your current filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-black/[0.06] bg-[#FAF9F7]/70 text-[11.5px] font-medium text-[#5B5B63]">
                      <th className="py-2.5 px-5">Filename</th>
                      <th className="py-2.5 px-4">Tool</th>
                      <th className="py-2.5 px-4">Format</th>
                      <th className="py-2.5 px-4 text-right">Original</th>
                      <th className="py-2.5 px-4 text-right">Result</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Date</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.045] text-[13px]">
                    {filtered.map((item) => {
                      const repeat = buildRepeatIntent(item);
                      const delta =
                        typeof item.resultSize === 'number'
                          ? formatPercentDelta(item.originalSize, item.resultSize)
                          : null;
                      const modeLabel = item.compressionMode
                        ? COMPRESSION_PRESETS[item.compressionMode].shortLabel
                        : null;
                      return (
                        <tr key={item.id} className="hover:bg-[#FAF9F7] transition-colors h-[46px]">
                          <td className="py-2.5 px-5 font-medium text-[#111113] max-w-[240px] truncate">
                            {item.originalName}
                          </td>
                          <td className="py-2.5 px-4 text-[#5B5B63] whitespace-nowrap">
                            {item.tool}
                            {modeLabel && (
                              <span className="ml-1.5 text-[11px] text-[#888891]">
                                · {modeLabel}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[12px] text-[#5B5B63] whitespace-nowrap">
                            {item.sourceFormat} → {item.targetFormat}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-[12px] text-[#5B5B63] tabular-nums whitespace-nowrap">
                            {formatBytes(item.originalSize)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-[12px] text-[#111113] tabular-nums whitespace-nowrap">
                            {typeof item.resultSize === 'number' ? (
                              <>
                                {formatBytes(item.resultSize)}
                                {delta && delta.direction !== 'same' && (
                                  <span
                                    className={`ml-1.5 text-[11px] font-semibold ${
                                      delta.direction === 'smaller'
                                        ? 'text-[#15803D]'
                                        : 'text-[#B45309]'
                                    }`}
                                  >
                                    {delta.label}
                                  </span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {item.status === 'completed' ? (
                              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#15803D]">
                                <CheckCircle2 size={13} />
                                Completed
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#C62828]"
                                title={item.errorMessage}
                              >
                                <AlertCircle size={13} />
                                Failed
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right text-[12px] text-[#888891] tabular-nums whitespace-nowrap">
                            {formatTimestamp(item.convertedAt)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {repeat && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(repeat.route, repeat.intent)}
                                  title={`Repeat settings: ${repeat.summary}`}
                                  className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-[#EEF4FF] text-[#0057FF] text-[12px] font-medium hover:bg-[#0057FF] hover:text-white transition-colors"
                                >
                                  <RotateCcw size={12} />
                                  <span>Repeat</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onRemoveEntry(item.id)}
                                aria-label={`Remove ${item.originalName} from history`}
                                className="p-1.5 rounded-[6px] text-black/25 hover:text-[#111113] hover:bg-black/[0.045]"
                              >
                                <X size={13.5} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
