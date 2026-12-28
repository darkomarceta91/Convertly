import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="press-scale w-full flex items-center justify-center gap-2 px-3 py-2 rounded-[9px] bg-[#111113] text-white text-[12px] font-semibold hover:bg-[#0057FF] transition-colors"
      >
        <Download size={13.5} />
        <span>Install app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="press-scale w-full flex items-center justify-center gap-2 px-3 py-2 rounded-[9px] bg-white border border-black/[0.1] text-[#111113] text-[12px] font-semibold hover:bg-[#FAF9F7] transition-colors"
        >
          <Share size={13.5} />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 backdrop-blur-[3px] p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Install CONVERTLY on iOS"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-[20px] bg-white p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-[16px] font-bold text-[#111113]">
                  Install on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close installation guide"
                  className="p-1 rounded-[7px] text-[#888891] hover:text-[#111113] hover:bg-black/5"
                >
                  <X size={16} />
                </button>
              </div>
              <p className="text-[13.5px] text-[#5B5B63] leading-relaxed">
                1. Tap the <strong className="text-[#111113]">Share</strong> button in Safari&apos;s toolbar.<br />
                2. Scroll down and tap <strong className="text-[#111113]">Add to Home Screen</strong>.<br />
                3. Launch CONVERTLY anytime — local image, PDF, and ZIP tools work offline.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="press-scale w-full py-2.5 rounded-[10px] bg-[#111113] text-white text-[13px] font-semibold hover:bg-[#0057FF] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
