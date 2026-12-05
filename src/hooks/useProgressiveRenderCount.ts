import { useEffect, useState } from 'react';

/** Compute next progressive render limit without overflowing or shrinking needlessly. */
export function nextProgressiveCount(current: number, total: number, batchSize: number): number {
  if (total <= 0) return 0;
  return Math.min(total, Math.max(1, current) + Math.max(1, batchSize));
}

/**
 * Incrementally stream large task lists across animation frames so initial tab switches
 * and 7-day grid opens paint immediately without locking the main thread.
 */
export function useProgressiveRenderCount(
  total: number,
  scopeKey: string,
  initialCount = 24,
  batchSize = 28,
): number {
  const [state, setState] = useState(() => ({ scopeKey, limit: Math.min(total, initialCount) }));
  const currentLimit = state.scopeKey === scopeKey ? state.limit : Math.min(total, initialCount);

  useEffect(() => {
    if (total <= currentLimit) return;
    if (typeof requestAnimationFrame !== 'function') {
      setState({ scopeKey, limit: total });
      return;
    }
    const frame = requestAnimationFrame(() => {
      setState((prev) => {
        const base = prev.scopeKey === scopeKey ? prev.limit : Math.min(total, initialCount);
        return { scopeKey, limit: nextProgressiveCount(base, total, batchSize) };
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [total, currentLimit, batchSize, scopeKey, initialCount]);

  return total <= initialCount ? total : Math.min(total, Math.max(initialCount, currentLimit));
}
