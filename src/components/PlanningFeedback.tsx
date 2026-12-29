import { useMemo } from 'react';
import { Clock, Gauge, Info } from 'lucide-react';
import type { SegmentTask } from '@/types/tasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useTasks } from '@/hooks/useTasks';
import { useSettings } from '@/context/SettingsContext';
import { useWallClock } from '@/hooks/useWallClock';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { computeHistoricalPlanningInsights, getPlanningFeedback } from '@/utils/planningFeedback';

const duration = (minutes: number) => `${Math.round(minutes)}m`;
const readableDuration = (minutes: number) => {
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  return hours ? `${hours}h${rounded % 60 ? ` ${rounded % 60}m` : ''}` : `${rounded}m`;
};
export function PlanningFeedback({ tasks, dateId, compact = false, inline = false }: {
  tasks: SegmentTask[]; dateId: string; compact?: boolean; inline?: boolean;
}) {
  const { sessions } = useFocusSessions();
  const { allTasks } = useTasks();
  const { settings } = useSettings();
  const now = useWallClock(60_000);
  const feedback = useMemo(() => getPlanningFeedback(tasks, sessions, dateId, settings, now), [tasks, sessions, dateId, settings, now]);
  const historical = useMemo(
    () =>
      computeHistoricalPlanningInsights({
        allTasks,
        dayTasks: tasks,
        sessions,
        todayId: dateId,
        settings,
        now,
      }),
    [allTasks, tasks, sessions, dateId, settings, now],
  );
  if (!tasks.length) return null;
  const details = <>
    <p className={`flex items-start gap-2 leading-relaxed ${feedback.overbookedMinutes > 0 ? 'text-amber-600 dark:text-amber-300' : 'text-muted-foreground'}`}><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>
      {duration(feedback.remainingMinutes)} estimated work remains · {duration(feedback.capacityMinutes)} available within your daily goal and waking time.
      {feedback.overbookedMinutes > 0 && <> Consider moving {duration(feedback.overbookedMinutes)} to another day.</>}
      {feedback.unestimatedCount > 0 && <> {feedback.unestimatedCount} pending {feedback.unestimatedCount === 1 ? 'task has' : 'tasks have'} no estimate.</>}
    </span></p>
    {feedback.comparisons > 0 && <p className="flex items-start gap-2 leading-relaxed text-muted-foreground"><Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>
      {feedback.comparisons} completed {feedback.comparisons === 1 ? 'task' : 'tasks'}: {duration(feedback.estimatedMinutes)} planned · {duration(feedback.actualMinutes)} recorded focus.
      {feedback.comparisons >= 3 && feedback.actualMinutes > feedback.estimatedMinutes * 1.15 && <> Allow about {Math.round((feedback.actualMinutes / feedback.estimatedMinutes - 1) * 100)}% more time when planning comparable work.</>}
    </span></p>}
    {(historical.overrunPercent !== null || historical.peakWindowLabel || historical.lateEveningCaution) && (
      <p className={`flex items-start gap-2 leading-relaxed ${historical.lateEveningCaution ? 'text-amber-600 dark:text-amber-300' : 'text-muted-foreground'}`}>
        <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {historical.overrunPercent !== null && historical.overrunPercent >= 15
            ? `30d telemetry: tasks run ~${historical.overrunPercent}% over estimate (realistic remaining ~${readableDuration(historical.adjustedRemainingMinutes)}). `
            : null}
          {historical.peakWindowLabel ? `Peak focus: ${historical.peakWindowLabel}. ` : null}
          {historical.lateEveningCaution ? 'Late evening: remaining work exceeds your window before sleep.' : null}
        </span>
      </p>
    )}
  </>;
  if (!compact) return <aside aria-label="Planning feedback" className="app-glass-surface space-y-2 rounded-2xl border border-border/70 bg-muted/20 p-3 text-xs">{details}</aside>;
  const overbooked = feedback.overbookedMinutes > 0;
  const ratio = feedback.capacityMinutes > 0 ? Math.min(1, feedback.remainingMinutes / feedback.capacityMinutes) : feedback.remainingMinutes > 0 ? 1 : 0;
  return <aside aria-label="Planning feedback" className={`tasks-capacity${inline ? ' tasks-capacity-inline' : ''}`} data-overbooked={overbooked || undefined}>
    {!inline && <span className="tasks-capacity-meter" aria-hidden="true"><span style={{ width: `${ratio * 100}%` }} /></span>}
    <span className="min-w-0">{inline && '('}<strong className="font-mono tabular-nums">{readableDuration(feedback.remainingMinutes)}</strong> remaining <span aria-hidden="true">·</span> <span className="font-mono tabular-nums">{readableDuration(feedback.capacityMinutes)}</span> available{overbooked && <> <span aria-hidden="true">·</span> <span className="tasks-capacity-over"><span className="font-mono tabular-nums">{readableDuration(feedback.overbookedMinutes)}</span> over</span></>}{feedback.unestimatedCount > 0 && <> <span aria-hidden="true">·</span> {feedback.unestimatedCount} without estimates</>}{inline && ')'}</span>
    <Popover>
      <PopoverTrigger asChild><Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" aria-label="View planning details"><Info aria-hidden="true" className="h-3.5 w-3.5" /></Button></PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] space-y-2 text-xs" aria-label="Planning details">
        <p className="font-semibold text-foreground">Planning capacity</p>{details}
      </PopoverContent>
    </Popover>
  </aside>;
}
