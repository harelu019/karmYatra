import { prefersReducedMotion } from '@/lib/confetti';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useProgressiveRenderCount } from '@/hooks/useProgressiveRenderCount';
import { PlanningFeedback } from '@/components/PlanningFeedback';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addDays, addWeeks, endOfWeek, format, getISOWeek, getISOWeeksInYear, getISOWeekYear, startOfISOWeek, startOfWeek } from 'date-fns';
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Clock, GripVertical, Plus, Timer, Zap, Check } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useWallClock } from '@/hooks/useWallClock';
import { useSettings } from '@/context/SettingsContext';
import { useCategories } from '@/hooks/useCategories';
import { DateJump } from '@/components/ui/date-jump';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { SegmentTask } from '@/types/tasks';
import { compareTaskManualOrder } from '@/utils/taskLists';
import { computeHistoricalPlanningInsights } from '@/utils/planningFeedback';
import '@/styles/planner.css';

const weekLabelScope = (date: Date) => format(startOfWeek(date, { weekStartsOn: 1 }), 'yyyy-MM-dd');
const dateId = (date: Date) => format(date, 'yyyy-MM-dd');
const duration = (minutes: number) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`);

export function TaskWeekNavigation({
  todayId,
  weekDate,
  onWeekChange,
  onSelectedDayChange,
}: {
  todayId: string;
  weekDate: Date;
  onWeekChange: (next: Date) => void;
  onSelectedDayChange: (nextDateId: string) => void;
}) {
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const weekPickerTrigger = useRef<HTMLButtonElement>(null);
  const [weekInput, setWeekInput] = useState('');
  const [yearInput, setYearInput] = useState('');

  const activeDate = useMemo(() => new Date(`${todayId}T12:00:00`), [todayId]);
  const weekStart = useMemo(() => startOfWeek(weekDate, { weekStartsOn: 1 }), [weekDate]);
  const isCurrentWeek = dateId(weekStart) === dateId(startOfWeek(activeDate, { weekStartsOn: 1 }));
  const weekLabel = `${format(weekStart, 'MMM d')} – ${format(endOfWeek(weekStart, { weekStartsOn: 1 }), 'MMM d')}`;
  const monthWeek = Math.min(4, Math.ceil(weekDate.getDate() / 7));
  const pickerYear = Number(yearInput);
  const pickerWeek = Number(weekInput);
  const validYear = /^\d{4}$/.test(yearInput) && pickerYear >= 1000 && pickerYear <= 9998;
  const weekYearDate = validYear ? new Date(pickerYear, 0, 4, 12) : null;
  const weeksInYear = weekYearDate ? getISOWeeksInYear(weekYearDate) : 53;
  const validWeek = /^\d{1,2}$/.test(weekInput) && pickerWeek >= 1 && pickerWeek <= weeksInYear;
  const pickedWeekStart = weekYearDate && validWeek ? addWeeks(startOfISOWeek(weekYearDate), pickerWeek - 1) : null;

  const navigateWeek = (offset: number) => {
    const nextWeekDate = addWeeks(weekDate, offset);
    onWeekChange(nextWeekDate);
    onSelectedDayChange(dateId(nextWeekDate));
  };

  return (
    <Dialog open={weekPickerOpen} onOpenChange={setWeekPickerOpen}>
      <div className="flex flex-wrap items-center gap-1.5">
        {!isCurrentWeek && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onWeekChange(activeDate);
              onSelectedDayChange(todayId);
            }}
          >
            Today
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Previous week"
          onClick={() => navigateWeek(-1)}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
        <DateJump
          date={weekDate}
          label={weekLabel}
          onSelect={(day) => {
            onWeekChange(day);
            onSelectedDayChange(dateId(day));
          }}
        />
        <DialogTrigger asChild>
          <button
            ref={weekPickerTrigger}
            type="button"
            onClick={() => {
              setYearInput(String(getISOWeekYear(weekStart)));
              setWeekInput(String(getISOWeek(weekStart)));
              setWeekPickerOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-[var(--app-radius-control)] border border-border bg-card/70 px-2.5 text-xs font-medium text-muted-foreground ui-control hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title={`Choose a week · ISO week ${getISOWeek(weekStart)} of ${getISOWeekYear(weekStart)} · Week ${monthWeek} of ${format(weekDate, 'MMMM')}`}
            aria-label={`Choose week. Currently week ${getISOWeek(weekStart)} of ${getISOWeekYear(weekStart)}, week ${monthWeek} of ${format(weekDate, 'MMMM')}`}
          >
            Week <span className="font-semibold tabular-nums text-foreground">{getISOWeek(weekStart)}</span>
            <span className="text-[10px] tabular-nums">({monthWeek})</span>
          </button>
        </DialogTrigger>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Next week"
          onClick={() => navigateWeek(1)}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      </div>

      <DialogContent contextual anchorElement={weekPickerTrigger.current} className="w-[min(94vw,420px)] gap-0 overflow-hidden p-0">
        <div className="border-b border-border/60 bg-primary/[.06] px-6 py-5 pr-12">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <CalendarDays aria-hidden="true" className="h-5 w-5" />
          </div>
          <DialogTitle className="font-serif text-xl">Jump to a week</DialogTitle>
          <DialogDescription className="mt-2 text-xs leading-relaxed">
            Choose an ISO year and week to see its Monday-to-Sunday plan.
          </DialogDescription>
        </div>
        <form
          className="space-y-5 p-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pickedWeekStart) return;
            onWeekChange(pickedWeekStart);
            onSelectedDayChange(dateId(pickedWeekStart));
            setWeekPickerOpen(false);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-2 text-xs font-semibold text-muted-foreground">
              <span>Year</span>
              <Input
                type="number"
                inputMode="numeric"
                min={1000}
                max={9998}
                step={1}
                required
                value={yearInput}
                onChange={(event) => setYearInput(event.target.value)}
                className="h-11 bg-background/50 tabular-nums"
                aria-label="ISO week year"
              />
            </label>
            <label className="space-y-2 text-xs font-semibold text-muted-foreground">
              <span>Week number</span>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={weeksInYear}
                step={1}
                required
                value={weekInput}
                onChange={(event) => setWeekInput(event.target.value)}
                className="h-11 bg-background/50 tabular-nums"
                aria-label="Week number"
              />
            </label>
          </div>
          <div className="rounded-xl border border-border/60 bg-muted/30 px-4 py-3" aria-live="polite">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Selected week</p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {pickedWeekStart
                ? `${format(pickedWeekStart, 'MMM d, yyyy')} – ${format(addDays(pickedWeekStart, 6), 'MMM d, yyyy')}`
                : `Enter a year and week from 1 to ${weeksInYear}.`}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setWeekPickerOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={!pickedWeekStart}>
              Go to week <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TaskWeeklyGrid({
  weekDate,
  selectedDay,
  onSelectedDayChange,
  onOpenDate,
  onInspectTask,
  filterTask,
}: {
  weekDate: Date;
  selectedDay: string;
  onSelectedDayChange: (nextDateId: string) => void;
  onOpenDate: (dateId: string) => void;
  onInspectTask: (task: SegmentTask) => void;
  filterTask?: (task: SegmentTask) => boolean;
}) {
  const { todayId: today } = useActivityDay();
  const activeDate = useMemo(() => new Date(`${today}T12:00:00`), [today]);
  const [draggedTask, setDraggedTask] = useState<string | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const { allTasks, getTasksForDates, overdueTasks, moveTaskDate, toggleTaskStatus } = useTasks();
  const { sessions: focusSessions } = useFocusSessions();
  const now = useWallClock(60_000);
  const insightClockBucket = Math.floor(now / 300_000);
  const completion = useSmoothCompletion(weekLabelScope(weekDate));
  const { settings } = useSettings();
  const { categories } = useCategories();

  const historicalInsights = useMemo(
    () =>
      computeHistoricalPlanningInsights({
        allTasks,
        dayTasks: getTasksForDates([today]),
        sessions: focusSessions,
        todayId: today,
        settings,
        now: insightClockBucket * 300_000,
      }),
    [allTasks, getTasksForDates, today, focusSessions, settings, insightClockBucket],
  );

  const weekStart = useMemo(() => startOfWeek(weekDate, { weekStartsOn: 1 }), [weekDate]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)), [weekStart]);
  const dayIds = useMemo(() => days.map(dateId), [days]);
  const isCurrentWeek = dateId(weekStart) === dateId(startOfWeek(activeDate, { weekStartsOn: 1 }));
  const plannedTasks = useMemo(
    () =>
      getTasksForDates(dayIds).filter(
        (task) => task.status !== 'dropped' && (!filterTask || filterTask(task)),
      ),
    [getTasksForDates, dayIds, filterTask],
  );

  const tasksByDay = useMemo(() => {
    const grouped = new Map<string, SegmentTask[]>();
    for (const id of dayIds) grouped.set(id, []);
    for (const task of plannedTasks) {
      const bucket = grouped.get(task.dateId);
      if (bucket) bucket.push(task);
    }
    for (const list of grouped.values()) {
      list.sort(
        (a, b) =>
          Number(a.status === 'finished') - Number(b.status === 'finished') ||
          compareTaskManualOrder(a, b),
      );
    }
    return grouped;
  }, [dayIds, plannedTasks]);

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const weekScope = weekLabelScope(weekDate);
  const maxTasksInColumn = useMemo(() => {
    let max = 0;
    for (const list of tasksByDay.values()) {
      if (list.length > max) max = list.length;
    }
    return max;
  }, [tasksByDay]);
  const visiblePerDayLimit = useProgressiveRenderCount(maxTasksInColumn, weekScope, 14, 16);
  const centeredWeekScope = useRef<string | null>(null);

  const revealSelectedDay = useCallback(
    (instant = false) => {
      const board = boardRef.current;
      if (!board || board.dataset.weekScope !== weekScope || board.scrollWidth <= board.clientWidth) return;
      const column = board.querySelector<HTMLElement>(`[data-planner-date="${selectedDay}"]`);
      if (!column) return;
      const targetLeft = Math.max(0, column.offsetLeft - (board.clientWidth - column.clientWidth) / 2);
      const behavior = instant || settings.reduceMotion || prefersReducedMotion() ? 'instant' : 'smooth';
      board.scrollTo({ left: targetLeft, behavior });
    },
    [selectedDay, settings.reduceMotion, weekScope],
  );

  useLayoutEffect(() => {
    const initialForScope = centeredWeekScope.current !== weekScope;
    centeredWeekScope.current = weekScope;
    revealSelectedDay(initialForScope);
  }, [revealSelectedDay, weekScope]);

  async function moveTask(taskId: string, targetDate: Date) {
    try {
      await moveTaskDate(taskId, dateId(targetDate));
      setDraggedTask(null);
      toast.success('Task added to this day');
    } catch {
      toast.error('Could not move task');
    }
  }

  const handleDrop = (event: React.DragEvent<HTMLElement>, day: Date) => {
    event.preventDefault();
    const taskId = event.dataTransfer.getData('text/plain');
    if (taskId && [...allTasks, ...plannedTasks].some((task) => task.id === taskId)) {
      void moveTask(taskId, day);
    }
  };

  return (
    <div className="planner-page flex min-h-full w-full flex-col gap-4">
      {overdueTasks.length > 0 && (
        <section
          aria-label="Overdue tasks"
          className="planner-overdue flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--app-radius-small)] border border-rose-400/20 bg-rose-400/[.05] px-3 py-2.5"
        >
          <span className="flex shrink-0 items-center gap-2 text-xs font-semibold text-foreground">
            <Zap className="h-3.5 w-3.5 text-rose-400" />
            {overdueTasks.length} overdue ({duration(historicalInsights.overdueMinutes)})
          </span>
          <span className="text-[11px] text-muted-foreground">Bring one forward:</span>
          {overdueTasks.slice(0, 2).map((task) => (
            <button
              key={task.id}
              type="button"
              title={`Move ${task.title} to today`}
              onClick={() => void moveTask(task.id, activeDate)}
              className="max-w-64 truncate rounded-[var(--app-radius-small)] border border-rose-400/20 bg-background/50 px-2 py-1 text-[11px] font-medium text-foreground ui-control hover:border-rose-400/50"
            >
              {task.title} <span className="text-muted-foreground">· Today</span>
            </button>
          ))}
        </section>
      )}

      {(historicalInsights.overrunPercent !== null || historicalInsights.peakWindowLabel) && (
        <aside
          aria-label="Planning reality check"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--app-radius-small)] border border-border/60 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground"
        >
          {historicalInsights.overrunPercent !== null && (
            <span className="font-mono tabular-nums">
              30d Estimate Reality:{' '}
              <strong
                className={
                  historicalInsights.overrunPercent >= 15
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-foreground'
                }
              >
                {historicalInsights.overrunPercent > 0
                  ? `+${historicalInsights.overrunPercent}%`
                  : `${historicalInsights.overrunPercent}%`}
              </strong>{' '}
              actual vs. estimated
            </span>
          )}
          {historicalInsights.peakWindowLabel && (
            <span className="font-mono tabular-nums">
              Peak Focus Window: <strong className="text-foreground">{historicalInsights.peakWindowLabel}</strong>
            </span>
          )}
          {historicalInsights.lateEveningCaution && (
            <span className="font-medium text-amber-600 dark:text-amber-400">
              Late evening — remaining today exceeds pre-sleep window.
            </span>
          )}
        </aside>
      )}

      <div className="planner-board-shell min-w-0">
        <nav className="planner-day-jumps" aria-label="Jump to day">
          {days.map((day) => {
            const id = dateId(day);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectedDayChange(id)}
                aria-pressed={selectedDay === id}
                aria-label={`Show ${format(day, 'EEEE, MMMM d')}`}
                data-today={id === today || undefined}
                className="planner-day-jump ui-control"
              >
                <span>{format(day, 'EEEEE')}</span>
                <strong>{format(day, 'd')}</strong>
              </button>
            );
          })}
        </nav>
        <div
          ref={boardRef}
          data-week-scope={weekScope}
          data-current-week={isCurrentWeek || undefined}
          className="planner-board"
          aria-label={`Week of ${format(weekStart, 'MMMM d, yyyy')}`}
        >
          {days.map((day) => {
            const id = dateId(day);
            const tasks = tasksByDay.get(id) ?? [];
            const planned = tasks.reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);
            const capacity = settings.dailyFocusGoalMinutes;
            const progress = capacity > 0 ? Math.min(100, (planned / capacity) * 100) : planned > 0 ? 100 : 0;
            const isToday = id === today;
            const finished = tasks.filter((task) => task.status === 'finished').length;
            return (
              <section
                key={id}
                data-planner-date={id}
                aria-label={format(day, 'EEEE, MMMM d')}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(event) => handleDrop(event, day)}
                data-today={isToday || undefined}
                data-past={id < today || undefined}
                data-dragging={Boolean(draggedTask) || undefined}
                className="planner-day app-panel-fill"
              >
                <header className="planner-day-header">
                  <div className="flex items-start justify-between gap-1">
                    <div className="flex items-center gap-2">
                      <span className="planner-date-number">{format(day, 'd')}</span>
                      <div>
                        <h2
                          title={format(day, 'EEEE')}
                          className={`text-xs font-semibold ${isToday ? 'text-primary' : 'text-foreground'}`}
                        >
                          {isToday ? 'Today' : format(day, 'EEE')}
                        </h2>
                        <p
                          title={tasks.length > 0 ? `${finished} of ${tasks.length} tasks completed` : undefined}
                          className="mt-0.5 text-[10px] text-muted-foreground"
                        >
                          {format(day, 'MMM')}
                          {tasks.length > 0 && ` · ${finished}/${tasks.length}`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDate(id)}
                      aria-label={`Open tasks for ${format(day, 'MMMM d, yyyy')}`}
                      title="Open day in Tasks"
                      className="planner-open-day ui-control"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                    <span>
                      <strong className="font-medium text-foreground">{duration(planned)}</strong> planned
                    </span>
                    <span>{duration(capacity)} goal</span>
                  </div>
                  <div
                    className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
                    role="meter"
                    aria-label="Scheduled time compared with daily goal"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                    aria-valuetext={`${duration(planned)} planned, ${duration(capacity)} goal`}
                  >
                    <div
                      className={`h-full rounded-full ${planned > capacity ? 'bg-rose-400' : 'bg-primary/70'}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </header>
                <div className="planner-task-stack">
                  {tasks.slice(0, visiblePerDayLimit).map((task) => {
                    const category = task.categoryId ? categoryById.get(task.categoryId) : undefined;
                    const completed =
                      (task.status === 'finished' && !completion.isReopening(task.id)) ||
                      completion.isCompleting(task.id);
                    return (
                      <article
                        data-completing={completion.isCompleting(task.id)}
                        key={task.id}
                        draggable
                        onDragStartCapture={(event) => {
                          event.dataTransfer.setData('text/plain', task.id);
                          event.dataTransfer.effectAllowed = 'move';
                          setDraggedTask(task.id);
                        }}
                        onDragEndCapture={() => setDraggedTask(null)}
                        className={`planner-task group app-task-fill ${completed ? 'planner-task-completed' : ''}`}
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={completed}
                          disabled={completion.isSaving(task.id)}
                          aria-label={completed ? `Reopen ${task.title}` : `Complete ${task.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            completion.toggleCompletion(
                              task.id,
                              task.status === 'finished',
                              event.currentTarget,
                              () => toggleTaskStatus(task.id),
                            );
                          }}
                          className="completion-checkbox task-completion-checkbox mt-0.5 size-4"
                        >
                          <Check aria-hidden="true" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            title={task.title}
                            onClick={() => onInspectTask(task)}
                            data-keyboard-item={`task:${task.id}`}
                            data-focused-delete-task={task.id}
                            className={`task-detail-trigger planner-task-title completion-title max-w-full text-left text-xs font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                              completed ? 'text-muted-foreground line-through' : 'text-foreground'
                            }`}
                          >
                            {task.title}
                          </button>
                          {category && <p className="mt-1.5 truncate text-[10px] text-muted-foreground">{category.name}</p>}
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                            {task.estimatedMinutes ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-2.5 w-2.5" />
                                {duration(task.estimatedMinutes)}
                              </span>
                            ) : null}
                            {task.scheduledTime && (
                              <span className="inline-flex items-center gap-1">
                                <Timer className="h-2.5 w-2.5" />
                                {task.scheduledTime}
                              </span>
                            )}
                            {task.recurrence && (
                              <span title="Repeating task" aria-label="Repeating task" className="text-primary/80">
                                ↻
                              </span>
                            )}
                            {completed && <span>Done</span>}
                            <GripVertical aria-hidden="true" className="planner-task-grip ml-auto h-3 w-3 shrink-0 cursor-grab" />
                          </div>
                        </div>
                      </article>
                    );
                  })}
                  {tasks.length === 0 && (
                    <div className="planner-empty">
                      <CalendarDays aria-hidden="true" className="h-4 w-4 text-muted-foreground/50" />
                      <span>
                        A little room
                        <br />
                        in your week
                      </span>
                      {draggedTask && <span className="text-primary">Drop a task here</span>}
                    </div>
                  )}
                </div>
                <footer className="planner-day-footer">
                  {isToday && tasks.length > 0 && (
                    <div className="planner-day-feedback">
                      <PlanningFeedback tasks={tasks} dateId={id} compact />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent('lumina_open_quick_add', { detail: { defaultDateId: id } }))
                    }
                    aria-label={`Add task for ${format(day, 'EEEE, MMMM d')}`}
                    className="planner-add-task ui-control"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add task
                  </button>
                </footer>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
