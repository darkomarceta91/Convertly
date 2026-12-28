import React, { useEffect, useState } from 'react';
import { formatDuration } from '../../../services/mediaEngine/mediaProbe';
import { VideoRotation } from '../../../services/videoConverter/types';

interface CompactVideoPlayerProps {
  src: string;
  width?: number;
  height?: number;
  durationSec?: number;
  rotation?: VideoRotation;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  reverse?: boolean;
  muted?: boolean;
}

export const CompactVideoPlayer: React.FC<CompactVideoPlayerProps> = ({
  src,
  width,
  height,
  durationSec,
  rotation = 0,
  flipHorizontal = false,
  flipVertical = false,
  reverse = false,
  muted = false,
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

  const isSideways = rotation === 90 || rotation === 270;
  const aspectRatio = width && height ? width / height : 16 / 9;
  const fitScale = isSideways ? Math.min(1, 1 / aspectRatio, aspectRatio) : 1;
  const sx = (flipHorizontal ? -1 : 1) * fitScale;
  const sy = (flipVertical ? -1 : 1) * fitScale;
  const hasTransform = rotation !== 0 || flipHorizontal || flipVertical;
  const displayWidth = isSideways ? height : width;
  const displayHeight = isSideways ? width : height;

  const activeTags: string[] = [];
  if (rotation !== 0) activeTags.push(`${rotation}°`);
  if (flipHorizontal) activeTags.push('Flip H');
  if (flipVertical) activeTags.push('Flip V');
  if (reverse) activeTags.push('Reverse');
  if (muted) activeTags.push('Muted');

  return (
    <div className="rounded-[12px] overflow-hidden bg-[#111113] border border-black/[0.08]">
      <div className="relative flex items-center justify-center overflow-hidden bg-[#111113] max-h-[360px]">
        <video
          src={src}
          controls
          playsInline
          muted={muted}
          preload="metadata"
          onError={() => setUnsupported(true)}
          style={
            hasTransform
              ? {
                  transform: `scale(${sx}, ${sy}) rotate(${rotation}deg)`,
                  transformOrigin: 'center center',
                }
              : undefined
          }
          className="w-full max-h-[360px] object-contain bg-[#111113] block transition-transform duration-200 ease-out"
        />
      </div>
      {(width || durationSec || activeTags.length > 0) && (
        <div className="px-3.5 py-2 bg-[#1A1A1E] text-[#D4D4D8] flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>
              {displayWidth && displayHeight
                ? `${displayWidth} × ${displayHeight}${isSideways ? ' (rotated)' : ''}`
                : 'Video preview'}
            </span>
            {activeTags.map((tag) => (
              <span
                key={tag}
                className="px-1.5 py-0.5 rounded-[4px] bg-white/10 text-white text-[10.5px] font-medium"
              >
                {tag}
              </span>
            ))}
          </div>
          <span>{durationSec ? formatDuration(durationSec) : ''}</span>
        </div>
      )}
    </div>
  );
};
