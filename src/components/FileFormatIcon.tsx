import React from 'react';

interface FileFormatIconProps {
  format: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

function getFormatStyle(fmt: string): {
  accent: string;
  tint: string;
  fold: string;
} {
  const f = fmt.toUpperCase();
  if (['JPG', 'JPEG', 'PNG', 'WEBP', 'AVIF', 'HEIC', 'HEIF', 'HIF', 'BMP', 'ICO', 'TIFF', 'TIF', 'IMG', 'OPT'].includes(f)) {
    return { accent: '#0057FF', tint: '#EEF4FF', fold: '#D2E1FF' };
  }
  if (f === 'PDF') {
    return { accent: '#C62828', tint: '#FDF4F4', fold: '#F6D8D8' };
  }
  if (['ZIP', 'RAR', '7Z', 'TAR', 'GZ', 'ARCHIVE'].includes(f)) {
    return { accent: '#6D28D9', tint: '#F7F4FF', fold: '#E5DCFD' };
  }
  if (['DOCX', 'DOC', 'TXT', 'HTML', 'HTM', 'RTF', 'DOCS'].includes(f)) {
    return { accent: '#1D4ED8', tint: '#EFF6FF', fold: '#DBEAFE' };
  }
  if (['MP3', 'WAV', 'M4A', 'FLAC', 'OGG', 'OGA', 'AAC', 'AUDIO'].includes(f)) {
    return { accent: '#C2410C', tint: '#FFF8F1', fold: '#FDE4CA' };
  }
  if (['MP4', 'MOV', 'WEBM', 'MKV', 'AVI', 'M4V', 'GIF', 'VIDEO'].includes(f)) {
    return { accent: '#15803D', tint: '#F3FCF6', fold: '#D3F4DE' };
  }
  return { accent: '#4B5563', tint: '#F7F7F9', fold: '#E4E4E9' };
}

export const FileFormatIcon: React.FC<FileFormatIconProps> = ({
  format,
  size = 'md',
  className = '',
}) => {
  const style = getFormatStyle(format);
  const label = (format || 'FILE').toUpperCase().slice(0, 4);

  const dims =
    size === 'sm'
      ? { w: 32, h: 38, fontSize: 7.5 }
      : size === 'lg'
      ? { w: 48, h: 58, fontSize: 10 }
      : size === 'xl'
      ? { w: 76, h: 91, fontSize: 10.5 }
      : { w: 38, h: 46, fontSize: 8.5 };

  return (
    <div
      className={`shrink-0 select-none inline-flex items-center justify-center ${className}`}
      style={{ width: dims.w, height: dims.h }}
      aria-hidden="true"
    >
      <svg
        width={dims.w}
        height={dims.h}
        viewBox="0 0 40 48"
        fill="none"
        className="drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.05)]"
      >
        {/* Document body with top-right corner fold */}
        <path
          d="M6 1.5H27.2L38.5 12.8V42C38.5 44.4853 36.4853 46.5 34 46.5H6C3.51472 46.5 1.5 44.4853 1.5 42V6C1.5 3.51472 3.51472 1.5 6 1.5Z"
          fill={style.tint}
          stroke="rgba(0,0,0,0.10)"
          strokeWidth="1.2"
        />
        {/* Folded corner flap */}
        <path
          d="M27 1.5V10.5C27 11.8807 28.1193 13 29.5 13H38.5L27 1.5Z"
          fill={style.fold}
        />
        {/* Subtle document lines */}
        <rect x="7.5" y="18" width="16" height="2" rx="1" fill={style.accent} fillOpacity="0.22" />
        <rect x="7.5" y="23" width="22" height="2" rx="1" fill={style.accent} fillOpacity="0.14" />
        {/* Extension typography */}
        <text
          x="20"
          y="38.5"
          textAnchor="middle"
          fill={style.accent}
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: label.length >= 4 ? '8.5px' : '9.5px',
            fontWeight: 600,
            letterSpacing: '-0.02em',
          }}
        >
          {label}
        </text>
      </svg>
    </div>
  );
};
