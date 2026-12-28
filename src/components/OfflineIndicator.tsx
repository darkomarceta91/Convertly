import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[75] max-w-[calc(100vw-2rem)] flex items-center gap-2 rounded-[10px] bg-[#111113] text-white px-3.5 py-2 text-[12px] font-medium shadow-[0_8px_24px_rgba(17,17,19,0.22)] border border-white/10"
    >
      <WifiOff size={13.5} className="text-[#F59E0B] shrink-0" />
      <span>
        Offline mode — local image, PDF, and ZIP tools remain available.
      </span>
    </div>
  );
};
