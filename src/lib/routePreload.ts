export interface RoutePrefetchPolicy {
  saveData: boolean;
  effectiveType?: string;
  deviceMemory?: number;
  hidden?: boolean;
  performanceMode?: boolean;
}

/** Pure policy guard so idle route preloading skips constrained devices, data saver, slow links, and hidden tabs. */
export function shouldPrefetchRoutes(policy: RoutePrefetchPolicy): boolean {
  if (policy.performanceMode || policy.hidden || policy.saveData) return false;
  if (/(^|-)2g$/.test(policy.effectiveType ?? '')) return false;
  if (typeof policy.deviceMemory === 'number' && policy.deviceMemory <= 2) return false;
  return true;
}

/** Load one common route per idle turn, only on an unconstrained connection. */
export function preloadRoutes(
  loaders: Array<() => Promise<unknown>>,
  onProgress?: (completed: number, total: number, phase: 'started' | 'completed') => void,
  options?: { performanceMode?: boolean },
): () => void {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (!shouldPrefetchRoutes({
    saveData: Boolean(nav.connection?.saveData),
    effectiveType: nav.connection?.effectiveType,
    deviceMemory: nav.deviceMemory,
    performanceMode: options?.performanceMode,
  })) return () => {};
  const queue = [...loaders];
  let cancelled = false;
  let inFlight = false;
  let completed = 0;
  const total = queue.length;
  let cancelScheduled = () => {};
  const schedule = () => {
    if (cancelled || inFlight || !queue.length || document.visibilityState !== 'visible') return;
    const run = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const loader = queue.shift();
      if (loader) {
        inFlight = true;
        onProgress?.(completed, total, 'started');
        void loader().catch(() => {}).finally(() => {
          completed += 1;
          if (!cancelled) onProgress?.(completed, total, 'completed');
          inFlight = false;
          schedule();
        });
      }
    };
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run);
      cancelScheduled = () => window.cancelIdleCallback(id);
    } else {
      const id = setTimeout(run, 2500);
      cancelScheduled = () => clearTimeout(id);
    }
  };
  const resume = () => { cancelScheduled(); schedule(); };
  document.addEventListener('visibilitychange', resume);
  schedule();
  return () => { cancelled = true; cancelScheduled(); document.removeEventListener('visibilitychange', resume); };
}
