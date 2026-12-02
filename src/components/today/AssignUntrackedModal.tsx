import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useChillSessions } from '@/hooks/useChillSessions';
import { makeChillRecord } from '@/utils/chillTime';
import { prefersReducedMotion } from '@/lib/confetti';
import { cn } from '@/lib/utils';
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Clock3, Coffee, Search, Star, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useCategories } from '@/hooks/useCategories';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { toast } from '@/lib/toast';
import { UI_EASE } from '@/lib/uiMotion';
import { formatTaskDate, formatTaskTime, overdueTaskReason } from '@/utils/taskLists';
import {
  buildUntrackedTaskBuckets,
  filterUntrackedTasks,
  pickInitialUntrackedTab,
  type UntrackedTaskTab,
} from '@/utils/untrackedTaskSelector';
import type { SegmentTask } from '@/types/tasks';

interface Props {
  anchorElement?: HTMLElement | null;
  isOpen: boolean;
  onClose: () => void;
  startedAt: number;
  endedAt: number;
  onAssigned: () => void;
  canAssign: () => boolean;
}

const BREAK_RATING_LABELS: Record<number, string> = {
  5: 'Deeply restorative & energized',
  4: 'Great restful pause',
  3: 'Decent break',
  2: 'Somewhat restless',
  1: 'Hard to unwind',
};

const TAB_OPTIONS: ReadonlyArray<{ id: UntrackedTaskTab; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'completed', label: 'Done today' },
];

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
  return renderedInterval ? <AssignUntrackedForm key={renderedInterval.startedAt} {...props} {...renderedInterval} /> : null;
}

function AssignUntrackedForm({ isOpen, anchorElement, onClose, startedAt, endedAt, onAssigned, canAssign }: Props) {
  const { todayId } = useActivityDay();
  const { user } = useAuth();
  const { settings } = useSettings();
  const {
    todayTasks,
    overdueTasks,
    addTask,
    prepareTaskForFocus,
  } = useTasks();
  const { getCategory } = useCategories();
  const { save: saveChill } = useChillSessions();
  const { addSession, getFocusSecondsForTask } = useFocusSessions();

  const buckets = useMemo(
    () => buildUntrackedTaskBuckets({ todayTasks, overdueTasks, todayId }),
    [todayTasks, overdueTasks, todayId],
  );

  const totalCandidateCount = buckets.today.length + buckets.overdue.length + buckets.completed.length;
  const initialTab = useMemo(() => pickInitialUntrackedTab(buckets), []);
  const initialList = buckets[initialTab];

  const [mode, setMode] = useState<'existing' | 'new' | 'chill'>(totalCandidateCount > 0 ? 'existing' : 'new');
  const [taskTab, setTaskTab] = useState<UntrackedTaskTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [taskId, setTaskId] = useState<string>(initialList[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [focusNotes, setFocusNotes] = useState('');
  const [breakRating, setBreakRating] = useState<number | undefined>(undefined);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [breakNotes, setBreakNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const newTaskInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const reduceMotion = Boolean(settings.reduceMotion || settings.performanceMode || prefersReducedMotion());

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

  const seconds = Math.max(1, Math.floor((endedAt - startedAt) / 1000));
  const minutes = Math.floor(seconds / 60);

  // Keep selected task valid if visible list changes while previous selection disappeared
  useEffect(() => {
    if (taskId && allCandidateTasks.some((item) => item.id === taskId)) return;
    setTaskId(visibleTasks[0]?.id ?? allCandidateTasks[0]?.id ?? '');
  }, [taskId, visibleTasks, allCandidateTasks]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      if (mode === 'new') newTaskInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, mode]);

  const handleTaskListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!visibleTasks.length) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const currentIdx = visibleTasks.findIndex((item) => item.id === taskId);
    const nextIdx = event.key === 'ArrowDown'
      ? (currentIdx + 1) % visibleTasks.length
      : (currentIdx - 1 + visibleTasks.length) % visibleTasks.length;
    const nextTask = visibleTasks[nextIdx];
    if (nextTask) {
      setTaskId(nextTask.id);
      const node = optionRefs.current.get(nextTask.id);
      node?.scrollIntoView({ block: 'nearest' });
      node?.focus({ preventScroll: true });
    }
  };

  const renderTaskMeta = (task: SegmentTask, tab: UntrackedTaskTab): string => {
    const parts: string[] = [];
    const category = task.categoryId ? getCategory(task.categoryId) : undefined;
    if (category) parts.push(category.name);
    if (task.scheduledTime) parts.push(formatTaskTime(task.scheduledTime));
    if (task.segmentName) parts.push(task.segmentName);
    if (tab === 'overdue') {
      const reason = overdueTaskReason(task, todayId);
      const refDate = task.dueDate && task.dueDate < todayId ? task.dueDate : task.dateId;
      if (refDate) parts.push(`${reason === 'Deadline passed' ? 'Due' : 'Planned'} ${formatTaskDate(refDate)}`);
    }
    if (tab === 'completed') {
      parts.push('Completed today');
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
    if (saving) return;
    setSaving(true);
    const assign = async () => {
      if (!canAssign()) {
        toast.info('That untracked interval has changed. Open the reminder again.');
        onClose();
        return;
      }
      if (mode === 'chill') {
        const trimmedNotes = breakNotes.trim();
        const record = makeChillRecord(
          `untracked_${startedAt}`,
          startedAt,
          endedAt,
          'untracked',
          trimmedNotes,
          undefined,
          breakRating,
          trimmedNotes || undefined,
        );
        if (!record) throw new Error('Invalid untracked interval');
        saveChill(record);
        onAssigned();
        toast.success('Untracked time logged as Break');
        return;
      }
      let task = selectedTask;
      if (mode === 'new') {
        const created = await addTask({
          title: title.trim(),
          dateId: todayId,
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
      await addSession({
        recordId: `untracked_${startedAt}`,
        mode: 'pomodoro',
        phase: 'focus',
        completed: true,
        isManual: true,
        durationSeconds: seconds,
        targetDurationSeconds: seconds,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        taskId: task.id,
        taskTitle: task.title,
        categoryId: task.categoryId || null,
        notes: focusNotes.trim() || 'Assigned from untracked time',
      });
      onAssigned();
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

  const otherTabMatches = TAB_OPTIONS.filter(
    (tab) => tab.id !== taskTab && filteredByTab[tab.id].length > 0,
  );

  const displayedRating = hoverRating || breakRating || 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent
        contextual
        contextualSide="top"
        anchorElement={anchorElement}
        overlayClassName="z-50 bg-black/40 backdrop-blur-xs"
        className="z-[52] w-[95vw] max-w-xl gap-0 overflow-hidden rounded-3xl p-0"
        style={{ '--contextual-max-width': '580px' } as React.CSSProperties}
      >
        <DialogHeader className="border-b border-amber-300/70 bg-amber-50 p-5 pr-12 sm:p-6 dark:border-amber-500/30 dark:bg-amber-950/70">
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
              {formatRangeClock(startedAt, endedAt, settings.timeFormat === '12h')}
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 p-5 sm:p-6">
          {/* Primary mode switcher */}
          <div className="neu-track flex gap-1 rounded-xl bg-muted p-1 text-sm" role="tablist" aria-label="Time assignment mode">
            {([
              ['existing', 'Existing task'],
              ['new', 'New task'],
              ['chill', 'Break'],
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
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {mode === 'existing' ? (
              <motion.div
                key="mode-existing"
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
                transition={{ duration: reduceMotion ? 0 : 0.16, ease: UI_EASE }}
                className="space-y-3"
              >
                {/* Live search input */}
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    ref={searchInputRef}
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onKeyDown={handleTaskListKeyDown}
                    placeholder="Search tasks by title, block, or category…"
                    aria-label="Search tasks"
                    className="h-10 rounded-xl pl-9 pr-9 text-sm"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus({ preventScroll: true });
                      }}
                      aria-label="Clear task search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                {/* Today / Overdue / Done today bucket tabs */}
                <div
                  className="flex items-center justify-between gap-2 border-b border-border/60 pb-2"
                  role="tablist"
                  aria-label="Task schedule buckets"
                >
                  <div className="flex flex-wrap items-center gap-1">
                    {TAB_OPTIONS.map((tab) => {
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
                  aria-label={`${TAB_OPTIONS.find((item) => item.id === taskTab)?.label ?? 'Today'} tasks`}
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
                          onClick={() => setTaskId(task.id)}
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
              </motion.div>
            ) : mode === 'new' ? (
              <motion.div
                key="mode-new"
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
                transition={{ duration: reduceMotion ? 0 : 0.16, ease: UI_EASE }}
                className="space-y-3"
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
                    Creates a task for Today with an estimate of {Math.max(1, Math.round(seconds / 60))}m and logs this interval to it.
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
              </motion.div>
            ) : (
              <motion.div
                key="mode-chill"
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -3 }}
                transition={{ duration: reduceMotion ? 0 : 0.16, ease: UI_EASE }}
                className="space-y-4"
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
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <DialogFooter className="border-t border-border/60 p-4">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            className="border-amber-400 bg-amber-300 text-amber-950 hover:bg-amber-400"
            onClick={() => void save()}
            disabled={saving || (mode === 'new' ? !title.trim() : mode === 'existing' && !selectedTask)}
          >
            {saving ? 'Saving…' : mode === 'chill' ? 'Log as Break' : 'Assign time'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
