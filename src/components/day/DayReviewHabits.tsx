import { useRef, useState } from 'react';
import type { HabitDefinition, HabitHistory, HabitState } from '@/types/habits';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { parseLocalDateId } from '@/utils/localDate';
import { DayReviewGrid } from './DayReviewItem';
import { DayReviewHabitCard } from './DayReviewHabitCard';
import { DayReviewSection } from './DayReviewSection';


export function DayReviewHabits({ habits, history, dateId, loading, error, onUpdate, onBusyChange }: {
  habits: HabitDefinition[]; history: HabitHistory; dateId: string; loading: boolean; error: string | null;
  onUpdate: (habitId: string, date: string, state: HabitState) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [saveError, setSaveError] = useState('');
  const date = parseLocalDateId(dateId);
  const scheduled = date ? [...new Map(habits.map((habit) => [habit.id, habit])).values()].filter((habit) =>
    isScheduledOnDate(habit, date) && !habit.restDays?.includes(dateId)
    && !(habit.allowSkipDays && habit.skipDays?.includes(date.getDay()))) : [];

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

  return <DayReviewSection title="Habits" count={loading || error ? undefined : scheduled.length} busy={busy}>
    {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
    {busy && <p role="status" className="text-xs text-muted-foreground">Saving habit…</p>}
    {error ? <p role="status" className="text-xs text-destructive">Could not load habits for this day.</p>
      : loading ? <p role="status" className="text-xs text-muted-foreground">Loading habits…</p>
      : scheduled.length ? <DayReviewGrid>
        {scheduled.map((habit) => <DayReviewHabitCard key={habit.id} history={history} dateId={dateId} size="medium" habit={habit} state={history[habit.id]?.[dateId] ?? { status: 'pending' }}
          busy={busy} onSave={save} />)}
      </DayReviewGrid> : <p className="text-xs text-muted-foreground">No habits scheduled for this day.</p>}
  </DayReviewSection>;
}
