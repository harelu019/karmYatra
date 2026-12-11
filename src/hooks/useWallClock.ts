import { useCallback, useSyncExternalStore } from 'react';
import { useImmersiveActive } from './useImmersiveActive';
import { getWallClock, readWallClock, subscribeWallClock } from '@/lib/wallClockStore';

/** Share one wall clock per resolution, and do no polling while the window is hidden. */
export function useWallClock(resolutionMs = 30_000, enabled = true, origin = 0, keepRunningDuringImmersion = false): number {
  const immersiveActive = useImmersiveActive();
  const shouldRun = enabled && (!immersiveActive || keepRunningDuringImmersion);
  const clock = getWallClock(resolutionMs, origin);
  const subscribe = useCallback((listener: () => void) => {
    return shouldRun ? subscribeWallClock(clock, listener) : () => {};
  }, [clock, shouldRun]);
  const getSnapshot = useCallback(() => readWallClock(clock), [clock]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useLocalDateId(): string {
  const date = new Date(useWallClock());
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
