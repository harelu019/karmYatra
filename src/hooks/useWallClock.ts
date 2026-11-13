import { useCallback, useSyncExternalStore } from 'react';

type Clock = { value: number; listeners: Set<() => void>; timer?: ReturnType<typeof setTimeout>; stop?: () => void };
const clocks = new Map<number, Clock>();

/** Share one wall clock per resolution, and do no polling while the window is hidden. */
export function useWallClock(resolutionMs = 30_000, enabled = true): number {
  let clock = clocks.get(resolutionMs);
  if (!clock) {
    clock = { value: Date.now(), listeners: new Set() };
    clocks.set(resolutionMs, clock);
  }
  const current = clock;
  const subscribe = useCallback((listener: () => void) => {
    if (!enabled) return () => {};
    current.listeners.add(listener);
    if (current.listeners.size === 1) {
      const tick = () => {
        if (current.timer) clearTimeout(current.timer);
        if (document.visibilityState === 'hidden') return;
        current.value = Date.now();
        current.listeners.forEach(notify => notify());
        current.timer = setTimeout(tick, resolutionMs - Date.now() % resolutionMs);
      };
      document.addEventListener('visibilitychange', tick);
      current.stop = () => { if (current.timer) clearTimeout(current.timer); document.removeEventListener('visibilitychange', tick); };
      tick();
    }
    return () => {
      current.listeners.delete(listener);
      if (!current.listeners.size) current.stop?.();
    };
  }, [current, resolutionMs, enabled]);
  return useSyncExternalStore(subscribe, () => current.value, () => current.value);
}

export function useLocalDateId(): string {
  const date = new Date(useWallClock());
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
