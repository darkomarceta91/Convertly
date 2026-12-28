import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  Info,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { ToggleSwitch } from './ToggleSwitch';
import { DiagnosticIssue } from '../utils/diagnostics';
import { ImageMetadataReport, formatCameraLabel } from '../utils/metadata';
import { EASE_OUT_EXPO } from '../utils/motion';

interface CompatibilityAndMetadataPanelProps {
  originalFormat: string;
  mimeType: string;
  width?: number;
  height?: number;
  hasTransparency?: boolean;
  metadata?: ImageMetadataReport | null;
  diagnostics: DiagnosticIssue[];
  stripGps: boolean;
  stripMetadata: boolean;
  onChangeStripGps: (next: boolean) => void;
  onChangeStripMetadata: (next: boolean) => void;
}

export const CompatibilityAndMetadataPanel: React.FC<CompatibilityAndMetadataPanelProps> = ({
  originalFormat,
  mimeType,
  width,
  height,
  hasTransparency,
  metadata,
  diagnostics,
  stripGps,
  stripMetadata,
  onChangeStripGps,
  onChangeStripMetadata,
}) => {
  const [expanded, setExpanded] = useState(false);

  const cameraLabel = formatCameraLabel(metadata);
  const warningCount = diagnostics.filter((d) => d.severity === 'warning' || d.severity === 'error').length;
  const hasSensitive = Boolean(metadata?.hasGps);

  return (
    <div className="pt-4 border-t border-black/[0.06] space-y-3">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left py-1 group"
      >
        <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[#111113] group-hover:text-[#0057FF] transition-colors">
          <ShieldCheck size={14} className={hasSensitive ? 'text-[#D97706]' : 'text-[#16A34A]'} />
          <span>Compatibility &amp; metadata privacy</span>
        </span>
        <span className="inline-flex items-center gap-2 text-[11.5px] font-mono text-[#888891]">
          {warningCount > 0 ? (
            <span className="text-[#B45309] font-semibold">
              {warningCount} {warningCount === 1 ? 'warning' : 'warnings'}
            </span>
          ) : (
            <span className="text-[#15803D]">Checked</span>
          )}
          <ChevronDown
            size={14}
            className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {/* Always surface critical warnings immediately without requiring expand */}
      {!expanded && warningCount > 0 && (
        <div className="space-y-1.5">
          {diagnostics
            .filter((d) => d.severity === 'warning' || d.severity === 'error')
            .slice(0, 2)
            .map((issue) => (
              <div
                key={issue.id}
                className="flex items-start gap-2 rounded-[9px] bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-[11.5px] text-[#92400E] leading-snug"
              >
                <AlertTriangle size={13} className="shrink-0 mt-0.5 text-[#D97706]" />
                <span>
                  <strong className="font-semibold">{issue.title}:</strong> {issue.detail}
                </span>
              </div>
            ))}
        </div>
      )}

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="compat-meta-panel"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
            className="space-y-4 pt-1"
          >
            {/* Technical compatibility summary */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-[12px] bg-[#FAF9F7] border border-black/[0.06] p-3.5 text-[11.5px]">
              <div>
                <p className="text-[#888891] uppercase tracking-[0.04em] text-[10.5px]">Format</p>
                <p className="font-mono font-semibold text-[#111113] mt-0.5">{originalFormat}</p>
              </div>
              <div>
                <p className="text-[#888891] uppercase tracking-[0.04em] text-[10.5px]">MIME type</p>
                <p className="font-mono text-[#44444C] mt-0.5 truncate">{mimeType || 'unknown'}</p>
              </div>
              <div>
                <p className="text-[#888891] uppercase tracking-[0.04em] text-[10.5px]">Dimensions</p>
                <p className="font-mono text-[#111113] tabular-nums mt-0.5">
                  {width && height ? `${width} × ${height} px` : 'Pending'}
                </p>
              </div>
              <div>
                <p className="text-[#888891] uppercase tracking-[0.04em] text-[10.5px]">Color mode</p>
                <p className="font-mono text-[#44444C] mt-0.5">
                  {metadata?.colorMode
                    ? `${metadata.colorMode}${metadata.bitDepth ? ` (${metadata.bitDepth}-bit)` : ''}`
                    : 'RGB / Standard'}
                </p>
              </div>
              <div>
                <p className="text-[#888891] uppercase tracking-[0.04em] text-[10.5px]">Transparency</p>
                <p className="font-mono text-[#111113] mt-0.5">
                  {hasTransparency ? 'Alpha detected' : 'Opaque'}
                </p>
              </div>
              <div>
                <p className="text-[#888891] uppercase tracking-[0.04em] text-[10.5px]">Embedded DPI</p>
                <p className="font-mono text-[#44444C] mt-0.5">
                  {metadata?.dpiX && metadata?.dpiY
                    ? `${metadata.dpiX} × ${metadata.dpiY} DPI`
                    : 'Not embedded'}
                </p>
              </div>
            </div>

            {/* EXIF / Camera / GPS Details */}
            <div className="rounded-[12px] bg-[#FAF9F7] border border-black/[0.06] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#111113]">
                  <Camera size={13.5} className="text-[#5B5B63]" />
                  <span>Detected EXIF &amp; location metadata</span>
                </span>
                <span className="font-mono text-[11px] text-[#888891]">
                  {metadata?.hasExif ? `${metadata.rawTagCount} tags` : 'None found'}
                </span>
              </div>

              {(cameraLabel || metadata?.dateTaken || metadata?.exposureTime || metadata?.fNumber || metadata?.iso || metadata?.focalLength) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-[#5B5B63]">
                  {cameraLabel && <span>Device: <strong className="text-[#111113]">{cameraLabel}</strong></span>}
                  {metadata?.dateTaken && <span>Taken: <span className="font-mono">{metadata.dateTaken}</span></span>}
                  {metadata?.focalLength && <span className="font-mono">{metadata.focalLength}</span>}
                  {metadata?.fNumber && <span className="font-mono">{metadata.fNumber}</span>}
                  {metadata?.exposureTime && <span className="font-mono">{metadata.exposureTime}</span>}
                  {metadata?.iso && <span className="font-mono">ISO {metadata.iso}</span>}
                </div>
              )}

              {metadata?.hasGps ? (
                <div className="flex items-center gap-2 rounded-[8px] bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-[11.5px] text-[#92400E]">
                  <MapPin size={13} className="shrink-0 text-[#D97706]" />
                  <span>
                    Location found: <span className="font-mono font-semibold">{metadata.gpsSummary}</span>
                  </span>
                </div>
              ) : (
                <p className="text-[11.5px] text-[#888891]">
                  No GPS coordinates detected in the inspected header.
                </p>
              )}

              {/* Privacy toggles */}
              <div className="pt-2.5 border-t border-black/[0.06] space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-medium text-[#111113]">Remove GPS location</p>
                    <p className="text-[11px] text-[#888891]">Prevents sharing where a photo was taken.</p>
                  </div>
                  <ToggleSwitch
                    size="sm"
                    checked={stripGps || stripMetadata}
                    onChange={(next) => {
                      onChangeStripGps(next);
                      if (!next && stripMetadata) onChangeStripMetadata(false);
                    }}
                    label="Remove GPS location metadata"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-medium text-[#111113]">Remove non-essential metadata</p>
                    <p className="text-[11px] text-[#888891]">Strips EXIF camera details, software tags, and timestamps.</p>
                  </div>
                  <ToggleSwitch
                    size="sm"
                    checked={stripMetadata}
                    onChange={(next) => {
                      onChangeStripMetadata(next);
                      if (next) onChangeStripGps(true);
                    }}
                    label="Remove all non-essential metadata"
                  />
                </div>
                <p className="text-[11px] text-[#6B6B74] leading-relaxed">
                  Browser canvas re-encoding naturally strips EXIF, camera, and GPS headers from exported files. Original files on your device are never modified. Metadata removal is guaranteed only when the conversion re-encodes pixel data locally.
                </p>
              </div>
            </div>

            {/* All diagnostics */}
            {diagnostics.length > 0 && (
              <div className="space-y-2">
                {diagnostics.map((issue) => (
                  <div
                    key={issue.id}
                    className={[
                      'flex items-start gap-2 rounded-[10px] px-3 py-2.5 text-[11.5px] leading-snug',
                      issue.severity === 'error'
                        ? 'bg-[#FEF2F2] border border-[#F8D7D7] text-[#991B1B]'
                        : issue.severity === 'warning'
                        ? 'bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]'
                        : 'bg-[#F6F5F2] border border-black/[0.06] text-[#5B5B63]',
                    ].join(' ')}
                  >
                    {issue.severity === 'info' ? (
                      <Info size={13.5} className="shrink-0 mt-0.5 text-[#888891]" />
                    ) : (
                      <AlertTriangle
                        size={13.5}
                        className={`shrink-0 mt-0.5 ${
                          issue.severity === 'error' ? 'text-[#DC2626]' : 'text-[#D97706]'
                        }`}
                      />
                    )}
                    <p>
                      <strong className="font-semibold">{issue.title}:</strong> {issue.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
