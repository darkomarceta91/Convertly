import React from 'react';
import { ArrowRight, Server } from 'lucide-react';
import { AUDIO_TOOLS, DOCUMENT_TOOLS, VIDEO_TOOLS, UpcomingToolSpec } from '../data/catalog';
import { RouteId, UserPreferences } from '../types/conversion';
import { getConfiguredBackendEndpoint } from '../services/conversionManager';

interface UpcomingCategoryPageProps {
  category: 'documents' | 'audio' | 'video';
  preferences: UserPreferences;
  onNavigate: (route: RouteId) => void;
}

const CATEGORY_COPY: Record<
  'documents' | 'audio' | 'video',
  {
    title: string;
    subtitle: string;
    engineName: string;
    explanation: string;
    tools: UpcomingToolSpec[];
  }
> = {
  documents: {
    title: 'Document Converter',
    subtitle: 'Office and rich-text conversions planned through a self-hosted LibreOffice service.',
    engineName: 'LibreOffice adapter',
    explanation:
      'Accurate DOCX, RTF, and HTML rendering requires a dedicated document layout engine. Rather than faking conversions by renaming file extensions, CONVERTLY marks these tools as coming soon until a processing engine is connected.',
    tools: DOCUMENT_TOOLS,
  },
  audio: {
    title: 'Audio Converter',
    subtitle: 'Lossless and compressed audio transcoding planned through a future FFmpeg worker.',
    engineName: 'FFmpeg adapter',
    explanation:
      'High-speed audio transcoding across MP3, WAV, M4A, and FLAC with reliable codec metadata is prepared for a dedicated FFmpeg adapter. These tools are not active in this browser-only build.',
    tools: AUDIO_TOOLS,
  },
  video: {
    title: 'Video Converter',
    subtitle: 'Container transcoding, resizing, GIF export, and audio extraction planned through FFmpeg.',
    engineName: 'FFmpeg adapter',
    explanation:
      'Video encoding demands substantial compute and codec support. These tools remain cleanly separated and labeled coming soon until a compatible FFmpeg processing service is linked.',
    tools: VIDEO_TOOLS,
  },
};

export const UpcomingCategoryPage: React.FC<UpcomingCategoryPageProps> = ({
  category,
  preferences,
  onNavigate,
}) => {
  const info = CATEGORY_COPY[category];
  const endpoint = getConfiguredBackendEndpoint(preferences.customBackendUrl);

  return (
    <div className="space-y-9 pb-10">
      <div className="max-w-2xl">
        <div className="flex items-center gap-2 text-[12px] font-medium text-[#888891] mb-2">
          <span>Coming soon</span>
          <span aria-hidden="true">·</span>
          <span>{info.engineName}</span>
        </div>
        <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
          {info.title}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#5B5B63]">
          {info.subtitle}
        </p>
      </div>

      <div className="rounded-[16px] bg-white shadow-surface p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-5">
        <div className="flex items-start gap-4 max-w-2xl">
          <div className="w-10 h-10 rounded-[11px] bg-[#F2F1EE] text-[#5B5B63] flex items-center justify-center shrink-0">
            <Server size={17} strokeWidth={1.8} />
          </div>
          <div>
            <h2 className="text-[14.5px] font-semibold text-[#111113]">
              Why this category is marked coming soon
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#5B5B63]">
              {info.explanation}
            </p>
            <p className="mt-2.5 text-[12px] font-mono text-[#888891]">
              {endpoint
                ? `Adapter endpoint configured: ${endpoint} (execution not enabled yet)`
                : 'No external conversion service connected. Local image, PDF, and ZIP tools continue working normally.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#F2F1EE] text-[#111113] text-[12.5px] font-medium hover:bg-[#E6E5E0] whitespace-nowrap shrink-0 self-start"
        >
          <span>Adapter settings</span>
          <ArrowRight size={13.5} />
        </button>
      </div>

      <section>
        <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#111113] mb-3.5">
          Planned conversions
        </h2>
        <div className="rounded-[16px] bg-white shadow-surface overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px bg-black/[0.06]">
            {info.tools.map((tool) => (
              <div key={tool.id} className="bg-[#FAF9F7] p-5 flex flex-col justify-between min-h-[124px]">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="font-mono text-[11px] font-medium text-[#888891]">
                      {tool.from} → {tool.to}
                    </span>
                    <span className="text-[11px] text-[#888891]">
                      Coming soon
                    </span>
                  </div>
                  <h3 className="text-[14.5px] font-semibold text-[#111113]">
                    {tool.name}
                  </h3>
                  <p className="mt-1 text-[12.5px] text-[#5B5B63] leading-relaxed">
                    {tool.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="pt-5 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-4">
        <p className="text-[13px] text-[#5B5B63]">
          Need to convert files now? Images, PDF Tools, and ZIP Archives are ready locally.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('images')}
            className="press-scale px-3.5 py-2 rounded-[9px] bg-[#111113] text-white text-[12.5px] font-medium hover:bg-[#0057FF] whitespace-nowrap"
          >
            Image Converter
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pdf')}
            className="press-scale px-3.5 py-2 rounded-[9px] bg-white shadow-surface text-[#111113] text-[12.5px] font-medium hover:bg-[#FAF9F7] whitespace-nowrap"
          >
            PDF Tools
          </button>
        </div>
      </div>
    </div>
  );
};
