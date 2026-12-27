import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { EASE_OUT_EXPO } from '../utils/motion';

export interface DropdownOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

interface DropdownSelectProps<T extends string | number> {
  options: DropdownOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

export function DropdownSelect<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  className = '',
}: DropdownSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      setActiveIndex(Math.max(0, options.findIndex((o) => o.value === value)));
    }
    setOpen((v) => !v);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setActiveIndex(Math.max(0, options.findIndex((o) => o.value === value)));
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const target = options[activeIndex];
      if (target) {
        onChange(target.value);
      }
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={[
          'press-scale inline-flex items-center justify-between gap-2.5 min-w-[144px] min-h-[44px] sm:min-h-[38px] px-3.5 rounded-[10px] bg-white border text-[13px] font-medium text-[#111113] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] focus-visible:ring-offset-1',
          open
            ? 'border-[#0057FF] shadow-[0_0_0_3px_rgba(0,87,255,0.10)]'
            : 'border-black/[0.11] hover:border-black/[0.22] hover:bg-[#FAF9F7]',
          disabled ? 'opacity-50 cursor-not-allowed' : '',
        ].join(' ')}
      >
        <span className="font-mono tabular-nums truncate">{selected?.label}</span>
        <ChevronDown
          size={14}
          strokeWidth={2}
          className={`text-[#76767F] shrink-0 transition-transform duration-180 ${
            open ? 'rotate-180 text-[#0057FF]' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -3, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
            className="absolute right-0 mt-1.5 z-40 min-w-full w-[196px] rounded-[12px] bg-white p-1 border border-black/[0.08] shadow-[0_14px_34px_rgba(17,17,19,0.12),0_2px_6px_rgba(17,17,19,0.04)]"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isFocused = idx === activeIndex;
              return (
                <li
                  key={String(opt.value)}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={[
                    'flex items-center justify-between gap-2 px-3 min-h-[40px] sm:min-h-[34px] rounded-[8px] text-[12.5px] cursor-pointer transition-colors',
                    isFocused ? 'bg-[#F3F2EF]' : '',
                    isSelected
                      ? 'text-[#0057FF] font-semibold'
                      : 'text-[#111113] font-medium',
                  ].join(' ')}
                >
                  <span className="truncate font-mono tabular-nums">{opt.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {opt.hint && (
                      <span className="text-[11px] font-sans font-normal text-[#888891]">
                        {opt.hint}
                      </span>
                    )}
                    {isSelected && <Check size={13.5} strokeWidth={2.4} className="text-[#0057FF]" />}
                  </span>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
