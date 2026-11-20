import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, TimerReset } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/context/SettingsContext';
import { prefersReducedMotion } from '@/lib/confetti';
import { cn } from '@/lib/utils';
import { resolveSnoozePlacement, type SnoozePlacement } from '@/utils/snoozeGeometry';

const SNOOZE_PRESETS = [1, 2, 5] as const;
const EXIT_ANIMATION_MS = 160;

interface SnoozeControlProps {
  onSnooze: (minutes: number) => Promise<void> | void;
  disabled?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  label?: string;
}

export function SnoozeControl({
  onSnooze,
  disabled = false,
  size = 'sm',
  className,
  label = 'Snooze',
}: SnoozeControlProps) {
  const { settings } = useSettings();
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const [customMode, setCustomMode] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('10');
  const [customError, setCustomError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [placement, setPlacement] = useState<SnoozePlacement | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const capsuleRef = useRef<HTMLDivElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);

  const instantClose = Boolean(settings.reduceMotion || settings.performanceMode || prefersReducedMotion());
  const isRendered = phase !== 'closed';
  const isExpanded = phase === 'open';

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = undefined;
    }
  };

  useEffect(() => () => clearCloseTimer(), []);

  const closeCapsule = useCallback((returnFocus = false) => {
    clearCloseTimer();
    if (phase === 'closed') return;
    if (instantClose) {
      setPhase('closed');
      setCustomMode(false);
      setCustomError(null);
    } else if (phase !== 'closing') {
      setPhase('closing');
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = undefined;
        setPhase('closed');
        setCustomMode(false);
        setCustomError(null);
      }, EXIT_ANIMATION_MS);
    }
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, [instantClose, phase]);

  const measureAndPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const host = trigger.closest<HTMLElement>('[data-snooze-portal-host]') ?? document.body;
    setPortalHost(host);

    const triggerRect = trigger.getBoundingClientRect();
    const hostOffset = host !== document.body
      ? (() => {
          const rect = host.getBoundingClientRect();
          return { left: rect.left, top: rect.top };
        })()
      : { left: 0, top: 0 };

    const capsuleEl = capsuleRef.current;
    const panelSize = capsuleEl
      ? {
          width: Math.max(capsuleEl.offsetWidth, customMode ? 228 : 196),
          height: Math.max(capsuleEl.offsetHeight, 44),
        }
      : { width: customMode ? 236 : 204, height: 44 };

    const nextPlacement = resolveSnoozePlacement(
      triggerRect,
      { width: window.innerWidth, height: window.innerHeight },
      panelSize,
      hostOffset,
    );
    setPlacement(nextPlacement);
  }, [customMode]);

  const openCapsule = () => {
    if (disabled || submitting) return;
    clearCloseTimer();
    setCustomMode(false);
    setCustomError(null);
    measureAndPosition();
    setPhase('open');
  };

  const toggleCapsule = () => {
    if (phase === 'open') closeCapsule();
    else openCapsule();
  };

  useLayoutEffect(() => {
    if (!isRendered) return;
    measureAndPosition();
    const frame = requestAnimationFrame(measureAndPosition);
    return () => cancelAnimationFrame(frame);
  }, [isRendered, customMode, measureAndPosition]);

  useEffect(() => {
    if (!isRendered) return;
    const handleRelayout = () => measureAndPosition();
    window.addEventListener('resize', handleRelayout);
    window.addEventListener('scroll', handleRelayout, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', handleRelayout);
      window.removeEventListener('scroll', handleRelayout, { capture: true });
    };
  }, [isRendered, measureAndPosition]);

  useEffect(() => {
    if (!isExpanded) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || capsuleRef.current?.contains(target)) return;
      closeCapsule();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeCapsule(true);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isExpanded, closeCapsule]);

  useEffect(() => {
    if (isExpanded && customMode) {
      const frame = requestAnimationFrame(() => {
        customInputRef.current?.focus({ preventScroll: true });
        customInputRef.current?.select();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [isExpanded, customMode]);

  const commitSnooze = async (minutes: number) => {
    if (submitting || disabled) return;
    setSubmitting(true);
    try {
      await onSnooze(minutes);
      closeCapsule();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomSubmit = (event?: React.FormEvent) => {
    event?.preventDefault();
    const trimmed = customMinutes.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
      setCustomError('Enter 1–1440 min');
      customInputRef.current?.focus({ preventScroll: true });
      return;
    }
    setCustomError(null);
    void commitSnooze(parsed);
  };

  const hostElement = portalHost ?? (typeof document !== 'undefined' ? document.body : null);

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        size={size}
        variant="outline"
        disabled={disabled || submitting}
        aria-expanded={isExpanded}
        aria-haspopup="dialog"
        className={cn(
          'transition-colors',
          isExpanded && 'border-primary/45 bg-primary/10 text-primary',
          className,
        )}
        onClick={toggleCapsule}
      >
        <TimerReset />
        {label}
      </Button>

      {isRendered && hostElement && placement && createPortal(
        <div
          ref={capsuleRef}
          role="dialog"
          aria-label="Choose snooze duration"
          data-snooze-popover="true"
          data-direction={placement.direction}
          data-state={phase === 'closing' ? 'closing' : 'open'}
          style={{
            position: 'fixed',
            left: `${placement.left}px`,
            top: `${placement.top}px`,
            maxWidth: `${placement.maxWidth}px`,
            transformOrigin: placement.transformOrigin,
            zIndex: 12000,
          }}
          className="ky-snooze-capsule app-popup-surface p-1.5"
        >
          {!customMode ? (
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Snooze presets">
              {SNOOZE_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  disabled={submitting}
                  onClick={() => void commitSnooze(minutes)}
                  className="ky-snooze-option min-h-8 px-2.5 text-xs font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {minutes}m
                </button>
              ))}
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setCustomError(null);
                  setCustomMode(true);
                }}
                className="ky-snooze-option min-h-8 px-2.5 text-xs font-medium text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                Custom
              </button>
            </div>
          ) : (
            <form onSubmit={handleCustomSubmit} className="space-y-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Back to snooze presets"
                  title="Back"
                  onClick={() => {
                    setCustomError(null);
                    setCustomMode(false);
                  }}
                  className="ky-snooze-option grid h-8 w-8 shrink-0 place-items-center text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowLeft className="size-3.5" />
                </button>
                <div className="relative flex items-center">
                  <input
                    ref={customInputRef}
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    inputMode="numeric"
                    aria-label="Custom snooze minutes"
                    aria-invalid={Boolean(customError)}
                    value={customMinutes}
                    onChange={(event) => {
                      setCustomMinutes(event.target.value);
                      if (customError) setCustomError(null);
                    }}
                    className="neu-inset h-8 w-20 rounded-lg border border-input bg-background/80 pl-2.5 pr-7 text-xs font-semibold tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <span className="pointer-events-none absolute right-2 text-[11px] font-medium text-muted-foreground">
                    m
                  </span>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting}
                  className="h-8 min-h-8 rounded-lg px-2.5 text-xs"
                >
                  <Check className="size-3.5" />
                  Set
                </Button>
              </div>
              {customError && (
                <p role="alert" className="px-1 text-[11px] font-medium text-destructive">
                  {customError}
                </p>
              )}
            </form>
          )}
        </div>,
        hostElement,
      )}
    </>
  );
}
