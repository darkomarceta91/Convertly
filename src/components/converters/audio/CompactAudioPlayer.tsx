import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { formatDuration } from '../../../services/mediaEngine/mediaProbe';

interface CompactAudioPlayerProps {
  src: string;
  label?: string;
}

export const CompactAudioPlayer: React.FC<CompactAudioPlayerProps> = ({ src, label }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setUnsupported(false);
  }, [src]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || unsupported) return;
    if (el.paused) {
      void el.play().catch(() => setUnsupported(true));
    } else {
      el.pause();
    }
  };

  if (unsupported) {
    return (
      <div className="rounded-[10px] bg-[#FAF9F7] px-3 py-2 text-[12px] text-[#76767F]">
        Native browser preview is unavailable for this audio encoding, but local FFmpeg conversion still works.
      </div>
    );
  }

  return (
    <div className="rounded-[11px] bg-[#FAF9F7] border border-black/[0.06] px-3 py-2.5 flex items-center gap-3">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onError={() => setUnsupported(true)}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? `Pause ${label || 'audio'}` : `Play ${label || 'audio'}`}
        className="w-8 h-8 rounded-full bg-[#111113] text-white flex items-center justify-center shrink-0 hover:bg-[#0057FF] transition-colors"
      >
        {playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 flex items-center gap-2.5">
        <span className="font-mono text-[11px] text-[#5B5B63] tabular-nums w-9 text-right shrink-0">
          {formatDuration(currentTime)}
        </span>
        <input
          type="range"
          aria-label="Audio playback progress"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.1}
          value={Math.min(currentTime, duration > 0 ? duration : 1)}
          onChange={(e) => {
            const v = Number(e.target.value);
            setCurrentTime(v);
            if (audioRef.current) audioRef.current.currentTime = v;
          }}
          className="flex-1 min-w-0 accent-[#0057FF] h-1.5"
        />
        <span className="font-mono text-[11px] text-[#76767F] tabular-nums w-9 shrink-0">
          {formatDuration(duration)}
        </span>
      </div>

      <div className="hidden sm:flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            if (audioRef.current) audioRef.current.muted = next;
          }}
          aria-label={muted ? 'Unmute' : 'Mute'}
          className="p-1 text-[#5B5B63] hover:text-[#111113]"
        >
          {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>
        <input
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            setMuted(v === 0);
            if (audioRef.current) {
              audioRef.current.volume = v;
              audioRef.current.muted = v === 0;
            }
          }}
          className="w-14 accent-[#111113] h-1"
        />
      </div>
    </div>
  );
};
