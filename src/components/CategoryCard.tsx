import React from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { CategoryCardItem } from '../data/catalog';
import { CategoryIcon } from './CategoryIcon';
import { EASE_OUT_EXPO } from '../utils/motion';

interface CategoryCardProps {
  category: CategoryCardItem;
  index: number;
  href: string;
  onSelect: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}

export const CategoryCard: React.FC<CategoryCardProps> = ({
  category,
  index,
  href,
  onSelect,
}) => {
  const available = category.availability === 'available';

  return (
    <motion.a
      href={href}
      onClick={onSelect}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.34,
        delay: 0.08 + index * 0.045,
        ease: EASE_OUT_EXPO,
      }}
      className={[
        'group relative flex flex-col h-full rounded-[14px] p-6 text-left will-change-transform transition-[transform,border-color,background-color,box-shadow] duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057FF] focus-visible:ring-offset-2',
        available
          ? 'bg-white border border-black/[0.085] shadow-[0_1px_2px_rgba(17,17,19,0.025)] hover:-translate-y-[3px] hover:border-[#0057FF]/38 hover:shadow-[0_12px_28px_rgba(17,17,19,0.055),0_1px_2px_rgba(0,87,255,0.06)] active:translate-y-0 active:scale-[0.992]'
          : 'bg-[#F6F5F2]/85 border border-dashed border-black/[0.12] hover:bg-white hover:border-solid hover:border-black/[0.18] hover:-translate-y-[1.5px]',
      ].join(' ')}
    >
      {/* Top row: bespoke minimalist icon + clear unboxed status text */}
      <div className="flex items-start justify-between gap-3 mb-7">
        <span
          className={[
            'w-11 h-11 rounded-[11px] flex items-center justify-center shrink-0 transition-colors duration-200',
            available
              ? 'bg-[#EEF4FF] text-[#0057FF] border border-[#0057FF]/[0.1] group-hover:bg-[#0057FF] group-hover:text-white group-hover:border-[#0057FF]'
              : 'bg-black/[0.035] text-[#8A8A94] border border-black/[0.06] group-hover:text-[#5B5B63]',
          ].join(' ')}
        >
          <CategoryIcon id={category.id} available={available} />
        </span>

        <div className="flex items-center gap-1.5 pt-1">
          <span
            className={[
              'text-[12px] font-medium whitespace-nowrap shrink-0 tracking-[-0.005em]',
              available ? 'text-[#15803D]' : 'text-[#76767F]',
            ].join(' ')}
          >
            {available ? 'Ready' : 'Coming soon'}
          </span>
          <ArrowUpRight
            size={14}
            strokeWidth={1.9}
            className={[
              'transition-transform duration-200 shrink-0',
              available
                ? 'text-black/25 group-hover:text-[#0057FF] group-hover:translate-x-[2px] group-hover:-translate-y-[2px]'
                : 'text-black/15 group-hover:text-[#5B5B63] group-hover:translate-x-[1px] group-hover:-translate-y-[1px]',
            ].join(' ')}
          />
        </div>
      </div>

      {/* Title & clear description */}
      <h3
        className={[
          'text-[17px] font-semibold tracking-[-0.02em] leading-snug',
          available ? 'text-[#111113]' : 'text-[#4A4A52] group-hover:text-[#111113]',
        ].join(' ')}
      >
        {category.title}
      </h3>
      <p className="mt-1.5 text-[13.5px] leading-[1.58] text-[#5B5B63] flex-1">
        {category.description}
      </p>

      {/* Hairline footer: formats + processing location (zero-pill discipline) */}
      <div className="mt-6 pt-3.5 border-t border-black/[0.06] flex items-center justify-between gap-3 text-[11.5px]">
        <span
          className={`font-mono truncate ${
            available ? 'text-[#44444C]' : 'text-[#7E7E88]'
          }`}
        >
          {category.formats}
        </span>
        <span className="text-[#76767F] whitespace-nowrap shrink-0">
          {category.processingLabel}
        </span>
      </div>
    </motion.a>
  );
};
