import { useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import {
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  MoonStar,
  RotateCcw,
  Sparkles,
  Star,
  Sunrise,
  Target,
  XCircle,
} from 'lucide-react';
import type { DayRecord } from '@/types/dayCycle';
import type { SegmentTask } from '@/types/tasks';
import type { HabitDefinition, HabitHistory, TimeSegment } from '@/types/habits';
import type { ReflectionEntry } from '@/hooks/useReflections';
import type { FocusSession } from '@/types/focus';
import type { ChillSession } from '@/types/chill';
import { useSettings } from '@/context/SettingsContext';
import { useCategories } from '@/hooks/useCategories';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useTasks } from '@/hooks/useTasks';
import { buildDayReviewSummary } from '@/utils/dayReviewSummary';
import { formatDurationSeconds } from '@/utils/focusTime';
import { formatVarianceLabel } from '@/utils/dayScheduleTiming';
import { journalFields, journalRatingOutOfFive, journalRatingScale } from '@/utils/journalMethods';
import { dayRatingLabel } from '@/utils/dayRating';
import { formatShortClock } from '@/utils/dayWindow';
import { shiftTaskDate } from '@/utils/taskLists';
import { orderPriorityTasksWithSubtasks, togglePriorityFamily } from '@/utils/startDayPriorities';
import { toast } from '@/lib/toast';
import { TomorrowPrioritiesPicker } from './TomorrowPrioritiesPicker';

interface ClosedDaySummaryCardProps {
  dayRecord: DayRecord;
  todayId: string;
  tasks: SegmentTask[];
  habits: HabitDefinition[];
  historyLogs: HabitHistory;
  segments: TimeSegment[];
  reflection?: ReflectionEntry;
  sessions: FocusSession[];
  chillSessions: ChillSession[];
  onReopen: () => Promise<void>;
  onInspectFullSummary: () => void;
  canStartNewDayEarly?: boolean;
  onStartNewDayEarly?: () => void;
}

function formatIsoClock(iso?: string, timeFormat: '12h' | '24h' = '12h'): string {
  if (!iso) return 'Not recorded';
  try {
    return format(new Date(iso), timeFormat === '24h' ? 'HH:mm' : 'h:mm a');
  } catch {
    return 'Not recorded';
  }
}

export function ClosedDaySummaryCard({
  dayRecord,
  todayId,
  tasks,
  habits,
  historyLogs,
  segments,
  reflection,
  sessions,
  chillSessions,
  onReopen,
  onInspectFullSummary,
  canStartNewDayEarly = false,
  onStartNewDayEarly,
}: ClosedDaySummaryCardProps) {
  const { settings } = useSettings();
  const { allCategories } = useCategories();
  const { dayRecords, setTopPrioritiesForDate } = useDayCycle();
  const { getTasksForDates, addTask } = useTasks();
  const [reopening, setReopening] = useState(false);

  const tomorrowId = useMemo(() => shiftTaskDate(dayRecord.dateId, 1), [dayRecord.dateId]);
  const tomorrowRecord = useMemo(
    () => (tomorrowId ? dayRecords.find((record) => record.dateId === tomorrowId) : undefined),
    [dayRecords, tomorrowId],
  );
  const tomorrowPendingTasks = useMemo(
    () => (tomorrowId ? getTasksForDates([tomorrowId]).filter((task) => task.status === 'pending' && !task.deletedAt) : []),
    [getTasksForDates, tomorrowId],
  );
  const [optimisticTomorrowPriorities, setOptimisticTomorrowPriorities] = useState<string[] | null>(null);
  const [savingTomorrowPriorities, setSavingTomorrowPriorities] = useState(false);
  useEffect(() => {
    setOptimisticTomorrowPriorities(null);
  }, [tomorrowId, tomorrowRecord?.topPriorities]);
  const selectedTomorrowPriorities = optimisticTomorrowPriorities ?? tomorrowRecord?.topPriorities ?? [];

  const handleToggleTomorrowPriority = async (taskId: string) => {
    if (!tomorrowId || savingTomorrowPriorities) return;
    const result = togglePriorityFamily(selectedTomorrowPriorities, taskId, tomorrowPendingTasks);
    setOptimisticTomorrowPriorities(result.next);
    setSavingTomorrowPriorities(true);
    try {
      await setTopPrioritiesForDate(tomorrowId, result.next);
    } catch (error) {
      setOptimisticTomorrowPriorities(null);
      toast.error(error instanceof Error ? error.message : 'Could not save tomorrow’s priorities.');
    } finally {
      setSavingTomorrowPriorities(false);
    }
  };

  const handleQuickAddTomorrowTask = async (title: string) => {
    if (!tomorrowId) return;
    await addTask({
      title,
      dateId: tomorrowId,
      segmentId: '',
      segmentName: '',
      order: tomorrowPendingTasks.length,
    });
    toast.success('Added task for tomorrow.');
  };

  const reflectionRating = journalRatingOutOfFive(reflection) ?? 0;
  const reflectionScale = journalRatingScale(reflection);
  const snapshot = useMemo(() => {
    if (dayRecord.summarySnapshot) return dayRecord.summarySnapshot;
    return buildDayReviewSummary({
      dateId: dayRecord.dateId,
      todayId,
      dayBoundaryHour: settings.dayBoundaryHour,
      sessions,
      chillSessions,
      tasks,
      habits,
      history: historyLogs,
      priorities: dayRecord.topPriorities ?? [],
      rating: reflectionRating,
      ratingScale: reflectionScale,
      categories: allCategories,
    });
  }, [
    dayRecord.summarySnapshot,
    dayRecord.dateId,
    dayRecord.topPriorities,
    todayId,
    settings.dayBoundaryHour,
    sessions,
    chillSessions,
    tasks,
    habits,
    historyLogs,
    reflectionRating,
    reflectionScale,
    allCategories,
  ]);

  const priorityTasks = useMemo(() => {
    const ids = new Set(dayRecord.topPriorities ?? []);
    if (!ids.size) return [];
    return tasks.filter((task) => ids.has(task.id));
  }, [dayRecord.topPriorities, tasks]);
  const orderedPriorityRows = useMemo(
    () => orderPriorityTasksWithSubtasks(priorityTasks),
    [priorityTasks],
  );

  const journalExcerpt = useMemo(() => {
    if (!reflection) return '';
    const first = journalFields(reflection).find((field) => field.text.trim());
    return first?.text.trim() ?? '';
  }, [reflection]);

  const ratingLabel = dayRatingLabel(snapshot);
  const formattedDate = useMemo(() => {
    try {
      return format(parseISO(dayRecord.dateId), 'EEEE, MMMM d, yyyy');
    } catch {
      return dayRecord.dateId;
    }
  }, [dayRecord.dateId]);

  const expectedStart = dayRecord.expectedStartTime ?? settings.dayStartTime;
  const expectedEnd = dayRecord.expectedEndTime ?? settings.dayEndTime;
  const startLabel = formatVarianceLabel(dayRecord.startVarianceMinutes, dayRecord.startStatus);
  const endLabel = formatVarianceLabel(dayRecord.endVarianceMinutes, dayRecord.endStatus);
  const visibleBlocks = useMemo(
    () => segments.filter((segment) => !segment.isDefaultSleep),
    [segments],
  );

  const handleReopen = async () => {
    if (reopening) return;
    setReopening(true);
    try {
      await onReopen();
    } finally {
      setReopening(false);
    }
  };

  return (
    <section
      aria-label="Closed day summary"
      className="app-panel overflow-hidden rounded-3xl border border-border/80 bg-card/85 shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-border/60 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-500 dark:text-indigo-400">
            <MoonStar className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="font-serif text-lg font-bold tracking-tight text-foreground">
                Day Closed
              </h2>
              {ratingLabel && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                  <span aria-hidden="true">·</span>
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  {ratingLabel}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {formattedDate}
              {dayRecord.endedAt ? ` · Closed at ${formatIsoClock(dayRecord.endedAt, settings.timeFormat)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canStartNewDayEarly && onStartNewDayEarly && (
            <button
              type="button"
              onClick={onStartNewDayEarly}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 dark:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Sunrise className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Start New Day Early</span>
            </button>
          )}
          <button
            type="button"
            onClick={onInspectFullSummary}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background/60 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Inspect Full Summary</span>
          </button>
          <button
            type="button"
            disabled={reopening}
            onClick={handleReopen}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{reopening ? 'Reopening…' : 'Reopen Day'}</span>
          </button>
        </div>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {/* Expected vs Actual Schedule Timing */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border/60 bg-background/45 px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Day Start
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground tabular-nums">
              <span>{dayRecord.startedAt ? formatIsoClock(dayRecord.startedAt, settings.timeFormat) : 'Not started'}</span>
              <span className="text-xs font-normal text-muted-foreground">
                vs {formatShortClock(expectedStart, settings.timeFormat)} target
              </span>
              {startLabel && (
                <span
                  className={
                    dayRecord.startStatus === 'on_time'
                      ? 'text-xs font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'text-xs font-semibold text-amber-600 dark:text-amber-400'
                  }
                >
                  · {startLabel}
                </span>
              )}
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-background/45 px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              Day Close
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground tabular-nums">
              <span>{dayRecord.endedAt ? formatIsoClock(dayRecord.endedAt, settings.timeFormat) : 'Closed'}</span>
              <span className="text-xs font-normal text-muted-foreground">
                vs {formatShortClock(expectedEnd, settings.timeFormat)} target
              </span>
              {endLabel && (
                <span
                  className={
                    dayRecord.endStatus === 'on_time'
                      ? 'text-xs font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'text-xs font-semibold text-amber-600 dark:text-amber-400'
                  }
                >
                  · {endLabel}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* 4 Core Daily Metrics */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-border/60 bg-background/45 px-3.5 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Focus
            </p>
            <p className="mt-1 font-mono text-base font-bold text-foreground tabular-nums">
              {formatDurationSeconds(snapshot.totalFocusSeconds)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {snapshot.sessionsCount} {snapshot.sessionsCount === 1 ? 'session' : 'sessions'}
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-background/45 px-3.5 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Break
            </p>
            <p className="mt-1 font-mono text-base font-bold text-teal-700 dark:text-teal-300 tabular-nums">
              {formatDurationSeconds(snapshot.totalChillSeconds ?? 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Recorded rest
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-background/45 px-3.5 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Tasks Done
            </p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {snapshot.tasksCompleted}/{snapshot.tasksPlanned}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {snapshot.tasksPlanned > 0
                ? `${Math.round((snapshot.tasksCompleted / snapshot.tasksPlanned) * 100)}% completed`
                : 'No tasks'}
            </p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-background/45 px-3.5 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Habits
            </p>
            <p className="mt-1 font-mono text-base font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
              {snapshot.habitsCompleted}/{snapshot.habitsTotal}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {snapshot.habitsTotal > 0
                ? `${Math.round((snapshot.habitsCompleted / snapshot.habitsTotal) * 100)}% checked`
                : 'No scheduled habits'}
            </p>
          </div>
        </div>

        {/* Schedule, Habits & Priorities */}
        {(visibleBlocks.length > 0 || habits.length > 0 || priorityTasks.length > 0) && (
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Schedule & Priorities */}
            <div className="space-y-3">
              {priorityTasks.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    <Target className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Top Priorities
                  </p>
                  <ul className="space-y-1.5">
                    {orderedPriorityRows.map(({ task, depth }) => {
                      const done = task.status === 'finished';
                      return (
                        <li
                          key={task.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                            depth === 1 ? 'ml-4 border-l-2' : ''
                          } ${
                            done
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-950 dark:text-rose-200'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {done ? (
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                aria-hidden="true"
                              />
                            ) : (
                              <XCircle
                                className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400"
                                aria-hidden="true"
                              />
                            )}
                            <span className={`truncate font-medium ${done ? 'line-through opacity-80' : ''}`}>
                              {task.title}
                            </span>
                            {depth === 1 && (
                              <span className="shrink-0 rounded bg-background/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                Subtask
                              </span>
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              done
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {done ? 'Done' : 'Missed'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {visibleBlocks.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    <CalendarClock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Day Schedule ({visibleBlocks.length})
                  </p>
                  <ul className="space-y-1">
                    {visibleBlocks.slice(0, 6).map((segment) => (
                      <li
                        key={segment.id}
                        className="flex items-center justify-between gap-2 text-xs text-foreground"
                      >
                        <span className="truncate font-medium">{segment.name}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {segment.startTime} – {segment.endTime}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Habits Checklist */}
            {habits.length > 0 && (
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <Clock className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                  Habits ({snapshot.habitsCompleted}/{snapshot.habitsTotal})
                </p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {habits.map((habit) => {
                    const state = historyLogs[habit.id]?.[dayRecord.dateId];
                    const done = state?.status === 'finished';
                    const skipped = state?.status === 'skipped';
                    return (
                      <li
                        key={habit.id}
                        className="flex items-center gap-2 text-xs"
                      >
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            done
                              ? 'border-emerald-500 bg-emerald-500 text-white'
                              : skipped
                                ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                : 'border-border bg-background/60 text-transparent'
                          }`}
                        >
                          {done && <Check className="h-2.5 w-2.5" />}
                        </span>
                        <span
                          className={`truncate ${
                            done
                              ? 'text-foreground'
                              : skipped
                                ? 'text-muted-foreground italic'
                                : 'text-muted-foreground'
                          }`}
                        >
                          {habit.name}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Journal & Intentions */}
        {(journalExcerpt || dayRecord.intentionsForTomorrow) && (
          <div className="space-y-2.5 border-t border-border/50 pt-4">
            {journalExcerpt && (
              <div className="flex items-start gap-2.5 text-xs text-muted-foreground">
                <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <p className="line-clamp-3 leading-relaxed text-foreground/90">
                  {journalExcerpt}
                </p>
              </div>
            )}
            {dayRecord.intentionsForTomorrow && (
              <blockquote className="rounded-xl border border-border/50 bg-muted/25 px-3 py-2 text-xs italic leading-relaxed text-foreground/85">
                Tomorrow&apos;s intention: &ldquo;{dayRecord.intentionsForTomorrow}&rdquo;
              </blockquote>
            )}
          </div>
        )}

        {/* Night-Before Next-Day Priorities (always visible after closing the day) */}
        {tomorrowId && (
          <div className="rounded-2xl border border-primary/20 bg-primary/[0.03] p-4">
            <TomorrowPrioritiesPicker
              tomorrowDateId={tomorrowId}
              tasks={tomorrowPendingTasks}
              selectedPriorities={selectedTomorrowPriorities}
              onTogglePriority={handleToggleTomorrowPriority}
              onQuickAddTask={handleQuickAddTomorrowTask}
              categories={allCategories}
              saving={savingTomorrowPriorities}
              subtitle="Set tomorrow’s top targets before sleep — they’ll pre-fill at Start Day and float to the top of your lists."
            />
          </div>
        )}
      </div>
    </section>
  );
}
