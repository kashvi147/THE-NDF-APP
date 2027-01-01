import {ArrowLeft, ArrowRight, X} from 'lucide-react';
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';

export interface TourStep {
  id: string;
  target: string;
  title: string;
  description: string;
  onEnter?: () => void;
}

interface GuidedTourProps {
  open: boolean;
  steps: TourStep[];
  onFinish: () => void;
  onSkip: () => void;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleTarget(targetName: string): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    `[data-tour="${CSS.escape(targetName)}"]`,
  );
  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return el;
    }
  }
  return null;
}

function isFixedBottomElement(el: HTMLElement, vh: number): boolean {
  let node: HTMLElement | null = el;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (style.position === 'fixed') {
      const r = node.getBoundingClientRect();
      if (r.bottom >= vh - 16) return true;
    }
    node = node.parentElement;
  }
  return false;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function GuidedTour({open, steps, onFinish, onSkip}: GuidedTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [tooltipSize, setTooltipSize] = useState<{width: number; height: number}>({
    width: 320,
    height: 190,
  });
  const [viewport, setViewport] = useState<{w: number; h: number}>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 375,
    h: typeof window !== 'undefined' ? window.innerHeight : 667,
  }));

  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const scrolledStepRef = useRef<string | null>(null);
  const lastEnteredStepRef = useRef<number>(-1);

  const currentStep = steps[stepIndex] ?? null;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= steps.length - 1;

  // Reset to step 0 when opened
  useEffect(() => {
    if (open) {
      setStepIndex(0);
      scrolledStepRef.current = null;
      lastEnteredStepRef.current = -1;
    }
  }, [open]);

  // Run step's navigation hook before locating target
  useEffect(() => {
    if (!open || !currentStep) return;
    if (lastEnteredStepRef.current !== stepIndex) {
      lastEnteredStepRef.current = stepIndex;
      scrolledStepRef.current = null;
      currentStep.onEnter?.();
    }
  }, [open, stepIndex, currentStep]);

  const measureTarget = useCallback(
    (allowScroll: boolean) => {
      if (!open || !currentStep) return false;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({w: vw, h: vh});

      const el = findVisibleTarget(currentStep.target);
      if (!el) {
        setTargetEl(null);
        setTargetRect(null);
        return false;
      }

      setTargetEl(el);
      const isBottomFixed = isFixedBottomElement(el, vh);

      if (allowScroll && !isBottomFixed && scrolledStepRef.current !== currentStep.id) {
        scrolledStepRef.current = currentStep.id;
        const r = el.getBoundingClientRect();
        const outOfView = r.top < 72 || r.bottom > vh - 120;
        if (outOfView) {
          el.scrollIntoView({behavior: 'smooth', block: 'center'});
        }
      }

      const r = el.getBoundingClientRect();
      setTargetRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      });
      return true;
    },
    [open, currentStep],
  );

  // Retry briefly after step changes so newly switched views (e.g. More menu) finish mounting
  useEffect(() => {
    if (!open || !currentStep) return;
    let cancelled = false;
    const timers: number[] = [];

    const attempt = (delay: number, allowScroll: boolean) => {
      const id = window.setTimeout(() => {
        if (!cancelled) {
          measureTarget(allowScroll);
        }
      }, delay);
      timers.push(id);
    };

    attempt(20, true);
    attempt(140, true);
    attempt(320, false);
    attempt(550, false);

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [open, stepIndex, currentStep, measureTarget]);

  // Keep highlight & arrow locked to target on scroll or resize
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        measureTarget(false);
      });
    };

    window.addEventListener('scroll', scheduleMeasure, true);
    window.addEventListener('resize', scheduleMeasure);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [open, measureTarget]);

  // Measure rendered tooltip size for accurate clamping & arrow alignment
  useLayoutEffect(() => {
    if (!open || !tooltipRef.current) return;
    const r = tooltipRef.current.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      setTooltipSize((prev) =>
        Math.abs(prev.width - r.width) < 1 && Math.abs(prev.height - r.height) < 1
          ? prev
          : {width: r.width, height: r.height},
      );
    }
  }, [open, stepIndex, currentStep, viewport.w]);

  const handleNext = useCallback(() => {
    if (isLast) onFinish();
    else setStepIndex((i) => Math.min(steps.length - 1, i + 1));
  }, [isLast, onFinish, steps.length]);

  const handleBack = useCallback(() => {
    if (!isFirst) setStepIndex((i) => Math.max(0, i - 1));
  }, [isFirst]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onSkip, handleNext, handleBack]);

  if (!open || !currentStep || steps.length === 0) return null;

  const vw = viewport.w;
  const vh = viewport.h;
  const edgePad = 12;
  const arrowSize = 14;
  const gap = 14;

  const maxCardWidth = Math.min(340, vw - edgePad * 2);

  // Spotlight padding around the target element
  const spotPad = 6;
  const spotRect: Rect | null = targetRect
    ? {
        top: Math.max(4, targetRect.top - spotPad),
        left: Math.max(4, targetRect.left - spotPad),
        width: Math.min(vw - 8, targetRect.width + spotPad * 2),
        height: Math.min(vh - 8, targetRect.height + spotPad * 2),
      }
    : null;

  // Choose tooltip vertical placement: 'above' | 'below' | 'center'
  let placement: 'above' | 'below' | 'center' = 'center';
  let tooltipTop = Math.round((vh - tooltipSize.height) / 2);
  let tooltipLeft = Math.round((vw - maxCardWidth) / 2);
  let arrowLeft = Math.round(maxCardWidth / 2);

  if (spotRect && targetEl) {
    const targetCenterX = targetRect!.left + targetRect!.width / 2;
    tooltipLeft = clamp(
      Math.round(targetCenterX - maxCardWidth / 2),
      edgePad,
      Math.max(edgePad, vw - maxCardWidth - edgePad),
    );
    arrowLeft = clamp(
      Math.round(targetCenterX - tooltipLeft),
      26,
      Math.max(26, maxCardWidth - 26),
    );

    const spaceAbove = spotRect.top - edgePad;
    const spaceBelow = vh - edgePad - (spotRect.top + spotRect.height);
    const isBottomBar = isFixedBottomElement(targetEl, vh);

    if (isBottomBar || (spaceAbove > spaceBelow && spaceBelow < tooltipSize.height + gap)) {
      placement = 'above';
      tooltipTop = clamp(
        Math.round(spotRect.top - gap - tooltipSize.height),
        edgePad,
        Math.max(edgePad, vh - tooltipSize.height - edgePad),
      );
    } else {
      placement = 'below';
      tooltipTop = clamp(
        Math.round(spotRect.top + spotRect.height + gap),
        edgePad,
        Math.max(edgePad, vh - tooltipSize.height - edgePad),
      );
    }

    // If the target itself is huge and pushed the card over the spotlight, center cleanly
    const overlapsVertically =
      tooltipTop < spotRect.top + spotRect.height &&
      tooltipTop + tooltipSize.height > spotRect.top;
    if (overlapsVertically && spaceAbove < 140 && spaceBelow < 140) {
      placement = 'center';
      tooltipTop = Math.round((vh - tooltipSize.height) / 2);
      tooltipLeft = Math.round((vw - maxCardWidth) / 2);
    }
  }

  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);

  return (
    <div
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label="Guided tour"
    >
      {/* Click blocker backdrop */}
      <div
        className={`fixed inset-0 transition-colors duration-200 ${
          spotRect ? 'bg-transparent' : 'bg-[#26232B]/60'
        }`}
        aria-hidden="true"
      />

      {/* Spotlight ring with full-viewport dim mask */}
      {spotRect && (
        <div
          className="pointer-events-none fixed rounded-[16px] border-2 border-plum transition-all duration-200 ease-out"
          style={{
            top: `${spotRect.top}px`,
            left: `${spotRect.left}px`,
            width: `${spotRect.width}px`,
            height: `${spotRect.height}px`,
            boxShadow:
              '0 0 0 4px rgba(239, 233, 241, 0.9), 0 0 0 9999px rgba(38, 35, 43, 0.58)',
          }}
          aria-hidden="true"
        />
      )}

      {/* Floating tour card + directional arrow */}
      <div
        ref={tooltipRef}
        className="fixed transition-all duration-200 ease-out"
        style={{
          top: `${tooltipTop}px`,
          left: `${tooltipLeft}px`,
          width: `${maxCardWidth}px`,
        }}
      >
        {placement === 'below' && (
          <svg
            width={arrowSize * 2}
            height={arrowSize}
            viewBox="0 0 28 14"
            className="pointer-events-none absolute -top-[12px] z-10 overflow-visible"
            style={{left: `${arrowLeft - arrowSize}px`}}
            aria-hidden="true"
          >
            <path
              d="M2 14 L14 2 L26 14"
              fill="#FFFFFF"
              stroke="#4B3A5A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        )}

        <div className="rounded-[20px] border-2 border-plum bg-surface p-4 sm:p-5 shadow-[0_18px_42px_rgba(38,35,43,0.28)]">
          {/* Header: progress + close */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="text-[12px] font-bold text-plum tabular-nums whitespace-nowrap">
                {stepIndex + 1} of {steps.length}
              </span>
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-plum-soft">
                <div
                  className="h-full rounded-full bg-plum transition-all duration-200"
                  style={{width: `${progressPct}%`}}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={onSkip}
              aria-label="Skip tour"
              className="flex h-8 w-8 -mr-1.5 -mt-1 items-center justify-center rounded-full text-muted transition hover:bg-plum-soft hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <h2 className="mt-2 text-[17px] font-bold leading-snug text-ink">
            {currentStep.title}
          </h2>
          <p className="mt-1 text-[14px] leading-relaxed text-muted">
            {currentStep.description}
          </p>

          {/* Controls: Skip, Back, Next */}
          <div className="mt-4 flex items-center justify-between gap-2 pt-2 border-t border-line">
            <button
              type="button"
              onClick={onSkip}
              className="min-h-[40px] rounded-[10px] px-2.5 text-[13px] font-semibold text-muted transition hover:bg-plum-soft/60 hover:text-ink"
            >
              Skip
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBack}
                disabled={isFirst}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-[11px] border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition hover:bg-canvas disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-[11px] bg-plum px-3.5 text-[13px] font-semibold text-white transition hover:bg-plum/90"
              >
                <span>{isLast ? 'Done' : 'Next'}</span>
                {!isLast && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>

        {placement === 'above' && (
          <svg
            width={arrowSize * 2}
            height={arrowSize}
            viewBox="0 0 28 14"
            className="pointer-events-none absolute -bottom-[12px] z-10 overflow-visible"
            style={{left: `${arrowLeft - arrowSize}px`}}
            aria-hidden="true"
          >
            <path
              d="M2 0 L14 12 L26 0"
              fill="#FFFFFF"
              stroke="#4B3A5A"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
}
