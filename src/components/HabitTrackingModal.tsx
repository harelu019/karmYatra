import type { TaskStatus } from '@/types/tasks';
import type { BlockTrackingTask } from '@/utils/blockTrackingTasks';
import { collectTaskHierarchy } from '@/utils/taskLists';
import { useCategories } from '@/hooks/useCategories';
import { validScheduleColor } from '@/components/schedule/calendarColors';
import { toast } from '@/lib/toast';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useEffect, useRef, useState } from 'react';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
import { Check, Hash, Minus, NotebookPen, SkipForward, Timer, X } from 'lucide-react';
import type { HabitDefinition, HabitHistory, HabitState } from '../types/habits';
import { isScheduledOnDate } from '../utils/habitSchedule';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { getHabitTargetBounds, getHabitTargetLabel, isHabitTargetMet } from '../utils/habitTargets';
import { HabitIcon } from './habits/HabitIcon';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';
import { CompletionCheckbox, CompletionTitle } from '@/components/ui/CompletionControls';

interface HabitTrackingModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  habits: HabitDefinition[];
  historyLogs?: HabitHistory;
  dateId?: string;
  onUpdateState: (habitId: string, state: HabitState) => Promise<void>;
  onClose: () => void;
  /** Current notes for the segment being tracked. Omit entirely (e.g. for all-day tracking) to hide the Notes section. */
  notes?: string;
  onUpdateNotes?: (notes: string) => Promise<void>;
  tasks?: readonly BlockTrackingTask[];
  onUpdateTaskStatus?: (taskId: string, status: TaskStatus) => Promise<void>;
}

function getHabitState(habit: HabitDefinition, historyLogs: HabitHistory | undefined, dateId: string): HabitState {
  return historyLogs?.[habit.id]?.[dateId] ?? { status: 'pending' };
}

function getProgressTone(habit: HabitDefinition, state: HabitState): string {
  if (state.status === 'skipped') return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300';
  if (habit.type === 'checkmark') {
    return state.status === 'finished'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
      : 'border-border bg-background/45 text-muted-foreground';
  }

  const value = state.value ?? 0;
  const { max } = getHabitTargetBounds(habit);
  if (isHabitTargetMet(habit, value)) {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300';
  }
  if (max !== undefined && value > max) {
    return 'border-rose-500/30 bg-rose-500/10 text-rose-500';
  }
  return 'border-border bg-background/45 text-muted-foreground';
}

function getNumericalStatus(habit: HabitDefinition, value: number): HabitState {
  return { status: isHabitTargetMet(habit, value) ? 'finished' : 'pending', value };
}

function NotesSection({
  notes,
  onUpdateNotes,
}: {
  notes: string;
  onUpdateNotes: (notes: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(notes);
  const [saving, setSaving] = useState(false);
  const latestRef = useRef({ draft, notes, onUpdateNotes });
  latestRef.current = { draft, notes, onUpdateNotes };

  // Keep the draft in sync if the underlying notes change from outside (e.g. switching
  // which segment is being tracked while the modal instance is reused).
  useEffect(() => {
    setDraft(notes);
  }, [notes]);

  // Closing the modal (backdrop click, X button, Escape) unmounts this section immediately
  // without firing the textarea's onBlur, so an in-progress edit would otherwise be silently
  // lost. Flush any unsaved change on unmount as a safety net. Reads from a ref (kept fresh
  // every render) rather than the effect's own closure, since an empty dep array would
  // otherwise only ever see the first render's values.
  useEffect(() => {
    return () => {
      const { draft: latestDraft, notes: latestNotes, onUpdateNotes: latestOnUpdateNotes } = latestRef.current;
      const trimmed = latestDraft.trim();
      if (trimmed !== latestNotes.trim()) {
        void latestOnUpdateNotes(trimmed).catch(() => toast.error('Could not save block notes.'));
      }
    };
  }, []);

  async function commit() {
    const trimmed = draft.trim();
    if (trimmed === notes.trim()) return;
    setSaving(true);
    try {
      await onUpdateNotes(trimmed);
    } catch {
      toast.error('Could not save block notes. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-border/60 bg-background/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-primary/80">
          <NotebookPen className="h-3.5 w-3.5" />
          Notes
        </div>
        {saving && (
          <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-primary/40 border-t-primary" />
        )}
      </div>
      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value.slice(0, 500))}
        onBlur={commit}
        placeholder="Plans, reminders, or context for this block (optional)"
        rows={3}
        maxLength={500}
        className="resize-none rounded-xl border border-dashed border-border bg-background/45 px-3 py-2 text-sm text-foreground outline-none ui-control placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
      />
    </div>
  );
}

function BlockTaskChecklist({ tasks, onUpdate }: {
  tasks: readonly BlockTrackingTask[];
  onUpdate: (id: string, status: TaskStatus) => Promise<void>;
}) {
  const { categories } = useCategories();
  const inFlight = useRef(new Set<string>());
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  async function update(id: string, status: TaskStatus) {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setSaving(new Set(inFlight.current));
    try { await onUpdate(id, status); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not update this task.'); }
    finally { inFlight.current.delete(id); setSaving(new Set(inFlight.current)); }
  }
  const taskList = tasks.map((entry) => entry.task);
  const entryById = new Map(tasks.map((entry) => [entry.task.id, entry]));
  const hierarchy = collectTaskHierarchy(taskList);
  const rootEntries = tasks.filter(
    ({ task }) => !task.parentTaskId || !entryById.has(task.parentTaskId),
  );

  const renderChecklistRow = (entry: BlockTrackingTask, isChild = false) => {
    const { task, reason } = entry;
    const done = task.status === 'finished';
    const dropped = task.status === 'dropped';
    const color = validScheduleColor(categories.find(category => category.id === task.categoryId)?.color);
    return (
      <div
        className={`flex min-w-0 items-center gap-2 rounded-xl border border-border bg-card ${
          isChild ? 'p-2 text-xs' : 'p-2.5'
        }`}
      >
        <CompletionCheckbox
          checked={done}
          fixedSizeClass={isChild ? 'size-5' : 'size-6'}
          label={`${done ? 'Reopen' : dropped ? 'Restore' : 'Complete'} ${task.title}`}
          disabled={saving.has(task.id)}
          className="disabled:opacity-50"
          onClick={(e) => {
            const willFinish = !done && !dropped;
            if (willFinish) {
              fireConfettiAtElement(e.currentTarget);
              playCompletionChime();
            }
            void update(task.id, willFinish ? 'finished' : 'pending');
          }}
        />
        <div className="min-w-0 flex-1">
          <CompletionTitle
            completed={done || dropped}
            interactive={false}
            className={`break-words font-medium ${isChild ? 'text-xs' : 'text-sm'}`}
          >
            {task.title}
          </CompletionTitle>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
            {color && <span className="size-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />}
            {reason === 'linked' ? 'Linked' : 'Scheduled overlap'}
            {task.scheduledTime ? ` · ${task.scheduledTime}` : ''}
            {dropped ? ' · Dropped' : ''}
          </p>
        </div>
      </div>
    );
  };

  return <section aria-label="Block tasks" className="mb-4 space-y-2 rounded-2xl border border-border bg-background/30 p-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-xs font-bold uppercase tracking-wider">Tasks</h3>
      <span className="text-xs text-muted-foreground">{tasks.filter(({ task }) => task.status === 'finished').length} / {tasks.length} done</span>
    </div>
    {!tasks.length && <p className="text-xs text-muted-foreground">Link a task or schedule it during this block to see it here.</p>}
    {rootEntries.map((entry) => {
      const childTasks = hierarchy.childrenByParentId.get(entry.task.id) ?? [];
      if (childTasks.length === 0) {
        return <div key={entry.task.id}>{renderChecklistRow(entry, false)}</div>;
      }
      return (
        <div key={entry.task.id} className="space-y-1.5">
          {renderChecklistRow(entry, false)}
          <div
            aria-label={`Subtasks for ${entry.task.title}`}
            className="ml-4 space-y-1.5 border-l-2 border-border/60 pl-2.5"
          >
            {childTasks.map((child) => {
              const childEntry = entryById.get(child.id) ?? { task: child, reason: 'linked' as const };
              return <div key={child.id}>{renderChecklistRow(childEntry, true)}</div>;
            })}
          </div>
        </div>
      );
    })}
  </section>;
}

export function HabitTrackingModal({
  isOpen,
  title,
  subtitle,
  habits,
  historyLogs,
  dateId: requestedDateId,
  onUpdateState,
  onClose,
  notes,
  onUpdateNotes,
  tasks,
  onUpdateTaskStatus,
}: HabitTrackingModalProps) {
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const dateId = requestedDateId ?? todayId;
  const completion = useSmoothCompletion(`${dateId}-${isOpen}`);
  const activeHabits = habits.filter((habit) => !habit.archivedAt);
  const scheduleDate = new Date(`${dateId}T00:00:00`);
  const scheduledHabits = activeHabits.filter((habit) => isScheduledOnDate(habit, scheduleDate));
  const unscheduledHabits = activeHabits.filter((habit) => !isScheduledOnDate(habit, scheduleDate));
  const closeButton = useRef<HTMLButtonElement>(null);
  const showNotesSection = notes !== undefined && Boolean(onUpdateNotes);

  return (
    <ResponsivePopup.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsivePopup.Portal>
        <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
        <ResponsivePopup.Content
          popupLayout="stage"
          aria-label={title}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            closeButton.current?.focus({ preventScroll: true });
          }}
          className="z-50 items-end p-0 sm:items-center sm:p-5"
        >
          <div className="ui-presence-surface app-popup-surface flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-border bg-popover pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[86dvh] sm:rounded-2xl sm:pb-0">
            <ResponsivePopup.Header className="flex items-start justify-between gap-3 border-b border-border px-4 py-4">
              <div className="min-w-0">
                <ResponsivePopup.Title className="truncate text-base font-bold text-foreground">{title}</ResponsivePopup.Title>
                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
              </div>
              <button
                ref={closeButton}
                type="button"
                onClick={onClose}
                aria-label="Close block tracker"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </ResponsivePopup.Header>

            <ResponsivePopup.Body className="px-4 py-4">
              {showNotesSection && (
                <NotesSection notes={notes ?? ''} onUpdateNotes={onUpdateNotes!} />
              )}

              {tasks && onUpdateTaskStatus && <BlockTaskChecklist tasks={tasks} onUpdate={onUpdateTaskStatus} />}

              {activeHabits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                  No habits assigned here yet.
                </p>
              ) : (
                <>
                  {scheduledHabits.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                      Nothing scheduled for this day.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {scheduledHabits.map((habit) => {
                        const state = getHabitState(habit, historyLogs, dateId);
                        const isDone = state.status === 'finished' || completion.isCompleting(habit.id);
                        const isSkipped = state.status === 'skipped';
                        const currentValue = state.value ?? 0;

                        return (
                          <article
                            data-completing={completion.isCompleting(habit.id)}
                            key={habit.id}
                            className={`rounded-2xl border p-3 ui-control ${getProgressTone(habit, state)}`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="truncate text-sm font-bold">
                                  <CompletionTitle
                                    completed={isDone}
                                    completing={completion.isCompleting(habit.id)}
                                    interactive={false}
                                  >
                                    {habit.name}
                                  </CompletionTitle>
                                </h3>
                                <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold">
                                  <HabitIcon name={habit.icon} className="h-3.5 w-3.5" />
                                  {habit.type !== 'checkmark'
                                    ? getHabitTargetLabel(habit)
                                    : isDone
                                      ? 'Finished'
                                      : 'Pending'}
                                </p>
                              </div>
                              {habit.allowSkipDays && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateState(
                                      habit.id,
                                      isSkipped
                                        ? { status: 'pending', value: habit.type !== 'checkmark' ? currentValue : undefined }
                                        : { status: 'skipped', value: habit.type !== 'checkmark' ? currentValue : undefined }
                                    )
                                  }
                                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ui-control ${
                                    isSkipped
                                      ? 'border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                      : 'border-border bg-background/55 text-muted-foreground hover:text-foreground'
                                  }`}
                                  disabled={completion.isCompleting(habit.id)}
                                  aria-label="Toggle skipped"
                                >
                                  <SkipForward className="h-4 w-4" />
                                </button>
                              )}
                            </div>

                            {habit.type === 'checkmark' ? (
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    completion.toggleCompletion(habit.id, state.status === 'finished', event.currentTarget, () => onUpdateState(habit.id, { status: state.status === 'finished' ? 'pending' : 'finished' }));
                                  }}
                                  role="checkbox" aria-checked={isDone} disabled={completion.isSaving(habit.id)}
                                  className={`completion-checkbox flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-bold ui-control ${
                                    isDone
                                      ? 'bg-emerald-500 text-white'
                                      : 'bg-primary text-primary-foreground'
                                  }`}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  {isDone ? 'Done' : 'Mark Done'}
                                </button>
                                <button
                                  type="button"
                                  disabled={completion.isCompleting(habit.id)}
                                  onClick={() => onUpdateState(habit.id, { status: 'pending' })}
                                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background/55 text-xs font-bold text-muted-foreground ui-control hover:text-foreground"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                  Pending
                                </button>
                              </div>
                            ) : (
                              <div className="mt-3 flex items-center gap-2">
                                <input
                                  type="number"
                                  min={0}
                                  value={currentValue}
                                  onChange={(event) =>
                                    onUpdateState(habit.id, getNumericalStatus(habit, Number(event.target.value)))
                                  }
                                  className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 text-sm font-bold text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                                />
                                <button
                                  type="button"
                                  onClick={() => onUpdateState(habit.id, getNumericalStatus(habit, currentValue + 1))}
                                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
                                  aria-label="Increase numerical habit"
                                >
                                  {habit.type === 'time_based' ? <Timer className="h-4 w-4" /> : <Hash className="h-4 w-4" />}
                                </button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}

                  {unscheduledHabits.length > 0 && (
                    <div className="mt-4 flex flex-col gap-3">
                      <div className="flex items-center gap-2 px-0.5">
                        <div className="h-px flex-1 bg-border/50" />
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                          Not scheduled this day
                        </span>
                        <div className="h-px flex-1 bg-border/50" />
                      </div>
                      {unscheduledHabits.map((habit) => {
                        return (
                          <article
                            key={habit.id}
                            className="rounded-2xl border border-border/40 bg-background/25 p-3 opacity-55"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="truncate text-sm font-bold text-muted-foreground">{habit.name}</h3>
                                <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                  <HabitIcon name={habit.icon} className="h-3.5 w-3.5" />
                                  {habit.type !== 'checkmark' ? getHabitTargetLabel(habit) : 'Checkmark'}
                                </p>
                              </div>
                              <span className="shrink-0 rounded-full border border-border/50 bg-muted/40 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                                Not this day
                              </span>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </ResponsivePopup.Body>
          </div>
        </ResponsivePopup.Content>
      </ResponsivePopup.Portal>
    </ResponsivePopup.Root>
  );
}
