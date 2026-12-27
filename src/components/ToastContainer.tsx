import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { ToastMessage } from '../types/conversion';
import { EASE_OUT_EXPO } from '../utils/motion';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      className="fixed bottom-[max(5.25rem,calc(env(safe-area-inset-bottom)+4.5rem))] right-4 sm:bottom-5 sm:right-5 z-50 flex flex-col gap-2 max-w-[360px] w-[calc(100vw-2rem)] sm:w-[calc(100vw-2.5rem)] pointer-events-none"
      aria-live="polite"
      aria-atomic="false"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon =
            toast.type === 'success'
              ? CheckCircle2
              : toast.type === 'error'
              ? AlertCircle
              : toast.type === 'warning'
              ? AlertTriangle
              : Info;

          const iconColor =
            toast.type === 'success'
              ? 'text-[#16A34A]'
              : toast.type === 'error'
              ? 'text-[#DC2626]'
              : toast.type === 'warning'
              ? 'text-[#D97706]'
              : 'text-[#0057FF]';

          return (
            <motion.div
              key={toast.id}
              layout
              role="status"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="pointer-events-auto flex items-start gap-3 rounded-[14px] bg-white/95 backdrop-blur-xl px-4 py-3 shadow-[0_14px_34px_rgba(17,17,19,0.10),0_2px_6px_rgba(17,17,19,0.04),0_0_0_1px_rgba(17,17,19,0.075)]"
            >
              <Icon size={16} strokeWidth={2.1} className={`${iconColor} mt-[2px] shrink-0`} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[#111113] leading-snug">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="mt-0.5 text-[12px] text-[#5B5B63] leading-relaxed">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="text-[#888891] hover:text-[#111113] transition-colors p-1 -mr-1 shrink-0 rounded-md hover:bg-black/[0.04]"
              >
                <X size={14} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
