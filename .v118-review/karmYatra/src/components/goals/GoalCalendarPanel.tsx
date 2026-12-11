import { useState } from 'react';
import { KaalchakraExperience } from '@/components/kaalchakra/KaalchakraExperience';
import { EndDayModal } from '@/components/day/EndDayModal';
import { useKaalchakra } from '@/context/KaalchakraContext';

export function GoalCalendarPanel() {
  const { todayId } = useKaalchakra();
  const [review, setReview] = useState<string | null>(null);

  return <div className="kc-page w-full">
    <h2 className="sr-only">Goal Calendar</h2>
    <KaalchakraExperience onPrepare={date => setReview(date)} onReview={() => setReview(todayId)} />
    <EndDayModal isOpen={Boolean(review)} onClose={() => setReview(null)} dateId={review ?? todayId} />
  </div>;
}
