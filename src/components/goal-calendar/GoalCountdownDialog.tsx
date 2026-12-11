import { useEffect, useState } from 'react';
import { CalendarDays, Flag, Pin } from 'lucide-react';
import { format } from 'date-fns';
import { useGoalCalendar } from '@/context/GoalCalendarContext';
import { countdownLabel, deadlineDistance } from '@/utils/goalCalendar';
import { parseLocalDateId } from '@/utils/localDate';
import { GoalCalendarDialog } from './GoalCalendarDialog';

export function GoalCountdownDialog({ open, initialGoalId, onClose, onManage, onShowDate }: {
  open: boolean; initialGoalId?: string; onClose: () => void; onManage: () => void; onShowDate: (dateId: string) => void;
}) {
  const { linkedGoals, primary, calendarId } = useGoalCalendar();
  const [chosen, setChosen] = useState(initialGoalId ?? '');
  useEffect(() => { if (open) setChosen(initialGoalId ?? ''); }, [open, initialGoalId]);
  const goal = linkedGoals.find(item => item.id === chosen) ?? primary ?? linkedGoals[0];
  const distance = goal ? deadlineDistance(goal.deadline, calendarId) : null;
  const active = goal?.status === 'active';
  const future = active && distance && distance.days > 0;
  return <GoalCalendarDialog open={open} onClose={onClose} title="Your time ahead" description="See exactly how much time remains until a goal’s deadline.">
    {linkedGoals.length > 0 ? <>
      <label className="kc-label">Goal<select className="kc-field" value={goal?.id ?? ''} onChange={event => setChosen(event.target.value)}>{linkedGoals.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <div className="kc-countdown-detail mt-5">
        <p className="kc-eyebrow flex items-center gap-2">{goal?.goalCalendarPinnedAt && <Pin className="h-3 w-3" />}{active ? 'Until your deadline' : 'Commitment status'}</p>
        <h3 className="mt-3 break-words font-serif text-2xl font-medium">{goal?.title}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{goal ? countdownLabel(goal, calendarId) : ''}{future ? ' remaining' : ''}</p>
        {future && <dl className="responsive-popup-grid kc-countdown-metrics mt-6">
          <div><dd>{distance.months.toLocaleString()}</dd><dt>calendar months</dt></div>
          <div><dd>{distance.remainder.toLocaleString()}</dd><dt>additional days</dt></div>
          <div><dd>{distance.days.toLocaleString()}</dd><dt>total days left</dt></div>
        </dl>}
        {active && distance?.days === 0 && <p className="mt-5 rounded-2xl border border-amber-500/25 p-4 text-sm">Today is your deadline. Today’s time is still yours to use.</p>}
        {active && distance && distance.days < 0 && <p className="mt-5 rounded-2xl border border-border p-4 text-sm">{Math.abs(distance.days).toLocaleString()} calendar days past the deadline. You can revise the date or update the goal’s status in Goals.</p>}
        {distance ? <p className="mt-5 flex items-start gap-2 text-sm"><Flag className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" /><span>Deadline · <time dateTime={distance.dateId}>{format(parseLocalDateId(distance.dateId)!, 'EEEE, d MMMM yyyy')}</time></span></p> : <p className="mt-4 text-sm text-muted-foreground">Set a deadline for this goal to see its countdown.</p>}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Months follow actual calendar boundaries. Additional days are what remains after those months; total days is the same interval counted entirely in days. Marking today closed never subtracts another day.</p>
      <div className="mt-5 flex flex-wrap gap-2">{distance && <button type="button" onClick={() => onShowDate(distance.dateId)} className="kc-primary gap-2"><CalendarDays className="h-4 w-4" />Show deadline in calendar</button>}<button type="button" onClick={onManage} className="kc-secondary">Manage goals & dates</button></div>
    </> : <div className="py-6 text-center"><p className="mb-5 text-sm text-muted-foreground">Link an existing goal and give it a deadline to start your countdown.</p><button type="button" onClick={onManage} className="kc-primary">Link existing goals</button></div>}
  </GoalCalendarDialog>;
}
