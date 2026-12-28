import React from 'react';
import { motion } from 'framer-motion';
import { RotateCcw } from 'lucide-react';
import { UserPreferences } from '../types/conversion';
import { getConfiguredBackendEndpoint } from '../services/conversionManager';
import { SPRING_CONTROL } from '../utils/motion';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { DropdownSelect } from '../components/DropdownSelect';

interface SettingsPageProps {
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onResetPreferences: () => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  preferences,
  onUpdatePreferences,
  onResetPreferences,
  onNotify,
}) => {
  const envEndpoint = (import.meta.env.VITE_CONVERSION_API_URL as string | undefined) || '';
  const activeEndpoint = getConfiguredBackendEndpoint(preferences.customBackendUrl);
  const qualityProgress = `${((preferences.defaultImageQuality - 10) / 90) * 100}%`;

  return (
    <div className="space-y-8 pb-10 max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#111113]">
            Settings
          </h1>
          <p className="mt-1.5 text-[15px] text-[#5B5B63]">
            Customize defaults and local browser behavior. All preferences save automatically.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onResetPreferences();
            onNotify('info', 'Preferences reset', 'Default conversion settings restored.');
          }}
          className="press-scale inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-white shadow-surface text-[13px] font-medium text-[#5B5B63] hover:text-[#111113]"
        >
          <RotateCcw size={13.5} />
          <span>Reset defaults</span>
        </button>
      </div>

      {/* Image Defaults */}
      <section className="rounded-[18px] bg-white shadow-surface p-6 space-y-5">
        <div>
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#111113]">
            Image converter defaults
          </h2>
          <p className="text-[13px] text-[#5B5B63] mt-0.5">
            Applied automatically when opening the Image Converter.
          </p>
        </div>

        <div className="pt-4 border-t border-black/[0.055] flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium text-[#111113]">Default output format</p>
            <p className="text-[12.5px] text-[#888891]">Preselected target format for new batches.</p>
          </div>
          <div className="inline-flex items-center gap-0.5 p-1 rounded-[10px] bg-[#F2F1EE]">
            {(['png', 'jpeg', 'webp'] as const).map((fmt) => {
              const active = preferences.defaultImageFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onUpdatePreferences({ defaultImageFormat: fmt })}
                  className={`relative px-3 py-1.5 rounded-[7px] text-[12.5px] font-semibold transition-colors ${
                    active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="settings-img-fmt-pill"
                      transition={SPRING_CONTROL}
                      className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{fmt === 'jpeg' ? 'JPG' : fmt.toUpperCase()}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-black/[0.055] space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[13.5px] font-medium text-[#111113]">Default compression quality</p>
              <p className="text-[12.5px] text-[#888891]">Applies to JPG and WEBP exports.</p>
            </div>
            <span className="font-mono text-[13px] font-semibold text-[#0057FF] tabular-nums">
              {preferences.defaultImageQuality}%
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={preferences.defaultImageQuality}
            style={{ '--range-progress': qualityProgress } as React.CSSProperties}
            onChange={(e) => onUpdatePreferences({ defaultImageQuality: Number(e.target.value) })}
            className="convertly-slider w-full"
          />
        </div>
      </section>

      {/* Workflow Preferences */}
      <section className="rounded-[18px] bg-white shadow-surface p-6 space-y-5">
        <div>
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#111113]">
            Workflow preferences
          </h2>
          <p className="text-[13px] text-[#5B5B63] mt-0.5">
            Fine-tune download and history retention behavior.
          </p>
        </div>

        <div className="pt-4 border-t border-black/[0.055] flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium text-[#111113]">Default PDF page export format</p>
            <p className="text-[12.5px] text-[#888891]">Format selected when opening PDF to Images.</p>
          </div>
          <div className="inline-flex items-center gap-0.5 p-1 rounded-[10px] bg-[#F2F1EE]">
            {(['png', 'jpeg', 'webp'] as const).map((fmt) => {
              const active = preferences.defaultPdfImageFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => onUpdatePreferences({ defaultPdfImageFormat: fmt })}
                  className={`relative px-3 py-1.5 rounded-[7px] text-[12.5px] font-semibold transition-colors ${
                    active ? 'text-[#111113]' : 'text-[#5B5B63] hover:text-[#111113]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="settings-pdf-fmt-pill"
                      transition={SPRING_CONTROL}
                      className="absolute inset-0 rounded-[7px] bg-white shadow-control"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{fmt === 'jpeg' ? 'JPG' : fmt.toUpperCase()}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-black/[0.055] flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium text-[#111113]">Auto-download single conversions</p>
            <p className="text-[12.5px] text-[#888891]">
              Start download immediately when converting one image at a time.
            </p>
          </div>
          <ToggleSwitch
            checked={preferences.autoDownloadSingle}
            onChange={(next) => onUpdatePreferences({ autoDownloadSingle: next })}
            label="Auto-download single conversions"
          />
        </div>

        <div className="pt-4 border-t border-black/[0.055] flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium text-[#111113]">History entry limit</p>
            <p className="text-[12.5px] text-[#888891]">
              Maximum number of metadata rows stored locally.
            </p>
          </div>
          <DropdownSelect<number>
            ariaLabel="History entry limit"
            value={preferences.historyLimit}
            onChange={(val) => onUpdatePreferences({ historyLimit: val })}
            options={[
              { value: 25, label: '25 entries' },
              { value: 50, label: '50 entries', hint: 'Default' },
              { value: 100, label: '100 entries' },
              { value: 250, label: '250 entries' },
            ]}
          />
        </div>
      </section>

      {/* Optional Backend Adapter */}
      <section className="rounded-[18px] bg-white shadow-surface p-6 space-y-4">
        <div>
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#111113]">
            Optional processing backend adapter
          </h2>
          <p className="text-[13px] text-[#5B5B63] mt-1 leading-relaxed">
            Images, PDF Tools, Documents, Audio, Video, and ZIP Archives all run locally in your browser with no server required. This optional field is unused by active local converters and reserved for potential custom endpoints.
          </p>
        </div>

        <div>
          <label htmlFor="backend-url" className="block text-[12.5px] font-medium text-[#111113] mb-1.5">
            Custom endpoint URL
          </label>
          <input
            id="backend-url"
            type="url"
            value={preferences.customBackendUrl}
            onChange={(e) => onUpdatePreferences({ customBackendUrl: e.target.value })}
            placeholder={envEndpoint || 'https://converter.example.com/api'}
            className="w-full rounded-[10px] border border-black/[0.12] px-3.5 py-2 font-mono text-[13px] focus:border-[#0057FF] outline-none"
          />
          <p className="mt-2 text-[12px] text-[#888891]">
            {activeEndpoint
              ? `Current adapter URL: ${activeEndpoint} (unused by active local browser converters)`
              : 'Not configured — running 100% locally in your browser.'}
          </p>
        </div>
      </section>
    </div>
  );
};
