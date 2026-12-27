import React from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Eye, Info, X } from 'lucide-react';
import { CompressionMode, ConversionJob } from '../types/conversion';
import { formatBytes, formatPercentDelta } from '../utils/fileUtils';
import { getImageFormatMeta } from '../services/imageConverter';
import { COMPRESSION_PRESETS } from '../utils/recommendations';
import { EASE_OUT_EXPO } from '../utils/motion';

export interface InspectedConversionJob extends ConversionJob {
  hasTransparency?: boolean;
  appliedQuality?: number;
  appliedCompressionMode?: CompressionMode | null;
}

interface ConversionInspectorProps {
  job: InspectedConversionJob;
  canCompare: boolean;
  onCompare: () => void;
  onClose?: () => void;
}

export const ConversionInspector: React.FC<ConversionInspectorProps> = ({
  job,
  canCompare,
  onCompare,
  onClose,
}) => {
  if (!job.result) return null;

  const delta = formatPercentDelta(job.originalSize, job.result.size);
  const diffBytes = job.originalSize - job.result.size;
  const outputFormatKey =
    job.result.format.toLowerCase() === 'jpg'
      ? 'jpeg'
      : job.result.format.toLowerCase();
  const outMeta = getImageFormatMeta(outputFormatKey as Parameters<typeof getImageFormatMeta>[0]);

  const warnings: string[] = [];
  if (job.hasTransparency && !outMeta.supportsTransparency) {
    warnings.push(
      `Transparency removed: ${outMeta.label} does not support an alpha channel, so transparent pixels were composited onto white.`
    );
  }
  if (outMeta.id === 'gif') {
    warnings.push('GIF uses a 256-color palette, which can simplify photographic gradients.');
  }
  if (outMeta.supportsQuality && typeof job.appliedQuality === 'number') {
    if (job.appliedQuality <= 62) {
      warnings.push(
        `High compression (${job.appliedQuality}% quality): inspect fine text and edges for subtle lossy artifacts.`
      );
    }
  }
  if (
    job.width &&
    job.height &&
    job.result.width &&
    job.result.height &&
    (job.result.width !== job.width || job.result.height !== job.height)
  ) {
    warnings.push(
      `Dimensions changed from ${job.width}×${job.height} to ${job.result.width}×${job.result.height}.`
    );
  }
  if (delta.direction === 'larger') {
    warnings.push(
      `Output is ${formatBytes(Math.abs(diffBytes))} (${delta.label}) larger than the original. Try WEBP or a lower quality mode if you want a smaller file.`
    );
  }

  const modeLabel = job.appliedCompressionMode
    ? COMPRESSION_PRESETS[job.appliedCompressionMode].label
    : null;
  const settingsSummary = outMeta.supportsQuality
    ? [outMeta.label, modeLabel, typeof job.appliedQuality === 'number' ? `${job.appliedQuality}% quality` : null]
        .filter(Boolean)
        .join(' · ')
    : `${outMeta.label} · Lossless / container`;

  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
      aria-label="Conversion Inspector"
      className="rounded-[16px] bg-white shadow-surface overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-black/[0.055] flex items-center justify-between gap-3 bg-[#FAF9F7]/70">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-[#111113] tracking-[-0.01em]">
            Conversion Inspector
          </h2>
          <p className="text-[12px] text-[#5B5B63] truncate">{job.originalName}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canCompare && (
            <button
              type="button"
              onClick={onCompare}
              className="press-scale inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-white border border-black/[0.08] text-[12px] font-medium text-[#111113] hover:bg-[#F2F1EE]"
            >
              <Eye size={13} />
              <span>Compare</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Conversion Inspector"
              className="p-1.5 rounded-[7px] text-[#888891] hover:text-[#111113] hover:bg-black/[0.05]"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#888891]">
              Format
            </p>
            <p className="mt-1 font-mono text-[13px] font-semibold text-[#111113]">
              {job.originalFormat} → {job.result.format}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#888891]">
              Original size
            </p>
            <p className="mt-1 font-mono text-[13px] text-[#111113] tabular-nums">
              {formatBytes(job.originalSize)}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#888891]">
              Converted size
            </p>
            <p className="mt-1 font-mono text-[13px] font-semibold text-[#111113] tabular-nums">
              {formatBytes(job.result.size)}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#888891]">
              Size change
            </p>
            <p
              className={`mt-1 font-mono text-[13px] font-semibold tabular-nums ${
                delta.direction === 'smaller'
                  ? 'text-[#15803D]'
                  : delta.direction === 'larger'
                  ? 'text-[#B45309]'
                  : 'text-[#5B5B63]'
              }`}
            >
              {delta.direction === 'same'
                ? 'Unchanged (0%)'
                : `${delta.label} (${delta.direction === 'smaller' ? 'saved ' : '+'}${formatBytes(
                    Math.abs(diffBytes)
                  )})`}
            </p>
          </div>
        </div>

        <div className="pt-3.5 border-t border-black/[0.055] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12px]">
          <div className="flex items-center gap-2 text-[#5B5B63]">
            <CheckCircle2 size={13.5} className="text-[#16A34A] shrink-0" />
            <span>
              Applied: <span className="font-mono text-[#111113]">{settingsSummary}</span>
            </span>
          </div>

          {job.width && job.height && (
            <span className="font-mono text-[#5B5B63] tabular-nums">
              {job.width}×{job.height}
              {job.result.width &&
              job.result.height &&
              (job.result.width !== job.width || job.result.height !== job.height)
                ? ` → ${job.result.width}×${job.result.height}`
                : ' px'}
            </span>
          )}
        </div>

        {warnings.length > 0 ? (
          <div className="space-y-2">
            {warnings.map((warning) => (
              <div
                key={warning}
                className="flex items-start gap-2.5 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12px] text-[#92400E] leading-relaxed"
              >
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#D97706]" />
                <p>{warning}</p>
              </div>
            ))}
          </div>
        ) : job.note ? (
          <div className="flex items-start gap-2.5 rounded-[10px] bg-[#F6F5F2] px-3.5 py-2.5 text-[12px] text-[#5B5B63] leading-relaxed">
            <Info size={14} className="shrink-0 mt-0.5 text-[#888891]" />
            <p>{job.note}</p>
          </div>
        ) : null}
      </div>
    </motion.section>
  );
};
