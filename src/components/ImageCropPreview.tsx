import React, { useEffect, useRef, useState } from 'react';
import { Move } from 'lucide-react';
import { ImageConversionOptions } from '../types/conversion';
import { computeImageOutputPlan } from '../services/imageConverter';

interface ImageCropPreviewProps {
  src: string;
  alt: string;
  rawWidth?: number;
  rawHeight?: number;
  options: ImageConversionOptions;
  onChangeFocus: (focusX: number, focusY: number) => void;
}

/**
 * Renders the single-image preview with exact live rotation, flip, and interactive
 * drag-to-reposition crop framing matching canvas export pixel-for-pixel.
 */
export const ImageCropPreview: React.FC<ImageCropPreviewProps> = ({
  src,
  alt,
  rawWidth,
  rawHeight,
  options,
  onChangeFocus,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 520, height: 260 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startFocusX: number;
    startFocusY: number;
    slackW: number;
    slackH: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setBox({
        width: Math.max(120, el.clientWidth - 40),
        height: Math.max(120, el.clientHeight - 40),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rotation = options.rotation ?? 0;
  const flipH = Boolean(options.flipHorizontal);
  const flipV = Boolean(options.flipVertical);
  const isSideways = rotation === 90 || rotation === 270;
  const isCropping = options.resizeMode === 'crop';

  // Fallback simple preview when intrinsic dimensions haven't loaded yet
  if (!rawWidth || !rawHeight) {
    const sx = flipH ? -1 : 1;
    const sy = flipV ? -1 : 1;
    return (
      <div
        ref={containerRef}
        className="h-[220px] sm:h-[280px] transparency-grid flex items-center justify-center p-5 sm:p-6 overflow-hidden"
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          style={
            rotation !== 0 || flipH || flipV
              ? { transform: `scale(${sx}, ${sy}) rotate(${rotation}deg)` }
              : undefined
          }
          className="max-h-full max-w-full object-contain rounded-[4px] shadow-[0_2px_12px_rgba(0,0,0,0.06)] transition-transform duration-200 ease-out"
        />
      </div>
    );
  }

  const plan = computeImageOutputPlan(rawWidth, rawHeight, options);
  const orientedW = plan.orientedWidth;
  const orientedH = plan.orientedHeight;

  // Fit oriented image cleanly inside container while keeping exact aspect ratio
  const fitScale = Math.min(box.width / orientedW, box.height / orientedH);
  const dispW = Math.max(24, Math.round(orientedW * fitScale));
  const dispH = Math.max(24, Math.round(orientedH * fitScale));

  // Unrotated image pixel dimensions inside the oriented display box
  const innerW = isSideways ? dispH : dispW;
  const innerH = isSideways ? dispW : dispH;

  const sx = flipH ? -1 : 1;
  const sy = flipV ? -1 : 1;

  // Crop overlay percentages relative to oriented image
  const cropLeftPct = (plan.sx / orientedW) * 100;
  const cropTopPct = (plan.sy / orientedH) * 100;
  const cropWidthPct = (plan.sw / orientedW) * 100;
  const cropHeightPct = (plan.sh / orientedH) * 100;

  const slackW = Math.max(0, dispW - (plan.sw / orientedW) * dispW);
  const slackH = Math.max(0, dispH - (plan.sh / orientedH) * dispH);
  const canDrag = isCropping && (slackW > 2 || slackH > 2);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canDrag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startFocusX: options.cropFocusX ?? 0.5,
      startFocusY: options.cropFocusY ?? 0.5,
      slackW,
      slackH,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const nextX =
      drag.slackW > 2
        ? Math.max(0, Math.min(1, drag.startFocusX + dx / drag.slackW))
        : drag.startFocusX;
    const nextY =
      drag.slackH > 2
        ? Math.max(0, Math.min(1, drag.startFocusY + dy / drag.slackH))
        : drag.startFocusY;
    onChangeFocus(nextX, nextY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragRef.current = null;
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative h-[240px] sm:h-[300px] transparency-grid flex items-center justify-center p-5 overflow-hidden select-none"
    >
      <div
        className="relative shrink-0 rounded-[4px] shadow-[0_2px_12px_rgba(0,0,0,0.08)] overflow-hidden"
        style={{ width: `${dispW}px`, height: `${dispH}px` }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: `${innerW}px`,
            height: `${innerH}px`,
            maxWidth: 'none',
            maxHeight: 'none',
            transform: `translate(-50%, -50%) scale(${sx}, ${sy}) rotate(${rotation}deg)`,
          }}
          className="pointer-events-none select-none transition-transform duration-150 ease-out"
        />

        {isCropping && (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              left: `${cropLeftPct}%`,
              top: `${cropTopPct}%`,
              width: `${cropWidthPct}%`,
              height: `${cropHeightPct}%`,
              boxShadow: '0 0 0 9999px rgba(17, 17, 19, 0.56)',
            }}
            className={`absolute border-2 border-[#0057FF] touch-none ${
              canDrag ? 'cursor-move' : 'cursor-default'
            }`}
          >
            {/* Rule-of-thirds guides */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/35" />
              ))}
            </div>
            {/* Corner handles */}
            <span className="pointer-events-none absolute -top-0.5 -left-0.5 w-3 h-3 border-t-2 border-l-2 border-white" />
            <span className="pointer-events-none absolute -top-0.5 -right-0.5 w-3 h-3 border-t-2 border-r-2 border-white" />
            <span className="pointer-events-none absolute -bottom-0.5 -left-0.5 w-3 h-3 border-b-2 border-l-2 border-white" />
            <span className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-3 h-3 border-b-2 border-r-2 border-white" />

            {canDrag && (
              <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[#111113]/75 text-white text-[10px] font-medium whitespace-nowrap backdrop-blur-[2px]">
                <Move size={10} />
                <span>Drag</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact live orientation / crop badge */}
      {(rotation !== 0 || flipH || flipV || isCropping) && (
        <div className="pointer-events-none absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-[#111113]/80 text-white font-mono text-[10.5px] tabular-nums backdrop-blur-[2px]">
          {rotation !== 0 && <span>{rotation}°</span>}
          {flipH && <span>Flip H</span>}
          {flipV && <span>Flip V</span>}
          {isCropping && (
            <span>
              Crop {plan.width}×{plan.height}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
