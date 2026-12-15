import { useRef, useState } from 'react';
import { Flame } from 'lucide-react';
import type { HabitDefinition, HabitHistory, HabitState } from '@/types/habits';
import { getHabitsForDayReview } from '@/utils/habitLibrary';
import { formatHabitsSectionPreview } from '@/utils/dayClosurePresentation';
import { DayReviewGrid } from './DayReviewItem';
import { DayReviewHabitCard } from './DayReviewHabitCard';
import { DayReviewSection } from './DayReviewSection';

export function DayReviewHabits({
  habits,
  history,
  dateId,
  todayId,
  loading,
  error,
  onUpdate,
  onBusyChange,
  open,
  onOpenChange,
}: {
  habits: HabitDefinition[];
  history: HabitHistory;
  dateId: string;
  todayId?: string;
  loading: boolean;
  error: string | null;
  onUpdate: (habitId: string, date: string, state: HabitState) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [saveError, setSaveError] = useState('');
  const scheduled = getHabitsForDayReview(habits, history, dateId, todayId);

  let completedCount = 0;
  let skippedCount = 0;
  for (const habit of scheduled) {
    const status = history[habit.id]?.[dateId]?.status;
    if (status === 'finished') completedCount += 1;
    else if (status === 'skipped') skippedCount += 1;
  }

  const summary = formatHabitsSectionPreview({
    loading,
    error,
    total: scheduled.length,
    completed: completedCount,
    skipped: skippedCount,
  });

  const save = async (habitId: string, state: HabitState) => {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    onBusyChange(true);
    setSaveError('');
    try {
      await onUpdate(habitId, dateId, state);
      return true;
    } catch {
      setSaveError('Could not save this habit. Please retry before closing the day.');
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  };

  return (
    <DayReviewSection
      title="Habits"
      icon={Flame}
      tone="amber"
      summary={summary}
      busy={busy}
      open={open}
      onOpenChange={onOpenChange}
    >
      {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
      {busy && <p role="status" className="text-xs text-muted-foreground">Saving habit…</p>}
      {error ? (
        <p role="status" className="text-xs text-destructive">Could not load habits for this day.</p>
      ) : loading ? (
        <p role="status" className="text-xs text-muted-foreground">Loading habits…</p>
      ) : scheduled.length ? (
        <DayReviewGrid className="day-review-bento--stacked">
          {scheduled.map((habit) => (
            <DayReviewHabitCard
              key={habit.id}
              history={history}
              dateId={dateId}
              habit={habit}
              state={history[habit.id]?.[dateId] ?? { status: 'pending' }}
              busy={busy}
              onSave={save}
            />
          ))}
        </DayReviewGrid>
      ) : (
        <p className="text-xs text-muted-foreground">No habits scheduled for this day.</p>
      )}
    </DayReviewSection>
  );
}
