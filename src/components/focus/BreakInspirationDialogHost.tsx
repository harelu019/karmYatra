import { lazy, Suspense, useEffect, useState } from 'react';
import { OPEN_INSPIRATION_EVENT } from '@/utils/breakInspiration';

const LazyBreakInspirationSettings = lazy(() =>
  import('./BreakInspirationSettings').then((module) => ({ default: module.BreakInspirationSettings })),
);

export function BreakInspirationDialogHost() {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const show = (event: Event) => setOpener((event as CustomEvent<HTMLElement>).detail ?? document.body);
    window.addEventListener(OPEN_INSPIRATION_EVENT, show);
    return () => window.removeEventListener(OPEN_INSPIRATION_EVENT, show);
  }, []);
  return opener ? (
    <Suspense fallback={null}>
      <LazyBreakInspirationSettings opener={opener} close={() => setOpener(null)} />
    </Suspense>
  ) : null;
}
