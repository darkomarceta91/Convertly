import React from 'react';
import { ArrowRight, Check, Lock } from 'lucide-react';
import {
  CONVERSION_PAGE_BY_SLUG,
  ConversionLandingSpec,
} from '../data/seoRoutes';

interface ConversionLandingPageProps {
  page: ConversionLandingSpec;
  onNavigatePath: (path: string) => void;
  children: React.ReactNode;
}

export const ConversionLandingPage: React.FC<ConversionLandingPageProps> = ({
  page,
  onNavigatePath,
  children,
}) => {
  const categoryHref = `/${page.category}`;
  const categoryLabel =
    page.category === 'images'
      ? 'Image Converter'
      : page.category === 'pdf'
      ? 'PDF Tools'
      : 'Archive Tools';

  const related = page.relatedSlugs
    .map((slug) => CONVERSION_PAGE_BY_SLUG.get(slug))
    .filter((item): item is ConversionLandingSpec => Boolean(item));

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigatePath(path);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Breadcrumbs & Unique SEO Heading */}
      <div className="space-y-3">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-[#76767F]">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="hover:text-[#111113] transition-colors"
          >
            Home
          </a>
          <span aria-hidden="true" className="text-black/20">/</span>
          <a
            href={categoryHref}
            onClick={(e) => handleLinkClick(e, categoryHref)}
            className="hover:text-[#111113] transition-colors"
          >
            {categoryLabel}
          </a>
          <span aria-hidden="true" className="text-black/20">/</span>
          <span className="text-[#111113] font-medium" aria-current="page">
            {page.label}
          </span>
        </nav>

        <div>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.032em] leading-[1.12] text-[#111113]">
            {page.h1}
          </h1>
          <p className="mt-2 text-[15px] sm:text-[16px] leading-[1.58] text-[#5B5B63] max-w-2xl">
            {page.intro}
          </p>
        </div>
      </div>

      {/* Live Existing Conversion Engine */}
      <div>{children}</div>

      {/* Concise Factual Technical Notes & Local Processing Explanation */}
      <section
        aria-labelledby="conversion-notes-heading"
        className="pt-8 border-t border-black/[0.065] grid grid-cols-1 lg:grid-cols-12 gap-8"
      >
        <div className="lg:col-span-7 space-y-5">
          <h2
            id="conversion-notes-heading"
            className="text-[16.5px] font-semibold tracking-[-0.018em] text-[#111113]"
          >
            About {page.fromLabel} to {page.toLabel} conversion
          </h2>
          <ul className="space-y-2.5 text-[14px] leading-relaxed text-[#44444C]">
            {page.highlights.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check size={15} className="text-[#0057FF] shrink-0 mt-[3px]" strokeWidth={2.2} />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="rounded-[12px] bg-[#F3F2EF] px-4 py-3.5 flex items-start gap-3 text-[13px] leading-relaxed text-[#44444C]">
            <Lock size={15} className="text-[#0057FF] shrink-0 mt-0.5" strokeWidth={2} />
            <p>
              <strong className="font-semibold text-[#111113]">Local browser processing: </strong>
              {page.processingNote}
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <h2 className="text-[16.5px] font-semibold tracking-[-0.018em] text-[#111113]">
            Common questions
          </h2>
          <dl className="divide-y divide-black/[0.06] rounded-[14px] bg-white shadow-surface overflow-hidden">
            {page.faq.map((item) => (
              <div key={item.question} className="p-4 space-y-1.5">
                <dt className="text-[13.5px] font-semibold text-[#111113]">
                  {item.question}
                </dt>
                <dd className="text-[13px] leading-relaxed text-[#5B5B63]">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Related Supported Converters */}
      {related.length > 0 && (
        <section aria-labelledby="related-converters-heading" className="pt-2 space-y-3.5">
          <h2
            id="related-converters-heading"
            className="text-[15.5px] font-semibold tracking-[-0.016em] text-[#111113]"
          >
            Related conversions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {related.map((item) => (
              <a
                key={item.slug}
                href={item.slug}
                onClick={(e) => handleLinkClick(e, item.slug)}
                className="group rounded-[13px] bg-white p-4 shadow-surface hover:shadow-surface-hover hover:bg-[#F6F9FF] transition-all flex flex-col justify-between gap-2.5"
              >
                <span className="font-mono text-[11px] font-medium text-[#76767F] group-hover:text-[#0057FF] transition-colors">
                  {item.fromLabel} → {item.toLabel}
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-[#111113]">
                    {item.label}
                  </span>
                  <ArrowRight
                    size={13.5}
                    className="text-black/25 group-hover:text-[#0057FF] group-hover:translate-x-0.5 transition-all shrink-0"
                  />
                </div>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
