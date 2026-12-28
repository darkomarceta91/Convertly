import React from 'react';
import { HardDrive, Lock, Server, ShieldCheck } from 'lucide-react';

interface PrivacyPageProps {
  onNavigatePath?: (path: string) => void;
}

const PROCESSING_MATRIX = [
  { tool: 'Image Converter (JPG, PNG, WEBP, HEIC, BMP, TIFF, ICO, GIF, PDF)', location: 'Local in browser', status: 'Available' },
  { tool: 'AVIF Encoding (browser-dependent native encoder)', location: 'Local in browser', status: 'Browser support' },
  { tool: 'PDF to JPG / PNG / WEBP', location: 'Local in browser', status: 'Available' },
  { tool: 'Images to PDF / Merge / Split / Extract / Organize / Optimize', location: 'Local in browser', status: 'Available' },
  { tool: 'ZIP Creation & Extraction', location: 'Local in browser', status: 'Available' },
  { tool: 'Document Converter (DOCX, TXT, HTML, RTF, PDF → JPG/PNG)', location: 'Local in browser (Mammoth, docx, pdf-lib)', status: 'Available' },
  { tool: 'Audio Converter (MP3, WAV, OGG, FLAC)', location: 'Local in browser (FFmpeg.wasm)', status: 'Available' },
  { tool: 'Video Converter (MP4, WEBM, GIF)', location: 'Local in browser (FFmpeg.wasm)', status: 'Available' },
  { tool: 'PDF → DOCX, legacy .doc, RAR / 7Z archives', location: 'Not supported locally', status: 'Unsupported' },
];

const POLICY_SECTIONS = [
  {
    title: 'What data stays on your device',
    body: 'When you use CONVERTLY’s Image, PDF, Document, Audio, Video, or ZIP tools, selected files are decoded, converted, and packaged strictly inside your browser memory (and a local Web Worker for media conversion). File bytes, previews, and output downloads are never uploaded to a remote server.',
  },
  {
    title: 'Local storage & preferences',
    body: 'CONVERTLY stores only lightweight settings (such as your preferred default format, quality level, and optional recent conversion metadata) in your browser’s localStorage so you can repeat settings quickly. Actual files are never written to localStorage, and you can clear history or reset settings anytime.',
  },
  {
    title: 'Cookies, accounts & tracking',
    body: 'CONVERTLY does not require user registration, passwords, or payment information. We do not use advertising cookies, cross-site trackers, or analytics scripts that inspect your filenames or document contents.',
  },
  {
    title: 'Standard web hosting & fonts',
    body: 'When your browser loads CONVERTLY, our static web host receives standard HTTP request data (such as IP address and user agent) necessary to deliver the page securely. Web fonts (Plus Jakarta Sans and JetBrains Mono) are loaded from Google Fonts.',
  },
  {
    title: 'Local media engine & open-source licenses',
    body: 'Audio and Video conversions lazily load a single-threaded FFmpeg.wasm core (~34 MB) strictly from the same origin (/ffmpeg/ffmpeg-core.wasm) with no third-party CDN or file uploads. The bundled @ffmpeg/core 0.13.0 binary is distributed under GPL-2.0-or-later; DOCX/PDF/ZIP processing uses Mammoth (BSD-2-Clause), docx (MIT), pdf-lib (MIT), PDF.js (Apache-2.0), HEIC decoding via heic-to (LGPL-3.0), and JSZip (MIT OR GPL-3.0-or-later).',
  },
  {
    title: 'Changes & contact',
    body: 'If this Privacy Policy changes materially, the effective date below will be updated. For privacy questions about CONVERTLY, reach out to the site operator via the published contact email or hosting channel.',
  },
];

export const PrivacyPage: React.FC<PrivacyPageProps> = ({ onNavigatePath }) => {
  const handleTermsClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onNavigatePath) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigatePath('/terms-of-service');
  };

  return (
    <div className="space-y-8 pb-12 max-w-3xl">
      <div>
        <p className="text-[12px] font-medium text-[#76767F] mb-2">
          Effective date: December 27, 2026
        </p>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
          Privacy Policy & Processing
        </h1>
        <p className="mt-2 text-[15.5px] leading-relaxed text-[#5B5B63]">
          Transparency matters. Here is exactly where your files are processed, what stays on your device, and how CONVERTLY protects your privacy.
        </p>
      </div>

      <div className="rounded-[18px] bg-white shadow-surface overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-black/[0.06]">
          <div className="bg-white p-6 space-y-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-[#EEF4FF] text-[#0057FF] flex items-center justify-center">
              <HardDrive size={17} strokeWidth={1.8} />
            </div>
            <h2 className="text-[15px] font-semibold text-[#111113]">
              Local browser execution
            </h2>
            <p className="text-[13px] leading-relaxed text-[#5B5B63]">
              All six tools — Images, PDF Tools, Documents, Audio, Video, and ZIP Archives — execute directly inside your browser using HTML5 Canvas, Web Workers, pdf-lib, PDF.js, Mammoth, docx, UTIF, JSZip, and self-hosted FFmpeg.wasm. Files are never uploaded to a remote server.
            </p>
          </div>

          <div className="bg-white p-6 space-y-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-[#F2FBF5] text-[#15803D] flex items-center justify-center">
              <ShieldCheck size={17} strokeWidth={1.8} />
            </div>
            <h2 className="text-[15px] font-semibold text-[#111113]">
              No accounts or file analytics
            </h2>
            <p className="text-[13px] leading-relaxed text-[#5B5B63]">
              No sign-up is required. CONVERTLY does not collect file contents, send filenames to analytics services, or store uploaded files in cloud databases.
            </p>
          </div>

          <div className="bg-white p-6 space-y-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-[#F2F1EE] text-[#111113] flex items-center justify-center">
              <Lock size={17} strokeWidth={1.8} />
            </div>
            <h2 className="text-[15px] font-semibold text-[#111113]">
              Automatic memory cleanup
            </h2>
            <p className="text-[13px] leading-relaxed text-[#5B5B63]">
              Temporary browser object URLs generated for previews and downloads are revoked automatically when files are removed or when you leave the tool. Only lightweight history metadata is kept locally.
            </p>
          </div>

          <div className="bg-white p-6 space-y-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-[#FFF8F1] text-[#B45309] flex items-center justify-center">
              <Server size={17} strokeWidth={1.8} />
            </div>
            <h2 className="text-[15px] font-semibold text-[#111113]">
              Honest about format limits
            </h2>
            <p className="text-[13px] leading-relaxed text-[#5B5B63]">
              Formats that cannot run reliably in a browser — such as PDF-to-DOCX reconstruction, legacy binary .doc, or RAR/7Z archives — are clearly excluded rather than faked or silently uploaded to third parties.
            </p>
          </div>
        </div>
      </div>

      <section className="rounded-[18px] bg-white shadow-surface overflow-hidden">
        <div className="px-6 py-4 border-b border-black/[0.06] bg-[#FAF9F7]/70">
          <h2 className="text-[14.5px] font-semibold text-[#111113]">
            Where each tool runs
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-black/[0.06] text-[11.5px] font-medium text-[#5B5B63]">
                <th className="py-2.5 px-6">Tool category</th>
                <th className="py-2.5 px-4">Processing location</th>
                <th className="py-2.5 px-6 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.045] text-[13px]">
              {PROCESSING_MATRIX.map((row) => (
                <tr key={row.tool} className="hover:bg-[#FAF9F7] transition-colors h-[42px]">
                  <td className="py-2.5 px-6 font-medium text-[#111113]">{row.tool}</td>
                  <td className="py-2.5 px-4 text-[#5B5B63]">{row.location}</td>
                  <td
                    className={`py-2.5 px-6 text-right font-medium whitespace-nowrap ${
                      row.status === 'Available'
                        ? 'text-[#15803D]'
                        : row.status === 'Browser support'
                        ? 'text-[#B45309]'
                        : 'text-[#888891]'
                    }`}
                  >
                    {row.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <article className="rounded-[18px] bg-white shadow-surface divide-y divide-black/[0.06] overflow-hidden">
        {POLICY_SECTIONS.map((section) => (
          <section key={section.title} className="p-6 space-y-2">
            <h2 className="text-[15px] font-semibold text-[#111113]">{section.title}</h2>
            <p className="text-[13.5px] leading-[1.65] text-[#44444C]">{section.body}</p>
          </section>
        ))}
      </article>

      <p className="text-[13px] text-[#5B5B63]">
        Please also read our{' '}
        <a
          href="/terms-of-service"
          onClick={handleTermsClick}
          className="font-medium text-[#0057FF] hover:text-[#0046D5] underline underline-offset-2"
        >
          Terms of Service
        </a>
        .
      </p>
    </div>
  );
};
