import React, { useEffect, useState } from 'react';
import { formatDuration } from '../../../services/mediaEngine/mediaProbe';

interface CompactVideoPlayerProps {
  src: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

export const CompactVideoPlayer: React.FC<CompactVideoPlayerProps> = ({
  src,
  width,
  height,
  durationSec,
}) => {
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    setUnsupported(false);
  }, [src]);

  if (unsupported) {
    return (
      <div className="rounded-[12px] bg-[#FAF9F7] border border-black/[0.06] px-4 py-6 text-center text-[13px] text-[#5B5B63]">
        Native browser preview is unavailable for this video codec/container (common with MKV or AVI).
        You can still convert it locally to MP4 or WEBM.
      </div>
    );
  }

  return (
    <div className="rounded-[12px] overflow-hidden bg-[#111113] border border-black/[0.08]">
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        onError={() => setUnsupported(true)}
        className="w-full max-h-[360px] object-contain bg-[#111113] block"
      />
      {(width || durationSec) && (
        <div className="px-3.5 py-2 bg-[#1A1A1E] text-[#D4D4D8] flex items-center justify-between text-[11.5px] font-mono tabular-nums">
          <span>
            {width && height ? `${width} × ${height}` : 'Video preview'}
          </span>
          <span>{durationSec ? formatDuration(durationSec) : ''}</span>
        </div>
      )}
    </div>
  );
};
