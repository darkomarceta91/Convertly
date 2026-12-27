import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, Check, Upload } from 'lucide-react';
import { SPRING_SOFT } from '../utils/motion';

interface DropZoneProps {
  onFilesSelected: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  title?: string;
  subtitle?: string;
  formatsHint?: string;
  buttonLabel?: string;
  compact?: boolean;
  disabled?: boolean;
  invalidMessage?: string | null;
}

export const DropZone: React.FC<DropZoneProps> = ({
  onFilesSelected,
  accept,
  multiple = true,
  title = 'Drop files here to begin',
  subtitle = 'or choose files from your device',
  formatsHint,
  buttonLabel = 'Choose files',
  compact = false,
  disabled = false,
  invalidMessage = null,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragCount, setDragCount] = useState(0);
  const [acceptedFlash, setAcceptedFlash] = useState(false);
  const [droppedCount, setDroppedCount] = useState(0);
  const dragCounter = useRef(0);
  const flashTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== undefined) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const triggerAcceptedFlash = (count: number) => {
    setDroppedCount(count);
    setAcceptedFlash(true);
    if (flashTimerRef.current !== undefined) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setAcceptedFlash(false);
      setDroppedCount(0);
    }, 680);
  };

  const openPicker = () => {
    if (disabled) return;
    inputRef.current?.click();
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragCounter.current += 1;
    const items = e.dataTransfer?.items;
    if (items && items.length > 0) {
      setIsDragging(true);
      setDragCount(items.length);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) {
      setIsDragging(false);
      setDragCount(0);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setDragCount(0);
    dragCounter.current = 0;
    if (disabled) return;
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      const accepted = multiple ? dropped : [dropped[0]];
      triggerAcceptedFlash(accepted.length);
      onFilesSelected(accepted);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (picked.length > 0) {
      const accepted = multiple ? picked : [picked[0]];
      triggerAcceptedFlash(accepted.length);
      onFilesSelected(accepted);
    }
    e.target.value = '';
  };

  const hasError = Boolean(invalidMessage) && !isDragging && !acceptedFlash;
  const dragTitle =
    dragCount > 1
      ? `Release ${dragCount} files to detect and convert`
      : 'Release to detect and convert';
  const acceptedTitle =
    droppedCount > 1 ? `${droppedCount} files received` : 'File received';

  return (
    <motion.div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={title}
      aria-disabled={disabled}
      onClick={openPicker}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPicker();
        }
      }}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      animate={{
        scale: isDragging ? 1.008 : acceptedFlash ? 0.996 : 1,
        x: hasError ? [0, -5, 5, -3, 3, 0] : 0,
      }}
      transition={hasError ? { duration: 0.34, ease: [0.4, 0, 0.2, 1] } : SPRING_SOFT}
      className={[
        'group relative w-full rounded-[20px] p-2 transition-shadow duration-200 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] focus-visible:ring-offset-2',
        disabled
          ? 'bg-[#F3F2EF] cursor-not-allowed opacity-60'
          : isDragging
          ? 'bg-[#EEF4FF] shadow-[0_20px_52px_rgba(0,87,255,0.16),0_0_0_1.5px_rgba(0,87,255,0.52)]'
          : acceptedFlash
          ? 'bg-[#F0FDF4] shadow-[0_14px_34px_rgba(22,163,74,0.14),0_0_0_1.5px_rgba(22,163,74,0.48)]'
          : hasError
          ? 'bg-[#FEF2F2] shadow-[0_12px_28px_rgba(220,38,38,0.1),0_0_0_1.5px_rgba(220,38,38,0.42)]'
          : 'bg-white shadow-[0_2px_12px_rgba(17,17,19,0.035),0_0_0_1px_rgba(17,17,19,0.075)] hover:shadow-[0_16px_40px_rgba(17,17,19,0.065),0_0_0_1px_rgba(0,87,255,0.32)]',
      ].join(' ')}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        aria-label={buttonLabel}
        onChange={handleInputChange}
        className="hidden"
        tabIndex={-1}
      />

      <div
        className={[
          'relative rounded-[14px] flex flex-col items-center justify-center text-center transition-colors duration-200 overflow-hidden',
          compact ? 'px-5 py-8 sm:px-6 sm:py-10' : 'px-5 sm:px-10 py-9 sm:py-[72px]',
          isDragging
            ? 'bg-white/72'
            : acceptedFlash
            ? 'bg-white/78'
            : hasError
            ? 'bg-white/80'
            : 'bg-[#FAF9F7]/70 group-hover:bg-[#F5F8FF]/70',
        ].join(' ')}
      >
        {/* Crisp SVG dashed border frame that animates smoothly on drag-over */}
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full"
          aria-hidden="true"
        >
          <rect
            x="1"
            y="1"
            width="calc(100% - 2px)"
            height="calc(100% - 2px)"
            rx="13"
            fill="none"
            stroke={
              isDragging
                ? '#0057FF'
                : acceptedFlash
                ? '#16A34A'
                : hasError
                ? '#DC2626'
                : 'rgba(17,17,19,0.12)'
            }
            strokeWidth={isDragging || acceptedFlash || hasError ? '1.5' : '1'}
            strokeDasharray="6 6"
            className={
              isDragging
                ? 'dropzone-dash-march'
                : 'transition-colors duration-200 group-hover:stroke-[#0057FF]/45'
            }
          />
        </svg>

        {/* Layered minimal document sheets visual */}
        <div
          className={[
            'relative z-10 flex items-center justify-center',
            compact ? 'w-16 h-14 mb-4' : 'w-[92px] h-[72px] mb-6',
          ].join(' ')}
          aria-hidden="true"
        >
          <motion.div
            animate={{
              x: isDragging ? -28 : hasError ? -10 : -16,
              rotate: isDragging ? -15 : hasError ? -6 : -9,
              scale: isDragging ? 1.06 : 1,
            }}
            transition={SPRING_SOFT}
            className={[
              'absolute rounded-[9px] bg-white border border-black/[0.08] shadow-[0_2px_6px_rgba(17,17,19,0.045)]',
              compact ? 'w-9 h-11' : 'w-11 h-14',
            ].join(' ')}
          >
            <div className="mt-3 mx-2 space-y-1.5 opacity-35">
              <div className="h-[2px] w-full rounded-full bg-[#888891]" />
              <div className="h-[2px] w-2/3 rounded-full bg-[#888891]" />
            </div>
          </motion.div>

          <motion.div
            animate={{
              x: isDragging ? 28 : hasError ? 10 : 16,
              rotate: isDragging ? 15 : hasError ? 6 : 9,
              scale: isDragging ? 1.06 : 1,
            }}
            transition={SPRING_SOFT}
            className={[
              'absolute rounded-[9px] bg-white border border-black/[0.08] shadow-[0_2px_6px_rgba(17,17,19,0.045)]',
              compact ? 'w-9 h-11' : 'w-11 h-14',
            ].join(' ')}
          >
            <div className="mt-3 mx-2 space-y-1.5 opacity-45">
              <div
                className={`h-[2px] w-3/4 rounded-full ${
                  hasError ? 'bg-[#DC2626]' : 'bg-[#0057FF]'
                }`}
              />
              <div className="h-[2px] w-full rounded-full bg-[#888891]/60" />
            </div>
          </motion.div>

          <motion.div
            animate={{
              y: isDragging ? -9 : 0,
              scale: isDragging ? 1.08 : acceptedFlash ? 1.04 : 1,
            }}
            transition={SPRING_SOFT}
            className={[
              'relative z-10 rounded-[12px] flex items-center justify-center transition-colors duration-200',
              compact ? 'w-11 h-12' : 'w-[54px] h-[60px]',
              acceptedFlash
                ? 'bg-[#16A34A] text-white shadow-[0_12px_26px_rgba(22,163,74,0.3)]'
                : isDragging
                ? 'bg-[#0057FF] text-white shadow-[0_12px_28px_rgba(0,87,255,0.34)]'
                : hasError
                ? 'bg-[#DC2626] text-white shadow-[0_10px_24px_rgba(220,38,38,0.26)]'
                : 'bg-white text-[#111113] border border-black/[0.09] shadow-[0_6px_16px_rgba(17,17,19,0.07)] group-hover:-translate-y-1 group-hover:text-[#0057FF] group-hover:shadow-[0_12px_26px_rgba(0,87,255,0.16)]',
            ].join(' ')}
          >
            {acceptedFlash ? (
              <Check size={compact ? 19 : 22} strokeWidth={2.5} />
            ) : hasError ? (
              <AlertCircle size={compact ? 19 : 22} strokeWidth={2.2} />
            ) : isDragging && dragCount > 1 ? (
              <span className="font-mono text-[16px] font-bold tabular-nums leading-none">
                {dragCount}
              </span>
            ) : (
              <motion.span
                animate={isDragging ? { y: [0, -3, 0] } : { y: 0 }}
                transition={
                  isDragging
                    ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
                    : { duration: 0.2 }
                }
                className="inline-flex"
              >
                <Upload size={compact ? 18 : 21} strokeWidth={1.85} />
              </motion.span>
            )}
          </motion.div>
        </div>

        <h3
          className={[
            'relative z-10 font-semibold tracking-[-0.022em] text-balance',
            hasError ? 'text-[#991B1B]' : 'text-[#111113]',
            compact ? 'text-[15px]' : 'text-[19px] sm:text-[20px]',
          ].join(' ')}
        >
          {acceptedFlash
            ? acceptedTitle
            : isDragging
            ? dragTitle
            : hasError
            ? 'Unsupported file format'
            : title}
        </h3>

        <p
          className={`relative z-10 mt-1.5 text-[14px] leading-relaxed max-w-md ${
            hasError ? 'text-[#B91C1C]' : 'text-[#5B5B63]'
          }`}
        >
          {acceptedFlash
            ? 'Analyzing file signature...'
            : hasError
            ? invalidMessage
            : subtitle}
        </p>

        <div className="relative z-10 mt-6 flex items-center justify-center">
          <span
            className={[
              'inline-flex items-center justify-center rounded-[10px] px-5 min-h-[44px] text-[13.5px] font-medium whitespace-nowrap shrink-0 transition-all duration-150',
              acceptedFlash
                ? 'bg-[#16A34A] text-white shadow-[0_2px_8px_rgba(22,163,74,0.28)]'
                : isDragging
                ? 'bg-[#0046D5] text-white shadow-[0_4px_12px_rgba(0,87,255,0.3)]'
                : hasError
                ? 'bg-[#DC2626] text-white shadow-[0_2px_10px_rgba(220,38,38,0.24)]'
                : 'bg-[#111113] text-white shadow-[0_1px_2px_rgba(17,17,19,0.14)] group-hover:bg-[#0057FF] group-hover:shadow-[0_4px_14px_rgba(0,87,255,0.24)]',
            ].join(' ')}
          >
            {hasError ? 'Try another file' : buttonLabel}
          </span>
        </div>

        {formatsHint && (
          <p className="relative z-10 mt-5 font-mono text-[11px] text-[#76767F] tracking-[0.015em]">
            {formatsHint}
          </p>
        )}
      </div>
    </motion.div>
  );
};
