import { useId } from 'react';
import { promiseCrackCount } from '@/utils/promiseHealing';

/** A repeated SVG tile keeps rendering independent of the number of historical breaks. */
export function PromiseScars({ breakCount, broken = false }: { breakCount?: number; broken?: boolean }) {
  const id = useId().replace(/:/g, '');
  const count = promiseCrackCount({ breakCount });
  if (!count) return null;
  return <svg aria-hidden="true" data-promise-cracks={count} className={`pointer-events-none absolute inset-0 h-full w-full ${broken ? 'text-zinc-300/70' : 'text-amber-700/65 dark:text-amber-300/65'}`} viewBox="0 0 200 200" preserveAspectRatio="none">
    <defs><pattern id={`promise-scars-${id}`} patternUnits="userSpaceOnUse" width={200 / count} height="200" viewBox="0 0 30 200" preserveAspectRatio="none">
      <path d="M15 0 12 8 18 16 13 23 16 33" fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </pattern></defs>
    <rect width="200" height="200" fill={`url(#promise-scars-${id})`} />
  </svg>;
}
