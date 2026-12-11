import { useEffect, useState } from 'react';

/**
 * Calculates the next progressive limit for stream-rendering items across animation frames.
 */
export function nextProgressiveCount(current: number, total: number, step = 28): number {
  if (total <= 0) return 0;
  if (current >= total) return total;
  return Math.min(total, current + step);
}

/**
 * Bounds initial render count and streams the remaining items incrementally across
 * requestAnimationFrame steps so large lists switch instantly.
 */
export function useProgressiveRenderCount(
  total: number,
  resetKey: unknown,
  initialBatch = 24,
  step = 28,
): number {
  const [count, setCount] = useState(() => Math.min(total, initialBatch));

  useEffect(() => {
    setCount(Math.min(total, initialBatch));
  }, [resetKey, total, initialBatch]);

  useEffect(() => {
    if (count >= total) return;
    const frameId = requestAnimationFrame(() => {
      setCount((prev) => nextProgressiveCount(prev, total, step));
    });
    return () => cancelAnimationFrame(frameId);
  }, [count, total, step]);

  return count;
}
