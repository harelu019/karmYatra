import { useState } from 'react';
import { KaalchakraExperience } from '@/components/kaalchakra/KaalchakraExperience';
import { EndDayModal } from '@/components/day/EndDayModal';
import { useKaalchakra } from '@/context/KaalchakraContext';

export default function Kaalchakra() {
  const { todayId } = useKaalchakra();
  const [review, setReview] = useState<string | null>(null);
  return <div className="workspace-page kc-page w-full">
    <h1 className="sr-only">Goal Calendar</h1>
    <KaalchakraExperience onPrepare={date => setReview(date)} onReview={() => setReview(todayId)} />
    <EndDayModal isOpen={Boolean(review)} onClose={() => setReview(null)} dateId={review ?? todayId} />
  </div>;
}
