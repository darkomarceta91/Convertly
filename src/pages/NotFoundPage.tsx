import React from 'react';
import { ArrowRight, Home } from 'lucide-react';
import { CONVERSION_PAGE_BY_SLUG, ConversionLandingSpec } from '../data/seoRoutes';

interface NotFoundPageProps {
  missingPath: string;
  onNavigatePath: (path: string) => void;
}

const FEATURED_SLUGS = [
  '/jpg-to-webp',
  '/png-to-jpg',
  '/pdf-to-jpg',
  '/images-to-pdf',
  '/merge-pdf',
  '/create-zip',
];

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  missingPath,
  onNavigatePath,
}) => {
  const featured = FEATURED_SLUGS.map((slug) => CONVERSION_PAGE_BY_SLUG.get(slug)).filter(
    (p): p is ConversionLandingSpec => Boolean(p)
  );

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigatePath(path);
  };

  return (
    <div className="max-w-2xl py-8 sm:py-14 space-y-8">
      <div className="space-y-3">
        <p className="font-mono text-[12px] font-semibold tracking-[0.06em] uppercase text-[#0057FF]">
          404 · Page not found
        </p>
        <h1 className="text-[30px] sm:text-[36px] font-bold tracking-[-0.035em] leading-[1.1] text-[#111113]">
          That page isn’t available.
        </h1>
        <p className="text-[15.5px] leading-relaxed text-[#5B5B63]">
          We couldn’t find{' '}
          <span className="font-mono text-[13.5px] text-[#111113] bg-black/[0.045] px-1.5 py-0.5 rounded-[5px]">
            {missingPath}
          </span>
          . It may have moved, or that conversion format isn’t supported yet.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <a
          href="/"
          onClick={(e) => handleClick(e, '/')}
          className="press-scale inline-flex items-center gap-2 rounded-[10px] bg-[#0057FF] px-5 min-h-[44px] text-[13.5px] font-semibold text-white shadow-[0_2px_10px_rgba(0,87,255,0.24)] hover:bg-[#0046D5]"
        >
          <Home size={15} />
          <span>Back to Home</span>
        </a>
        <a
          href="/images"
          onClick={(e) => handleClick(e, '/images')}
          className="press-scale inline-flex items-center gap-1.5 rounded-[10px] bg-white px-4 min-h-[44px] text-[13.5px] font-medium text-[#111113] shadow-surface hover:bg-[#F6F5F2]"
        >
          <span>Image Converter</span>
        </a>
        <a
          href="/pdf"
          onClick={(e) => handleClick(e, '/pdf')}
          className="press-scale inline-flex items-center gap-1.5 rounded-[10px] bg-white px-4 min-h-[44px] text-[13.5px] font-medium text-[#111113] shadow-surface hover:bg-[#F6F5F2]"
        >
          <span>PDF Tools</span>
        </a>
      </div>

      <section className="pt-6 border-t border-black/[0.065] space-y-3">
        <h2 className="text-[14.5px] font-semibold text-[#111113]">
          Popular supported converters
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {featured.map((item) => (
            <a
              key={item.slug}
              href={item.slug}
              onClick={(e) => handleClick(e, item.slug)}
              className="group rounded-[12px] bg-white px-4 py-3 shadow-surface hover:shadow-surface-hover hover:bg-[#F6F9FF] transition-all flex items-center justify-between gap-2 text-[13px] font-medium text-[#111113]"
            >
              <span>{item.label}</span>
              <ArrowRight
                size={13}
                className="text-black/25 group-hover:text-[#0057FF] group-hover:translate-x-0.5 transition-all shrink-0"
              />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
};
