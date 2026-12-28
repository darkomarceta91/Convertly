import React from 'react';
import { FileCheck2, ShieldAlert } from 'lucide-react';

interface TermsPageProps {
  onNavigatePath?: (path: string) => void;
}

const SECTIONS = [
  {
    title: '1. Service overview',
    body: 'CONVERTLY provides browser-based file conversion utilities for supported image, PDF, document (DOCX, TXT, HTML, RTF), audio (MP3, WAV, OGG, FLAC), video (MP4, WEBM, GIF), and ZIP archive formats.',
  },
  {
    title: '2. Local processing & your files',
    body: 'All active tools run directly inside your web browser (with single-threaded FFmpeg.wasm running in a local Web Worker for audio and video). You retain full ownership, copyright, and responsibility for every file you select, convert, or download. You must only process files you have the legal right to use and modify.',
  },
  {
    title: '3. Acceptable use',
    body: 'You agree not to misuse the application, attempt to disrupt hosting infrastructure, scrape automated traffic unreasonably, or use CONVERTLY for unlawful purposes or the distribution of malicious files.',
  },
  {
    title: '4. Conversion accuracy & backups',
    body: 'Format conversion can alter compression, color spaces, transparency, document layout, or codec metadata (for example, flattening alpha onto white when converting PNG to JPG, simplifying Word headers/floating objects in DOCX-to-PDF, or re-encoding audio/video streams). Always inspect output files and retain backups of critical originals before discarding them.',
  },
  {
    title: '5. Browser limitations & availability',
    body: 'Performance and maximum file sizes depend on your device memory and browser capabilities. Some formats such as AVIF depend on native browser encoder support, and large audio/video transcodes may be constrained by browser RAM. CONVERTLY is provided on an "as is" and "as available" basis without warranties of uninterrupted operation.',
  },
  {
    title: '6. Limitation of liability',
    body: 'To the fullest extent permitted by applicable law, CONVERTLY and its operators are not liable for any indirect, incidental, or consequential damages resulting from use of the service, including data loss, corrupted source files, or incompatible output formats.',
  },
  {
    title: '7. Updates to these terms',
    body: 'These terms may be revised as new conversion engines or features are introduced. Material changes will be reflected by updating the effective date on this page. Continued use of CONVERTLY constitutes acceptance of the current terms.',
  },
];

export const TermsPage: React.FC<TermsPageProps> = ({ onNavigatePath }) => {
  const handlePrivacyClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onNavigatePath) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigatePath('/privacy-policy');
  };

  return (
    <div className="space-y-8 pb-12 max-w-3xl">
      <div>
        <p className="text-[12px] font-medium text-[#76767F] mb-2">
          Effective date: December 27, 2026
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
          Terms of Service
        </h1>
        <p className="mt-2 text-[15.5px] leading-relaxed text-[#5B5B63]">
          Straightforward terms for using CONVERTLY’s browser-based conversion tools.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-[15px] bg-white shadow-surface p-5 space-y-2">
          <div className="w-8 h-8 rounded-[9px] bg-[#EEF4FF] text-[#0057FF] flex items-center justify-center">
            <FileCheck2 size={16} strokeWidth={1.9} />
          </div>
          <h2 className="text-[14.5px] font-semibold text-[#111113]">You keep full ownership</h2>
          <p className="text-[13px] leading-relaxed text-[#5B5B63]">
            Your files remain yours at all times. CONVERTLY claims zero license or rights over anything you convert.
          </p>
        </div>

        <div className="rounded-[15px] bg-white shadow-surface p-5 space-y-2">
          <div className="w-8 h-8 rounded-[9px] bg-[#F2F1EE] text-[#111113] flex items-center justify-center">
            <ShieldAlert size={16} strokeWidth={1.9} />
          </div>
          <h2 className="text-[14.5px] font-semibold text-[#111113]">Keep original backups</h2>
          <p className="text-[13px] leading-relaxed text-[#5B5B63]">
            Always review converted downloads before deleting originals, especially for lossy compression or alpha changes.
          </p>
        </div>
      </div>

      <article className="rounded-[18px] bg-white shadow-surface divide-y divide-black/[0.06] overflow-hidden">
        {SECTIONS.map((section) => (
          <section key={section.title} className="p-6 space-y-2">
            <h2 className="text-[15px] font-semibold text-[#111113]">{section.title}</h2>
            <p className="text-[13.5px] leading-[1.65] text-[#44444C]">{section.body}</p>
          </section>
        ))}
      </article>

      <p className="text-[13px] text-[#5B5B63]">
        For details on local file processing and browser storage, review our{' '}
        <a
          href="/privacy-policy"
          onClick={handlePrivacyClick}
          className="font-medium text-[#0057FF] hover:text-[#0046D5] underline underline-offset-2"
        >
          Privacy Policy
        </a>
        .
      </p>
    </div>
  );
};
