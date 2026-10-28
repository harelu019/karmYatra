import { MotionGlobalConfig } from 'framer-motion';

// Framer's reducedMotion disables transforms but still runs opacity/keyframe effects.
// Skip the animation engine entirely until the user explicitly enables motion.
MotionGlobalConfig.skipAnimations = true;

export function applyMotionPreference(reduceMotion: boolean) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const apply = () => {
    const disabled = reduceMotion || media.matches;
    MotionGlobalConfig.skipAnimations = disabled;
    document.documentElement.classList.toggle('reduce-motion', disabled);
  };
  apply();
  media.addEventListener('change', apply);
  return () => media.removeEventListener('change', apply);
}
