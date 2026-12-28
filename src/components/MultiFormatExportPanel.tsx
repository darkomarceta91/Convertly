import React from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  Download,
  Loader2,
} from 'lucide-react';
import {
  ConversionResultArtifact,
  ImageOutputFormat,
  JobStatus,
} from '../types/conversion';
import { IMAGE_OUTPUT_FORMATS } from '../services/imageConverter';
import { estimateOutputSizeRange } from '../utils/diagnostics';
import { formatBytes, formatPercentDelta } from '../utils/fileUtils';

export interface MultiFormatResultRow {
  format: ImageOutputFormat;
  status: JobStatus;
  progress: number;
  artifact?: ConversionResultArtifact;
  error?: string;
}

interface MultiFormatExportPanelProps {
  sourceWidth?: number;
  sourceHeight?: number;
  originalSize: number;
  selectedFormats: ImageOutputFormat[];
  qualityByFormat: Partial<Record<ImageOutputFormat, number>>;
  avifSupported: boolean | null;
  results: Record<string, MultiFormatResultRow | undefined>;
  isRunning: boolean;
  isZipping: boolean;
  onToggleFormat: (fmt: ImageOutputFormat) => void;
  onSelectAllSupported: () => void;
  onClearSelection: () => void;
  onChangeFormatQuality: (fmt: ImageOutputFormat, quality: number) => void;
  onRunExport: () => void;
  onDownloadOne: (artifact: ConversionResultArtifact) => void;
  onDownloadAllZip: () => void;
}

export const MultiFormatExportPanel: React.FC<MultiFormatExportPanelProps> = ({
  sourceWidth,
  sourceHeight,
  originalSize,
  selectedFormats,
  qualityByFormat,
  avifSupported,
  results,
  isRunning,
  isZipping,
  onToggleFormat,
  onSelectAllSupported,
  onClearSelection,
  onChangeFormatQuality,
  onRunExport,
  onDownloadOne,
  onDownloadAllZip,
}) => {
  const completedRows = selectedFormats
    .map((fmt) => results[fmt])
    .filter((r): r is MultiFormatResultRow => Boolean(r && r.status === 'completed' && r.artifact));

  const selectableFormats = IMAGE_OUTPUT_FORMATS.filter(
    (f) => !(f.id === 'avif' && avifSupported === false)
  );
  const allSelected =
    selectableFormats.length > 0 &&
    selectableFormats.every((f) => selectedFormats.includes(f.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-[#5B5B63]">
          Select every supported format to export from this image. Formats run sequentially to keep browser memory stable.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isRunning}
            onClick={allSelected ? onClearSelection : onSelectAllSupported}
            className="press-scale px-2.5 py-1 rounded-[7px] bg-[#EEF4FF] text-[#0057FF] text-[11.5px] font-semibold hover:bg-[#0057FF] hover:text-white transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {allSelected ? 'Clear selection' : `Select all supported (${selectableFormats.length})`}
          </button>
        </div>
      </div>

      {/* Format selection grid with per-format quality & estimate */}
      <div className="space-y-2">
        {IMAGE_OUTPUT_FORMATS.map((meta) => {
          const unavailable = meta.id === 'avif' && avifSupported === false;
          const selected = selectedFormats.includes(meta.id);
          const quality = qualityByFormat[meta.id] ?? 82;
          const estimate = estimateOutputSizeRange(sourceWidth, sourceHeight, meta.id, quality);
          const row = results[meta.id];
          const delta =
            row?.artifact ? formatPercentDelta(originalSize, row.artifact.size) : null;

          return (
            <div
              key={meta.id}
              className={[
                'rounded-[12px] border transition-colors overflow-hidden',
                unavailable
                  ? 'bg-[#F6F5F2]/60 border-black/[0.05] opacity-60'
                  : selected
                  ? 'bg-[#F8FAFF] border-[#0057FF]/35'
                  : 'bg-white border-black/[0.075] hover:border-black/[0.14]',
              ].join(' ')}
            >
              <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  disabled={unavailable || isRunning}
                  onClick={() => onToggleFormat(meta.id)}
                  className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                  aria-pressed={selected}
                >
                  <span
                    className={[
                      'w-[18px] h-[18px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors',
                      selected && !unavailable
                        ? 'bg-[#0057FF] text-white'
                        : 'border border-black/[0.2] bg-white',
                    ].join(' ')}
                  >
                    {selected && !unavailable && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[12.5px] font-semibold text-[#111113]">
                        {meta.label}
                      </span>
                      <span className="font-mono text-[10.5px] text-[#76767F]">
                        .{meta.extension}
                      </span>
                      {!unavailable && (
                        <span
                          className={`text-[10.5px] font-medium ${
                            meta.supportsTransparency ? 'text-[#15803D]' : 'text-[#888891]'
                          }`}
                        >
                          {meta.supportsTransparency ? 'Alpha supported' : 'No transparency'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#6B6B74] truncate">
                      {unavailable ? 'Unavailable in this browser encoder' : meta.note}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {row?.status === 'processing' && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#0057FF] tabular-nums">
                      <Loader2 size={12} className="animate-spin" />
                      {row.progress}%
                    </span>
                  )}
                  {row?.status === 'completed' && row.artifact && (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[#15803D] font-semibold tabular-nums">
                        <CheckCircle2 size={12.5} />
                        {formatBytes(row.artifact.size)}
                        {delta && delta.direction !== 'same' && (
                          <span className="text-[10.5px] font-medium opacity-80">
                            ({delta.label})
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDownloadOne(row.artifact!)}
                        className="press-scale inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-[#0057FF] text-white text-[11px] font-semibold hover:bg-[#0046D5]"
                      >
                        <Download size={11.5} />
                        <span>Save</span>
                      </button>
                    </div>
                  )}
                  {row?.status === 'failed' && (
                    <span
                      title={row.error}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C62828]"
                    >
                      <AlertCircle size={12.5} />
                      Failed
                    </span>
                  )}
                  {!row && selected && !unavailable && estimate && (
                    <span className="font-mono text-[11px] text-[#888891] tabular-nums">
                      Est. {estimate}
                    </span>
                  )}
                </div>
              </div>

              {selected && !unavailable && meta.supportsQuality && (
                <div className="px-3.5 pb-2.5 pt-1 flex items-center gap-3 border-t border-[#0057FF]/10">
                  <span className="text-[11px] font-medium text-[#5B5B63] shrink-0">
                    Quality
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={1}
                    disabled={isRunning}
                    value={quality}
                    aria-label={`${meta.label} output quality`}
                    style={{ '--range-progress': `${((quality - 10) / 90) * 100}%` } as React.CSSProperties}
                    onChange={(e) => onChangeFormatQuality(meta.id, Number(e.target.value))}
                    className="convertly-slider flex-1"
                  />
                  <span className="font-mono text-[11.5px] font-semibold text-[#0057FF] tabular-nums w-[34px] text-right">
                    {quality}%
                  </span>
                </div>
              )}

              {row?.status === 'failed' && row.error && (
                <p className="px-3.5 pb-2.5 text-[11.5px] text-[#991B1B] leading-snug">
                  {row.error}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Primary action bar */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          disabled={isRunning || selectedFormats.length === 0}
          onClick={onRunExport}
          className="press-scale flex-1 min-w-[200px] min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-[11px] bg-[#0057FF] text-white text-[13.5px] font-semibold hover:bg-[#0046D5] disabled:opacity-55 shadow-[0_2px_10px_rgba(0,87,255,0.22)]"
        >
          {isRunning ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              <span>Exporting formats...</span>
            </>
          ) : (
            <span>
              Export {selectedFormats.length} {selectedFormats.length === 1 ? 'format' : 'formats'}
            </span>
          )}
        </button>

        {completedRows.length >= 2 && (
          <button
            type="button"
            disabled={isZipping}
            onClick={onDownloadAllZip}
            className="press-scale min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-[11px] bg-[#15803D] text-white text-[13px] font-semibold hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap"
          >
            {isZipping ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
            <span>Download ZIP ({completedRows.length})</span>
          </button>
        )}
      </div>
    </div>
  );
};
