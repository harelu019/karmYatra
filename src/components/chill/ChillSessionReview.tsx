import { Suspense, lazy } from 'react';
import { useFocusTimer } from '@/hooks/useFocusTimer';

const BreakRatingModal = lazy(() => import('./BreakRatingModal').then((module) => ({ default: module.BreakRatingModal })));

export function ChillSessionReview() {
  const timer = useFocusTimer();
  const pendingSession = timer.pendingRatingChill;

  if (!pendingSession) return null;

  return (
    <Suspense fallback={null}>
      <BreakRatingModal
        key={pendingSession.id}
        session={pendingSession}
        onSubmit={(rating, note) => {
          timer.submitChillRating(rating, note);
        }}
        onSkip={() => {
          timer.skipChillRating();
        }}
      />
    </Suspense>
  );
}
