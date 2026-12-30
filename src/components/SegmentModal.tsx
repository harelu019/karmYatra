import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock3, Layers3, Hash, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
import type { HabitDefinition, HabitSchedule, HabitType, NewTimeSegment, TimeSegment } from '../types/habits';
import type { BlockTaskLinkChange } from '@/utils/blockTaskLinks';
import type { SegmentTask } from '../types/tasks';
import type { Goal } from '../types/goals';
import { SchedulePicker } from './SchedulePicker';
import { HabitIcon, HabitIconPicker } from './habits/HabitIcon';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { collectTaskHierarchy } from '@/utils/taskLists';

interface SegmentModalProps {
  isOpen: boolean;
  segment?: TimeSegment | null;
  onSave: (segment: NewTimeSegment, links?: BlockTaskLinkChange[]) => Promise<void>;
  onUpdate?: (id: string, updates: Partial<TimeSegment>, links?: BlockTaskLinkChange[]) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  availableHabits?: HabitDefinition[];
  availableGoals?: Goal[];
  availableTasks?: SegmentTask[];
  onClose: () => void;
  title?: string;
  description?: string;
  createLabel?: string;
}

function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function createHabitId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `habit_${crypto.randomUUID()}`;
  }
  return `habit_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function cleanHabit(habit: HabitDefinition): HabitDefinition | null {
  const name = habit.name.trim();
  if (!name) return null;
  return {
    ...habit,
    name,
    targetAtLeast: habit.type === 'numerical' ? Math.max(0, habit.targetAtLeast ?? 1) : undefined,
    targetAtMost: habit.type === 'numerical' ? Math.max(habit.targetAtLeast ?? 1, habit.targetAtMost ?? habit.targetAtLeast ?? 1) : undefined,
    skipDays: habit.allowSkipDays ? habit.skipDays ?? [] : [],
  };
}

export function SegmentModal({
  isOpen,
  segment,
  onSave,
  onUpdate,
  onDelete,
  availableHabits = [],
  availableGoals = [],
  availableTasks,
  onClose,
  title,
  description = 'Set the name, time, and optional notes or links.',
  createLabel = 'Create',
}: SegmentModalProps) {
  const isEditMode = Boolean(segment);
  const isLoggedEvent = Boolean(segment?.isLogged);
  const [name, setName] = useState('');
  const [startTime, setStartTime] = useState('06:00');
  const [endTime, setEndTime] = useState('07:00');
  const [habits, setHabits] = useState<HabitDefinition[]>([]);
  const [goalIds, setGoalIds] = useState<string[]>([]);
  const [step, setStep] = useState<1 | 2>(1);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const stepBody = useRef<HTMLDivElement>(null);
  function goToStep(next: 1 | 2) {
    setStep(next);
    if (stepBody.current) stepBody.current.scrollTop = 0;
    requestAnimationFrame(() => stepHeading.current?.focus({ preventScroll: true }));
  }
  const [linkHabits, setLinkHabits] = useState(false);
  const [linkGoals, setLinkGoals] = useState(false);
  const [habitQuery, setHabitQuery] = useState('');
  const [goalQuery, setGoalQuery] = useState('');
  const [showTaskPicker, setShowTaskPicker] = useState(isEditMode);
  const [taskQuery, setTaskQuery] = useState('');
  const [taskChanges, setTaskChanges] = useState<Record<string, BlockTaskLinkChange>>({});
  const eligibleTasks = availableTasks?.filter(task => !task.deletedAt && !task.isInbox && task.status !== 'dropped') ?? [];
  const existingLink = (task: SegmentTask) => Boolean(segment && task.segmentId === segment.id);
  const isTaskSelected = (task: SegmentTask) => taskChanges[task.id]?.linked ?? existingLink(task);
  const hasLinkStep = linkHabits || linkGoals || showTaskPicker && Boolean(availableTasks);
  const [creatingHabit, setCreatingHabit] = useState(false);
  const [eventDescription, setEventDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [newHabitName, setNewHabitName] = useState('');
  const [newHabitIcon, setNewHabitIcon] = useState('Sparkles');
  const [newHabitTrackStreaks, setNewHabitTrackStreaks] = useState(true);
  const [newHabitShowInHeader, setNewHabitShowInHeader] = useState(false);
  const [newHabitType, setNewHabitType] = useState<HabitType>('checkmark');
  const [newHabitUnit, setNewHabitUnit] = useState('');
  const [newHabitTargetAtLeast, setNewHabitTargetAtLeast] = useState(1);
  const [newHabitTargetAtMost, setNewHabitTargetAtMost] = useState(1);
  const [newHabitSchedule, setNewHabitSchedule] = useState<HabitSchedule>({ type: 'daily' });
  const [newHabitAllowSkipDays, setNewHabitAllowSkipDays] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    if (segment) {
      setName(segment.name);
      setStartTime(segment.startTime);
      setEndTime(segment.endTime);
      setHabits(segment.habits);
      setGoalIds(segment.goalIds ?? []);
      setLinkHabits(segment.habits.length > 0);
      setLinkGoals(Boolean(segment.goalIds?.length));
      setEventDescription(segment.description ?? '');
      setNotes(segment.notes ?? '');
    } else {
      setName('');
      setStartTime('06:00');
      setEndTime('07:00');
      setHabits([]);
      setGoalIds([]);
      setLinkHabits(false);
      setLinkGoals(false);
      setEventDescription('');
      setNotes('');
    }
    setNewHabitName('');
    setStep(1);
    setHabitQuery('');
    setGoalQuery('');
    setTaskQuery('');
    setTaskChanges({});
    setShowTaskPicker(Boolean(segment));
    setCreatingHabit(false);
    setNewHabitType('checkmark');
    setNewHabitUnit('');
    setNewHabitTargetAtLeast(1);
    setNewHabitTargetAtMost(1);
    setNewHabitSchedule({ type: 'daily' });
    setNewHabitAllowSkipDays(false);
    setError('');
  }, [isOpen, segment]);

  function validate(): string | null {
    if (!name.trim()) return 'Segment name is required.';
    if (name.trim().length > 60) return 'Segment name must be 60 characters or less.';
    if (!isValidTime(startTime) || !isValidTime(endTime)) {
      return 'Use a valid start and end time.';
    }
    if (timeToMinutes(endTime) === timeToMinutes(startTime)) {
      return 'Start and end time cannot be the same.';
    }
    return null;
  }

  // An end time earlier than the start time means the block runs past midnight —
  // treated automatically as "ends tomorrow", no separate toggle needed.
  const endsNextDay = isValidTime(startTime) && isValidTime(endTime) && timeToMinutes(endTime) < timeToMinutes(startTime);

  /**
   * Moving the start time shifts the end time by the same amount, so the segment's duration
   * stays exactly what it was — dragging the start later no longer silently shortens the block.
   * A user who actually wants a shorter/longer block edits the End field directly instead.
   */
  function handleStartTimeChange(nextStartTime: string) {
    if (!isValidTime(nextStartTime) || !isValidTime(startTime) || !isValidTime(endTime)) {
      setStartTime(nextStartTime);
      return;
    }
    const previousDuration =
      (timeToMinutes(endTime) - timeToMinutes(startTime) + 24 * 60) % (24 * 60);
    // A same-instant start/end (0 duration, e.g. right after opening a fresh modal) has
    // nothing meaningful to preserve — just move the start and leave the end alone.
    if (previousDuration === 0) {
      setStartTime(nextStartTime);
      return;
    }
    const nextEndMinutes = (timeToMinutes(nextStartTime) + previousDuration) % (24 * 60);
    const h = Math.floor(nextEndMinutes / 60);
    const m = nextEndMinutes % 60;
    setStartTime(nextStartTime);
    setEndTime(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }

  function toggleHabit(habit: HabitDefinition) {
    setHabits((current) => {
      const exists = current.some((item) => item.id === habit.id);
      if (exists) return current.filter((item) => item.id !== habit.id);
      return [
        ...current,
        habit,
      ];
    });
  }

  function addSegmentOnlyHabit() {
    const habitName = newHabitName.trim();
    if (!habitName) return;

    const nextHabit: HabitDefinition = {
      id: createHabitId(),
      name: habitName,
      type: newHabitType,
      icon: newHabitIcon,
      trackStreaks: newHabitTrackStreaks,
      showInHeader: newHabitShowInHeader,
      unit: newHabitType === 'numerical' ? newHabitUnit.trim() || undefined : undefined,
      targetAtLeast: newHabitType === 'numerical' ? Math.max(0, newHabitTargetAtLeast) : undefined,
      targetAtMost:
        newHabitType === 'numerical'
          ? Math.max(newHabitTargetAtLeast, newHabitTargetAtMost)
          : undefined,
      allowSkipDays: newHabitAllowSkipDays,
      skipDays: [],
      schedule: newHabitSchedule,
      archivedAt: null,
      createdAt: new Date().toISOString(),
    };

    setHabits((current) => [...current, nextHabit]);
    setNewHabitName('');
    setNewHabitIcon('Sparkles');
    setNewHabitTrackStreaks(true);
    setNewHabitShowInHeader(false);
    setNewHabitType('checkmark');
    setNewHabitUnit('');
    setNewHabitTargetAtLeast(1);
    setNewHabitTargetAtMost(1);
    setNewHabitSchedule({ type: 'daily' });
    setNewHabitAllowSkipDays(false);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    if (step === 1 && hasLinkStep && !isLoggedEvent) {
      setError('');
      goToStep(2);
      return;
    }

    setSaving(true);
    setError('');
    const cleanedHabits = habits
      .map(cleanHabit)
      .filter((habit): habit is HabitDefinition => Boolean(habit));

    // Only touched links and linked names changed by this edit are written.
    const links = [
      ...Object.values(taskChanges).filter(change => change.linked !== Boolean(segment && change.previousBlockId === segment.id)),
      ...eligibleTasks.filter(task => segment && name.trim() !== segment.name && existingLink(task) && taskChanges[task.id]?.linked !== false)
        .map(task => ({ taskId: task.id, previousBlockId: task.segmentId, linked: true })),
    ];

    try {
      if (isEditMode && segment) {
        if (!onUpdate) throw new Error('This segment cannot be updated here.');
        await onUpdate(segment.id, {
          name: name.trim(),
          startTime,
          endTime,
          endsNextDay,
          habits: linkHabits ? cleanedHabits : [],
          goalIds: linkGoals ? goalIds : [],
          ...(isLoggedEvent ? { description: eventDescription.trim() } : {}),
          notes: notes.trim(),
        }, links);
      } else {
        await onSave({
          name: name.trim(),
          startTime,
          endTime,
          ...(endsNextDay ? { endsNextDay: true } : {}),
          habits: linkHabits ? cleanedHabits : [],
          goalIds: linkGoals ? goalIds : [],
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }, links);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save segment.');
    } finally {
      setSaving(false);
    }
  }

  function handleDelete() {
    if (!segment || !onDelete) return;
    setConfirmDeleteOpen(true);
  }

  async function confirmDeleteSegment() {
    if (!segment || !onDelete) return;
    setConfirmDeleteOpen(false);
    setDeleting(true);
    setError('');
    try {
      await onDelete(segment.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete segment.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <ResponsivePopup.Root
        open={isOpen}
        onOpenChange={(next) => {
          if (!next && !saving && !deleting && !confirmDeleteOpen) onClose();
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (saving || deleting || confirmDeleteOpen) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (saving || deleting || confirmDeleteOpen) event.preventDefault();
            }}
            className="z-50 items-end p-0 sm:items-center sm:p-5"
          >
            <div className="ui-presence-surface app-popup-surface flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-border bg-popover pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0 lg:max-w-3xl">
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Sticky Header */}
              <ResponsivePopup.Header className="flex items-start gap-3 border-b border-border bg-popover px-5 py-4 sm:px-6">
                <span className="mt-1 grid size-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary" aria-hidden="true"><Layers3 className="size-4" /></span>
                <div className="min-w-0 flex-1">
                  <ResponsivePopup.Title ref={stepHeading} tabIndex={-1} className="font-serif text-xl font-semibold text-foreground outline-none">
                    {title ?? (isLoggedEvent ? 'Edit Logged Event' : isEditMode ? 'Edit daily block' : 'New daily block')}
                  </ResponsivePopup.Title>
                  <p className="mt-0.5 text-[11px] text-muted-foreground lg:mt-1.5 lg:text-sm">
                    {isLoggedEvent ? 'Update the name, time, or description of this logged event.' : step === 1 ? `Step 1 · ${description}` : 'Step 2 · Choose what to link'}
                  </p>
                  {!isLoggedEvent && hasLinkStep && <ol aria-label="Block editor progress" className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <li aria-current={step === 1 ? 'step' : undefined} className={step === 1 ? 'rounded-md bg-primary/10 px-2 py-1 font-semibold text-primary' : 'px-2 text-muted-foreground'}>1 · Details</li>
                    <li aria-current={step === 2 ? 'step' : undefined} className={step === 2 ? 'rounded-md bg-primary/10 px-2 py-1 font-semibold text-primary' : 'px-2 text-muted-foreground'}>2 · Links</li>
                  </ol>}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving || deleting}
                  aria-label="Close modal"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:h-9 lg:w-9"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </ResponsivePopup.Header>

              {/* Scrollable Body */}
              <div ref={stepBody} className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                <div key={step} className="ui-enter-fade flex min-w-0 flex-col gap-4">
                {error && (
                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-500 lg:col-span-2">
                    {error}
                  </div>
                )}

                {step === 1 && <div className="flex flex-col gap-4 lg:gap-5">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="segment-name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Block name
                  </label>
                  <input
                    id="segment-name"
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={60}
                    placeholder="Morning routine"
                    className="h-11 rounded-xl border border-border bg-muted/50 px-4 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="segment-start" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Start
                    </label>
                    <input
                      id="segment-start"
                      type="time"
                      value={startTime}
                      onChange={(event) => handleStartTimeChange(event.target.value)}
                      className="h-11 rounded-xl border border-border bg-muted/50 px-3 text-[15px] text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="segment-end" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      End
                    </label>
                    <input
                      id="segment-end"
                      type="time"
                      value={endTime}
                      onChange={(event) => setEndTime(event.target.value)}
                      className="h-11 rounded-xl border border-border bg-muted/50 px-3 text-[15px] text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
                {isValidTime(startTime) && isValidTime(endTime) && startTime !== endTime && (
                  <p className="flex items-center gap-1.5 rounded-lg bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                    <Clock3 className="size-3.5 text-primary" aria-hidden="true" />
                    {timeToMinutes(endTime) - timeToMinutes(startTime) + (endsNextDay ? 1440 : 0)} min
                    {endsNextDay ? ' · Ends tomorrow' : ''}
                  </p>
                )}

                {!isLoggedEvent && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="segment-notes" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Notes
                      </label>
                      <span className="shrink-0 text-[10px] font-semibold tabular-nums text-muted-foreground/70">
                        {notes.length}/500
                      </span>
                    </div>
                    <textarea
                      id="segment-notes"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value.slice(0, 500))}
                      placeholder="Plans, reminders, or context for this block (optional)"
                      rows={3}
                      maxLength={500}
                      className="resize-none rounded-xl border border-dashed border-border bg-muted/40 px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                )}
                {!isLoggedEvent && <fieldset className="flex flex-wrap gap-2 rounded-xl border border-border bg-muted/20 p-3">
                  <legend className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Choose what to link · optional</legend>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-primary/10 focus-within:ring-2 focus-within:ring-ring"><input type="checkbox" checked={linkHabits} onChange={(event) => setLinkHabits(event.target.checked)} className="accent-primary" /> Habits</label>
                  {availableTasks && <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-primary/10 focus-within:ring-2 focus-within:ring-ring"><input type="checkbox" checked={showTaskPicker} onChange={(event) => setShowTaskPicker(event.target.checked)} className="accent-primary" /> Tasks</label>}
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-primary/10 focus-within:ring-2 focus-within:ring-ring"><input type="checkbox" checked={linkGoals} onChange={(event) => setLinkGoals(event.target.checked)} className="accent-primary" /> Goals</label>
                </fieldset>}
                </div>}

                {step === 2 && (isLoggedEvent ? (
                  <div className="flex flex-col gap-2">
                    <label htmlFor="segment-description" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Description
                    </label>
                    <textarea
                      id="segment-description"
                      value={eventDescription}
                      onChange={(event) => setEventDescription(event.target.value.slice(0, 240))}
                      placeholder="Short note for reference (optional)"
                      rows={3}
                      maxLength={240}
                      className="resize-none rounded-xl border border-dashed border-border bg-muted/40 px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-muted-foreground">
                        Logged events don't track habits — this note is just for your own reference.
                      </p>
                      <span className="shrink-0 text-[10px] font-semibold tabular-nums text-muted-foreground/70">
                        {eventDescription.length}/240
                      </span>
                    </div>
                  </div>
                ) : (
                <div className="flex flex-col gap-2">
                  {availableTasks && showTaskPicker && <section className="space-y-2 rounded-xl border border-border/60 p-3">
                    <label htmlFor="segment-task-search" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Tasks · {eligibleTasks.filter(isTaskSelected).length} linked
                    </label>
                    <p className="text-xs text-muted-foreground">Select existing tasks on this date. Linked tasks are highlighted on Today while this block is active.</p>
                    <input id="segment-task-search" value={taskQuery} onChange={event => setTaskQuery(event.target.value)}
                      placeholder="Search this day's tasks" className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm" />
                    <div className="max-h-52 space-y-1 overflow-y-auto overscroll-contain">
                      {(() => {
                        const query = taskQuery.trim().toLowerCase();
                        const eligibleHierarchy = collectTaskHierarchy(eligibleTasks);
                        const eligibleIdSet = new Set(eligibleTasks.map((t) => t.id));
                        const rootEligible = eligibleTasks
                          .filter((task) => !task.parentTaskId || !eligibleIdSet.has(task.parentTaskId))
                          .sort((a, b) => Number(existingLink(b)) - Number(existingLink(a)));
                        const filteredRoots = rootEligible.filter((root) => {
                          if (!query) return true;
                          if (root.title.toLowerCase().includes(query)) return true;
                          return (eligibleHierarchy.childrenByParentId.get(root.id) ?? []).some((child) =>
                            child.title.toLowerCase().includes(query),
                          );
                        });

                        if (filteredRoots.length === 0) {
                          return (
                            <p className="px-2 py-3 text-xs text-muted-foreground">
                              {eligibleTasks.length ? 'No matching tasks.' : 'No tasks on this date yet.'}
                            </p>
                          );
                        }

                        const renderEligibleRow = (task: SegmentTask, childrenToPropagate: readonly SegmentTask[], isChild = false) => (
                          <label
                            key={task.id}
                            className={`flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border/60 px-3 py-2 text-sm hover:bg-muted/40 has-[:checked]:border-primary/40 has-[:checked]:bg-primary/10 focus-within:ring-2 focus-within:ring-ring ${
                              isChild ? 'ml-5 border-l-2 border-l-primary/35 py-1.5 text-xs' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isTaskSelected(task)}
                              className="shrink-0 accent-primary"
                              onChange={event => {
                                const linked = event.target.checked;
                                setTaskChanges(previous => {
                                  const next = {
                                    ...previous,
                                    [task.id]: { taskId: task.id, previousBlockId: previous[task.id]?.previousBlockId ?? task.segmentId ?? '', linked },
                                  };
                                  for (const child of childrenToPropagate) {
                                    next[child.id] = {
                                      taskId: child.id,
                                      previousBlockId: previous[child.id]?.previousBlockId ?? child.segmentId ?? '',
                                      linked,
                                    };
                                  }
                                  return next;
                                });
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="break-words font-medium">{task.title}</span>
                                {isChild && (
                                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                    Subtask
                                  </span>
                                )}
                              </span>
                              {task.segmentId && !existingLink(task) && (
                                <span className="block truncate text-xs text-muted-foreground">
                                  Linked to {task.segmentName || 'another block'} · selecting moves the link
                                </span>
                              )}
                            </span>
                            {task.status === 'finished' && <span className="text-xs text-muted-foreground">Done</span>}
                          </label>
                        );

                        return filteredRoots.flatMap((root) => {
                          const allChildren = eligibleHierarchy.childrenByParentId.get(root.id) ?? [];
                          const rootMatches = !query || root.title.toLowerCase().includes(query);
                          const visibleChildren = rootMatches
                            ? allChildren
                            : allChildren.filter((child) => child.title.toLowerCase().includes(query));
                          return [
                            renderEligibleRow(root, allChildren, false),
                            ...visibleChildren.map((child) => renderEligibleRow(child, [], true)),
                          ];
                        });
                      })()}
                    </div>
                  </section>}
                  {linkGoals && <section className="space-y-2 rounded-xl border border-border/60 p-3">
                    <label htmlFor="segment-goal-search" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Goals · {goalIds.length} selected</label>
                    <input id="segment-goal-search" value={goalQuery} onChange={(event) => setGoalQuery(event.target.value)} placeholder="Search goals" className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm" />
                    <div className="max-h-48 space-y-1 overflow-y-auto overscroll-contain">
                      {availableGoals.filter((goal) => (goal.status === 'active' || goalIds.includes(goal.id)) && goal.title.toLowerCase().includes(goalQuery.toLowerCase())).sort((a, b) => Number(Boolean(segment?.goalIds?.includes(b.id))) - Number(Boolean(segment?.goalIds?.includes(a.id)))).map((goal) => <label key={goal.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/50 p-2 text-sm"><input type="checkbox" checked={goalIds.includes(goal.id)} onChange={() => setGoalIds((ids) => ids.includes(goal.id) ? ids.filter((id) => id !== goal.id) : [...ids, goal.id])} className="shrink-0 accent-primary" /><span className="min-w-0 truncate">{goal.title}</span></label>)}
                    </div>
                  </section>}
                  {linkHabits && <>
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Habits
                    </label>
                    <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                      {habits.length} selected
                    </span>
                  </div>
                  <input value={habitQuery} onChange={(event) => setHabitQuery(event.target.value)} placeholder="Search habits" aria-label="Search habits" className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm" />

                  <button type="button" onClick={() => setCreatingHabit((value) => !value)} aria-expanded={creatingHabit} className="self-start rounded-lg border border-border px-3 py-2 text-xs font-semibold text-primary">{creatingHabit ? 'Hide new habit form' : 'Create a habit for this segment'}</button>
                  {creatingHabit && <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 lg:p-5">
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newHabitName}
                          onChange={(event) => setNewHabitName(event.target.value)}
                          placeholder="Add a habit only for this block"
                          className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                        />
                        <button
                          type="button"
                          onClick={addSegmentOnlyHabit}
                          disabled={!newHabitName.trim()}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
                          aria-label="Add segment-only habit"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {(['checkmark', 'numerical'] as HabitType[]).map((item) => (
                          <button
                            key={item}
                            type="button"
                            onClick={() => setNewHabitType(item)}
                            className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold capitalize transition-colors ${
                              newHabitType === item
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-background/65 text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {item === 'numerical' && <Hash className="h-3 w-3" />}
                            {item}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2 rounded-lg border border-border/50 bg-background/45 p-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Habit icon</p>
                        <HabitIconPicker value={newHabitIcon} onChange={setNewHabitIcon} />
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/45 px-3 py-2.5">
                          <span className="text-xs font-semibold text-foreground">Track streaks</span>
                          <input type="checkbox" checked={newHabitTrackStreaks} onChange={(event) => setNewHabitTrackStreaks(event.target.checked)} className="h-4 w-4 shrink-0 accent-primary" />
                        </label>
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/45 px-3 py-2.5">
                          <span className="text-xs font-semibold text-foreground">Show in site header</span>
                          <input type="checkbox" checked={newHabitShowInHeader} onChange={(event) => setNewHabitShowInHeader(event.target.checked)} className="h-4 w-4 shrink-0 accent-primary" />
                        </label>
                      </div>

                      {newHabitType === 'numerical' && (
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            min={0}
                            value={newHabitTargetAtLeast}
                            onChange={(event) => setNewHabitTargetAtLeast(Number(event.target.value))}
                            aria-label="Segment habit at least target"
                            className="h-9 rounded-lg border border-border bg-background/70 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                          <input
                            type="number"
                            min={0}
                            value={newHabitTargetAtMost}
                            onChange={(event) => setNewHabitTargetAtMost(Number(event.target.value))}
                            aria-label="Segment habit at most target"
                            className="h-9 rounded-lg border border-border bg-background/70 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                          <input
                            type="text"
                            value={newHabitUnit}
                            onChange={(event) => setNewHabitUnit(event.target.value)}
                            placeholder="Unit, e.g. pages"
                            className="col-span-2 h-9 rounded-lg border border-border bg-background/70 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
                          />
                        </div>
                      )}

                      <div className="rounded-lg border border-border/50 bg-background/45 p-2.5">
                        <SchedulePicker schedule={newHabitSchedule} onChange={setNewHabitSchedule} />
                      </div>

                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/45 px-3 py-2">
                        <span className="text-xs font-bold text-foreground">Allow skip days</span>
                        <input
                          type="checkbox"
                          checked={newHabitAllowSkipDays}
                          onChange={(event) => setNewHabitAllowSkipDays(event.target.checked)}
                          className="h-4 w-4 accent-primary"
                        />
                      </label>
                    </div>
                  </div>}

                  {habits.length > 0 && (
                    <div className="rounded-xl border border-border/60 bg-background/35 p-2.5">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                        Selected in this block
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {habits.map((habit) => (
                          <button
                            key={habit.id}
                            type="button"
                            onClick={() => setHabits((current) => current.filter((item) => item.id !== habit.id))}
                            className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-background/70 px-2.5 py-1 text-[11px] font-bold text-foreground transition-colors hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-500"
                            aria-label={`Remove ${habit.name} from this block`}
                          >
                            <HabitIcon name={habit.icon} className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{habit.name}</span>
                            {habit.type === 'numerical' && habit.unit && (
                              <span className="shrink-0 text-muted-foreground group-hover:text-rose-500">
                                {habit.unit}
                              </span>
                            )}
                            <X className="h-3 w-3 shrink-0 opacity-60" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {availableHabits.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                      No reusable habits yet. Create one above for this block, or add reusable habits from the Tracker tab.
                    </p>
                  ) : (
                    <div className="grid max-h-64 gap-2 overflow-y-auto overscroll-contain lg:grid-cols-2 lg:gap-3 xl:grid-cols-3">
                      {availableHabits.filter((habit) => !habit.archivedAt && habit.name.toLowerCase().includes(habitQuery.toLowerCase())).sort((a, b) => Number(Boolean(segment?.habits.some(item => item.id === b.id))) - Number(Boolean(segment?.habits.some(item => item.id === a.id)))).map((habit) => {
                        const selected = habits.some((item) => item.id === habit.id);
                        return (
                          <button
                            key={habit.id}
                            type="button"
                            onClick={() => toggleHabit(habit)}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              selected
                                ? 'border-primary/45 bg-primary/10'
                                : 'border-border/60 bg-background/45 hover:bg-muted/60'
                            }`}
                          >
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                              }`}
                            >
                              {selected && <CheckCircle2 className="h-3.5 w-3.5" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-foreground">{habit.name}</span>
                              <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold capitalize text-muted-foreground">
                                {habit.type === 'numerical' && <Hash className="h-3 w-3" />}
                                {habit.type === 'numerical'
                                  ? `Numerical - at least ${habit.targetAtLeast ?? 0}${habit.unit ? ` ${habit.unit}` : ''}, at most ${habit.targetAtMost ?? 0}${habit.unit ? ` ${habit.unit}` : ''}`
                                  : 'Checkmark'}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  </>}
                </div>
                ))}
                </div>
              </div>

            {/* Sticky Footer */}
            <div className="shrink-0 flex items-center gap-3 border-t border-border px-5 py-3.5 lg:px-10 lg:py-4 bg-popover/95 justify-end">
              {isEditMode && onDelete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving || deleting}
                  aria-label="Delete segment"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 text-rose-500 transition-colors hover:bg-rose-500/10 disabled:opacity-50 mr-auto"
                >
                  {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                disabled={saving || deleting}
                className="h-11 px-5 rounded-xl border border-border text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              {step === 2 && <button type="button" onClick={() => goToStep(1)} className="h-11 rounded-xl border border-border px-4 text-xs font-bold">Back</button>}
              <button
                type="submit"
                disabled={saving || deleting}
                className="flex h-11 px-6 items-center justify-center gap-1.5 rounded-xl bg-primary text-xs font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-colors hover:bg-primary/95 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isEditMode ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {step === 1 && hasLinkStep ? 'Next: link items' : isEditMode ? 'Update' : createLabel}
              </button>
            </div>
          </form>
            </div>
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>
      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete this time segment?"
        description={segment ? `"${segment.name}" and its schedule block links will be removed.` : undefined}
        confirmLabel="Delete"
        destructive
        onConfirm={confirmDeleteSegment}
      />
    </>
  );
}
