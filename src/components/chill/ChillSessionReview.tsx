import { useFocusTimer } from '@/hooks/useFocusTimer';
import { BreakRatingModal } from './BreakRatingModal';

export function ChillSessionReview() {
  const timer = useFocusTimer();
  const pendingSession = timer.pendingRatingChill;

  if (!pendingSession) return null;

  return (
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
  );
}
