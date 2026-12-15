// Shows one habit's Day Closure result and keeps its controls aligned with the habit tracker.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Flame } from 'lucide-react';
import type { HabitDefinition, HabitHistory, HabitState, HabitStatus } from '@/types/habits';
import { getHabitStreakStats } from '@/utils/habitSchedule';
import { getHabitTargetBounds, getHabitTargetLabel, isHabitTargetMet } from '@/utils/habitTargets';
import { parseLocalDateId } from '@/utils/localDate';
import { cn } from '@/lib/utils';
import { HabitIcon } from '@/components/habits/HabitIcon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DayReviewItem } from './DayReviewItem';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';

const selectedStatusClasses: Record<HabitStatus, string> = {
  finished: 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-emerald-950',
  skipped: 'border-pink-600 bg-pink-600 text-white dark:border-pink-400 dark:bg-pink-400 dark:text-pink-950',
  pending: 'border-rose-600 bg-rose-600 text-white dark:border-rose-400 dark:bg-rose-400 dark:text-rose-950',
};

export function DayReviewHabitCard({ habit, state, history, dateId, busy, onSave }: {
  habit: HabitDefinition; state: HabitState; history: HabitHistory; dateId: string; busy: boolean;
  onSave: (habitId: string, state: HabitState) => Promise<boolean>;
}) {
  const [value, setValue] = useState(state.value === undefined ? '' : String(state.value));
  const edited = useRef(false);
  useEffect(() => {
    if (!edited.current) setValue(state.value === undefined ? '' : String(state.value));
  }, [state.value]);
  const { unit } = getHabitTargetBounds(habit);
  const numeric = habit.type !== 'checkmark';
  const status = state.status === 'finished' ? 'Completed' : state.status === 'skipped' ? 'Skipped' : 'Pending';
  const statusTone = state.status === 'finished' ? 'success' : state.status === 'skipped' ? 'skipped' : 'pending';
  const habitHistory = history[habit.id];
  const streak = useMemo(() => {
    const date = parseLocalDateId(dateId);
    if (habit.trackStreaks === false || !date) return null;
    // A weekly streak must not count entries later than this review date.
    const entries = Object.fromEntries(Object.entries(habitHistory ?? {}).filter(([day]) => day <= dateId));
    return getHabitStreakStats(habit, { [habit.id]: entries }, date).current;
  }, [habit, habitHistory, dateId]);
  const streakUnit = habit.schedule?.type === 'weekly_frequency' ? 'week' : 'day';
  const amount = numeric && state.value !== undefined ? state.value + ' ' + unit : '';
  const saveStatus = async (status: HabitStatus) => {
    const saved = await onSave(habit.id, { status });
    if (saved) { edited.current = false; setValue(''); }
  };
  // Numeric completion follows the saved value and target, as in the habit tracker.
  const statuses: HabitStatus[] = numeric ? ['pending', 'skipped'] : ['finished', 'pending', 'skipped'];
  const valueSelected = state.status === 'finished' && value.trim() !== '' && Number(value) === state.value;
  const controls = <>
    <span className="sr-only" role="status">{habit.name}: {status}</span>
    <div role="group" aria-label={'Status for ' + habit.name} className="flex flex-wrap gap-1">
      {statuses.map((status) => <Button key={status} type="button" size="sm"
        disabled={busy} variant="outline"
        className={cn('neu-control rounded-full', state.status === status && selectedStatusClasses[status])}
        aria-pressed={state.status === status} onClick={(event) => {
          if (status === 'finished') {
            fireConfettiAtElement(event.currentTarget);
            playCompletionChime();
          }
          void saveStatus(status);
        }}>
        {state.status === status && <Check aria-hidden="true" />}
        {status === 'finished' ? 'Complete' : status === 'skipped' ? 'Skip' : 'Unmark'}
      </Button>)}
    </div>
    {numeric && <form className="w-full space-y-1.5" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !value.trim()) return;
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount < 0) return;
      const met = isHabitTargetMet(habit, amount);
      if (met) {
        fireConfettiAtElement(event.currentTarget);
        playCompletionChime();
      }
      const saved = await onSave(habit.id, { value: amount, status: met ? 'finished' : 'pending' });
      if (saved) edited.current = false;
    }}>
      <p className="text-xs text-muted-foreground">{getHabitTargetLabel(habit)}</p>
      <div className="flex items-center gap-2">
        <Input aria-label={habit.name + ' value in ' + unit} type="number" min="0" step="any" required
          value={value} disabled={busy} placeholder={unit} className="min-w-0"
          onChange={(event) => { edited.current = true; setValue(event.target.value); }} />
        <Button type="submit" size="sm" variant="outline" className={cn('neu-control rounded-full', valueSelected && selectedStatusClasses.finished)} disabled={busy || !value.trim()}>
          {valueSelected && <Check aria-hidden="true" />}Save value
        </Button>
      </div>
    </form>}
  </>;

  return <DayReviewItem title={habit.name} className={`day-review-result day-review-result--${statusTone}`} detail={<span className="flex flex-wrap items-center justify-end gap-2">
      {amount && <span>{amount}</span>}
      {streak !== null && <span title={'Streak through ' + dateId} className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-1 text-amber-800 dark:text-amber-300">
        <Flame aria-hidden="true" className="size-3.5" />{streak} {streakUnit}{streak === 1 ? '' : 's'} streak
      </span>}
    </span>} actions={controls}
    marker={<HabitIcon name={habit.icon} className={`size-4 shrink-0 self-center ${statusTone === 'success' ? 'text-emerald-700 dark:text-emerald-300' : statusTone === 'skipped' ? 'text-pink-700 dark:text-pink-300' : 'text-rose-700 dark:text-rose-300'}`} />} />;
}

