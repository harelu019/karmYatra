let transitionCleanupTimer: number | undefined;

/** Apply a theme change with a short color crossfade, respecting reduced motion. */
export function transitionTheme(changeTheme: () => void) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    changeTheme();
    return;
  }

  const root = document.documentElement;
  const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (root.classList.contains('reduce-motion') || root.classList.contains('performance-mode') || prefersReducedMotion) {
    changeTheme();
    return;
  }

  root.classList.add('theme-transitioning');
  // Establish the transition rules before SettingsContext updates the root class.
  void root.offsetWidth;
  changeTheme();

  if (transitionCleanupTimer !== undefined) window.clearTimeout(transitionCleanupTimer);
  transitionCleanupTimer = window.setTimeout(() => {
    root.classList.remove('theme-transitioning');
    transitionCleanupTimer = undefined;
  }, 240);
}
