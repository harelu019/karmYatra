import { prefersReducedMotion } from '@/lib/confetti';

export function completionMotion() {
  const reduced = prefersReducedMotion();
  return {
    layout: reduced ? undefined : true as const,
    initial: { opacity: 0, height: 0 },
    animate: { opacity: 1, x: 0, height: 'auto' },
    exit: { opacity: 0, x: reduced ? 0 : '100%', height: 0, marginTop: 0, marginBottom: 0,
      paddingTop: 0, paddingBottom: 0, borderTopWidth: 0, borderBottomWidth: 0,
      transition: { duration: reduced ? 0 : .32, ease: [.16, 1, .3, 1] as [number, number, number, number],
        x: { duration: reduced ? 0 : .26, ease: [.16, 1, .3, 1] as [number, number, number, number] },
        opacity: { delay: reduced ? 0 : .12, duration: reduced ? 0 : .2 },
        height: { delay: reduced ? 0 : .18, duration: reduced ? 0 : .14 },
        paddingTop: { delay: reduced ? 0 : .18, duration: reduced ? 0 : .14 },
        paddingBottom: { delay: reduced ? 0 : .18, duration: reduced ? 0 : .14 } } },
    transition: { duration: reduced ? 0 : .2, layout: { type: 'spring', stiffness: 420, damping: 36 } },
    style: { overflow: 'hidden' as const },
  };
}
