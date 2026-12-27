import React from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, Clock, Loader2 } from 'lucide-react';
import { JobStatus } from '../types/conversion';
import { EASE_OUT_EXPO } from '../utils/motion';

interface StatusIndicatorProps {
  status: JobStatus;
  progress?: number;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ status, progress }) => {
  if (status === 'completed') {
    return (
      <motion.span
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
        className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#15803D] whitespace-nowrap shrink-0"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" strokeOpacity="0.28" />
          <path d="M8 12.2l2.8 2.8L16.5 9" className="status-check-draw" />
        </svg>
        <span>Completed</span>
      </motion.span>
    );
  }
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0057FF] whitespace-nowrap shrink-0 tabular-nums font-mono">
        <Loader2 size={13.5} strokeWidth={2.2} className="animate-spin" />
        <span>{typeof progress === 'number' ? `${progress}%` : 'Processing'}</span>
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <motion.span
        initial={{ opacity: 0, x: -3 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.2 }}
        className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C62828] whitespace-nowrap shrink-0"
      >
        <AlertCircle size={13.5} strokeWidth={2.1} />
        <span>Failed</span>
      </motion.span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#888891] whitespace-nowrap shrink-0">
      <Clock size={13} strokeWidth={1.85} />
      <span>Ready</span>
    </span>
  );
};
