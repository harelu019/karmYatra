import { Link } from 'wouter';
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import {
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Clock3,
  Timer,
  History,
  Link2,
  ListChecks,
  Loader2,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useHabits, getTodayId } from '@/hooks/useHabits';
import { fireConfettiAtEvent } from '@/lib/confetti';
import { getSegmentCapacity } from '@/utils/taskCapacity';
import { AddTaskForm } from '@/components/AddTaskForm';
import { DurationInput } from '@/components/DurationInput';
import type { SegmentTask } from '@/types/tasks';
import type { TimeSegment } from '@/types/habits';

function formatTaskDate(dateId: string): string {
  const [year, month, day] = dateId.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatCompletedAt(value: SegmentTask['completedAt']): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getTomorrowId(): string {
  const [year, month, day] = getTodayId().split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Compact dropdown for attaching a task to one of today's calendar segments. */
function AssignSegmentPicker({
  todaySegments,
  currentSegmentId,
  open,
  onOpenChange,
  onAssign,
}: {
  todaySegments: TimeSegment[];
  currentSegmentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAssign: (segment: TimeSegment) => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label="Assign to today's block"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <CalendarClock className="h-3.5 w-3.5" />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => onOpenChange(false)} />
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.15 }}
              className="absolute right-0 top-9 z-30 w-56 max-h-64 overflow-y-auto rounded-2xl border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur-xl"
            >
              <p className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                Assign to today's block
              </p>
              {todaySegments.length === 0 ? (
                <p className="px-2.5 py-2 text-xs text-muted-foreground">
                  No blocks on today's calendar yet.
                </p>
              ) : (
                todaySegments.map((segment) => (
                  <button
                    key={segment.id}
                    type="button"
                    onClick={() => {
                      onAssign(segment);
                      onOpenChange(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                      segment.id === currentSegmentId
                        ? 'bg-primary/12 text-primary'
                        : 'text-foreground hover:bg-muted'
                    }`}
                  >
                    <span className="truncate">{segment.name}</span>
                    <span className="shrink-0 text-[10px] font-bold text-muted-foreground">
                      {segment.startTime}
                    </span>
                  </button>
                ))
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function TaskItem({
  task,
  focusSeconds,
  showDate,
  todaySegments,
  assignOpen,
  onAssignOpenChange,
  onToggle,
  onEdit,
  onAssign,
  onDelete,
}: {
  task: SegmentTask;
  focusSeconds?: number;
  showDate?: boolean;
  todaySegments: TimeSegment[];
  assignOpen: boolean;
  onAssignOpenChange: (open: boolean) => void;
  onToggle: () => void;
  onEdit: (edits: { title: string; estimatedMinutes?: number | null }) => void;
  onAssign: (segment: TimeSegment) => void;
  onDelete: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [draftDuration, setDraftDuration] = useState<number | undefined>(task.estimatedMinutes);
  const isDone = task.status === 'finished';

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

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.18 }}
      onBlur={
        isEditing
          ? (e) => {
              // Guard covers the WHOLE editing card (title row + duration row below),
              // not just Row 1 — otherwise focus moving from the title input into the
              // DurationInput (its placeholder field or a quick-pick chip) reads as
              // "left the card" and commits/collapses the edit before the click lands.
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                commitEdit();
              }
            }
          : undefined
      }
      className={`relative flex flex-col gap-1.5 rounded-2xl border p-3 shadow-sm backdrop-blur-xl transition-colors ${
        isDone ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-border bg-card/55'
      }`}
    >
      {/* Row 1: checkbox / title(or edit input) / action buttons */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={(event) => {
            if (!isDone) fireConfettiAtEvent(event.nativeEvent);
            onToggle();
          }}
          aria-label={isDone ? 'Mark task pending' : 'Mark task finished'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
            isDone
              ? 'border-emerald-500/40 bg-emerald-500 text-white'
              : 'border-border bg-background/60 text-transparent hover:border-primary/50'
          }`}
        >
          <Check className="h-4 w-4" />
        </button>

        <div className="min-w-0 flex-1">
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
              className="h-9 w-full rounded-lg border border-primary/40 bg-background/80 px-2 text-sm font-semibold text-foreground outline-none focus:ring-1 focus:ring-primary"
            />
          ) : (
            <p
              className={`truncate text-sm font-bold ${
                isDone ? 'text-muted-foreground line-through' : 'text-foreground'
              }`}
            >
              {task.title}
            </p>
          )}
          {!isEditing && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 truncate text-[11px] font-semibold text-muted-foreground">
              <span className="truncate">{task.segmentName || 'General task'}</span>
              {showDate ? <span>· {formatTaskDate(task.dateId)}</span> : null}
              {focusSeconds !== undefined && focusSeconds > 0 ? (
                <span className="inline-flex items-center gap-0.5 text-primary">
                  <Timer className="h-2.5 w-2.5" />
                  {Math.round(focusSeconds / 60)}m
                  {task.estimatedMinutes !== undefined && ` / ${task.estimatedMinutes}m`}
                </span>
              ) : task.estimatedMinutes !== undefined ? (
                <span className="inline-flex items-center gap-0.5">
                  <Clock className="h-2.5 w-2.5" />
                  {task.estimatedMinutes}m
                </span>
              ) : null}
              {!task.resolved && task.linkedTemplateName && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-primary">
                  <Link2 className="h-2.5 w-2.5" />
                  {task.linkedTemplateName}
                </span>
              )}
            </p>
          )}
        </div>

        {!isEditing && !isDone && (
          <Link
            href={`/focus?taskId=${task.id}`}
            aria-label={`Focus on ${task.title}`}
            title="Focus on this task (Shift+F)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
          >
            <Timer className="h-3.5 w-3.5" />
          </Link>
        )}
        {!isEditing && !isDone && (
          <button
            type="button"
            onClick={handleEditOpen}
            aria-label="Edit task"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
        {!isEditing && !isDone && (
          <AssignSegmentPicker
            todaySegments={todaySegments}
            currentSegmentId={task.segmentId}
            open={assignOpen}
            onOpenChange={onAssignOpenChange}
            onAssign={onAssign}
          />
        )}
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete task"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 2: compact DurationInput — only while editing */}
      {isEditing && (
        <div className="pl-[calc(2rem+0.625rem)]">
          <DurationInput
            compact
            value={draftDuration}
            onChange={setDraftDuration}
          />
        </div>
      )}
    </motion.div>
  );
}

export default function TasksPage() {
  const {
    todayTasks,
    pastTasks,
    futureTasks,
    recentFinishedTasks,
    loading,
    error,
    addTask,
    editTask,
    toggleTaskStatus,
    deleteTask,
    assignTaskToTodaySegment,
    getTasksForSegment,
  } = useTasks();

  const { segments: todaySegments, segmentTemplates } = useHabits();

  const [section, setSection] = useState<'today' | 'future' | 'past'>('today');
  const [finishedExpanded, setFinishedExpanded] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [assignOpenId, setAssignOpenId] = useState<string | null>(null);
  // Track the selected date in the Future form so getExistingTasksForSegment can filter by it
  const [futureChosenDateId, setFutureChosenDateId] = useState(getTomorrowId());

  function handleSectionChange(next: 'today' | 'future' | 'past') {
    setAssignOpenId(null);
    setSection(next);
  }

  async function handleToggle(task: SegmentTask) {
    setPendingId(task.id);
    try {
      await toggleTaskStatus(task.id);
      toast.success(task.status === 'finished' ? 'Task marked pending' : 'Task finished');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update task');
    } finally {
      setPendingId(null);
    }
  }

  async function handleEdit(
    id: string,
    edits: { title: string; estimatedMinutes?: number | null }
  ) {
    // Overbooking check — only when duration is being changed upward for a today task
    if (edits.estimatedMinutes != null) {
      const task = todayTasks.find((t) => t.id === id) ?? pastTasks.find((t) => t.id === id);
      if (task?.segmentId && task.dateId === getTodayId()) {
        const others = getTasksForSegment(task.segmentId).filter(
          (t) => t.dateId === task.dateId && t.id !== id
        );
        const seg = todaySegments.find((s) => s.id === task.segmentId);
        if (seg) {
          const capacity = getSegmentCapacity(seg, [
            ...others,
            { ...task, estimatedMinutes: edits.estimatedMinutes as number },
          ]);
          if (capacity.isOverbooked) {
            const overMinutes = Math.abs(capacity.differenceMinutes);
            const proceed = window.confirm(
              `This will overbook "${seg.name}" by ${overMinutes}m. Save anyway?`
            );
            if (!proceed) return;
          }
        }
      }
    }

    try {
      await editTask(id, edits);
      toast.success('Task updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update task');
    }
  }

  async function handleAssign(task: SegmentTask, segment: TimeSegment) {
    // Overbooking check — only if the task has an estimate
    if (task.estimatedMinutes !== undefined && task.estimatedMinutes > 0) {
      const existing = getTasksForSegment(segment.id).filter(
        (t) => t.dateId === getTodayId() && t.id !== task.id
      );
      const capacity = getSegmentCapacity(segment, [
        ...existing,
        { ...task, segmentId: segment.id } as SegmentTask,
      ]);
      if (capacity.isOverbooked) {
        const overMinutes = Math.abs(capacity.differenceMinutes);
        const proceed = window.confirm(
          `This will overbook "${segment.name}" by ${overMinutes}m. Move the task here anyway?`
        );
        if (!proceed) return;
      }
    }

    setPendingId(task.id);
    try {
      await assignTaskToTodaySegment(task.id, segment.id, segment.name);
      toast.success(`Moved to today's "${segment.name}" block`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not assign task');
    } finally {
      setPendingId(null);
    }
  }

  async function handleDelete(id: string, title: string) {
    if (!confirm(`Delete the task "${title}"?`)) return;
    try {
      await deleteTask(id);
      toast.success('Task deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete task');
    }
  }

  const activeTasks = section === 'today' ? todayTasks : section === 'past' ? pastTasks : futureTasks;

  useEffect(() => {
    if (assignOpenId && !activeTasks.some((task) => task.id === assignOpenId)) {
      setAssignOpenId(null);
    }
  }, [activeTasks, assignOpenId]);

  return (
    <div className="flex min-h-screen flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-6xl mx-auto w-full flex flex-col gap-6 px-3 sm:px-4 md:px-6">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
          >
            <div className="min-w-0">
              <div className="mb-3 flex items-center gap-2">
                <div className="h-px w-5 rounded-full bg-primary/40" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                  One-Time Targets
                </p>
              </div>
              <h1 className="font-serif text-[2.2rem] font-bold italic leading-none tracking-tight text-foreground sm:text-5xl">
                Tasks
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                One-time targets for your day's blocks — or plan ahead for a future date.
              </p>
              <div className="mt-3 h-1 w-12 rounded-full bg-gradient-to-r from-primary to-primary/25" />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-card/60 p-1.5 shadow-sm backdrop-blur-xl sm:w-[340px]">
              {[
                { label: 'Today', value: 'today' as const, count: todayTasks.length },
                { label: 'Future', value: 'future' as const, count: futureTasks.length },
                { label: 'Past', value: 'past' as const, count: pastTasks.length },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => handleSectionChange(item.value)}
                  className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all ${
                    section === item.value
                      ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {item.label}
                  {item.count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        section === item.value ? 'bg-white/20' : 'bg-primary/12 text-primary'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </motion.div>

          {error && (
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
              {error}
            </div>
          )}

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1 }}
            className="flex flex-col gap-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              {section === 'today' && <ListChecks className="h-4 w-4 text-primary" />}
              {section === 'future' && <Calendar className="h-4 w-4 text-primary" />}
              {section === 'past' && <Clock3 className="h-4 w-4 text-primary" />}
              {section === 'today' ? 'Today' : section === 'future' ? 'Future — upcoming' : 'Past — unfinished'}
            </div>

            {/* Today tab: add-task form */}
            {section === 'today' && (
              <AddTaskForm
                segmentOptions={todaySegments.map((s) => ({
                  id: s.id,
                  name: s.name,
                  startTime: s.startTime,
                  endTime: s.endTime,
                }))}
                getExistingTasksForSegment={(segmentId) =>
                  getTasksForSegment(segmentId).filter((t) => t.dateId === getTodayId())
                }
                submitLabel="Add task"
                onSubmit={async ({ title, estimatedMinutes, segment }) => {
                  await addTask({
                    segmentId: segment?.id ?? '',
                    segmentName: segment?.name ?? '',
                    dateId: getTodayId(),
                    title,
                    estimatedMinutes,
                  });
                  toast.success('Task added');
                }}
              />
            )}

            {/* Future tab: add-task form with date picker */}
            {section === 'future' && (
              <AddTaskForm
                segmentOptions={segmentTemplates.map((t) => ({
                  id: t.id,
                  name: t.name,
                  startTime: t.startTime,
                  endTime: t.endTime,
                }))}
                showDatePicker
                minDateId={getTomorrowId()}
                defaultDateId={getTomorrowId()}
                getExistingTasksForSegment={(templateId, dateId) =>
                  futureTasks.filter(
                    (t) =>
                      t.linkedTemplateId === templateId &&
                      t.dateId === (dateId ?? futureChosenDateId)
                  )
                }
                submitLabel="Add future task"
                onSubmit={async ({ title, estimatedMinutes, segment, dateId }) => {
                  if (!dateId) return;
                  // Track the chosen date for subsequent overbooking checks
                  setFutureChosenDateId(dateId);
                  await addTask({
                    segmentId: '',
                    segmentName: segment ? segment.name : '',
                    dateId,
                    title,
                    estimatedMinutes,
                    ...(segment
                      ? { linkedTemplateId: segment.id, linkedTemplateName: segment.name }
                      : {}),
                  });
                  toast.success('Future task added');
                }}
              />
            )}

            {loading ? (
              <div className="flex flex-col gap-2.5">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-16 animate-pulse rounded-2xl border border-border/50 bg-muted/40" />
                ))}
              </div>
            ) : activeTasks.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
                {section === 'today'
                  ? 'No tasks yet. Add one above or tap a time block in the Habits tab.'
                  : section === 'future'
                    ? 'No upcoming tasks yet. Add one above for a future date.'
                    : 'Nothing here — every past task was finished in time.'}
              </p>
            ) : (
              <AnimatePresence initial={false}>
                <div className="flex flex-col gap-2.5">
                  {activeTasks.map((task) => (
                    <div
                      key={task.id}
                      className={`relative ${assignOpenId === task.id ? 'z-40' : 'z-0'}`}
                    >
                      {pendingId === task.id && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-background/50 backdrop-blur-sm">
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        </div>
                      )}
                      <TaskItem
                        task={task}
                        showDate={section !== 'today'}
                        todaySegments={todaySegments}
                        assignOpen={assignOpenId === task.id}
                        onAssignOpenChange={(open) => setAssignOpenId(open ? task.id : null)}
                        onToggle={() => handleToggle(task)}
                        onEdit={(edits) => handleEdit(task.id, edits)}
                        onAssign={(segment) => handleAssign(task, segment)}
                        onDelete={() => handleDelete(task.id, task.title)}
                      />
                    </div>
                  ))}
                </div>
              </AnimatePresence>
            )}
          </motion.div>

          <section className="overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setFinishedExpanded((current) => !current)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
                  <History className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                    Finished
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    Last 15 finished tasks — cannot be restored
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {recentFinishedTasks.length}
                </span>
                <motion.div animate={{ rotate: finishedExpanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </motion.div>
              </div>
            </button>

            <AnimatePresence initial={false}>
              {finishedExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden border-t border-border/40"
                >
                  <div className="flex flex-col gap-2 px-4 py-4">
                    {recentFinishedTasks.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                        No finished tasks yet.
                      </p>
                    ) : (
                      recentFinishedTasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex items-center gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-2.5"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-muted-foreground line-through">
                              {task.title}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 truncate text-[11px] font-semibold text-muted-foreground/80">
                              <span>{task.segmentName || 'General task'}</span>
                              <span>· {formatTaskDate(task.dateId)}</span>
                              {formatCompletedAt(task.completedAt) ? (
                                <span>· done {formatCompletedAt(task.completedAt)}</span>
                              ) : null}
                              {task.estimatedMinutes !== undefined && (
                                <span className="inline-flex items-center gap-0.5">
                                  <Clock className="h-2.5 w-2.5" />
                                  {task.estimatedMinutes}m
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>
      </main>
    </div>
  );
}
