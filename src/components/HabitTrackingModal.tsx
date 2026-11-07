import { useActivityDay } from '@/hooks/useActivityDay';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Hash, ListChecks, Minus, NotebookPen, Pencil, SkipForward, Timer, Trash2, X } from 'lucide-react';
import type { HabitDefinition, HabitHistory, HabitState } from '../types/habits';
import type { SegmentTask } from '../types/tasks';
import { getTodayId } from '../hooks/useHabits';
import { isScheduledOnDate } from '../utils/habitSchedule';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { DurationInput } from './DurationInput';
import { AddTaskForm } from './AddTaskForm';
import type { SegmentOption } from './AddTaskForm';
import { getHabitTargetBounds, getHabitTargetLabel, isHabitTargetMet } from '../utils/habitTargets';
import { HabitIcon } from './habits/HabitIcon';

interface HabitTrackingModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  habits: HabitDefinition[];
  historyLogs?: HabitHistory;
  dateId?: string;
  onUpdateState: (habitId: string, state: HabitState) => Promise<void>;
  onClose: () => void;
  /** One-time tasks tied to this segment. Omit entirely (e.g. for all-day tracking) to hide the Tasks section. */
  tasks?: SegmentTask[];
  onAddTask?: (values: { title: string; estimatedMinutes?: number }) => Promise<void>;
  onEditTask?: (taskId: string, edits: { title?: string; estimatedMinutes?: number | null }) => Promise<void>;
  onToggleTask?: (taskId: string) => Promise<void>;
  onDeleteTask?: (taskId: string) => Promise<void>;
  /** The segment being tracked — used for overbooking checks in the add-task form. */
  trackingSegmentRange?: SegmentOption;
  /** Current notes for the segment being tracked. Omit entirely (e.g. for all-day tracking) to hide the Notes section. */
  notes?: string;
  onUpdateNotes?: (notes: string) => Promise<void>;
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

function TaskRow({
  task,
  onToggle,
  onEdit,
  onDelete,
}: {
  task: SegmentTask;
  onToggle: () => void | Promise<void>;
  onEdit: (edits: { title: string; estimatedMinutes?: number | null }) => void;
  onDelete: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [draftDuration, setDraftDuration] = useState<number | undefined>(task.estimatedMinutes);
  const completion = useSmoothCompletion(task.id);
  const isToggling = completion.isSaving(task.id);
  const isDone = task.status === 'finished' || completion.isCompleting(task.id);

  function commitEdit() {
    const trimmed = draftTitle.trim();
    if (trimmed) {
      // Only include estimatedMinutes when it actually changed — omitting it entirely means
      // "leave untouched" (see TaskEdits in useTasks.ts), which matters for two reasons:
      // it avoids re-triggering the overbooking confirm on a pure title edit, and it avoids
      // an unnecessary Firestore write to a field nothing actually changed.
      const edits: { title: string; estimatedMinutes?: number | null } = { title: trimmed };
      if (draftDuration !== task.estimatedMinutes) {
        edits.estimatedMinutes = draftDuration !== undefined ? draftDuration : null;
      }
      onEdit(edits);
    } else {
      setDraftTitle(task.title);
      setDraftDuration(task.estimatedMinutes);
    }
    setIsEditing(false);
  }

  function handleEditOpen() {
    setDraftTitle(task.title);
    setDraftDuration(task.estimatedMinutes);
    setIsEditing(true);
  }

  function handleToggleClick(event: React.MouseEvent<HTMLButtonElement>) {
    completion.toggleCompletion(task.id, task.status === 'finished', event.currentTarget, onToggle);
  }

  function handleDeleteClick() {
    if (!confirm(`Delete the task "${task.title}"?`)) return;
    onDelete();
  }

  return (
    <div
      data-completing={completion.isCompleting(task.id)}
      className={`flex flex-col gap-1.5 rounded-xl border p-2.5 transition-colors ${
        isDone
          ? 'border-emerald-500/25 bg-emerald-500/5'
          : 'border-border bg-background/45'
      }`}
      // Commit edit when focus leaves the entire editing container (title + DurationInput).
      // Must live on the OUTER wrapper (not just Line 1) since Line 1 doesn't contain
      // Line 2's DurationInput — otherwise focus moving into the duration field/chips
      // reads as "left the card" and collapses the edit before the click registers.
      onBlur={
        isEditing
          ? (e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                commitEdit();
              }
            }
          : undefined
      }
    >
      {/* Line 1: checkbox / title / action buttons */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleToggleClick}
          disabled={isToggling}
          role="checkbox" aria-checked={isDone}
          aria-label={isDone ? 'Mark task pending' : 'Mark task finished'}
          className={`completion-checkbox flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors disabled:opacity-60 ${
            isDone
              ? 'border-emerald-500/40 bg-emerald-500 text-white'
              : 'border-border bg-background/60 text-transparent hover:border-primary/50'
          }`}
        >
          {isToggling ? (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
        </button>

        {isEditing ? (
          <input
            autoFocus
            type="text"
            value={draftTitle}
            onChange={(event) => setDraftTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitEdit();
              }
              if (event.key === 'Escape') {
                setDraftTitle(task.title);
                setDraftDuration(task.estimatedMinutes);
                setIsEditing(false);
              }
            }}
            className="h-8 min-w-0 flex-1 rounded-lg border border-primary/40 bg-background/80 px-2 text-sm font-semibold text-foreground outline-none focus:ring-1 focus:ring-primary"
          />
        ) : (
          <p
            className={`min-w-0 flex-1 task-title text-sm font-semibold ${
              isDone ? 'text-muted-foreground line-through' : 'text-foreground'
            }`}
          >
            {task.title}
            {task.estimatedMinutes !== undefined && !isEditing && (
              <span className="ml-1.5 text-[11px] font-semibold text-muted-foreground">
                · {task.estimatedMinutes}m
              </span>
            )}
          </p>
        )}

        {!isDone && !isEditing && (
          <button
            type="button"
            onClick={handleEditOpen}
            aria-label="Edit task"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={handleDeleteClick}
          aria-label="Delete task"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Line 2: compact DurationInput — only while editing */}
      {isEditing && (
        <div className="pl-9">
          <DurationInput
            compact
            value={draftDuration}
            onChange={setDraftDuration}
          />
        </div>
      )}
    </div>
  );
}

function TasksSection({
  tasks,
  onAddTask,
  onEditTask,
  onToggleTask,
  onDeleteTask,
  fixedSegment,
}: {
  tasks: SegmentTask[];
  onAddTask: (values: { title: string; estimatedMinutes?: number }) => Promise<void>;
  onEditTask?: (taskId: string, edits: { title?: string; estimatedMinutes?: number | null }) => Promise<void>;
  onToggleTask?: (taskId: string) => Promise<void>;
  onDeleteTask?: (taskId: string) => Promise<void>;
  fixedSegment?: SegmentOption;
}) {
  const pendingTasks = tasks.filter((task) => task.status !== 'finished');
  const finishedTasks = tasks.filter((task) => task.status === 'finished');

  return (
    <div className="mb-4 flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-background/30 p-3">
      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-primary/80">
        <ListChecks className="h-3.5 w-3.5" />
        Tasks for this block
      </div>

      <AddTaskForm
        fixedSegment={fixedSegment}
        getExistingTasksForSegment={() => tasks}
        submitLabel="Add task"
        onSubmit={async ({ title, estimatedMinutes }) => {
          await onAddTask({ title, estimatedMinutes });
        }}
      />

      {tasks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/70 px-3 py-3 text-center text-[11px] text-muted-foreground">
          No tasks added to this block yet.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {[...pendingTasks, ...finishedTasks].map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              onToggle={() => onToggleTask?.(task.id)}
              onEdit={(edits) => onEditTask?.(task.id, edits)}
              onDelete={() => onDeleteTask?.(task.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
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
        latestOnUpdateNotes(trimmed);
      }
    };
  }, []);

  async function commit() {
    const trimmed = draft.trim();
    if (trimmed === notes.trim()) return;
    setSaving(true);
    try {
      await onUpdateNotes(trimmed);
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
        className="resize-none rounded-xl border border-dashed border-border bg-background/45 px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
      />
    </div>
  );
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
  tasks,
  onAddTask,
  onEditTask,
  onToggleTask,
  onDeleteTask,
  trackingSegmentRange,
  notes,
  onUpdateNotes,
}: HabitTrackingModalProps) {
  const { todayId } = useActivityDay();
  const dateId = requestedDateId ?? todayId;
  const completion = useSmoothCompletion(`${dateId}-${isOpen}`);
  const activeHabits = habits.filter((habit) => !habit.archivedAt);
  const scheduleDate = new Date(`${dateId}T00:00:00`);
  const scheduledHabits = activeHabits.filter((habit) => isScheduledOnDate(habit, scheduleDate));
  const unscheduledHabits = activeHabits.filter((habit) => !isScheduledOnDate(habit, scheduleDate));
  const showTasksSection = Boolean(tasks) && Boolean(onAddTask);
  const showNotesSection = notes !== undefined && Boolean(onUpdateNotes);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/70 surface-tint"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="app-popup-surface fixed left-1/2 top-1/2 z-50 max-h-[86vh] w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-foreground">{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close habit tracker"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(86vh-73px)] overflow-y-auto px-4 py-4">
              {showTasksSection && (
                <TasksSection
                  tasks={tasks ?? []}
                  onAddTask={onAddTask!}
                  onEditTask={onEditTask}
                  onToggleTask={onToggleTask}
                  onDeleteTask={onDeleteTask}
                  fixedSegment={trackingSegmentRange}
                />
              )}

              {showNotesSection && (
                <NotesSection notes={notes ?? ''} onUpdateNotes={onUpdateNotes!} />
              )}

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
                            className={`rounded-2xl border p-3 transition-colors ${getProgressTone(habit, state)}`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="completion-title truncate text-sm font-bold text-foreground">{habit.name}</h3>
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
                                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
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
                                  className={`completion-checkbox flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${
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
                                  className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background/55 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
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
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
