import { MotionGlobalConfig } from 'framer-motion';

// Framer's reducedMotion disables transforms but still runs opacity/keyframe effects.
// Default to subtle UI motion while honoring the system preference from first paint.
MotionGlobalConfig.skipAnimations = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function applyMotionPreference(reduceMotion: boolean, performanceMode = false) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const apply = () => {
    const disabled = reduceMotion || media.matches;
    // Performance mode removes the expensive rendering effects. Motion remains
    // governed by the user's animation choice and the OS accessibility setting.
    MotionGlobalConfig.skipAnimations = disabled;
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
