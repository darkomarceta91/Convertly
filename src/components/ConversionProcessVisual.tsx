import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { ConvertlyLogoMark } from './ConvertlyLogoMark';
import { FileFormatIcon } from './FileFormatIcon';
import { EASE_OUT_EXPO } from '../utils/motion';

interface ConversionProcessVisualProps {
  filename: string;
  sourceFormat: string;
  targetFormat: string;
  progress: number;
  currentIndex?: number;
  totalCount?: number;
  embedded?: boolean;
}

/**
 * Recognizable live transformation indicator tied strictly to real conversion
 * lifecycle progress (never simulated or completed ahead of engine output).
 */
export const ConversionProcessVisual: React.FC<ConversionProcessVisualProps> = ({
  filename,
  sourceFormat,
  targetFormat,
  progress,
  currentIndex,
  totalCount,
  embedded = false,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const showBatchCount = typeof totalCount === 'number' && totalCount > 1 && typeof currentIndex === 'number';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.99 }}
      transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
      className={
        embedded
          ? 'space-y-4'
          : 'rounded-[16px] bg-white shadow-[0_6px_24px_rgba(0,87,255,0.06),0_0_0_1px_rgba(0,87,255,0.18)] p-5 sm:p-6 space-y-5'
      }
      role="status"
      aria-live="polite"
    >
      {/* Visual transformation sequence */}
      <div className="flex items-center justify-center gap-3 sm:gap-5 py-1">
        <motion.div
          animate={{ x: [0, 3, 0] }}
          transition={{ duration: 1.5, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
          className="flex flex-col items-center gap-1.5"
        >
          <FileFormatIcon format={sourceFormat} size="md" />
          <span className="font-mono text-[10.5px] font-medium text-[#76767F]">
            {sourceFormat}
          </span>
        </motion.div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="w-6 sm:w-10 h-[1.5px] bg-black/[0.08] overflow-hidden rounded-full relative">
            <motion.div
              className="absolute inset-y-0 left-0 w-1/2 bg-[#0057FF] rounded-full"
              animate={{ x: ['-100%', '220%'] }}
              transition={{ duration: 1.15, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
            />
          </div>

          <ConvertlyLogoMark size={38} mode="processing" />

          <div className="w-6 sm:w-10 h-[1.5px] bg-black/[0.08] overflow-hidden rounded-full relative">
            <motion.div
              className="absolute inset-y-0 left-0 w-1/2 bg-[#0057FF] rounded-full"
              animate={{ x: ['-100%', '220%'] }}
              transition={{ duration: 1.15, delay: 0.28, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
            />
          </div>
        </div>

        <motion.div
          animate={{ opacity: [0.78, 1, 0.78], scale: [0.97, 1.02, 0.97] }}
          transition={{ duration: 1.5, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
          className="flex flex-col items-center gap-1.5"
        >
          <FileFormatIcon format={targetFormat} size="md" />
          <span className="font-mono text-[10.5px] font-semibold text-[#0057FF]">
            {targetFormat}
          </span>
        </motion.div>
      </div>

      {/* Real progress metadata */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 text-[12.5px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-[#111113] truncate">
              Converting {filename}
            </span>
            {showBatchCount && (
              <span className="font-mono text-[11px] text-[#76767F] tabular-nums whitespace-nowrap shrink-0">
                {currentIndex} / {totalCount}
              </span>
            )}
          </div>
          <span className="font-mono text-[12px] font-semibold text-[#0057FF] tabular-nums shrink-0 inline-flex items-center gap-1">
            <span>{sourceFormat}</span>
            <ArrowRight size={10.5} />
            <span>{targetFormat}</span>
            <span className="ml-1">{clamped}%</span>
          </span>
        </div>

        <div className="h-[5px] w-full rounded-full bg-[#EEF2FA] overflow-hidden">
          <div
            className="h-full w-full origin-left progress-bar-active rounded-full transition-transform duration-150 will-change-transform"
            style={{ transform: `scaleX(${Math.max(0.04, clamped / 100)})` }}
          />
        </div>
      </div>
    </motion.div>
  );
};
