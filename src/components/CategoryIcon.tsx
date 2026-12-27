import React from 'react';
import { RouteId } from '../types/conversion';

interface CategoryIconProps {
  id: RouteId;
  available: boolean;
  className?: string;
}

/**
 * Custom minimalist geometric 24×24 iconography designed exclusively for
 * CONVERTLY's category card system. Uses balanced 1.65px strokes with subtle
 * electric-blue accents on active categories.
 */
export const CategoryIcon: React.FC<CategoryIconProps> = ({
  id,
  available,
  className = '',
}) => {
  const accent = available ? 'currentColor' : '#8A8A94';

  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {id === 'images' && (
        <>
          <rect x="3" y="4.5" width="18" height="15" rx="3" stroke={accent} />
          <circle cx="8.5" cy="9.5" r="1.6" stroke={accent} />
          <path d="M3.5 16.5l4.8-4.6a1.4 1.4 0 0 1 1.95 0L14 15.6l2.2-2.1a1.3 1.3 0 0 1 1.85 0L21 16.4" stroke={accent} />
        </>
      )}

      {id === 'pdf' && (
        <>
          <path d="M6 3.5h8.2L19 8.3V18.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" stroke={accent} />
          <path d="M14 3.5V8.5H19" stroke={accent} />
          <path d="M8 12.5h8" stroke={accent} strokeOpacity={available ? '0.65' : '0.5'} />
          <path d="M8 16h5.5" stroke={accent} strokeOpacity={available ? '0.65' : '0.5'} />
        </>
      )}

      {id === 'archives' && (
        <>
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke={accent} />
          <path d="M12 5v14" stroke={accent} strokeDasharray="2 2.4" />
          <rect x="10.2" y="10" width="3.6" height="4.2" rx="1" stroke={accent} />
          <path d="M3.5 9h5M15.5 9h5" stroke={accent} strokeOpacity="0.45" />
        </>
      )}

      {id === 'documents' && (
        <>
          <rect x="5" y="3.5" width="14" height="17" rx="2.5" stroke={accent} />
          <path d="M8.5 8.5h7" stroke={accent} />
          <path d="M8.5 12h7" stroke={accent} strokeOpacity="0.65" />
          <path d="M8.5 15.5h4.5" stroke={accent} strokeOpacity="0.65" />
        </>
      )}

      {id === 'audio' && (
        <>
          <path d="M4.5 10.5v3" stroke={accent} />
          <path d="M8.2 7.5v9" stroke={accent} />
          <path d="M12 4.5v15" stroke={accent} />
          <path d="M15.8 7.5v9" stroke={accent} />
          <path d="M19.5 10.5v3" stroke={accent} />
        </>
      )}

      {id === 'video' && (
        <>
          <rect x="3" y="5" width="18" height="14" rx="3" stroke={accent} />
          <path d="M10.2 9.4l5.2 2.6-5.2 2.6V9.4Z" stroke={accent} />
        </>
      )}
    </svg>
  );
};
