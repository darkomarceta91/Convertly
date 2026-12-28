import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Check, ChevronDown, Sparkles } from 'lucide-react';
import {
  AssistantComplexity,
  SmartAssistantGoalOption,
  SmartAssistantRecommendation,
} from '../services/smartAssistant/index';
import { EASE_OUT_EXPO } from '../utils/motion';

interface SmartAssistantCardProps<TPatch = Record<string, unknown>> {
  goals: SmartAssistantGoalOption[];
  selectedGoal: string;
  onSelectGoal: (goalId: string) => void;
  recommendation: SmartAssistantRecommendation<TPatch>;
  isApplied?: boolean;
  onUseRecommendation: (rec: SmartAssistantRecommendation<TPatch>) => void;
  onChooseManually?: () => void;
  defaultOpen?: boolean;
  compact?: boolean;
}

const COMPLEXITY_STYLE: Record<AssistantComplexity, { label: string; className: string }> = {
  fast: { label: 'Fast', className: 'bg-[#F2FBF5] text-[#15803D] border-[#C6EED2]' },
  moderate: { label: 'Moderate', className: 'bg-[#EEF4FF] text-[#0057FF] border-[#C7DCFF]' },
  heavy: { label: 'Heavy', className: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' },
};

export function SmartAssistantCard<TPatch = Record<string, unknown>>({
  goals,
  selectedGoal,
  onSelectGoal,
  recommendation,
  isApplied = false,
  onUseRecommendation,
  onChooseManually,
  defaultOpen = false,
  compact = false,
}: SmartAssistantCardProps<TPatch>) {
  const [open, setOpen] = useState(defaultOpen);
  const badge = COMPLEXITY_STYLE[recommendation.complexity];
  const activeGoalLabel = goals.find((g) => g.id === selectedGoal)?.label || selectedGoal;

  return (
    <div className="rounded-[14px] bg-white shadow-surface overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF9F7]/70 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-[8px] bg-[#EEF4FF] text-[#0057FF] flex items-center justify-center shrink-0">
            <Sparkles size={14} strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0057FF] leading-none">
              Smart Assistant (optional)
            </p>
            <p className="text-[13.5px] font-semibold text-[#111113] mt-1 truncate">
              What do you want to do with this file?
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#76767F] shrink-0">
          <span className="hidden sm:inline">{activeGoalLabel}</span>
          <ChevronDown
            size={15}
            className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="smart-assistant-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            className="overflow-hidden border-t border-black/[0.06]"
          >
            <div className={`${compact ? 'p-3.5' : 'p-4 sm:p-5'} space-y-4 bg-[#FAF9F7]/65`}>
              {/* Intention cards */}
              <div
                className={`grid gap-2 ${
                  compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {goals.map((goal) => {
                  const active = selectedGoal === goal.id;
                  return (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => onSelectGoal(goal.id)}
                      aria-pressed={active}
                      className={[
                        'press-scale text-left rounded-[11px] px-3 py-2.5 border transition-colors',
                        active
                          ? 'bg-[#EEF4FF] border-[#0057FF]/40 text-[#111113]'
                          : 'bg-white border-black/[0.08] text-[#42424A] hover:border-black/[0.16]',
                      ].join(' ')}
                    >
                      <p className="text-[12.5px] font-semibold leading-snug text-[#111113]">
                        {goal.label}
                      </p>
                      {goal.description && (
                        <p className="text-[11px] text-[#6B6B74] leading-snug mt-0.5">
                          {goal.description}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* RECOMMENDED FOR YOU card */}
              <div className="rounded-[12px] bg-white border border-[#0057FF]/22 p-4 space-y-3 shadow-[0_2px_10px_rgba(0,87,255,0.06)]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.07em] text-[#0057FF]">
                      Recommended for you
                    </p>
                    <p className="text-[15px] font-bold text-[#111113] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono">{recommendation.outputLabel}</span>
                      <span className="text-[12px] font-normal text-[#6B6B74]">
                        {recommendation.suggestedSettingsLabel}
                      </span>
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-[6px] border text-[11px] font-semibold shrink-0 ${badge.className}`}
                    title={recommendation.complexityNote}
                  >
                    {badge.label}
                  </span>
                </div>

                <p className="text-[12.5px] text-[#4A4A52] leading-relaxed">
                  {recommendation.reason}
                </p>

                {recommendation.warnings.length > 0 && (
                  <div className="space-y-1.5">
                    {recommendation.warnings.map((w, idx) => (
                      <p
                        key={idx}
                        className="flex items-start gap-2 rounded-[8px] bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-2 text-[11.5px] text-[#92400E] leading-snug"
                      >
                        <AlertTriangle size={13} className="shrink-0 mt-0.5 text-[#D97706]" />
                        <span>{w}</span>
                      </p>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onUseRecommendation(recommendation)}
                    className={[
                      'press-scale inline-flex items-center justify-center gap-1.5 px-4 min-h-[38px] rounded-[9px] text-[12.5px] font-semibold transition-colors',
                      isApplied
                        ? 'bg-[#15803D] text-white hover:bg-[#166534]'
                        : 'bg-[#0057FF] text-white hover:bg-[#0046D5]',
                    ].join(' ')}
                  >
                    {isApplied && <Check size={14} strokeWidth={2.5} />}
                    <span>
                      {isApplied
                        ? 'Recommendation applied'
                        : recommendation.actionLabel || 'Use recommendation'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onChooseManually?.();
                    }}
                    className="press-scale px-3 min-h-[38px] rounded-[9px] text-[12.5px] font-medium text-[#5B5B63] hover:text-[#111113] hover:bg-[#F3F2EF] transition-colors"
                  >
                    Choose manually
                  </button>

                  <span className="ml-auto text-[11px] text-[#888891] hidden sm:inline">
                    {recommendation.complexityNote}
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
