import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useChillSessions } from '@/hooks/useChillSessions';
import { makeChillRecord } from '@/utils/chillTime';
import { cn } from '@/lib/utils';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Clock3, Coffee, Star } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useCategories } from '@/hooks/useCategories';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useHabits } from '@/hooks/useHabits';
import { useGoals } from '@/hooks/useGoals';
import { toast } from '@/lib/toast';
import { formatTaskDate, formatTaskTime, overdueTaskReason } from '@/utils/taskLists';
import {
  buildUntrackedTaskBuckets,
  filterUntrackedTasks,
  pickInitialUntrackedTab,
  type UntrackedTaskTab,
} from '@/utils/untrackedTaskSelector';
import type { SegmentTask } from '@/types/tasks';
import {
  moveSelectionIndex,
  moveTargetKind,
  toggleSingleTarget,
  type UntrackedTargetKind,
} from '@/utils/singleTargetSelection';

interface Props {
  anchorElement?: HTMLElement | null;
  isOpen: boolean;
  onClose: () => void;
  startedAt: number;
  endedAt: number;
  targetDateId?: string;
  allowTimeAdjustment?: boolean;
  initialTaskId?: string;
  onAssigned: (assignedEndMs?: number) => void;
  canAssign: () => boolean;
}

const BREAK_RATING_LABELS: Record<number, string> = {
  5: 'Deeply restorative & energized',
  4: 'Great restful pause',
  3: 'Decent break',
  2: 'Somewhat restless',
  1: 'Hard to unwind',
};

function toClockInput(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function parseClockOnDate(baseMs: number, clock: string, fallbackMs: number): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  if (!match) return Number.NaN;
  const base = new Date(baseMs);
  const candidate = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    Number(match[1]),
    Number(match[2]),
    0,
    0,
  ).getTime();
  // Preserve end-of-day midnight bounds when the user keeps the upper bound or crosses midnight.
  if (candidate < baseMs && fallbackMs - baseMs <= 86_400_000 && new Date(fallbackMs).getDate() !== base.getDate()) {
    return candidate + 86_400_000;
  }
  return candidate;
}

function formatRangeClock(startedAt: number, endedAt: number, is12h: boolean): string {
  const formatter = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: is12h,
  });
  return `${formatter.format(new Date(startedAt))} – ${formatter.format(new Date(endedAt))}`;
}

export function AssignUntrackedModal(props: Props) {
  const interval = useMemo(
    () => (props.isOpen ? { startedAt: props.startedAt, endedAt: props.endedAt } : null),
    [props.isOpen, props.startedAt, props.endedAt],
  );
  const renderedInterval = useExitRetainedValue(interval);
  return renderedInterval
    ? <AssignUntrackedForm key={`${renderedInterval.startedAt}:${renderedInterval.endedAt}`} {...props} {...renderedInterval} />
    : null;
}

function AssignUntrackedForm({
  isOpen,
  anchorElement,
  onClose,
  startedAt,
  endedAt,
  targetDateId,
  allowTimeAdjustment = false,
  initialTaskId,
  onAssigned,
  canAssign,
}: Props) {
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const effectiveDateId = targetDateId || todayId;
  const isTargetToday = effectiveDateId === todayId;
  const { user } = useAuth();
  const { settings } = useSettings();
  const {
    allTasks,
    todayTasks,
    overdueTasks,
    getTasksForDates,
    addTask,
    prepareTaskForFocus,
  } = useTasks();
  const { getCategory } = useCategories();
  const { save: saveChill } = useChillSessions();
  const { addSession, getFocusSecondsForTask, getFocusSecondsForGoal } = useFocusSessions();
  const { savedHabits } = useHabits(effectiveDateId);
  const { goals } = useGoals();

  const tabOptions = useMemo<ReadonlyArray<{ id: UntrackedTaskTab; label: string }>>(
    () => [
      { id: 'today', label: isTargetToday ? 'Today' : formatTaskDate(effectiveDateId) },
      { id: 'overdue', label: 'Overdue' },
      { id: 'completed', label: isTargetToday ? 'Done today' : 'Completed' },
    ],
    [effectiveDateId, isTargetToday],
  );

  const dayCandidateTasks = useMemo(
    () => (effectiveDateId === todayId ? todayTasks : getTasksForDates([effectiveDateId])),
    [effectiveDateId, todayId, todayTasks, getTasksForDates],
  );

  const rawBuckets = useMemo(
    () => buildUntrackedTaskBuckets({ todayTasks: dayCandidateTasks, overdueTasks, todayId: effectiveDateId }),
    [dayCandidateTasks, overdueTasks, effectiveDateId],
  );

  // If invoked via Alt+S from a task outside today/overdue (e.g. Upcoming/Backlog), include it so it can still receive time.
  const buckets = useMemo(() => {
    if (!initialTaskId) return rawBuckets;
    const inBuckets =
      rawBuckets.today.some((item) => item.id === initialTaskId)
      || rawBuckets.overdue.some((item) => item.id === initialTaskId)
      || rawBuckets.completed.some((item) => item.id === initialTaskId);
    if (inBuckets) return rawBuckets;
    const found = allTasks.find((item) => item.id === initialTaskId);
    if (!found) return rawBuckets;
    if (found.status === 'finished') {
      return { ...rawBuckets, completed: [found, ...rawBuckets.completed] };
    }
    return { ...rawBuckets, today: [found, ...rawBuckets.today] };
  }, [rawBuckets, initialTaskId, allTasks]);

  const totalCandidateCount = buckets.today.length + buckets.overdue.length + buckets.completed.length;
  const initialTab = useMemo<UntrackedTaskTab>(() => {
    if (initialTaskId) {
      if (buckets.today.some((item) => item.id === initialTaskId)) return 'today';
      if (buckets.overdue.some((item) => item.id === initialTaskId)) return 'overdue';
      if (buckets.completed.some((item) => item.id === initialTaskId)) return 'completed';
    }
    return pickInitialUntrackedTab(buckets);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const initialList = buckets[initialTab];
  const resolvedInitialTaskId = useMemo(() => {
    if (initialTaskId && buckets[initialTab].some((item) => item.id === initialTaskId)) return initialTaskId;
    return initialList[0]?.id ?? '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initialStartClock = useMemo(() => toClockInput(startedAt), [startedAt]);
  const initialEndClock = useMemo(() => toClockInput(endedAt), [endedAt]);
  const [startClock, setStartClock] = useState(initialStartClock);
  const [endClock, setEndClock] = useState(initialEndClock);
  const [mode, setMode] = useState<'existing' | 'new'>(totalCandidateCount > 0 ? 'existing' : 'new');
  const [targetKind, setTargetKind] = useState<UntrackedTargetKind>('task');
  const [habitId, setHabitId] = useState('');
  const [goalId, setGoalId] = useState('');
  const [taskTab, setTaskTab] = useState<UntrackedTaskTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [taskId, setTaskId] = useState<string>(resolvedInitialTaskId);
  const [title, setTitle] = useState('');
  const [focusNotes, setFocusNotes] = useState('');
  const [breakRating, setBreakRating] = useState<number | undefined>(undefined);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [breakNotes, setBreakNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const contentRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const newTaskInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const entityOptionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const categoryNameLookup = useCallback(
    (categoryId?: string) => getCategory(categoryId)?.name,
    [getCategory],
  );

  const filteredByTab = useMemo(
    () => ({
      today: filterUntrackedTasks(buckets.today, searchQuery, categoryNameLookup),
      overdue: filterUntrackedTasks(buckets.overdue, searchQuery, categoryNameLookup),
      completed: filterUntrackedTasks(buckets.completed, searchQuery, categoryNameLookup),
    }),
    [buckets, searchQuery, categoryNameLookup],
  );

  const visibleTasks = filteredByTab[taskTab];
  const allCandidateTasks = useMemo(
    () => [...buckets.today, ...buckets.overdue, ...buckets.completed],
    [buckets],
  );

  const selectedTask = useMemo(
    () => allCandidateTasks.find((item) => item.id === taskId),
    [allCandidateTasks, taskId],
  );
  const timeHabits = useMemo(
    () => savedHabits.filter((habit) => habit.type === 'time_based' && !habit.archivedAt && habit.id),
    [savedHabits],
  );
  const availableGoals = useMemo(
    () => goals.filter((goal) => goal.status === 'active'),
    [goals],
  );
  const visibleHabits = useMemo(
    () => timeHabits.filter((habit) => habit.name.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase())),
    [timeHabits, searchQuery],
  );
  const visibleGoals = useMemo(
    () => availableGoals.filter((goal) => goal.title.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase())),
    [availableGoals, searchQuery],
  );
  const selectedHabit = timeHabits.find((habit) => habit.id === habitId);
  const selectedGoal = availableGoals.find((goal) => goal.id === goalId);

  useEffect(() => {
    if (!habitId) return; // Empty selection is intentional and must stay empty.
    if (!timeHabits.some((habit) => habit.id === habitId)) setHabitId(visibleHabits[0]?.id ?? '');
  }, [timeHabits, visibleHabits, habitId]);
  useEffect(() => {
    if (!goalId) return;
    if (!availableGoals.some((goal) => goal.id === goalId)) setGoalId(visibleGoals[0]?.id ?? '');
  }, [availableGoals, visibleGoals, goalId]);

  const effectiveStartMs = useMemo(() => {
    if (!allowTimeAdjustment || startClock === initialStartClock) return startedAt;
    return parseClockOnDate(startedAt, startClock, endedAt);
  }, [allowTimeAdjustment, startClock, initialStartClock, startedAt, endedAt]);

  const effectiveEndMs = useMemo(() => {
    if (!allowTimeAdjustment || endClock === initialEndClock) return endedAt;
    return parseClockOnDate(startedAt, endClock, endedAt);
  }, [allowTimeAdjustment, endClock, initialEndClock, startedAt, endedAt]);

  const timeRangeError = useMemo(() => {
    if (!Number.isFinite(effectiveStartMs) || !Number.isFinite(effectiveEndMs)) {
      return 'Enter a valid start and end time.';
    }
    if (effectiveStartMs < startedAt - 60_000 || effectiveEndMs > endedAt + 60_000) {
      return `Keep the range within ${formatRangeClock(startedAt, endedAt, settings.timeFormat === '12h')}.`;
    }
    if (effectiveEndMs <= effectiveStartMs) {
      return 'End time must be after start time.';
    }
    if (effectiveEndMs > Date.now() + 60_000) {
      return 'Logged sessions cannot extend into the future.';
    }
    return '';
  }, [effectiveStartMs, effectiveEndMs, startedAt, endedAt, settings.timeFormat]);

  const clampedStartMs = !timeRangeError ? Math.max(startedAt, effectiveStartMs) : startedAt;
  const clampedEndMs = !timeRangeError ? Math.min(endedAt, effectiveEndMs) : endedAt;
  const seconds = Math.max(1, Math.floor((clampedEndMs - clampedStartMs) / 1000));
  const minutes = Math.floor(seconds / 60);

  // Keep selected task valid if visible list changes while previous selection disappeared
  useEffect(() => {
    if (!taskId) return; // Empty selection is intentional and can be restored with Enter.
    if (taskId && allCandidateTasks.some((item) => item.id === taskId)) return;
    setTaskId(visibleTasks[0]?.id ?? allCandidateTasks[0]?.id ?? '');
  }, [taskId, visibleTasks, allCandidateTasks]);

  useEffect(() => {
    if (!isOpen || targetKind !== 'task') return;
    const frame = requestAnimationFrame(() => {
      if (mode === 'new') newTaskInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, mode, targetKind]);

  const selectTargetKind = (next: UntrackedTargetKind) => {
    if (next === targetKind) return;
    setTargetKind(next);
    // A selection is global across tabs, so switching entity type clears the previous target.
    setTaskId('');
    setHabitId('');
    setGoalId('');
  };

  const handleTaskListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter') return; // Native button activation toggles the one active row.
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (targetKind === 'habit') {
      if (!visibleHabits.length) return;
      const current = visibleHabits.findIndex((item) => item.id === habitId);
      const next = moveSelectionIndex(current, visibleHabits.length, event.key === 'ArrowDown' ? 1 : -1);
      setHabitId(visibleHabits[next].id);
      const node = entityOptionRefs.current.get(visibleHabits[next].id);
      node?.scrollIntoView({ block: 'nearest' });
      node?.focus({ preventScroll: true });
      return;
    }
    if (targetKind === 'goal') {
      if (!visibleGoals.length) return;
      const current = visibleGoals.findIndex((item) => item.id === goalId);
      const next = moveSelectionIndex(current, visibleGoals.length, event.key === 'ArrowDown' ? 1 : -1);
      setGoalId(visibleGoals[next].id);
      const node = entityOptionRefs.current.get(visibleGoals[next].id);
      node?.scrollIntoView({ block: 'nearest' });
      node?.focus({ preventScroll: true });
      return;
    }
    if (!visibleTasks.length) return;
    const currentIdx = visibleTasks.findIndex((item) => item.id === taskId);
    const nextIdx = moveSelectionIndex(currentIdx, visibleTasks.length, event.key === 'ArrowDown' ? 1 : -1);
    const nextTask = visibleTasks[nextIdx];
    if (nextTask) {
      setTaskId(nextTask.id);
      const node = optionRefs.current.get(nextTask.id);
      node?.scrollIntoView({ block: 'nearest' });
      node?.focus({ preventScroll: true });
    }
  };

  // Keep entity navigation separate from task date buckets: Left/Right changes the target type.
  const handleEntityTabKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = moveTargetKind(targetKind, event.key === 'ArrowRight' ? 1 : -1);
    selectTargetKind(next);
    const tablist = event.currentTarget;
    requestAnimationFrame(() => {
      if (next !== 'break' && searchInputRef.current) {
        searchInputRef.current.focus({ preventScroll: true });
      } else {
        tablist.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
      }
    });
  };

  // GlobalShortcuts handles `/` focus onto [data-keyboard-search] inside modal dialogs while WorkspaceSearchInput handles `/` exit and `//` literal escape.

  const renderTaskMeta = (task: SegmentTask, tab: UntrackedTaskTab): string => {
    const parts: string[] = [];
    const category = task.categoryId ? getCategory(task.categoryId) : undefined;
    if (category) parts.push(category.name);
    if (task.scheduledTime) parts.push(formatTaskTime(task.scheduledTime));
    if (task.segmentName) parts.push(task.segmentName);
    if (tab === 'overdue') {
      const reason = overdueTaskReason(task, effectiveDateId);
      const refDate = task.dueDate && task.dueDate < effectiveDateId ? task.dueDate : task.dateId;
      if (refDate) parts.push(`${reason === 'Deadline passed' ? 'Due' : 'Planned'} ${formatTaskDate(refDate)}`);
    }
    if (tab === 'completed') {
      parts.push(isTargetToday ? 'Completed today' : 'Completed');
    }
    const loggedMins = Math.floor(getFocusSecondsForTask(task.id) / 60);
    if (task.estimatedMinutes && task.estimatedMinutes > 0) {
      parts.push(loggedMins > 0 ? `${loggedMins}/${task.estimatedMinutes}m` : `${task.estimatedMinutes}m est`);
    } else if (loggedMins > 0) {
      parts.push(`${loggedMins}m logged`);
    }
    return parts.join(' · ');
  };

  const save = async () => {
    if (saving || timeRangeError) return;
    setSaving(true);
    const assign = async () => {
      if (!canAssign()) {
        toast.info('That untracked interval has changed. Open it again to refresh.');
        onClose();
        return;
      }
      if (targetKind === 'break') {
        const trimmedNotes = breakNotes.trim();
        const record = makeChillRecord(
          `untracked_${clampedStartMs}`,
          clampedStartMs,
          clampedEndMs,
          'untracked',
          trimmedNotes,
          undefined,
          breakRating,
          trimmedNotes || undefined,
        );
        if (!record) throw new Error('Invalid untracked interval');
        saveChill(record);
        onAssigned(clampedEndMs);
        toast.success('Untracked time logged as Break');
        return;
      }
      if (targetKind === 'habit') {
        if (!selectedHabit) throw new Error('Please select a time-based habit');
        await addSession({
          recordId: `untracked_${clampedStartMs}_habit_${selectedHabit.id}`,
          mode: 'pomodoro', phase: 'focus', completed: true, isManual: true,
          durationSeconds: seconds, targetDurationSeconds: seconds,
          startedAt: new Date(clampedStartMs).toISOString(), endedAt: new Date(clampedEndMs).toISOString(),
          habitAttributions: [{ habitId: selectedHabit.id, name: selectedHabit.name, trackMinutes: true, expectedSeconds: selectedHabit.targetFocusMinutes ? selectedHabit.targetFocusMinutes * 60 : undefined, durationSeconds: seconds }],
          categoryId: selectedHabit.categoryId ?? null,
          notes: focusNotes.trim() || 'Assigned from untracked time',
        });
        onAssigned(clampedEndMs);
        toast.success(`Time assigned to ${selectedHabit.name}`);
        return;
      }
      if (targetKind === 'goal') {
        if (!selectedGoal) throw new Error('Please select a goal');
        await addSession({
          recordId: `untracked_${clampedStartMs}_goal_${selectedGoal.id}`,
          mode: 'pomodoro', phase: 'focus', completed: true, isManual: true,
          durationSeconds: seconds, targetDurationSeconds: seconds,
          startedAt: new Date(clampedStartMs).toISOString(), endedAt: new Date(clampedEndMs).toISOString(),
          goalId: selectedGoal.id, goalTitle: selectedGoal.title,
          notes: focusNotes.trim() || 'Assigned from untracked time',
        });
        onAssigned(clampedEndMs);
        toast.success(`Time assigned to ${selectedGoal.title}`);
        return;
      }
      let task = selectedTask;
      if (mode === 'new') {
        const created = await addTask({
          title: title.trim(),
          dateId: effectiveDateId,
          segmentId: '',
          segmentName: '',
          estimatedMinutes: Math.max(1, Math.round(seconds / 60)),
        });
        if (!created) throw new Error('Task could not be created');
        task = created;
        setTaskId(created.id);
        setMode('existing');
      } else if (task) {
        task = await prepareTaskForFocus(task.id, { allowFinished: task.status === 'finished' });
      }
      if (!task) throw new Error('Please select a task');
      const taskCategory = task.categoryId ? getCategory(task.categoryId) : undefined;
      await addSession({
        recordId: `untracked_${clampedStartMs}`,
        mode: 'pomodoro',
        phase: 'focus',
        completed: true,
        isManual: true,
        durationSeconds: seconds,
        targetDurationSeconds: seconds,
        startedAt: new Date(clampedStartMs).toISOString(),
        endedAt: new Date(clampedEndMs).toISOString(),
        taskId: task.id,
        taskTitle: task.title,
        segmentId: task.segmentId ?? null,
        segmentName: task.segmentName ?? null,
        categoryId: task.categoryId || null,
        subject: taskCategory?.name ?? null,
        notes: focusNotes.trim() || 'Assigned from untracked time',
      });
      onAssigned(clampedEndMs);
      toast.success('Time assigned to ' + task.title);
    };
    try {
      if (navigator.locks) {
        await navigator.locks.request(`karmyatra:assign-untracked:${user?.uid ?? ''}`, { ifAvailable: true }, async (lock) => {
          if (!lock) {
            toast.info('This interval is already being assigned in another window.');
            return;
          }
          await assign();
        });
      } else {
        await assign();
      }
    } catch (error) {
      console.error('Could not assign untracked time', error);
      toast.error('Could not assign this time. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const otherTabMatches = tabOptions.filter(
    (tab) => tab.id !== taskTab && filteredByTab[tab.id].length > 0,
  );

  const displayedRating = hoverRating || breakRating || 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent
        ref={contentRef}
        tabIndex={-1}
        contextual
        contextualSide="top"
        anchorElement={anchorElement}
        data-floating-layer="true"
        overlayClassName="z-[10030] bg-[var(--app-scrim-bg)]"
        className="z-[10031] flex max-h-[calc(100dvh-2rem)] w-[95vw] max-w-xl flex-col gap-0 overflow-hidden rounded-3xl p-0"
        style={{ '--contextual-max-width': '580px' } as React.CSSProperties}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (mode === 'new') {
            newTaskInputRef.current?.focus({ preventScroll: true });
          } else {
            contentRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="shrink-0 border-b border-amber-300/70 bg-amber-50 p-5 pr-12 sm:p-6 dark:border-amber-500/30 dark:bg-amber-950/70">
          <DialogTitle className="flex items-center gap-2">
            <Clock3 aria-hidden="true" className="h-5 w-5 text-amber-800 dark:text-amber-300" />
            Assign untracked time
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-baseline justify-between gap-2 pt-1 text-amber-900 dark:text-amber-100">
            <span>
              <strong className="mr-2 text-2xl font-bold tabular-nums">
                {minutes}m {seconds % 60}s
              </strong>
              Choose how to log this time.
            </span>
            <span className="text-xs font-medium tabular-nums opacity-80">
              {formatRangeClock(clampedStartMs, clampedEndMs, settings.timeFormat === '12h')}
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {allowTimeAdjustment && (
            <div className="rounded-2xl border border-border/60 bg-muted/25 p-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-muted-foreground">Start time</span>
                  <input
                    type="time"
                    value={startClock}
                    onChange={(event) => setStartClock(event.target.value)}
                    className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 font-mono text-xs text-foreground"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-muted-foreground">End time</span>
                  <input
                    type="time"
                    value={endClock}
                    onChange={(event) => setEndClock(event.target.value)}
                    className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 font-mono text-xs text-foreground"
                  />
                </label>
              </div>
              {timeRangeError ? (
                <p role="alert" className="mt-2 text-xs font-medium text-destructive">{timeRangeError}</p>
              ) : (
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Adjust the start or end time to log a portion of this untracked window.
                </p>
              )}
            </div>
          )}
          <div className="neu-track flex gap-1 rounded-xl bg-muted p-1 text-sm" role="tablist" aria-label="Assign time to" onKeyDown={handleEntityTabKeyDown}>
            {([['task', 'Task'], ['habit', 'Habit'], ['goal', 'Goal'], ['break', 'Break']] as const).map(([kind, label]) => (
              <button key={kind} type="button" role="tab" aria-selected={targetKind === kind} onClick={() => selectTargetKind(kind)}
                className={cn('neu-control flex-1 rounded-lg px-2 py-2 text-xs sm:text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', targetKind === kind ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {label}
              </button>
            ))}
          </div>
          {/* Primary mode switcher */}
          {targetKind === 'task' && <div className="neu-track flex gap-1 rounded-xl bg-muted p-1 text-sm" role="tablist" aria-label="Task assignment mode">
            {([
              ['existing', 'Existing task'],
              ['new', 'New task'],
            ] as const).map(([value, label]) => {
              const active = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(value)}
                  className={cn(
                    'neu-control flex-1 rounded-lg px-2 py-2 text-xs sm:text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-card font-semibold text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>}

          {targetKind === 'break' ? (
            <div
              key="mode-chill"
              className="ui-enter-surface space-y-4"
            >
                <div className="flex items-start gap-2.5 rounded-2xl border border-teal-500/25 bg-teal-500/8 px-3.5 py-2.5 text-xs text-foreground">
                  <Coffee className="mt-0.5 size-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <p className="leading-relaxed text-muted-foreground">
                    This interval will be added to your Break history and Schedule.
                  </p>
                </div>

                {/* Optional Break Rating */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-foreground">
                      Break quality <span className="text-muted-foreground">(optional)</span>
                    </span>
                    {breakRating !== undefined && (
                      <button
                        type="button"
                        onClick={() => setBreakRating(undefined)}
                        className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5" role="group" aria-label="Break rating">
                    {[1, 2, 3, 4, 5].map((value) => {
                      const active = displayedRating >= value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={breakRating === value}
                          aria-label={`Rate break ${value} out of 5 stars`}
                          onMouseEnter={() => setHoverRating(value)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={() => setBreakRating((current) => (current === value ? undefined : value))}
                          className="rounded-lg p-1.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:scale-100"
                        >
                          <Star
                            className={cn(
                              'size-6 transition-colors',
                              active
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-muted-foreground/35 hover:text-muted-foreground/60',
                            )}
                          />
                        </button>
                      );
                    })}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {displayedRating ? BREAK_RATING_LABELS[displayedRating] : 'Tap a star to rate'}
                    </span>
                  </div>
                </div>

                {/* Break Notes & Remarks */}
                <div className="space-y-1.5">
                  <Label htmlFor="untracked-break-notes" className="text-xs font-medium">
                    Notes &amp; remarks <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <textarea
                    id="untracked-break-notes"
                    rows={3}
                    maxLength={5000}
                    value={breakNotes}
                    onChange={(event) => setBreakNotes(event.target.value)}
                    placeholder="How did you spend this break, or any reflections to carry forward?"
                    className="neu-inset w-full resize-y rounded-xl border border-input bg-background/80 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
            </div>
          ) : targetKind === 'habit' || targetKind === 'goal' ? (
            <div className="space-y-3">
              <WorkspaceSearchInput
                ref={searchInputRef}
                value={searchQuery}
                onValueChange={setSearchQuery}
                onClear={() => setSearchQuery('')}
                placeholder={`Search ${targetKind}s…`}
                aria-label={`Search ${targetKind}s`}
                className="h-10 text-sm"
              />
              <p className="text-xs text-muted-foreground">The full interval will be logged to one selected {targetKind}. No habit checkmark or numeric value will be changed.</p>
              <div role="listbox" aria-label={`${targetKind === 'habit' ? 'Time-based habits' : 'Goals'}`} onKeyDown={handleTaskListKeyDown} className="neu-inset max-h-[min(34dvh,15rem)] space-y-1 overflow-y-auto overscroll-contain rounded-2xl border border-border/60 bg-muted/20 p-1.5">
                {targetKind === 'habit' ? visibleHabits.map((habit) => (
                  <button key={habit.id} ref={(node) => node ? entityOptionRefs.current.set(habit.id, node) : entityOptionRefs.current.delete(habit.id)} type="button" role="option" aria-selected={habit.id === habitId} onClick={() => setHabitId((current) => toggleSingleTarget(current, habit.id))} className={cn('w-full rounded-xl border px-3 py-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', habit.id === habitId ? 'border-amber-500/45 bg-amber-500/10' : 'border-transparent hover:bg-card/80')}>
                    <span className="font-medium">{habit.name}</span><span className="ml-2 text-xs text-muted-foreground">Time-based</span>
                  </button>
                )) : visibleGoals.map((goal) => (
                  <button key={goal.id} ref={(node) => node ? entityOptionRefs.current.set(goal.id, node) : entityOptionRefs.current.delete(goal.id)} type="button" role="option" aria-selected={goal.id === goalId} onClick={() => setGoalId((current) => toggleSingleTarget(current, goal.id))} className={cn('w-full rounded-xl border px-3 py-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', goal.id === goalId ? 'border-amber-500/45 bg-amber-500/10' : 'border-transparent hover:bg-card/80')}>
                    <span className="font-medium">{goal.title}</span><span className="ml-2 text-xs text-muted-foreground">{Math.floor(getFocusSecondsForGoal(goal.id) / 60)}m logged</span>
                  </button>
                ))}
                {((targetKind === 'habit' && visibleHabits.length === 0) || (targetKind === 'goal' && visibleGoals.length === 0)) && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No matching {targetKind === 'habit' ? 'time-based habits' : 'goals'}.</p>}
              </div>
              <div className="space-y-1.5"><Label htmlFor="untracked-entity-focus-notes" className="text-xs font-medium">Session notes &amp; remarks <span className="text-muted-foreground">(optional)</span></Label><textarea id="untracked-entity-focus-notes" rows={2} maxLength={2000} value={focusNotes} onChange={(event) => setFocusNotes(event.target.value)} placeholder="What did you work on?" className="neu-inset w-full resize-y rounded-xl border border-input bg-background/80 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring" /></div>
            </div>
          ) : mode === 'existing' ? (
            <div
              key="mode-existing"
              className="ui-enter-surface space-y-3"
            >
                {/* Live search input with `/` focus/unfocus and `//` literal escape */}
                <WorkspaceSearchInput
                  ref={searchInputRef}
                  value={searchQuery}
                  onValueChange={setSearchQuery}
                  onClear={() => setSearchQuery('')}
                  onKeyDown={handleTaskListKeyDown}
                  placeholder="Search tasks by title, block, or category…"
                  aria-label="Search tasks"
                  className="h-10 text-sm"
                />

                {/* Today / Overdue / Done today bucket tabs */}
                <div
                  className="flex items-center justify-between gap-2 border-b border-border/60 pb-2"
                  role="tablist"
                  aria-label="Task schedule buckets"
                >
                  <div className="flex flex-wrap items-center gap-1">
                    {tabOptions.map((tab) => {
                      const active = taskTab === tab.id;
                      const count = searchQuery.trim()
                        ? filteredByTab[tab.id].length
                        : buckets[tab.id].length;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTaskTab(tab.id)}
                          className={cn(
                            'neu-control inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'bg-primary/12 font-semibold text-primary'
                              : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                          )}
                        >
                          <span>{tab.label}</span>
                          <span className="tabular-nums opacity-75">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                  {selectedTask && (
                    <span className="hidden max-w-[14rem] truncate text-[11px] font-medium text-muted-foreground sm:inline">
                      Selected: <strong className="text-foreground">{selectedTask.title}</strong>
                    </span>
                  )}
                </div>

                {/* Task list preserving manual drag order */}
                <div
                  role="listbox"
                  aria-label={`${tabOptions.find((item) => item.id === taskTab)?.label ?? 'Today'} tasks`}
                  onKeyDown={handleTaskListKeyDown}
                  className="neu-inset max-h-[min(34dvh,15rem)] space-y-1 overflow-y-auto overscroll-contain rounded-2xl border border-border/60 bg-muted/20 p-1.5"
                >
                  {visibleTasks.length > 0 ? (
                    visibleTasks.map((task) => {
                      const isSelected = task.id === taskId;
                      const category = task.categoryId ? getCategory(task.categoryId) : undefined;
                      const meta = renderTaskMeta(task, taskTab);
                      return (
                        <button
                          key={task.id}
                          ref={(node) => {
                            if (node) optionRefs.current.set(task.id, node);
                            else optionRefs.current.delete(task.id);
                          }}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => setTaskId((current) => toggleSingleTarget(current, task.id))}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            isSelected
                              ? 'border-amber-500/45 bg-amber-500/10 text-foreground dark:bg-amber-400/12'
                              : 'border-transparent hover:bg-card/80',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: category?.color || 'hsl(var(--muted-foreground) / 0.45)' }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block line-clamp-2 text-sm font-medium leading-snug text-foreground">
                              {task.title}
                            </span>
                            {meta && (
                              <span className="mt-0.5 block truncate text-[11px] tabular-nums text-muted-foreground">
                                {meta}
                              </span>
                            )}
                          </span>
                          <span
                            className={cn(
                              'grid size-5 shrink-0 place-items-center rounded-md border transition-colors',
                              isSelected
                                ? 'border-amber-500 bg-amber-400 text-amber-950'
                                : 'border-border/70 bg-background/60',
                            )}
                          >
                            {isSelected && <Check className="size-3.5" />}
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    <div className="px-4 py-7 text-center">
                      <p className="text-sm font-medium text-muted-foreground">
                        {searchQuery.trim()
                          ? `No ${taskTab === 'completed' ? 'completed today' : taskTab} tasks match "${searchQuery.trim()}".`
                          : taskTab === 'completed'
                            ? 'No tasks completed today yet.'
                            : `No pending ${taskTab} tasks.`}
                      </p>
                      {otherTabMatches.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
                          <span className="text-muted-foreground">Matches found in:</span>
                          {otherTabMatches.map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setTaskTab(tab.id)}
                              className="font-semibold text-primary underline-offset-2 hover:underline"
                            >
                              {tab.label} ({filteredByTab[tab.id].length})
                            </button>
                          ))}
                        </div>
                      )}
                      {!totalCandidateCount && (
                        <button
                          type="button"
                          onClick={() => setMode('new')}
                          className="mt-2 text-xs font-semibold text-primary underline-offset-2 hover:underline"
                        >
                          Create a new task instead
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Optional Focus Notes & Remarks */}
                <div className="space-y-1.5">
                  <Label htmlFor="untracked-focus-notes" className="text-xs font-medium">
                    Session notes &amp; remarks <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <textarea
                    id="untracked-focus-notes"
                    rows={2}
                    maxLength={2000}
                    value={focusNotes}
                    onChange={(event) => setFocusNotes(event.target.value)}
                    placeholder="What did you accomplish or want to note for this focus block?"
                    className="neu-inset w-full resize-y rounded-xl border border-input bg-background/80 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
            </div>
          ) : mode === 'new' ? (
            <div
              key="mode-new"
              className="ui-enter-surface space-y-3"
            >
                <div className="space-y-2">
                  <Label htmlFor="untracked-title">Task name</Label>
                  <Input
                    ref={newTaskInputRef}
                    id="untracked-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && title.trim() && !saving) {
                        event.preventDefault();
                        void save();
                      }
                    }}
                    placeholder="What were you working on?"
                    maxLength={200}
                  />
                  <p className="text-xs text-muted-foreground">
                    Creates a task for {isTargetToday ? 'Today' : formatTaskDate(effectiveDateId)} with an estimate of {Math.max(1, Math.round(seconds / 60))}m and logs this interval to it.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="untracked-new-focus-notes" className="text-xs font-medium">
                    Session notes &amp; remarks <span className="text-muted-foreground">(optional)</span>
                  </Label>
                  <textarea
                    id="untracked-new-focus-notes"
                    rows={2}
                    maxLength={2000}
                    value={focusNotes}
                    onChange={(event) => setFocusNotes(event.target.value)}
                    placeholder="Any notes or remarks to attach to this session?"
                    className="neu-inset w-full resize-y rounded-xl border border-input bg-background/80 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border/60 p-4">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            className="border-amber-400 bg-amber-300 text-amber-950 hover:bg-amber-400"
            onClick={() => void save()}
            disabled={saving || Boolean(timeRangeError) || (targetKind === 'break' ? false : targetKind === 'habit' ? !selectedHabit : targetKind === 'goal' ? !selectedGoal : mode === 'new' ? !title.trim() : !selectedTask)}
          >
            {saving ? 'Saving…' : targetKind === 'break' ? 'Log as Break' : 'Assign time'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
