import { useState } from 'react';
import { KaalchakraExperience } from '@/components/kaalchakra/KaalchakraExperience';
import { EndDayModal } from '@/components/day/EndDayModal';
import { useKaalchakra } from '@/context/KaalchakraContext';

export default function Kaalchakra() {
  const { todayId } = useKaalchakra();
  const [review, setReview] = useState<string | null>(null);
  return <div className="kc-page mx-auto w-full max-w-[1760px] px-3 py-3 sm:px-5 sm:py-4 lg:px-6">
    <h1 className="sr-only">Kaalchakra</h1>
    <KaalchakraExperience onPrepare={date => setReview(date)} onReview={() => setReview(todayId)} />
    <EndDayModal isOpen={Boolean(review)} onClose={() => setReview(null)} dateId={review ?? todayId} />
  </div>;
}
