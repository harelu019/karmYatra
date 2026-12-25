import { useState } from 'react';
import { GoalCalendarExperience } from '@/components/goal-calendar/GoalCalendarExperience';
import { EndDayModal } from '@/components/day/EndDayModal';
import { GoalCalendarProvider, useGoalCalendar } from '@/context/GoalCalendarContext';

function GoalCalendarPanelInner() {
  const { todayId } = useGoalCalendar();
  const [review, setReview] = useState<string | null>(null);

  return <div className="kc-page w-full">
    <h2 className="sr-only">Goal Calendar</h2>
    <GoalCalendarExperience onPrepare={date => setReview(date)} onReview={() => setReview(todayId)} />
    <EndDayModal isOpen={Boolean(review)} onClose={() => setReview(null)} dateId={review ?? todayId} />
  </div>;
}

export function GoalCalendarPanel() {
  return (
    <GoalCalendarProvider>
      <GoalCalendarPanelInner />
    </GoalCalendarProvider>
  );
}
