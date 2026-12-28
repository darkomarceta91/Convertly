import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Download } from 'lucide-react';
import { formatBytes } from '../utils/fileUtils';

interface CompressionComparisonProps {
  originalFilename: string;
  originalFormat: string;
  originalSize: number;
  outputFilename: string;
  outputFormat: string;
  outputSize: number;
  qualityLabel: string;
  onDownloadOriginal?: () => void;
  compact?: boolean;
}

export const CompressionComparison: React.FC<CompressionComparisonProps> = ({
  originalFilename,
  originalFormat,
  originalSize,
  outputFilename,
  outputFormat,
  outputSize,
  qualityLabel,
  onDownloadOriginal,
  compact = false,
}) => {
  const diff = originalSize - outputSize;
  const isSmaller = diff > 0;
  const isSame = diff === 0;
  const pct =
    originalSize > 0 ? Math.abs((diff / originalSize) * 100).toFixed(1) : '0.0';

  return (
    <div
      className={[
        'rounded-[12px] border text-[12px]',
        compact ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5',
        isSmaller
          ? 'bg-[#F2FBF5] border-[#C6EED2]'
          : 'bg-[#FFFBEB] border-[#FDE68A]',
      ].join(' ')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 font-semibold ${
            isSmaller ? 'text-[#14532D]' : 'text-[#92400E]'
          }`}
        >
          {isSmaller ? (
            <CheckCircle2 size={14} className="text-[#16A34A] shrink-0" />
          ) : (
            <AlertTriangle size={14} className="text-[#D97706] shrink-0" />
          )}
          {isSmaller
            ? `Saved ${formatBytes(diff)} (${pct}%)`
            : isSame
            ? 'Same size as original — no reduction'
            : `Larger by ${formatBytes(Math.abs(diff))} (+${pct}%)`}
        </span>
        <span className="font-mono text-[11px] text-[#5B5B63]">
          {qualityLabel}
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-[9px] bg-white/80 border border-black/[0.05] px-3 py-2">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.05em] text-[#76767F]">Original</p>
          <p className="font-medium text-[#111113] truncate">{originalFilename}</p>
          <p className="font-mono text-[11px] text-[#5B5B63] tabular-nums">
            {originalFormat} · {formatBytes(originalSize)}
          </p>
        </div>

        <ArrowRight size={13} className="text-[#888891] shrink-0" />

        <div className="min-w-0 text-right">
          <p className="text-[10px] uppercase tracking-[0.05em] text-[#76767F]">Output</p>
          <p className="font-medium text-[#111113] truncate">{outputFilename}</p>
          <p
            className={`font-mono text-[11px] font-semibold tabular-nums ${
              isSmaller ? 'text-[#15803D]' : 'text-[#B45309]'
            }`}
          >
            {outputFormat} · {formatBytes(outputSize)}
          </p>
        </div>
      </div>

      {!isSmaller && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#92400E] leading-snug">
          <span>
            This output is not smaller than your original file. Consider keeping the original or switching to a more compact format or lower quality.
          </span>
          {onDownloadOriginal && (
            <button
              type="button"
              onClick={onDownloadOriginal}
              className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-white border border-[#F59E0B]/40 text-[#92400E] text-[11px] font-semibold hover:bg-[#FEF3C7] shrink-0"
            >
              <Download size={11.5} />
              <span>Keep original</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
