import { lazy, Suspense, useEffect, useState } from 'react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import type { ImmersionRequest } from './FocusStage';

const LazyBreakImmersiveOverlay = lazy(() =>
  import('./BreakImmersiveOverlay').then((module) => ({ default: module.BreakImmersiveOverlay })),
);

export function BreakImmersiveHost() {
  const timer = useFocusTimer();
  const breakPhase = Boolean(timer.activeSession && timer.activeSession.phase !== 'focus');
  const [initialRequest, setInitialRequest] = useState<ImmersionRequest | null>(null);
  const [activated, setActivated] = useState(breakPhase);

  useEffect(() => {
    if (breakPhase) setActivated(true);
  }, [breakPhase]);

  const { focusBlockedByChill } = timer;
  useEffect(() => {
    if (activated) return;
    const onOpen = (event: Event) => {
      const mode = (event as CustomEvent<ImmersionRequest>).detail ?? 'focus';
      if (mode === 'focus' && focusBlockedByChill()) return;
      setInitialRequest(mode);
      setActivated(true);
    };
    const onEnd = () => {
      setInitialRequest(null);
    };
    window.addEventListener('karmyatra:open-immersion', onOpen);
    window.addEventListener('karmyatra:focus-session-ended', onEnd);
    return () => {
      window.removeEventListener('karmyatra:open-immersion', onOpen);
      window.removeEventListener('karmyatra:focus-session-ended', onEnd);
    };
  }, [activated, focusBlockedByChill]);

  if (!activated) return null;

  return (
    <Suspense fallback={null}>
      <LazyBreakImmersiveOverlay initialRequest={initialRequest} />
    </Suspense>
  );
}
