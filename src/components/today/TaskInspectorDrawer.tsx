import { taskReminderEnabled } from '@/utils/taskReminders';
import { DateField } from '@/components/ui/date-field';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { CalendarClock, Check, ChevronDown, ClipboardList, Copy, FileText, Layers3, Play, Repeat, Timer, Trash2, X, type LucideIcon } from 'lucide-react';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';
import { useLocation } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useTasks, type TaskEdits } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useGoals } from '@/hooks/useGoals';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useSettings } from '@/context/SettingsContext';
import { focusKeyboardElement } from '@/utils/workspaceKeyboardFocus';
import type { RecurrenceEditScope, SegmentTask, TaskEditScope, TaskPriority } from '@/types/tasks';
import { getOccurrenceDate, getRecurrenceLabel } from '@/utils/taskRecurrence';
import { parseLocalDateId } from '@/utils/localDate';
import { formatTaskDate } from '@/utils/taskLists';
import { formatDurationSeconds } from '@/utils/focusTime';
import { taskEditFields } from '@/utils/taskCommandRules';
import { shouldCollapseSubtaskDrawer, subtaskCompletionKey, type SubtaskCompletionTarget } from '@/utils/subtaskCollapse';
import { DurationDialModal } from '@/components/modals/DurationDialModal';
import { CategoryManagerModal } from '@/components/modals/CategoryManagerModal';
import { RecurrencePickerModal } from '@/components/modals/RecurrencePickerModal';
import { TaskDateOptions } from '@/components/tasks/TaskDateOptions';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toast } from '@/lib/toast';
import { requestFocusNotificationPermission } from '@/lib/platform/notifications';
import './taskInspector.css';

interface TaskInspectorDrawerProps {
  task: SegmentTask | null;
  isOpen: boolean;
  onClose: () => void;
  inline?: boolean;
  onRestoreFocus?: () => void;
  onReschedule?: (trigger: HTMLButtonElement) => void;
}

type Draft = {
  title: string;
  estimatedMinutes: number;
  scheduledTime: string;
  dueDate: string;
  reminderEnabled: boolean;
  reminderMinutesBefore: 5 | 15 | 30;
  priority: TaskPriority | undefined;
  categoryId: string;
  goalId: string;
  notes: string;
};
type Field = keyof Draft;
const fields: Field[] = ['title', 'estimatedMinutes', 'scheduledTime', 'dueDate', 'reminderEnabled', 'reminderMinutesBefore', 'priority', 'categoryId', 'goalId', 'notes'];

function taskDraft(task: SegmentTask, reminderDefault: 5 | 15 | 30): Draft {
  return {
    title: task.title || '', estimatedMinutes: task.estimatedMinutes ?? 0,
    scheduledTime: task.scheduledTime || '', dueDate: task.dueDate || '', reminderEnabled: taskReminderEnabled(task),
    reminderMinutesBefore: task.reminderMinutesBefore ?? reminderDefault,
    priority: task.priority, categoryId: task.categoryId || '', goalId: task.goalId || '', notes: task.notes || '',
  };
}

function InspectorTile({ title, icon: Icon, summary, tone, wide, children }: {
  title: string;
  icon: LucideIcon;
  summary?: string;
  tone: 'timing' | 'organize' | 'notes' | 'activity';
  wide?: boolean;
  children: ReactNode;
}) {
  return <Collapsible defaultOpen className="task-inspector-tile min-w-0" data-tone={tone} data-wide={wide || undefined}>
    <h3>
      <CollapsibleTrigger className="group flex w-full min-w-0 items-center gap-2.5 rounded-[inherit] px-3.5 py-3 text-left focus-visible:outline-ring">
        <span className="task-inspector-tile-icon grid size-8 shrink-0 place-items-center rounded-lg">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold leading-tight">{title}</span>
          {summary && <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">{summary}</span>}
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
      </CollapsibleTrigger>
    </h3>
    <CollapsibleContent>
      <div className="space-y-3 border-t border-border/50 px-3.5 py-3.5">{children}</div>
    </CollapsibleContent>
  </Collapsible>;
}

const fieldSelect = 'min-h-9 w-full min-w-0 rounded-xl border border-input bg-background px-2.5 text-sm focus-visible:outline-ring';

export function TaskInspectorDrawer({ task: initialTask, isOpen, onClose, inline = false, onRestoreFocus, onReschedule }: TaskInspectorDrawerProps) {
  const { allTasks, getTaskById, editTask, editTaskRecurrence, moveTaskDate, deleteTask, duplicateTask, addSubtask, toggleSubtask, deleteSubtask, toggleTaskStatus, unnestAndReorderTask, prepareTaskForFocus } = useTasks();
  const currentTask = useMemo(() => initialTask ? getTaskById(initialTask.id) ?? allTasks.find((item) => item.id === initialTask.id) ?? initialTask : null, [allTasks, getTaskById, initialTask]);
  const lastTask = useRef<SegmentTask | null>(null);
  if (currentTask) lastTask.current = currentTask;
  const task = currentTask ?? lastTask.current;
  const parentTask = useMemo(
    () => (task?.parentTaskId ? getTaskById(task.parentTaskId) ?? allTasks.find((item) => item.id === task.parentTaskId && !item.deletedAt) ?? null : null),
    [allTasks, getTaskById, task?.parentTaskId],
  );
  const linkedChildTasks = useMemo(
    () => (task ? allTasks.filter((item) => !item.deletedAt && item.parentTaskId === task.id) : []),
    [allTasks, task],
  );
  const subtasks = useMemo(() => currentTask?.subtasks ?? [], [currentTask?.subtasks]);
  const { categories } = useCategories();
  const { goals } = useGoals();
  const { sessions } = useFocusSessions();
  const { settings } = useSettings();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const [, setLocation] = useLocation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState<Set<Field>>(new Set());
  const baseline = useRef<SegmentTask | null>(null);
  const savedDrafts = useRef(new Map<string, { draft: Draft; dirty: Set<Field>; baseline: SegmentTask }>());
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const [saving, setSaving] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [error, setError] = useState('');
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [movingDate, setMovingDate] = useState(false);
  const [dateError, setDateError] = useState('');
  const [durationOpen, setDurationOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [repeatScope, setRepeatScope] = useState<RecurrenceEditScope>('future');
  const [confirmAction, setConfirmAction] = useState<'discard' | 'trash' | null>(null);
  const savingRef = useRef(false);
  const completionAttempts = useRef(new Set<string>());
  const successfulCompletions = useRef(new Set<string>());
  const pendingReopens = useRef(new Set<string>());
  const isOpenRef = useRef(isOpen);
  const subtaskSnapshotRef = useRef({ linkedChildren: linkedChildTasks, checklistItems: subtasks });
  isOpenRef.current = isOpen;
  subtaskSnapshotRef.current = { linkedChildren: linkedChildTasks, checklistItems: subtasks };
  const openingControl = useRef<HTMLElement | null>(null);
  const titleInput = useRef<HTMLInputElement | null>(null);
  const rescheduleButton = useRef<HTMLButtonElement | null>(null);
  const moveInProgress = useRef(false);
  const controlsId = useId();
  const taskId = currentTask?.id;
  const focusHistory = useMemo(() => taskId && isOpen ? sessions.flatMap((session) => {
    if (session.phase !== 'focus') return [];
    const seconds = session.taskAttributions?.length
      ? session.taskAttributions.reduce((total, part) => total + (part.taskId === taskId ? part.durationSeconds : 0), 0)
      : session.taskId === taskId ? session.durationSeconds : 0;
    return seconds > 0 ? [{ id: session.id, startedAt: session.startedAt, seconds }] : [];
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt)) : [], [sessions, taskId, isOpen]);

  // A new selection starts a draft. Refreshes merge only fields the user has not edited.
  useEffect(() => {
    if (baseline.current?.id !== task?.id) {
      if (baseline.current && draft && dirtyRef.current.size) savedDrafts.current.set(baseline.current.id, { draft, dirty: new Set(dirtyRef.current), baseline: baseline.current });
      if (!task) { baseline.current = null; return; }
      const saved = savedDrafts.current.get(task.id);
      baseline.current = saved?.baseline ?? task;
      setDraft(saved?.draft ?? taskDraft(task, settings.taskReminderMinutesBefore));
      setDirty(saved?.dirty ?? new Set());
      setError('');
      setSubtaskTitle('');
      setRepeatScope('future');
      setDateOpen(false);
      setDateError('');
      setRepeatOpen(false);
      setDurationOpen(false);
      setCategoryOpen(false);
      setConfirmAction(null);
      return;
    }
    if (!task) return;
    const incoming = taskDraft(task, settings.taskReminderMinutesBefore);
    setDraft((previous) => {
      if (!previous) return incoming;
      const merged = { ...previous };
      for (const field of fields) if (!dirtyRef.current.has(field)) Object.assign(merged, { [field]: incoming[field] });
      return merged;
    });
    const prior = baseline.current ?? task;
    const updated = { ...prior };
    for (const field of fields) if (!dirtyRef.current.has(field)) Object.assign(updated, { [field]: task[field] });
    baseline.current = updated;
  }, [task, settings.taskReminderMinutesBefore]);

  useEffect(() => {
    const currentKeys = new Set([
      ...linkedChildTasks.map((child) => subtaskCompletionKey({ kind: 'linked', id: child.id })),
      ...subtasks.map((item) => subtaskCompletionKey({ kind: 'checklist', id: item.id })),
    ]);
    for (const key of completionAttempts.current) {
      if (!currentKeys.has(key)) completionAttempts.current.delete(key);
    }
    for (const key of successfulCompletions.current) {
      if (!currentKeys.has(key)) successfulCompletions.current.delete(key);
    }
  }, [linkedChildTasks, subtasks]);

  if (!task || !draft || baseline.current?.id !== task.id || inline && !isOpen) return null;

  const update = <K extends Field>(field: K, value: Draft[K]) => {
    if (saving) return;
    setDraft((current) => current ? { ...current, [field]: value } : current);
    const original = taskDraft(baseline.current ?? task, settings.taskReminderMinutesBefore)[field];
    setDirty((current) => {
      const next = new Set(current);
      if (Object.is(value, original)) next.delete(field);
      else next.add(field);
      return next;
    });
    setError('');
  };

  const performClose = () => {
    savedDrafts.current.delete(task.id);
    setDraft(taskDraft(task, settings.taskReminderMinutesBefore));
    baseline.current = task;
    setDirty(new Set());
    setError('');
    setDateOpen(false);
    setDateError('');
    setRepeatOpen(false);
    setDurationOpen(false);
    setCategoryOpen(false);
    setSubtaskTitle('');
    setRepeatScope('future');
    setConfirmAction(null);
    onClose();
    if (inline) onRestoreFocus?.();
  };

  const close = () => {
    if (savingRef.current || moveInProgress.current) return;
    if (dirty.size) {
      setConfirmAction('discard');
      return;
    }
    performClose();
  };
  const isRepeating = Boolean(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules);

  const save = async (scope?: TaskEditScope) => {
    if (!dirty.size || savingRef.current || moveInProgress.current || !baseline.current) return;
    if (!draft.title.trim()) { setError('Enter a task title.'); titleInput.current?.focus(); return; }
    if (draft.dueDate && !parseLocalDateId(draft.dueDate)) { setError('Enter a valid deadline in YYYY-MM-DD format.'); return; }
    const edits: TaskEdits = {};
    const expected: Partial<SegmentTask> = {};
    const normalized: TaskEdits = {
      title: draft.title.trim(),
      estimatedMinutes: draft.estimatedMinutes ? Math.max(1, Math.min(600, Math.round(draft.estimatedMinutes))) : null,
      scheduledTime: draft.scheduledTime || null,
      dueDate: draft.dueDate || null,
      reminderEnabled: draft.reminderEnabled,
      reminderMinutesBefore: draft.reminderMinutesBefore,
      priority: draft.priority ?? null,
      categoryId: draft.categoryId || null,
      goalId: draft.goalId || null,
      notes: draft.notes.trim() || null,
    };
    for (const field of dirty) {
      Object.assign(edits, { [field]: normalized[field] });
      Object.assign(expected, { [field]: baseline.current[field] });
    }
    const appliedScope = isRepeating ? scope ?? 'occurrence' : undefined;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const normalizedEdits = taskEditFields(edits, settings.autoCapitalizeTasks);
      await editTask(task.id, edits, expected, appliedScope);
      if (baseline.current?.id === task.id) {
        setDirty(new Set());
        const confirmed = appliedScope === 'others' ? task : { ...baseline.current, ...normalizedEdits };
        baseline.current = confirmed;
        setDraft(taskDraft(confirmed, settings.taskReminderMinutesBefore));
      }
      savedDrafts.current.delete(task.id);
      if (appliedScope === 'series') toast.success('Updated all occurrences in series.');
      else if (appliedScope === 'future') toast.success('Updated this and future occurrences.');
      else if (appliedScope === 'others') toast.success('Updated all other occurrences (this one kept unchanged).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes. Please retry.');
    } finally { savingRef.current = false; setSaving(false); }
  };
  const moveToDate = async (dateId: string) => {
    if (savingRef.current || moveInProgress.current) return;
    moveInProgress.current = true;
    setMovingDate(true);
    setDateError('');
    try {
      await moveTaskDate(task.id, dateId);
      if (baseline.current?.id === task.id) {
        setDateOpen(false);
        requestAnimationFrame(() => rescheduleButton.current?.focus({ preventScroll: true }));
      }
    } catch (err) {
      if (baseline.current?.id === task.id) setDateError(err instanceof Error ? err.message : 'Could not reschedule task.');
    } finally { moveInProgress.current = false; setMovingDate(false); }
  };
  const duplicate = async () => {
    if (duplicating) return;
    setDuplicating(true);
    try { await duplicateTask(task.id); toast.success('Task duplicated.'); }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Could not duplicate task.'); }
    finally { setDuplicating(false); }
  };
  const run = async (action: Promise<unknown>, message: string) => {
    try {
      await action;
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : message);
      return false;
    }
  };
  const toggleInspectorSubtask = async (
    target: SubtaskCompletionTarget,
    completing: boolean,
    action: () => Promise<unknown>,
    message: string,
    triggerElement?: Element | null,
  ) => {
    const key = subtaskCompletionKey(target);
    if (!completing) {
      if (completionAttempts.current.has(key)) return;
      completionAttempts.current.add(key);
      pendingReopens.current.add(key);
      successfulCompletions.current.delete(key);
      await run(action(), message);
      completionAttempts.current.delete(key);
      pendingReopens.current.delete(key);
      return;
    }
    if (completionAttempts.current.has(key)) return;
    completionAttempts.current.add(key);
    const succeeded = await run(action(), message);
    completionAttempts.current.delete(key);
    if (!succeeded) return;

    if (triggerElement) fireConfettiAtElement(triggerElement);
    playCompletionChime();

    const current = subtaskSnapshotRef.current;
    const targetStillExists = target.kind === 'linked'
      ? current.linkedChildren.some((child) => child.id === target.id)
      : current.checklistItems.some((item) => item.id === target.id);
    if (!targetStillExists) return;

    successfulCompletions.current.add(key);
    if (
      isOpenRef.current
      && shouldCollapseSubtaskDrawer(
        current,
        { type: 'complete', target },
        successfulCompletions.current,
        pendingReopens.current,
      )
    ) {
      close();
    }
  };
  const startFocus = async () => {
    if (dirty.size) { setError('Save or discard your changes before starting Focus.'); return; }
    try {
      const prepared = await prepareTaskForFocus(task.id);
      onClose();
      setLocation(`/focus?taskId=${encodeURIComponent(prepared.id)}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not prepare this task for focus.'); }
  };
  const remove = () => {
    setConfirmAction('trash');
  };
  const performTrash = async () => {
    setConfirmAction(null);
    try { await deleteTask(task.id); onClose(); if (inline) onRestoreFocus?.(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not delete this task.'); }
  };
  const completedSubtasks = subtasks.filter((item) => item.completed).length;
  const focusSeconds = focusHistory.reduce((total, session) => total + session.seconds, 0) || (task.actualMinutes ?? 0) * 60;
  const plannedDate = formatTaskDate(task.dateId) || 'Unscheduled';
  const categoryName = categories.find((category) => category.id === draft.categoryId)?.name;
  const goalName = goals.find((goal) => goal.id === draft.goalId)?.title;
  const repeatLabel = getRecurrenceLabel(task.recurrence);
  const repeatStart = getOccurrenceDate(task);
  const canSave = dirty.size > 0 && !saving && !movingDate;
  const content = <>
    <header className="task-inspector-header flex items-start justify-between gap-4 border-b border-border/60 px-4 py-3.5 sm:px-5">
      <div className="min-w-0 pr-8">
        {inline ? <h2 className="text-base font-semibold">Task details</h2> : <SheetTitle tabIndex={-1} className="text-base focus:outline-none">Task details</SheetTitle>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{plannedDate}</span>
          <span aria-hidden="true">·</span>
          <span>{task.status === 'finished' ? 'Completed' : task.status === 'dropped' ? 'Dropped' : 'Pending'}</span>
          {isRepeating && <span className="inline-flex items-center gap-1"><Repeat aria-hidden="true" className="size-3" /> Repeating</span>}
        </div>
      </div>
      {inline && <button type="button" onClick={close} aria-label="Close task details" className="rounded-lg p-1 focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></button>}
    </header>

    <div className="task-inspector-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5" aria-busy={saving || movingDate}>
      <div className="task-inspector-grid grid items-start gap-2.5" key={task.id}>
        <section className="task-inspector-tile task-inspector-title min-w-0 space-y-3 p-3.5" data-wide>
          {parentTask && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] px-2.5 py-1.5 text-xs">
              <span className="min-w-0 truncate text-foreground/85">
                Subtask of <strong className="font-semibold text-foreground">{parentTask.title}</strong>
              </span>
              <button
                type="button"
                disabled={saving || movingDate}
                onClick={() => run(unnestAndReorderTask(task.id), 'Could not detach subtask')}
                className="shrink-0 font-semibold text-primary hover:underline focus-visible:outline-ring"
              >
                Move out
              </button>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor={controlsId + '-title'}>Title</Label>
            <Input ref={titleInput} id={controlsId + '-title'} value={draft.title} disabled={saving} autoComplete="off"
              aria-invalid={error === 'Enter a task title.' || undefined} onChange={(event) => update('title', event.target.value)} className="min-w-0 font-semibold" />
          </div>
          <div className="flex flex-wrap gap-2">
            {task.status === 'pending' && <Button type="button" size="sm" disabled={saving || movingDate} onClick={() => void startFocus()}>
              <Play aria-hidden="true" /> Start Focus
            </Button>}
            <Button type="button" size="sm" variant="outline" disabled={saving || movingDate || duplicating} onClick={() => void duplicate()}>
              <Copy aria-hidden="true" /> {duplicating ? 'Duplicating…' : 'Duplicate task'}
            </Button>
          </div>
          {dirty.size > 0 && <p className="text-xs text-muted-foreground">Duplicates use the last saved version.</p>}
        </section>

        <div className="task-inspector-planning" data-date-open={dateOpen || undefined}>
          <InspectorTile title="Schedule & reminders" icon={CalendarClock} tone="timing"
            summary={[draft.scheduledTime, draft.estimatedMinutes ? draft.estimatedMinutes + ' min' : '', draft.reminderEnabled ? 'Reminder on' : ''].filter(Boolean).join(' · ') || plannedDate}>
            <fieldset disabled={saving} className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <div><p className="text-xs text-muted-foreground">Planned date</p><p className="font-medium">{plannedDate}</p></div>
                <Button ref={rescheduleButton} type="button" size="sm" variant="outline" disabled={movingDate} onClick={event => {
                  if (onReschedule) onReschedule(event.currentTarget);
                  else { setDateError(''); setDateOpen((open) => !open); }
                }}
                  aria-expanded={onReschedule ? undefined : dateOpen} aria-controls={!onReschedule && dateOpen ? controlsId + '-move' : undefined}>Reschedule</Button>
              </div>
              {!onReschedule && <Collapsible open={dateOpen}>
                <CollapsibleContent id={controlsId + '-move'}>
                  <TaskDateOptions key={task.id} todayId={todayId} initialDateId={task.isInbox || !task.dateId ? 'inbox' : task.dateId} allowUnscheduled={!isRepeating} disabled={movingDate}
                    submitLabel={movingDate ? 'Moving…' : 'Move task'} onSelect={(dateId) => void moveToDate(dateId)} />
                  {dateError && <p role="alert" className="mt-2 text-xs text-destructive">{dateError}</p>}
                </CollapsibleContent>
              </Collapsible>}
              <div className="space-y-1.5">
                <Label htmlFor={controlsId + '-time'}>Scheduled start</Label>
                <Input id={controlsId + '-time'} type="time" value={draft.scheduledTime} onChange={(event) => update('scheduledTime', event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <Label htmlFor={controlsId + '-estimate'}>Estimate (minutes)</Label>
                  <button type="button" onClick={() => setDurationOpen(true)} className="text-xs font-semibold text-primary hover:underline">Use dial</button>
                </div>
                <Input id={controlsId + '-estimate'} type="number" min="1" max="600" value={draft.estimatedMinutes || ''}
                  onChange={(event) => update('estimatedMinutes', Number(event.target.value))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={controlsId + '-deadline'} className="block">Deadline</Label>
                <DateField id={controlsId + '-deadline'} value={draft.dueDate} onDraftChange={(value) => update('dueDate', value)} />
              </div>
              <label className="flex items-center justify-between gap-2 text-sm">
                <span>Remind me before this task</span>
                <input type="checkbox" checked={draft.reminderEnabled} className="size-4 shrink-0 accent-primary" onChange={(event) => {
                  update('reminderEnabled', event.target.checked);
                  if (event.target.checked && settings.taskRemindersEnabled) void requestFocusNotificationPermission().catch(() => false);
                }} />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>Reminder lead time</span>
                <select value={draft.reminderMinutesBefore} onChange={(event) => update('reminderMinutesBefore', Number(event.target.value) as 5 | 15 | 30)} className={fieldSelect}>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                </select>
              </label>
              {!settings.taskRemindersEnabled && <p className="text-xs text-muted-foreground">Enable scheduled task reminders in Settings to receive them.</p>}
            </fieldset>
          </InspectorTile>

          <div className="grid min-w-0 content-start gap-2.5">
            <InspectorTile title="Organization" icon={Layers3} tone="organize"
              summary={[draft.priority ? ['High priority', 'Medium priority', 'Low priority'][draft.priority - 1] : '', categoryName, goalName].filter(Boolean).join(' · ') || 'Priority, category, goal'}>
              <fieldset disabled={saving} className="min-w-0 space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor={controlsId + '-priority'}>Priority</Label>
                  <select id={controlsId + '-priority'} value={draft.priority ?? ''} onChange={(event) => update('priority', event.target.value ? Number(event.target.value) as TaskPriority : undefined)} className={fieldSelect}>
                    <option value="">None</option><option value="1">High</option><option value="2">Medium</option><option value="3">Low</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={controlsId + '-category'}>Category</Label>
                    <button type="button" onClick={() => setCategoryOpen(true)} className="text-xs font-semibold text-primary hover:underline">Manage</button>
                  </div>
                  <select id={controlsId + '-category'} value={draft.categoryId} onChange={(event) => update('categoryId', event.target.value)} className={fieldSelect}>
                    <option value="">None</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={controlsId + '-goal'}>Supports a goal</Label>
                  <select id={controlsId + '-goal'} value={draft.goalId} onChange={(event) => update('goalId', event.target.value)} className={fieldSelect}>
                    <option value="">No goal linked</option>
                    {goals.filter((goal) => goal.status === 'active' || goal.id === task.goalId).map((goal) =>
                      <option key={goal.id} value={goal.id}>{goal.title}{goal.status !== 'active' ? ' (inactive)' : ''}</option>)}
                  </select>
                </div>
              </fieldset>
            </InspectorTile>
            <InspectorTile title="Repeat schedule" icon={Repeat} tone="organize" summary={repeatLabel}>
              {isRepeating && <label className="block space-y-1.5 text-sm">
                <span>Change the repeat schedule for</span>
                <select value={repeatScope} disabled={saving} onChange={(event) => setRepeatScope(event.target.value as RecurrenceEditScope)} className={fieldSelect}>
                  <option value="occurrence">This occurrence</option>
                  <option value="future">This and future occurrences</option>
                  <option value="series">Entire series</option>
                </select>
              </label>}
              <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setRepeatOpen(true)}>
                <Repeat aria-hidden="true" /> Configure repeats
              </Button>
            </InspectorTile>
          </div>
        </div>

        <InspectorTile title="Notes & equations" icon={FileText} tone="notes" wide
          summary={draft.notes.trim() ? draft.notes.trim().replace(/\s+/g, ' ').slice(0, 96) : undefined}>
          <Textarea aria-label="Notes and equations" rows={4} value={draft.notes} disabled={saving}
            placeholder="Add notes or equations…" onChange={(event) => update('notes', event.target.value)} />
        </InspectorTile>

        <InspectorTile
          title={linkedChildTasks.length > 0 ? 'Subtasks & checklist' : 'Checklist'}
          icon={ClipboardList}
          tone="activity"
          summary={`${completedSubtasks + linkedChildTasks.filter((item) => item.status === 'finished').length} of ${subtasks.length + linkedChildTasks.length} completed`}
          wide
        >
          {linkedChildTasks.length > 0 && (
            <ul className="divide-y divide-border/50 rounded-lg border border-border/50 bg-background/40 px-2.5">
              {linkedChildTasks.map((child) => {
                const done = child.status === 'finished';
                return (
                  <li key={child.id} className="flex items-center gap-2 py-2">
                    <button
                      type="button"
                      onClick={(event) => void toggleInspectorSubtask(
                        { kind: 'linked', id: child.id },
                        child.status === 'pending',
                        () => toggleTaskStatus(child.id),
                        'Could not update subtask',
                        event.currentTarget,
                      )}
                      aria-pressed={done}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                    >
                      <span aria-hidden="true" data-checked={done} className="task-completion-checkbox size-4">
                        <Check />
                      </span>
                      <span className={done ? 'min-w-0 break-words text-muted-foreground line-through' : 'min-w-0 break-words font-medium'}>{child.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => run(unnestAndReorderTask(child.id), 'Could not move subtask out')}
                      className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Move out
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {subtasks.length > 0 && <ul className="divide-y divide-border/50">
            {subtasks.map((item) => <li key={item.id} className="flex items-center gap-2 py-1.5">
              <button type="button" onClick={(event) => void toggleInspectorSubtask(
                { kind: 'checklist', id: item.id },
                !item.completed,
                () => toggleSubtask(task.id, item.id),
                'Could not update subtask',
                event.currentTarget,
              )}
                aria-pressed={item.completed} className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm">
                <span aria-hidden="true" data-checked={item.completed} className="task-completion-checkbox size-4">
                  <Check />
                </span>
                <span className={item.completed ? 'min-w-0 break-words line-through' : 'min-w-0 break-words'}>{item.title}</span>
              </button>
              <button type="button" aria-label={'Delete ' + item.title} onClick={() => run(deleteSubtask(task.id, item.id), 'Could not delete subtask')}
                className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden="true" className="size-4" /></button>
            </li>)}
          </ul>}
          <form className="flex min-w-0 gap-1.5" onSubmit={(event) => {
            event.preventDefault();
            if (!subtaskTitle.trim()) return;
            void addSubtask(task.id, subtaskTitle.trim()).then(() => setSubtaskTitle('')).catch(() => toast.error('Could not add subtask'));
          }}>
            <Input aria-label="New subtask" className="min-w-0" placeholder="Add subtask" value={subtaskTitle} onChange={(event) => setSubtaskTitle(event.target.value)} />
            <Button type="submit" size="sm" variant="secondary" disabled={!subtaskTitle.trim()}>Add</Button>
          </form>
        </InspectorTile>

        {focusSeconds > 0 && <InspectorTile title="Focus history" icon={Timer} tone="timing" summary={formatDurationSeconds(focusSeconds)} wide>
          {focusHistory.length > 0 ? <ul className="divide-y divide-border/50 text-sm">
            {focusHistory.slice(0, 5).map((session) => <li className="flex justify-between gap-2 py-1.5" key={session.id}>
              <time dateTime={session.startedAt}>{new Date(session.startedAt).toLocaleDateString()}</time>
              <span>{formatDurationSeconds(session.seconds)}</span>
            </li>)}
          </ul> : <p className="text-sm">{formatDurationSeconds(focusSeconds)} recorded</p>}
        </InspectorTile>}
      </div>
    </div>

    <footer className="task-inspector-footer shrink-0 space-y-2.5 border-t border-border/60 px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-5">
      {error && <div role="alert" className="space-y-2 rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-xs text-destructive">
        <p>{error}</p>
        {dirty.size > 0 && error.startsWith('This field was changed elsewhere') && <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => { baseline.current = task; setError('Review your draft and save again to apply it over the latest values.'); }}>Keep my draft</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { baseline.current = task; setDraft(taskDraft(task, settings.taskReminderMinutesBefore)); setDirty(new Set()); setError(''); }}>Use latest values</Button>
        </div>}
      </div>}
      {isRepeating && dirty.size > 0 && <div className="space-y-1.5">
        <div className="task-inspector-save-grid grid gap-1.5">
          <Button type="button" size="sm" variant="outline" disabled={!canSave} onClick={() => void save('occurrence')}>Save this occurrence</Button>
          <Button type="button" size="sm" disabled={!canSave} aria-describedby={controlsId + '-repeat-scope'} onClick={() => void save('future')}>
            {saving ? 'Saving…' : 'Save this and future'}
          </Button>
        </div>
        <p id={controlsId + '-repeat-scope'} className="text-xs text-muted-foreground">
          {repeatStart !== task.dateId || repeatStart < todayId
            ? 'Future edits start at the original repeat date, ' + formatTaskDate(repeatStart, true) + '. '
            : ''}
          Fields customized on later occurrences keep their values.
        </p>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" disabled={saving || movingDate} onClick={() => void remove()}>
          <Trash2 aria-hidden="true" /> Delete
        </Button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          <Button type="button" size="sm" variant="ghost" disabled={saving || movingDate} onClick={close}>Close</Button>
          {isRepeating ? dirty.size > 0 && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="outline" disabled={!canSave}>More save options <ChevronDown aria-hidden="true" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void save('series')}>Save to all occurrences</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void save('others')}>Save to all except this occurrence</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu> : <Button type="button" size="sm" disabled={!canSave} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</Button>}
        </div>
      </div>
    </footer>

    {durationOpen && <DurationDialModal isOpen initialMinutes={draft.estimatedMinutes || 25} onClose={() => setDurationOpen(false)} onSave={(minutes) => update('estimatedMinutes', minutes)} />}
    {categoryOpen && <CategoryManagerModal isOpen selectedCategoryId={draft.categoryId} onClose={() => setCategoryOpen(false)} onSelectCategory={(id) => update('categoryId', id || '')} />}
    {repeatOpen && <RecurrencePickerModal isOpen initialRecurrence={task.recurrence} onClose={() => setRepeatOpen(false)}
      onSave={(recurrence) => run(editTaskRecurrence(task.id, recurrence ?? null, isRepeating ? repeatScope : 'series'), 'Could not update repeat schedule')} />}
    <ConfirmDialog
      open={Boolean(confirmAction)}
      onOpenChange={(open) => { if (!open) setConfirmAction(null); }}
      title={confirmAction === 'discard' ? 'Discard unsaved task changes?' : 'Move this task to Trash?'}
      description={confirmAction === 'discard' ? 'Your edits to this task have not been saved yet.' : 'You can restore it from Trash later.'}
      confirmLabel={confirmAction === 'discard' ? 'Discard changes' : 'Move to Trash'}
      destructive
      onConfirm={() => confirmAction === 'discard' ? performClose() : performTrash()}
    />
  </>;
  const handleDrawerKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (
      event.key !== 'ArrowRight'
      || event.altKey
      || event.ctrlKey
      || event.metaKey
      || event.shiftKey
      || event.defaultPrevented
      || event.nativeEvent.isComposing
    ) {
      return;
    }
    if (confirmAction || durationOpen || categoryOpen || repeatOpen || dateOpen) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (
      target?.closest(
        'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"], [role="menuitem"], [data-keyboard-calendar]',
      )
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  if (inline) return <aside aria-label="Task details" onKeyDown={handleDrawerKeyDown} className="task-inspector tasks-view-enter flex max-h-[calc(100dvh-11rem)] min-h-0 w-full flex-col overflow-hidden rounded-xl border border-border bg-card">{content}</aside>;
  return <Sheet open={isOpen && Boolean(currentTask)} onOpenChange={(open) => { if (!open) close(); }}>
    <SheetContent side="right" aria-describedby={undefined}
      onKeyDown={handleDrawerKeyDown}
      onOpenAutoFocus={(event) => {
        const current = document.activeElement;
        openingControl.current = current instanceof HTMLElement && current !== document.body ? current : null;
        event.preventDefault();
        if (event.target instanceof HTMLElement) event.target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={(event) => {
        const target = openingControl.current;
        openingControl.current = null;
        if (onRestoreFocus) { event.preventDefault(); onRestoreFocus(); }
        else if (target?.isConnected) { event.preventDefault(); focusKeyboardElement(target); }
      }}
      className="task-inspector flex h-full w-full max-w-[38rem] flex-col gap-0 overflow-hidden p-0 shadow-none sm:max-w-[38rem]">
      {content}
    </SheetContent>
  </Sheet>;
}
