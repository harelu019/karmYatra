import { useEffect, useState } from 'react';

/** Keep presentation data through the 120ms Radix exit; logical state closes immediately.
 * Cleanup cancels the old removal whenever a new value opens before the exit finishes.
 */
export function useExitRetainedValue<T>(value: T | null | undefined): T | null {
  const [retained, setRetained] = useState<T | null>(value ?? null);
  useEffect(() => {
    if (value != null) {
      setRetained(value);
      return;
    }
    const timer = window.setTimeout(() => setRetained(null), 160);
    return () => window.clearTimeout(timer);
  }, [value]);
  return value ?? retained;
}
