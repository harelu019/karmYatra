/** Controls the static startup shell without replacing its DOM on React handoff. */
// Native browser timers require the Window receiver. Never copy them onto an
// adapter object and invoke them as methods of that object.
export const startupTimers = {
  setTimeout: (callback: () => void, delay: number) => globalThis.setTimeout(callback, delay),
  clearTimeout: (id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id),
};
export function createStartupScreenController(doc: Pick<Document, 'getElementById'>, timers = startupTimers) {
  let leaveRequest: ReturnType<typeof setTimeout> | null = null;
  let fallback: ReturnType<typeof setTimeout> | null = null;
  let leaving: HTMLElement | null = null;
  const shell = () => doc.getElementById('startup-screen');
  const setRootInert = (inert: boolean) => {
    const root = doc.getElementById('root');
    if (root) root.inert = inert;
  };
  const cancelLeave = () => {
    if (leaveRequest !== null) timers.clearTimeout(leaveRequest);
    if (fallback !== null) timers.clearTimeout(fallback);
    leaveRequest = fallback = null;
    if (leaving) {
      leaving.removeEventListener('animationend', onEnd);
      leaving.removeEventListener('transitionend', onEnd);
      leaving = null;
    }
  };
  const finishLeave = () => {
    const element = leaving;
    cancelLeave();
    if (element) element.hidden = true;
    setRootInert(false);
  };
  const onEnd = (event: Event) => {
    if (event.target === leaving) finishLeave();
  };
  const leave = () => {
    leaveRequest = null;
    const element = shell();
    if (!element) { setRootInert(false); return; }
    leaving = element;
    element.dataset.state = 'leaving';
    // With animation disabled there is no end event to release the workspace.
    const reducedMotion = typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
       document.documentElement.classList.contains('reduce-motion'));
    if (reducedMotion) { finishLeave(); return; }
    element.addEventListener('animationend', onEnd);
    element.addEventListener('transitionend', onEnd);
    fallback = timers.setTimeout(finishLeave, 600);
  };
  return {
    show() {
      cancelLeave();
      const element = shell();
      if (!element) return;
      setRootInert(true);
      element.hidden = false;
      element.dataset.state = 'loading';
    },
    update(progress: { percent: number; currentLabel: string; currentDetail?: string; status?: 'loading' | 'ready' }) {
      const status = doc.getElementById('startup-screen-status');
      const percent = doc.getElementById('startup-screen-percent');
      const fill = doc.getElementById('startup-screen-fill');
      const detail = doc.getElementById('startup-screen-detail');
      const bar = doc.getElementById('startup-screen-progress');
      if (status) status.textContent = progress.currentLabel;
      if (detail) detail.textContent = progress.currentDetail ?? '';
      if (!Number.isFinite(progress.percent)) return;
      const value = Math.max(0, Math.min(100, Math.round(progress.percent)));
      if (percent) percent.textContent = `${value}%`;
      if (fill) { fill.dataset.determinate = 'true'; fill.style.transform = `scaleX(${value / 100})`; }
      bar?.setAttribute('aria-valuenow', String(value));
      // The DOM handoff can outlive its React owner (including hot reload).
      // Ready progress must always dismiss the shell itself.
      if (progress.status === 'ready' && leaveRequest === null && !leaving && !shell()?.hidden) {
        leaveRequest = timers.setTimeout(leave, 0);
      }
    },
    requestHide() {
      if (leaveRequest !== null || leaving || shell()?.hidden) return;
      cancelLeave();
      // A StrictMode cleanup followed immediately by a remount never flashes.
      leaveRequest = timers.setTimeout(leave, 0);
    },
    hideImmediately() {
      cancelLeave();
      const element = shell();
      if (element) element.hidden = true;
      setRootInert(false);
    },
  };
}

export const startupScreen = typeof document === 'undefined' ? null : createStartupScreenController(document);
