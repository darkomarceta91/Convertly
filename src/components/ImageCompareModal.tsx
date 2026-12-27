import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Download, MoveHorizontal, RotateCcw, X } from 'lucide-react';
import { ConversionJob } from '../types/conversion';
import { formatBytes, formatPercentDelta } from '../utils/fileUtils';
import { downloadArtifact } from '../services/conversionManager';
import { EASE_OUT_EXPO, SPRING_CONTROL } from '../utils/motion';
import { Tooltip } from './Tooltip';

interface ImageCompareModalProps {
  job: ConversionJob | null;
  hasTransparency?: boolean;
  onClose: () => void;
}

const NO_ALPHA_FORMATS = new Set(['JPG', 'JPEG', 'BMP']);

export const ImageCompareModal: React.FC<ImageCompareModalProps> = ({
  job,
  hasTransparency = false,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<'side-by-side' | 'slider'>('slider');
  const [sliderPos, setSliderPos] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const jobId = job?.id ?? null;

  useEffect(() => {
    if (!jobId) return;
    setViewMode('slider');
    setSliderPos(50);
    setIsDragging(false);
    const frame = window.requestAnimationFrame(() => {
      downloadBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [jobId]);

  useEffect(() => {
    if (!job) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      // Avoid double-stepping when range input or slider handle handles its own keyboard events
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.getAttribute('role') === 'slider'
      ) {
        return;
      }
      if (viewMode === 'slider' && e.key === 'ArrowLeft') {
        e.preventDefault();
        setSliderPos((p) => Math.max(0, Math.round((p - (e.shiftKey ? 10 : 5)) * 10) / 10));
      } else if (viewMode === 'slider' && e.key === 'ArrowRight') {
        e.preventDefault();
        setSliderPos((p) => Math.min(100, Math.round((p + (e.shiftKey ? 10 : 5)) * 10) / 10));
      } else if (viewMode === 'slider' && e.key === '0') {
        setSliderPos(50);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [job, onClose, viewMode]);

  const updateFromClientX = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    setSliderPos(Math.round(pct * 10) / 10);
  };

  const handleDividerKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSliderPos((p) => Math.max(0, Math.round((p - step) * 10) / 10));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSliderPos((p) => Math.min(100, Math.round((p + step) * 10) / 10));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSliderPos(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSliderPos(100);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSliderPos(50);
    }
  };

  const delta = job?.result ? formatPercentDelta(job.originalSize, job.result.size) : null;
  const diffBytes = job?.result ? job.originalSize - job.result.size : 0;
  const droppedAlpha =
    Boolean(job?.result && hasTransparency && NO_ALPHA_FORMATS.has(job.result.format.toUpperCase()));

  const aspectW = job?.width || job?.result?.width || 16;
  const aspectH = job?.height || job?.result?.height || 10;
  const frameAspectStyle = {
    aspectRatio: `${aspectW} / ${aspectH}`,
  };

  return (
    <AnimatePresence>
      {job && job.result && (
        <motion.div
          key="compare-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0D0D11]/55 backdrop-blur-[5px] p-0 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview comparison for ${job.originalName}`}
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.26, ease: EASE_OUT_EXPO }}
            className="w-full max-w-5xl rounded-t-[20px] sm:rounded-[20px] bg-white shadow-[0_32px_88px_rgba(17,17,19,0.28),0_0_0_1px_rgba(17,17,19,0.08)] overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[92dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile sheet grab handle */}
            <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0" aria-hidden="true">
              <div className="w-9 h-1 rounded-full bg-black/[0.14]" />
            </div>

            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 px-4 sm:px-6 py-3 sm:py-3.5 border-b border-black/[0.065] shrink-0">
              <div className="min-w-0 flex-1">
                <h3 className="text-[14.5px] font-semibold tracking-[-0.012em] text-[#111113] truncate">
                  {job.originalName}
                </h3>
                <p className="text-[12px] text-[#5B5B63] font-mono tabular-nums mt-0.5 truncate">
                  {job.originalFormat} → {job.result.format}
                  <span className="text-black/20 mx-1.5" aria-hidden="true">·</span>
                  <span>{formatBytes(job.originalSize)} → {formatBytes(job.result.size)}</span>
                  {delta && delta.direction !== 'same' && (
                    <span
                      className={
                        delta.direction === 'smaller'
                          ? ' text-[#15803D] font-semibold ml-1.5'
                          : ' text-[#B45309] font-semibold ml-1.5'
                      }
                    >
                      {delta.label}
                    </span>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="relative flex items-center gap-0.5 p-0.5 bg-[#F2F1EE] rounded-[9px]">
                  {([
                    ['slider', 'Slider'],
                    ['side-by-side', 'Side by side'],
                  ] as const).map(([mode, label]) => {
                    const active = viewMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setViewMode(mode)}
                        className={`relative px-2.5 sm:px-3 min-h-[36px] sm:min-h-[34px] text-[12px] font-medium rounded-[7px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] ${
                          active ? 'text-[#111113] font-semibold' : 'text-[#5B5B63] hover:text-[#111113]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="compare-view-pill"
                            transition={SPRING_CONTROL}
                            className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">{label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop Download button (mobile uses sticky bottom bar so it's always reachable) */}
                <button
                  ref={downloadBtnRef}
                  type="button"
                  onClick={() => job.result && downloadArtifact(job.result)}
                  className="hidden sm:inline-flex press-scale group items-center justify-center gap-1.5 px-4 min-h-[40px] rounded-[9px] bg-[#0057FF] text-white text-[12.5px] font-semibold shadow-[0_2px_10px_rgba(0,87,255,0.24)] hover:bg-[#0046D5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
                >
                  <Download size={14} strokeWidth={2.2} className="group-hover:translate-y-[1px] transition-transform" />
                  <span>Download {job.result.format}</span>
                </button>

                <Tooltip content="Close preview (Esc)" side="bottom">
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close preview"
                    className="press-scale min-w-[42px] min-h-[42px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-[9px] text-[#76767F] hover:bg-black/[0.05] hover:text-[#111113] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF]"
                  >
                    <X size={17} />
                  </button>
                </Tooltip>
              </div>
            </div>

            {/* Viewport */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-[#FAF9F7] space-y-4">
              {viewMode === 'side-by-side' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-stretch">
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between text-[12px] text-[#5B5B63] mb-2 px-0.5">
                      <span className="font-semibold tracking-[0.04em] uppercase text-[11px] text-[#111113]">
                        Original
                      </span>
                      <span className="font-mono tabular-nums text-[#76767F]">
                        {job.originalFormat} · {formatBytes(job.originalSize)}
                        {job.width && job.height ? ` · ${job.width}×${job.height}` : ''}
                      </span>
                    </div>
                    <div
                      style={frameAspectStyle}
                      className="w-full max-h-[52dvh] min-h-[200px] rounded-[14px] shadow-surface transparency-grid flex items-center justify-center p-3 sm:p-4 overflow-hidden"
                    >
                      {job.previewUrl ? (
                        <img
                          src={job.previewUrl}
                          alt={`Original ${job.originalName}`}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-[13px] text-[#888891]">Preview unavailable</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col">
                    <div className="flex items-center justify-between text-[12px] text-[#5B5B63] mb-2 px-0.5">
                      <span className="font-semibold tracking-[0.04em] uppercase text-[11px] text-[#0057FF]">
                        Converted
                      </span>
                      <span className="font-mono tabular-nums text-[#76767F]">
                        {job.result.format} · {formatBytes(job.result.size)}
                        {job.result.width && job.result.height
                          ? ` · ${job.result.width}×${job.result.height}`
                          : ''}
                      </span>
                    </div>
                    <div
                      style={frameAspectStyle}
                      className="w-full max-h-[52dvh] min-h-[200px] rounded-[14px] shadow-surface transparency-grid flex items-center justify-center p-3 sm:p-4 overflow-hidden"
                    >
                      <img
                        src={job.result.url}
                        alt={`Converted ${job.result.filename}`}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center">
                  {/* Proportion-locked comparison frame prevents layout shift */}
                  <div
                    ref={stageRef}
                    style={frameAspectStyle}
                    className={[
                      'relative w-full max-w-3xl max-h-[54dvh] min-h-[220px] rounded-[14px] shadow-surface transparency-grid overflow-hidden select-none touch-none cursor-ew-resize mx-auto',
                      isDragging ? 'ring-2 ring-[#0057FF]/30' : '',
                    ].join(' ')}
                    onDoubleClick={() => setSliderPos(50)}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setIsDragging(true);
                      updateFromClientX(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                      updateFromClientX(e.clientX);
                    }}
                    onPointerUp={() => setIsDragging(false)}
                    onPointerCancel={() => setIsDragging(false)}
                  >
                    {job.previewUrl && (
                      <img
                        src={job.previewUrl}
                        alt={`Original ${job.originalName}`}
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                      />
                    )}
                    <div
                      className="absolute inset-0 overflow-hidden pointer-events-none"
                      style={{ clipPath: `inset(0 0 0 ${sliderPos}%)` }}
                    >
                      <img
                        src={job.result.url}
                        alt={`Converted ${job.result.filename}`}
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-contain"
                      />
                    </div>

                    {/* Focusable vertical divider handle */}
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Before and after comparison divider"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(sliderPos)}
                      aria-valuetext={`${Math.round(sliderPos)}% original visible`}
                      onKeyDown={handleDividerKeyDown}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setSliderPos(50);
                      }}
                      className="absolute top-0 bottom-0 w-[2px] bg-[#0057FF] shadow-[0_0_8px_rgba(0,87,255,0.45)] focus-visible:outline-none cursor-ew-resize"
                      style={{ left: `${sliderPos}%`, transform: 'translateX(-50%)' }}
                    >
                      <div
                        className={[
                          'w-11 h-11 sm:w-10 sm:h-10 rounded-full bg-white absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center text-[#0057FF] transition-transform duration-150',
                          isDragging
                            ? 'scale-105 shadow-[0_6px_18px_rgba(0,87,255,0.28),0_0_0_2px_#0057FF]'
                            : 'shadow-[0_4px_14px_rgba(17,17,19,0.24),0_0_0_1.5px_rgba(0,87,255,0.48)]',
                        ].join(' ')}
                      >
                        <MoveHorizontal size={16} strokeWidth={2.2} />
                      </div>
                    </div>

                    <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-[7px] bg-[#111113]/80 backdrop-blur-sm text-white text-[10.5px] font-semibold tracking-[0.06em] uppercase pointer-events-none">
                      Original
                    </span>
                    <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-[7px] bg-[#0057FF]/92 backdrop-blur-sm text-white text-[10.5px] font-semibold tracking-[0.06em] uppercase pointer-events-none">
                      Converted · {job.result.format}
                    </span>
                  </div>

                  {/* Slider scrubber & explicit Reset position button */}
                  <div className="w-full max-w-3xl mt-4 flex items-center gap-3">
                    <span className="text-[11px] font-semibold tracking-[0.05em] uppercase text-[#5B5B63] whitespace-nowrap hidden sm:inline">
                      Original
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={0.5}
                      value={sliderPos}
                      onChange={(e) => setSliderPos(Number(e.target.value))}
                      aria-label="Comparison split position"
                      style={{ '--range-progress': `${sliderPos}%` } as React.CSSProperties}
                      className="convertly-slider w-full min-h-[28px]"
                    />
                    <span className="text-[11px] font-semibold tracking-[0.05em] uppercase text-[#0057FF] whitespace-nowrap hidden sm:inline">
                      Converted
                    </span>
                    <Tooltip content="Reset divider to center (50%)" side="top">
                      <button
                        type="button"
                        onClick={() => setSliderPos(50)}
                        disabled={Math.abs(sliderPos - 50) < 0.5}
                        className="press-scale group inline-flex items-center gap-1.5 px-2.5 min-h-[38px] sm:min-h-[32px] rounded-[8px] bg-white border border-black/[0.09] text-[11.5px] font-medium text-[#111113] hover:bg-[#F2F1EE] disabled:opacity-45 disabled:cursor-default whitespace-nowrap shrink-0"
                      >
                        <RotateCcw
                          size={12}
                          className="group-hover:-rotate-45 transition-transform duration-200"
                        />
                        <span>Reset</span>
                      </button>
                    </Tooltip>
                  </div>
                </div>
              )}

              {/* Clear real-output file size & savings strip */}
              <div className="w-full max-w-3xl mx-auto rounded-[12px] bg-white border border-black/[0.07] px-4 py-3 grid grid-cols-3 gap-3 text-[12px]">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-medium text-[#76767F] uppercase tracking-[0.04em]">
                    Original
                  </p>
                  <p className="mt-0.5 font-mono font-semibold text-[#111113] tabular-nums truncate">
                    {formatBytes(job.originalSize)}
                  </p>
                  {job.width && job.height && (
                    <p className="font-mono text-[10.5px] text-[#888891] tabular-nums">
                      {job.width}×{job.height}
                    </p>
                  )}
                </div>

                <div className="min-w-0">
                  <p className="text-[10.5px] font-medium text-[#0057FF] uppercase tracking-[0.04em]">
                    Converted
                  </p>
                  <p className="mt-0.5 font-mono font-semibold text-[#111113] tabular-nums truncate">
                    {formatBytes(job.result.size)}
                  </p>
                  {job.result.width && job.result.height && (
                    <p className="font-mono text-[10.5px] text-[#888891] tabular-nums">
                      {job.result.width}×{job.result.height}
                    </p>
                  )}
                </div>

                <div className="min-w-0 text-right">
                  <p className="text-[10.5px] font-medium text-[#76767F] uppercase tracking-[0.04em]">
                    Difference
                  </p>
                  <p
                    className={`mt-0.5 font-mono font-semibold tabular-nums truncate ${
                      delta?.direction === 'smaller'
                        ? 'text-[#15803D]'
                        : delta?.direction === 'larger'
                        ? 'text-[#B45309]'
                        : 'text-[#5B5B63]'
                    }`}
                  >
                    {delta && delta.direction !== 'same' ? delta.label : '0%'}
                  </p>
                  <p className="font-mono text-[10.5px] text-[#888891] tabular-nums truncate">
                    {diffBytes > 0
                      ? `Saved ${formatBytes(diffBytes)}`
                      : diffBytes < 0
                      ? `+${formatBytes(Math.abs(diffBytes))}`
                      : 'Same size'}
                  </p>
                </div>
              </div>

              {droppedAlpha && (
                <div className="w-full max-w-3xl mx-auto flex items-start gap-2 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2.5 text-[12px] text-[#92400E] leading-relaxed">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#D97706]" />
                  <p>
                    Transparency was flattened onto white because {job.result.format} does not support an alpha channel. Choose PNG or WEBP to keep transparency.
                  </p>
                </div>
              )}

              {job.note && !droppedAlpha && (
                <p className="text-[12px] text-[#5B5B63] text-center max-w-2xl mx-auto">
                  {job.note}
                </p>
              )}
            </div>

            {/* Sticky mobile Download bar so action is never obscured on Android portrait/landscape */}
            <div className="sm:hidden border-t border-black/[0.065] bg-white px-4 pt-3 pb-safe-bar shrink-0">
              <button
                type="button"
                onClick={() => job.result && downloadArtifact(job.result)}
                className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold shadow-[0_2px_10px_rgba(0,87,255,0.24)] active:bg-[#0046D5]"
              >
                <Download size={15} strokeWidth={2.2} />
                <span>Download {job.result.format} ({formatBytes(job.result.size)})</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
