import { useMemo } from 'react';
import { Clock, Gauge } from 'lucide-react';
import type { SegmentTask } from '@/types/tasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useSettings } from '@/context/SettingsContext';
import { useWallClock } from '@/hooks/useWallClock';
import { getPlanningFeedback } from '@/utils/planningFeedback';

const duration = (minutes: number) => `${Math.round(minutes)}m`;
export function PlanningFeedback({ tasks, dateId }: { tasks: SegmentTask[]; dateId: string }) {
  const { sessions } = useFocusSessions();
  const { settings } = useSettings();
  const now = useWallClock(60_000);
  const feedback = useMemo(() => getPlanningFeedback(tasks, sessions, dateId, settings, now), [tasks, sessions, dateId, settings, now]);
  if (!tasks.length) return null;
  return <aside aria-label="Planning feedback" className="app-glass-surface space-y-2 rounded-2xl border border-border/70 bg-muted/20 p-3 text-xs">
    <p className={`flex items-start gap-2 leading-relaxed ${feedback.overbookedMinutes > 0 ? 'text-amber-600 dark:text-amber-300' : 'text-muted-foreground'}`}><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>
      {duration(feedback.remainingMinutes)} estimated work remains · {duration(feedback.capacityMinutes)} available within your daily goal and waking time.
      {feedback.overbookedMinutes > 0 && <> Consider moving {duration(feedback.overbookedMinutes)} to another day.</>}
      {feedback.unestimatedCount > 0 && <> {feedback.unestimatedCount} pending {feedback.unestimatedCount === 1 ? 'task has' : 'tasks have'} no estimate.</>}
    </span></p>
    {feedback.comparisons > 0 && <p className="flex items-start gap-2 leading-relaxed text-muted-foreground"><Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>
      {feedback.comparisons} completed {feedback.comparisons === 1 ? 'task' : 'tasks'}: {duration(feedback.estimatedMinutes)} planned · {duration(feedback.actualMinutes)} recorded focus.
      {feedback.comparisons >= 3 && feedback.actualMinutes > feedback.estimatedMinutes * 1.15 && <> Allow about {Math.round((feedback.actualMinutes / feedback.estimatedMinutes - 1) * 100)}% more time when planning comparable work.</>}
    </span></p>}
  </aside>;
}
