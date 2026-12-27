import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileFormatIcon } from './FileFormatIcon';
import { formatBytes } from '../utils/fileUtils';
import { EASE_OUT_EXPO, SPRING_SOFT } from '../utils/motion';

export type RecognitionTone = 'detected' | 'upcoming' | 'mixed';

export interface FileRecognitionEvent {
  id: string;
  format: string;
  headline: string;
  filename: string;
  totalSize: number;
  count: number;
  subtitle?: string;
  tone?: RecognitionTone;
}

interface FileRecognitionOverlayProps {
  event: FileRecognitionEvent | null;
  onDismiss: () => void;
}

const HOLD_DURATION_MS = 1280;

export const FileRecognitionOverlay: React.FC<FileRecognitionOverlayProps> = ({
  event,
  onDismiss,
}) => {
  useEffect(() => {
    if (!event) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReduced ? 1050 : HOLD_DURATION_MS;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, holdMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [event, onDismiss]);

  useEffect(() => {
    if (!event) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event, onDismiss]);

  const tone: RecognitionTone = event?.tone ?? 'detected';

  const badgeBg =
    tone === 'upcoming'
      ? 'bg-[#D97706]'
      : tone === 'mixed'
      ? 'bg-[#0057FF]'
      : 'bg-[#16A34A]';

  const holdBarColor =
    tone === 'upcoming'
      ? 'bg-[#D97706]/70'
      : tone === 'mixed'
      ? 'bg-[#0057FF]/70'
      : 'bg-[#16A34A]/70';

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          key={event.id}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          onClick={onDismiss}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none' as const }}
          transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
          className="fixed inset-0 z-[70] flex items-center justify-center p-6 cursor-pointer"
        >
          {/* Subtle dark translucent backdrop */}
          <div
            className="absolute inset-0 bg-[#0D0D11]/36 backdrop-blur-[6px]"
            aria-hidden="true"
          />

          {/* Centered elevated recognition card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
            className="relative w-full max-w-[352px] rounded-[24px] bg-white/[0.98] px-8 pt-9 pb-7 text-center overflow-hidden shadow-[0_32px_80px_rgba(17,17,19,0.24),0_4px_18px_rgba(17,17,19,0.08),0_0_0_1px_rgba(255,255,255,0.9)_inset]"
          >
            {/* Large animated file icon with drawn confirmation badge */}
            <motion.div
              initial={{ opacity: 0, scale: 0.72, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ ...SPRING_SOFT, delay: 0.05 }}
              className="relative inline-flex items-center justify-center mb-5"
            >
              <div className="relative">
                <FileFormatIcon format={event.format} size="xl" />
                <motion.span
                  initial={{ opacity: 0, scale: 0.35 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 24, delay: 0.16 }}
                  className={[
                    'absolute -bottom-1.5 -right-2.5 w-8 h-8 rounded-full flex items-center justify-center text-white shadow-[0_4px_12px_rgba(17,17,19,0.18),0_0_0_3px_#FFFFFF]',
                    badgeBg,
                  ].join(' ')}
                  aria-hidden="true"
                >
                  {tone === 'upcoming' ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 7v5l3 2" />
                    </svg>
                  ) : (
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" className="recognition-check-draw" />
                    </svg>
                  )}
                </motion.span>
              </div>
            </motion.div>

            {/* Prominent uppercase detection message */}
            <motion.p
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.08, ease: EASE_OUT_EXPO }}
              className="text-[20px] sm:text-[21px] font-bold tracking-[0.05em] text-[#111113] leading-tight uppercase"
            >
              {event.headline}
            </motion.p>

            {/* Filename & file size */}
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.12, ease: EASE_OUT_EXPO }}
              className="mt-2.5 space-y-0.5 min-w-0"
            >
              <p className="text-[13.5px] font-medium text-[#44444C] truncate px-1">
                {event.filename}
              </p>
              <p className="font-mono text-[12px] text-[#888891] tabular-nums">
                {formatBytes(event.totalSize)}
                {event.count > 1 ? ` total · ${event.count} files` : ''}
              </p>
            </motion.div>

            {event.subtitle && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.24, delay: 0.16 }}
                className="mt-4 text-[12px] font-medium text-[#5B5B63]"
              >
                {event.subtitle}
              </motion.p>
            )}

            {/* Slim hold progress hairline */}
            <div
              className="absolute inset-x-0 bottom-0 h-[3px] bg-black/[0.04] overflow-hidden"
              aria-hidden="true"
            >
              <div className={`h-full w-full recognition-hold-bar ${holdBarColor}`} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
