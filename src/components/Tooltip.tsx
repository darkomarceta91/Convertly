import React, { useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_OUT_EXPO } from '../utils/motion';

interface TooltipProps {
  content: string;
  children: React.ReactElement;
  side?: 'top' | 'bottom';
  delayMs?: number;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = 'top',
  delayMs = 260,
}) => {
  const [open, setOpen] = useState(false);
  const timerRef = React.useRef<number | undefined>(undefined);
  const id = useId();

  const show = () => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), delayMs);
  };

  const hide = () => {
    window.clearTimeout(timerRef.current);
    setOpen(false);
  };

  React.useEffect(() => {
    return () => window.clearTimeout(timerRef.current);
  }, []);

  if (!content) return children;

  const isTop = side === 'top';

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={open ? id : undefined}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: isTop ? 4 : -4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: isTop ? 2 : -2, scale: 0.96 }}
            transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
            className={[
              'pointer-events-none hidden sm:block absolute left-1/2 -translate-x-1/2 z-50 px-2.5 py-1.5 rounded-[8px] bg-[#111113] text-white text-[11.5px] font-medium leading-tight whitespace-nowrap shadow-[0_8px_22px_rgba(17,17,19,0.2)]',
              isTop ? 'bottom-full mb-2' : 'top-full mt-2',
            ].join(' ')}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
};
