/** Load one common route per idle turn, only on an unconstrained connection. */
export function preloadRoutes(
  loaders: Array<() => Promise<unknown>>,
  onProgress?: (completed: number, total: number, phase: 'started' | 'completed') => void,
): () => void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '')) return () => {};
  let cancelled = false;
  let inFlight = false;
  let completed = 0;
  const total = loaders.length;
  let cancelScheduled = () => {};
  const schedule = () => {
    if (cancelled || inFlight || !loaders.length) return;
    const run = () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const loader = loaders.shift();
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
