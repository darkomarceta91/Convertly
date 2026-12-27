import React from 'react';
import { motion } from 'framer-motion';

interface ConvertlyLogoMarkProps {
  size?: number;
  mode?: 'idle' | 'processing' | 'loading';
  className?: string;
}

/**
 * CONVERTLY signature mark: two minimal directional file-exchange planes
 * morphing cleanly into one another. Used across the sidebar lockup, loading
 * states, and the active conversion processing sequence.
 */
export const ConvertlyLogoMark: React.FC<ConvertlyLogoMarkProps> = ({
  size = 28,
  mode = 'idle',
  className = '',
}) => {
  const isActive = mode === 'processing' || mode === 'loading';
  const radius = Math.round(size * 0.285);

  return (
    <span
      className={[
        'inline-flex items-center justify-center shrink-0 bg-[#111113] text-white shadow-[0_1px_2px_rgba(17,17,19,0.22),inset_0_0.5px_0_rgba(255,255,255,0.2)] transition-colors duration-200',
        className,
      ].join(' ')}
      style={{ width: size, height: size, borderRadius: radius }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <motion.path
          d="M5 8.5h13l-3.6-3.6"
          stroke="#FFFFFF"
          strokeWidth="2.35"
          animate={
            isActive
              ? { x: [0, 2.2, 0], opacity: [0.85, 1, 0.85] }
              : { x: 0, opacity: 1 }
          }
          transition={
            isActive
              ? {
                  duration: mode === 'processing' ? 1.15 : 1.5,
                  repeat: Infinity,
                  ease: [0.4, 0, 0.2, 1],
                }
              : { duration: 0.2 }
          }
        />
        <motion.path
          d="M19 15.5H6l3.6 3.6"
          stroke="#3B82F6"
          strokeWidth="2.35"
          animate={
            isActive
              ? { x: [0, -2.2, 0], opacity: [0.85, 1, 0.85] }
              : { x: 0, opacity: 1 }
          }
          transition={
            isActive
              ? {
                  duration: mode === 'processing' ? 1.15 : 1.5,
                  repeat: Infinity,
                  ease: [0.4, 0, 0.2, 1],
                }
              : { duration: 0.2 }
          }
        />
      </svg>
    </span>
  );
};
