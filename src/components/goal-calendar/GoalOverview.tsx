import { ArrowUpRight, Clock3, Flag, Pin, Target } from 'lucide-react';
import { format } from 'date-fns';
import { useGoalCalendar } from '@/context/GoalCalendarContext';
import { countdownLabel, deadlineDistance } from '@/utils/goalCalendar';
import { parseLocalDateId } from '@/utils/localDate';
import { GoalPill } from './GoalLinks';

/** Goal controls travel together, alongside the full calendar or below the review card. */
export function GoalOverview({ onManage, onCountdown }: {
  onManage: () => void; onCountdown: (goalId?: string) => void;
}) {
  const { selectedGoals, primary, calendarId, linkedGoals, loading, error } = useGoalCalendar();
  const distance = primary ? deadlineDistance(primary.deadline, calendarId) : null;
  return <section className="kc-goal-overview" aria-label="Tracked goals and countdowns">
    <div className="mb-3 flex items-center gap-2"><Target className="h-4 w-4 text-amber-600 dark:text-amber-300" /><h2 className="kc-eyebrow">Your tracked goals</h2></div>
    <GoalPill onManage={onManage} />
    {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
    <div className="kc-goal-summary">
      <p className="kc-eyebrow">{primary?.goalCalendarPinnedAt ? 'Your north star' : primary ? 'In your sights' : 'Give your days a direction'}</p>
      {primary ? <>
        <h3 className="kc-goal-title">{primary.title}</h3>
        <button type="button" onClick={() => onCountdown(primary.id)} className="kc-countdown kc-countdown-trigger" aria-label={`View days and months left for ${primary.title}`}>
          <span>{countdownLabel(primary, calendarId)}</span><ArrowUpRight className="h-4 w-4" />
        </button>
        {distance && <div className="kc-goal-deadline">
          <p className="flex items-center gap-2"><Flag className="h-3.5 w-3.5 shrink-0" /><time dateTime={distance.dateId}>{format(parseLocalDateId(distance.dateId)!, 'd MMM yyyy')}</time></p>
          {distance.days > 0 && primary.status === 'active' && <p className="mt-1.5 text-xs text-muted-foreground">{distance.days.toLocaleString()} calendar days to your deadline</p>}
        </div>}
      </> : <p className="mt-3 text-sm leading-relaxed text-muted-foreground" role={loading ? 'status' : undefined}>{loading ? 'Opening your goals…' : linkedGoals.length ? 'Choose a linked goal to see its status, or add a deadline to an active goal.' : 'Your calendar is ready. Link a goal to keep its deadline and countdown in view.'}</p>}
    </div>
    <div className="kc-goal-actions">
      {linkedGoals.length > 0 && <button type="button" className="kc-secondary gap-2" onClick={() => onCountdown(primary?.id)}><Clock3 className="h-4 w-4" />Countdowns</button>}
      <button type="button" className={linkedGoals.length ? 'kc-secondary' : 'kc-primary'} onClick={onManage}>{linkedGoals.length ? 'Manage goals' : 'Link existing goals'}</button>
    </div>
    {selectedGoals.length > 1 && <div className="kc-linked-goals"><p className="kc-eyebrow mb-2">All linked goals · {selectedGoals.length}</p>{selectedGoals.map(goal => <button type="button" key={goal.id} onClick={() => onCountdown(goal.id)} className="kc-linked-goal">
      <span className="kc-goal-marker mt-1.5" /><span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium">{goal.title}</span><span className="mt-1 block text-xs text-muted-foreground">{countdownLabel(goal, calendarId)}</span></span>{goal.goalCalendarPinnedAt && <Pin className="mt-1 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />}
    </button>)}</div>}
  </section>;
}
