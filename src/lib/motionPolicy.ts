// Applies the user's and operating system's motion choices consistently across the app.

export function applyMotionPreference(reduceMotion: boolean, performanceMode = false) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const apply = () => {
    const disabled = reduceMotion || media.matches;
    // Low resource mode suppresses screen motion; the OS reduced-motion choice always applies.
    document.documentElement.classList.toggle('reduce-motion', disabled);
    document.documentElement.classList.toggle('performance-mode', performanceMode);
  };
  const updateVisibility = () => {
    document.documentElement.toggleAttribute('data-page-hidden', document.visibilityState === 'hidden');
  };
  updateVisibility();
  document.addEventListener('visibilitychange', updateVisibility);
  apply();
  media.addEventListener('change', apply);
  return () => {
    media.removeEventListener('change', apply);
    document.removeEventListener('visibilitychange', updateVisibility);
  };
}
