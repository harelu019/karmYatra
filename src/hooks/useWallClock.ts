import { useCallback, useSyncExternalStore } from 'react';
import { useImmersiveActive } from './useImmersiveActive';

type Clock = { value: number; listeners: Set<() => void>; timer?: ReturnType<typeof setTimeout>; stop?: () => void };
const clocks = new Map<string, Clock>();

/** Share one wall clock per resolution, and do no polling while the window is hidden. */
export function useWallClock(resolutionMs = 30_000, enabled = true, origin = 0, keepRunningDuringImmersion = false): number {
  const immersiveActive = useImmersiveActive();
  const shouldRun = enabled && (!immersiveActive || keepRunningDuringImmersion);
  const offset = origin % resolutionMs;
  const key = `${resolutionMs}:${offset}`;
  let clock = clocks.get(key);
  if (!clock) {
    clock = { value: Date.now(), listeners: new Set() };
    clocks.set(key, clock);
  }
  const current = clock;
  if (!current.listeners.size) current.value = Date.now();
  const subscribe = useCallback((listener: () => void) => {
    if (!shouldRun) return () => {};
    current.listeners.add(listener);
    if (current.listeners.size === 1) {
      const tick = () => {
        if (current.timer) clearTimeout(current.timer);
        if (document.visibilityState === 'hidden') return;
        current.value = Date.now();
        current.listeners.forEach(notify => notify());
        const intoTick = ((current.value - offset) % resolutionMs + resolutionMs) % resolutionMs;
        current.timer = setTimeout(tick, resolutionMs - intoTick);
      };
      document.addEventListener('visibilitychange', tick);
      current.stop = () => { if (current.timer) clearTimeout(current.timer); document.removeEventListener('visibilitychange', tick); };
      tick();
    }
    return () => {
      current.listeners.delete(listener);
      if (!current.listeners.size) current.stop?.();
    };
  }, [current, resolutionMs, shouldRun, offset]);
  return useSyncExternalStore(subscribe, () => current.value, () => current.value);
}

export function useLocalDateId(): string {
  const date = new Date(useWallClock());
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
