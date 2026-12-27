import React from 'react';
import { motion } from 'framer-motion';
import { SPRING_CONTROL } from '../utils/motion';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  id,
  disabled = false,
  size = 'md',
}) => {
  const isSmall = size === 'sm';
  const trackW = isSmall ? 'w-[38px]' : 'w-[42px]';
  const trackH = isSmall ? 'h-[22px]' : 'h-[24px]';
  const thumbSize = isSmall ? 'w-[18px] h-[18px]' : 'w-[20px] h-[20px]';
  const thumbTravel = isSmall ? 16 : 18;

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={[
        'group relative inline-flex items-center justify-center shrink-0 min-h-[44px] min-w-[44px] -my-2 -mr-1.5 sm:min-h-[32px] sm:min-w-0 sm:my-0 sm:mr-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] focus-visible:ring-offset-2',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      ].join(' ')}
    >
      <span
        className={[
          'relative inline-flex items-center rounded-full p-[2px] transition-colors duration-200',
          trackW,
          trackH,
          checked
            ? 'bg-[#0057FF] group-hover:bg-[#0046D5]'
            : 'bg-[#D5D4CF] group-hover:bg-[#C4C2BC]',
        ].join(' ')}
      >
        <motion.span
          animate={{ x: checked ? thumbTravel : 0 }}
          transition={SPRING_CONTROL}
          className={[
            'pointer-events-none block rounded-full bg-white shadow-[0_1px_3px_rgba(17,17,19,0.22)]',
            thumbSize,
          ].join(' ')}
        />
      </span>
    </button>
  );
};
