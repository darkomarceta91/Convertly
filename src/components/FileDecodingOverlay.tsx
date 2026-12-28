import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { FileFormatIcon } from './FileFormatIcon';
import { formatBytes } from '../utils/fileUtils';
import { EASE_OUT_EXPO, SPRING_SOFT } from '../utils/motion';

export interface FileDecodingState {
  format: string;
  filename: string;
  fileSize: number;
  current: number;
  total: number;
}

interface FileDecodingOverlayProps {
  state: FileDecodingState | null;
}

export const FileDecodingOverlay: React.FC<FileDecodingOverlayProps> = ({ state }) => {
  return (
    <AnimatePresence>
      {state && (
        <motion.div
          key="file-decoding-overlay"
          role="status"
          aria-live="polite"
          aria-busy="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none' as const }}
          transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
          className="fixed inset-0 z-[65] flex items-center justify-center p-6"
        >
          {/* Subtle dark translucent backdrop matching FileRecognitionOverlay */}
          <div
            className="absolute inset-0 bg-[#0D0D11]/30 backdrop-blur-[5px]"
            aria-hidden="true"
          />

          {/* Centered loading card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -6 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            className="relative w-full max-w-[352px] rounded-[24px] bg-white/[0.98] px-8 pt-9 pb-7 text-center overflow-hidden shadow-[0_32px_80px_rgba(17,17,19,0.22),0_4px_18px_rgba(17,17,19,0.08),0_0_0_1px_rgba(255,255,255,0.9)_inset]"
          >
            {/* Format icon with animated electric-blue spinner badge */}
            <motion.div
              initial={{ opacity: 0, scale: 0.85, y: 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={SPRING_SOFT}
              className="relative inline-flex items-center justify-center mb-5"
            >
              <div className="relative">
                <FileFormatIcon format={state.format} size="xl" />
                <span
                  className="absolute -bottom-1.5 -right-2.5 w-8 h-8 rounded-full bg-[#0057FF] flex items-center justify-center text-white shadow-[0_4px_12px_rgba(0,87,255,0.28),0_0_0_3px_#FFFFFF]"
                  aria-hidden="true"
                >
                  <Loader2 size={15} className="animate-spin" strokeWidth={2.75} />
                </span>
              </div>
            </motion.div>

            {/* Status headline */}
            <p className="text-[19px] sm:text-[20px] font-bold tracking-[0.04em] text-[#111113] leading-tight uppercase">
              {state.total > 1
                ? `Loading ${state.format} (${state.current}/${state.total})`
                : `Loading ${state.format}`}
            </p>

            {/* Active filename & size */}
            <div className="mt-2.5 space-y-0.5 min-w-0">
              <p className="text-[13.5px] font-medium text-[#44444C] truncate px-1">
                {state.filename}
              </p>
              <p className="font-mono text-[12px] text-[#888891] tabular-nums">
                {formatBytes(state.fileSize)}
              </p>
            </div>

            <p className="mt-4 text-[12px] font-medium text-[#5B5B63]">
              Preparing image preview locally in your browser...
            </p>

            {/* Indeterminate animated shimmer progress bar */}
            <div
              className="absolute inset-x-0 bottom-0 h-[3px] bg-black/[0.05] overflow-hidden"
              aria-hidden="true"
            >
              <motion.div
                className="h-full w-2/5 rounded-full bg-[#0057FF]"
                initial={{ x: '-100%' }}
                animate={{ x: '260%' }}
                transition={{
                  duration: 1.15,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
