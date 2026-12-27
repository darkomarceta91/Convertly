import { useCallback, useEffect, useRef, useState } from 'react';

interface ScrollToDownloadOptions {
  highlightDurationMs?: number;
}

/**
 * Coordinates one-shot smooth scrolling to the download section and a brief
 * button highlight animation strictly after a successful conversion completes.
 * Deduplicates by completion sequence so re-renders never re-trigger scrolling.
 */
export function useScrollToDownload(options?: ScrollToDownloadOptions) {
  const highlightDurationMs = options?.highlightDurationMs ?? 1750;
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [completionSeq, setCompletionSeq] = useState(0);
  const [isHighlighted, setIsHighlighted] = useState(false);
  const lastScrolledSeqRef = useRef(0);
  const highlightTimerRef = useRef<number | undefined>(undefined);

  const triggerScrollToDownload = useCallback(() => {
    setCompletionSeq((prev) => prev + 1);
  }, []);

  const resetHighlight = useCallback(() => {
    if (highlightTimerRef.current !== undefined) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = undefined;
    }
    setIsHighlighted(false);
  }, []);

  useEffect(() => {
    if (completionSeq === 0 || completionSeq === lastScrolledSeqRef.current) {
      return;
    }
    lastScrolledSeqRef.current = completionSeq;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const startTimer = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(() => {
        const el = sectionRef.current;
        if (!el) return;

        el.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'center',
          inline: 'nearest',
        });

        setIsHighlighted(false);
        // Next frame restart so repeated conversions replay the highlight and focus cleanly
        window.requestAnimationFrame(() => {
          setIsHighlighted(true);
          buttonRef.current?.focus({ preventScroll: true });
          if (highlightTimerRef.current !== undefined) {
            window.clearTimeout(highlightTimerRef.current);
          }
          highlightTimerRef.current = window.setTimeout(() => {
            setIsHighlighted(false);
          }, highlightDurationMs);
        });
      });
    }, 65);

    return () => {
      window.clearTimeout(startTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [completionSeq, highlightDurationMs]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== undefined) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  return {
    downloadSectionRef: sectionRef,
    downloadButtonRef: buttonRef,
    isHighlighted,
    triggerScrollToDownload,
    resetHighlight,
  };
}
