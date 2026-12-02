export function applyMotionPreference(reduceMotion: boolean, performanceMode = false) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const apply = () => {
    const disabled = reduceMotion || media.matches;
    // Performance mode removes expensive rendering effects while CSS motion stays
    // governed by the user's animation choice and OS accessibility setting.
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
