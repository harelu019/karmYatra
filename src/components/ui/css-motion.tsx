import * as React from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

/**
 * Delays unmounting of `open=false` children for `durationMs` so CSS exit
 * animations (`[data-state="closed"]`) finish smoothly without runtime JS animation loops.
 */
export function useAnimatedPresence(open: boolean, durationMs = 180): { mounted: boolean; state: 'open' | 'closed' } {
  const systemReduced = usePrefersReducedMotion();
  const [rendered, setRendered] = React.useState(open);

  React.useEffect(() => {
    if (open) {
      setRendered(true);
      return;
    }
    const reduced =
      systemReduced ||
      (typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion'));
    if (reduced || durationMs <= 0) {
      setRendered(false);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, durationMs, systemReduced]);

  return {
    mounted: open || rendered,
    state: open ? 'open' : 'closed',
  };
}

export function CssPresence({
  open,
  durationMs = 180,
  children,
}: {
  open: boolean;
  durationMs?: number;
  children: (state: 'open' | 'closed') => React.ReactNode;
}) {
  const { mounted, state } = useAnimatedPresence(open, durationMs);
  if (!mounted) return null;
  return <>{children(state)}</>;
}

/** Smooth zero-JS-layout-thrash collapse using CSS Grid `0fr -> 1fr`. */
export function CssCollapse({
  open,
  className = '',
  innerClassName = '',
  children,
}: {
  open: boolean;
  className?: string;
  innerClassName?: string;
  children: React.ReactNode;
}) {
  const outerRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (outerRef.current) {
      outerRef.current.inert = !open;
    }
  }, [open]);

  return (
    <div
      ref={outerRef}
      data-state={open ? 'open' : 'closed'}
      aria-hidden={!open || undefined}
      className={`ui-collapse-grid ${className}`}
    >
      <div className={`ui-collapse-grid-inner ${innerClassName}`}>{children}</div>
    </div>
  );
}
