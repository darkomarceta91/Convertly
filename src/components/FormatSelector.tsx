import React, { useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  FileText,
  Film,
  Gauge,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Scan,
  Zap,
} from 'lucide-react';
import { ImageOutputFormat } from '../types/conversion';
import { ImageFormatMeta } from '../services/imageConverter';
import { SPRING_CONTROL } from '../utils/motion';

interface FormatSelectorProps {
  formats: ImageFormatMeta[];
  value: ImageOutputFormat;
  avifSupported: boolean | null;
  hasTransparentSource?: boolean;
  onChange: (format: ImageOutputFormat) => void;
}

interface FormatGroup {
  id: string;
  label: string;
  hint: string;
  formatIds: ImageOutputFormat[];
  gridClass: string;
}

const FORMAT_GROUPS: FormatGroup[] = [
  {
    id: 'web',
    label: 'Web & photo',
    hint: 'Everyday sharing',
    formatIds: ['webp', 'jpeg', 'png', 'avif'],
    gridClass: 'grid-cols-2 sm:grid-cols-4',
  },
  {
    id: 'archival',
    label: 'Archival & bitmap',
    hint: 'Uncompressed',
    formatIds: ['tiff', 'bmp'],
    gridClass: 'grid-cols-2',
  },
  {
    id: 'container',
    label: 'Document & icon',
    hint: 'Special output',
    formatIds: ['pdf', 'ico', 'gif'],
    gridClass: 'grid-cols-2 sm:grid-cols-3',
  },
];

const FORMAT_SHORT_META: Record<
  ImageOutputFormat,
  { purpose: string; icon: React.FC<{ size?: number; strokeWidth?: number; className?: string }> }
> = {
  png: { purpose: 'Lossless', icon: Layers },
  jpeg: { purpose: 'Compact photo', icon: Camera },
  webp: { purpose: 'Small for web', icon: Zap },
  avif: { purpose: 'Next-gen web', icon: Gauge },
  bmp: { purpose: 'Raw bitmap', icon: Grid2x2 },
  tiff: { purpose: 'Print archival', icon: Scan },
  pdf: { purpose: 'Single page', icon: FileText },
  ico: { purpose: 'Favicon', icon: ImageIcon },
  gif: { purpose: '256 colors', icon: Film },
};

export const FormatSelector: React.FC<FormatSelectorProps> = ({
  formats,
  value,
  avifSupported,
  hasTransparentSource = false,
  onChange,
}) => {
  const optionRefs = useRef<Partial<Record<ImageOutputFormat, HTMLButtonElement | null>>>({});

  const formatMap = useMemo(() => {
    const map = new Map<ImageOutputFormat, ImageFormatMeta>();
    for (const fmt of formats) map.set(fmt.id, fmt);
    return map;
  }, [formats]);

  const enabledOrder = useMemo(() => {
    const ordered: ImageOutputFormat[] = [];
    for (const group of FORMAT_GROUPS) {
      for (const id of group.formatIds) {
        if (!formatMap.has(id)) continue;
        if (id === 'avif' && avifSupported === false) continue;
        ordered.push(id);
      }
    }
    return ordered;
  }, [formatMap, avifSupported]);

  const moveSelection = (currentId: ImageOutputFormat, delta: number) => {
    const idx = enabledOrder.indexOf(currentId);
    if (idx === -1 || enabledOrder.length === 0) return;
    const nextIdx = (idx + delta + enabledOrder.length) % enabledOrder.length;
    const nextId = enabledOrder[nextIdx];
    onChange(nextId);
    optionRefs.current[nextId]?.focus({ preventScroll: true });
  };

  const handleRadioKeyDown = (e: React.KeyboardEvent, fmtId: ImageOutputFormat) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(fmtId, 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(fmtId, -1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = enabledOrder[0];
      if (first) {
        onChange(first);
        optionRefs.current[first]?.focus({ preventScroll: true });
      }
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = enabledOrder[enabledOrder.length - 1];
      if (last) {
        onChange(last);
        optionRefs.current[last]?.focus({ preventScroll: true });
      }
    }
  };

  const renderTile = (fmt: ImageFormatMeta) => {
    const active = value === fmt.id;
    const unavailable = fmt.id === 'avif' && avifSupported === false;
    const meta = FORMAT_SHORT_META[fmt.id];
    const Icon = meta.icon;
    const losesAlpha = hasTransparentSource && !fmt.supportsTransparency && !unavailable;
    const tabIndex =
      active && !unavailable ? 0 : enabledOrder[0] === fmt.id && avifSupported === false && value === 'avif' ? 0 : -1;

    return (
      <button
        key={fmt.id}
        ref={(el) => {
          optionRefs.current[fmt.id] = el;
        }}
        type="button"
        role="radio"
        aria-checked={active}
        aria-disabled={unavailable}
        tabIndex={unavailable ? -1 : tabIndex}
        disabled={unavailable}
        title={
          unavailable
            ? 'AVIF encoding is not supported by this browser engine.'
            : losesAlpha
            ? `${fmt.label} (.${fmt.extension}) — Transparent areas will be filled with white.`
            : `${fmt.label} (.${fmt.extension}) — ${fmt.note}`
        }
        onClick={() => onChange(fmt.id)}
        onKeyDown={(e) => handleRadioKeyDown(e, fmt.id)}
        className={[
          'group relative press-scale flex flex-col items-start justify-between p-2.5 sm:p-2.5 min-h-[60px] sm:min-h-[58px] rounded-[10px] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] focus-visible:ring-offset-1',
          unavailable
            ? 'bg-[#F5F4F1] text-[#A8A8B2] cursor-not-allowed border border-dashed border-black/[0.08]'
            : active
            ? 'text-white border border-transparent'
            : losesAlpha
            ? 'bg-[#FFFBF2] text-[#111113] border border-[#F5DDA3] hover:bg-[#FFF6E0] hover:border-[#E5B85B]'
            : 'bg-[#F4F3F0] text-[#111113] border border-transparent hover:bg-[#EAE9E4] hover:border-black/[0.06]',
        ].join(' ')}
      >
        {active && !unavailable && (
          <motion.span
            layoutId="image-format-active"
            transition={SPRING_CONTROL}
            className={[
              'absolute inset-0 rounded-[10px]',
              losesAlpha
                ? 'bg-[#0057FF] shadow-[0_4px_14px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.22)] ring-2 ring-[#F59E0B]/70 ring-offset-1'
                : 'bg-[#0057FF] shadow-[0_4px_14px_rgba(0,87,255,0.28),inset_0_0.5px_0_rgba(255,255,255,0.22)]',
            ].join(' ')}
            aria-hidden="true"
          />
        )}

        <div className="relative z-10 w-full flex items-center justify-between gap-1">
          <span className="font-mono text-[12.5px] font-semibold tracking-[-0.01em] leading-none">
            {fmt.label}
          </span>
          {losesAlpha ? (
            <AlertTriangle
              size={12.5}
              strokeWidth={2.2}
              className={active ? 'text-[#FDE68A]' : 'text-[#D97706]'}
              aria-label="Does not preserve transparency"
            />
          ) : (
            <Icon
              size={12.5}
              strokeWidth={active ? 2.1 : 1.75}
              className={
                unavailable
                  ? 'text-[#B8B8C0]'
                  : active
                  ? 'text-white/90'
                  : 'text-[#76767F] group-hover:text-[#0057FF] group-hover:scale-105 transition-all'
              }
            />
          )}
        </div>

        <div className="relative z-10 mt-1.5 w-full flex items-center justify-between gap-1">
          <span
            className={[
              'text-[10.5px] leading-none truncate',
              unavailable
                ? 'text-[#B0B0B8]'
                : active
                ? 'text-white/85 font-medium'
                : losesAlpha
                ? 'text-[#92400E]'
                : 'text-[#6B6B74]',
            ].join(' ')}
          >
            {unavailable ? 'No encoder' : losesAlpha ? 'Drops alpha' : meta.purpose}
          </span>

          {fmt.supportsTransparency && !unavailable && (
            <span
              title="Preserves transparency (alpha channel)"
              aria-label="Supports transparency"
              className={[
                'text-[10px] font-mono leading-none shrink-0',
                active ? 'text-white/85 font-semibold' : 'text-[#76767F]',
              ].join(' ')}
            >
              α
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div role="radiogroup" aria-label="Output format" className="space-y-3.5">
      {FORMAT_GROUPS.map((group) => {
        const items = group.formatIds
          .map((id) => formatMap.get(id))
          .filter((f): f is ImageFormatMeta => Boolean(f));
        if (items.length === 0) return null;

        return (
          <div key={group.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[11px] font-medium text-[#5B5B63] tracking-[-0.005em]">
                {group.label}
              </span>
              <span className="text-[10.5px] text-[#888891]">
                {group.id === 'web' ? 'α = preserves transparency' : group.hint}
              </span>
            </div>
            <div className={`grid ${group.gridClass} gap-2`}>
              {items.map((fmt) => renderTile(fmt))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
