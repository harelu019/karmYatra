import { taskReminderEnabled } from '@/utils/taskReminders';
import { DateField } from '@/components/ui/date-field';
import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Copy, Play, Repeat, Trash2, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useTasks, type TaskEdits } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useGoals } from '@/hooks/useGoals';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useSettings } from '@/context/SettingsContext';
import type { RecurrenceEditScope, SegmentTask, TaskEditScope, TaskPriority } from '@/types/tasks';
import { prefersReducedMotion } from '@/lib/confetti';
import { collapseMotion } from '@/lib/uiMotion';
import { getRecurrenceLabel } from '@/utils/taskRecurrence';
import { formatTaskDate } from '@/utils/taskLists';
import { formatDurationSeconds } from '@/utils/focusTime';
import { DurationDialModal } from '@/components/modals/DurationDialModal';
import { CategoryManagerModal } from '@/components/modals/CategoryManagerModal';
import { RecurrencePickerModal } from '@/components/modals/RecurrencePickerModal';
import { TaskDateOptions } from '@/components/tasks/TaskDateOptions';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { toast } from '@/lib/toast';
import { requestFocusNotificationPermission } from '@/lib/platform/notifications';

interface TaskInspectorDrawerProps {
  task: SegmentTask | null;
  isOpen: boolean;
  onClose: () => void;
  inline?: boolean;
  onRestoreFocus?: () => void;
  onReschedule?: () => void;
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

const editScopeOptions: { value: TaskEditScope; label: string; hint: string }[] = [
  { value: 'occurrence', label: 'Only this one', hint: 'Updates only this date’s occurrence.' },
  { value: 'future', label: 'This & future', hint: 'Updates this occurrence and all future repeats.' },
  { value: 'series', label: 'All occurrences', hint: 'Renames and updates every occurrence in this series.' },
  { value: 'others', label: 'All except this', hint: 'Updates every other occurrence while keeping this one unchanged.' },
];

export function TaskInspectorDrawer({ task: initialTask, isOpen, onClose, inline = false, onRestoreFocus, onReschedule }: TaskInspectorDrawerProps) {
  const { allTasks, getTaskById, editTask, editTaskRecurrence, moveTaskDate, deleteTask, duplicateTask, addSubtask, toggleSubtask, deleteSubtask, prepareTaskForFocus } = useTasks();
  const currentTask = useMemo(() => initialTask ? getTaskById(initialTask.id) ?? allTasks.find((item) => item.id === initialTask.id) ?? initialTask : null, [allTasks, getTaskById, initialTask]);
  const lastTask = useRef<SegmentTask | null>(null);
  if (currentTask) lastTask.current = currentTask;
  const task = currentTask ?? lastTask.current;
  const { categories } = useCategories();
  const { goals } = useGoals();
  const { sessions } = useFocusSessions();
  const { settings } = useSettings();
  const { todayId } = useActivityDay();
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
  const [durationOpen, setDurationOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [repeatScope, setRepeatScope] = useState<RecurrenceEditScope>('future');
  const [editScope, setEditScope] = useState<TaskEditScope>('occurrence');
  const taskId = currentTask?.id;
  const focusHistory = useMemo(() => taskId ? sessions.flatMap((session) => {
    if (session.phase !== 'focus') return [];
    const seconds = session.taskAttributions?.length
      ? session.taskAttributions.reduce((total, part) => total + (part.taskId === taskId ? part.durationSeconds : 0), 0)
      : session.taskId === taskId ? session.durationSeconds : 0;
    return seconds > 0 ? [{ id: session.id, startedAt: session.startedAt, seconds }] : [];
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt)) : [], [sessions, taskId]);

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
      setEditScope('occurrence');
      setDateOpen(false);
      setRepeatOpen(false);
      setDurationOpen(false);
      setCategoryOpen(false);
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

  if (!task || !draft || baseline.current?.id !== task.id || inline && !isOpen) return null;

  const update = <K extends Field>(field: K, value: Draft[K]) => {
    if (saving) return;
    setDraft((current) => current ? { ...current, [field]: value } : current);
    setDirty((current) => new Set(current).add(field));
    setError('');
  };
  const close = () => {
    if (saving) return;
    if (dirty.size && !window.confirm('Discard unsaved task changes?')) return;
    savedDrafts.current.delete(task.id);
    setDraft(taskDraft(task, settings.taskReminderMinutesBefore));
    baseline.current = task;
    setDirty(new Set());
    setError('');
    onClose();
    if (inline) onRestoreFocus?.();
  };
  const isRepeating = Boolean(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules);
  const reducedMotion = settings.reduceMotion || prefersReducedMotion();
  const activeScopeOption = editScopeOptions.find((opt) => opt.value === editScope) ?? editScopeOptions[0];

  const save = async () => {
    if (!dirty.size || saving || !baseline.current) return;
    if (!draft.title.trim()) { setError('Enter a task title.'); return; }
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
    const appliedScope = isRepeating ? editScope : undefined;
    setSaving(true);
    setError('');
    try {
      await editTask(task.id, edits, expected, appliedScope);
      if (baseline.current?.id === task.id) {
        setDirty(new Set());
        if (appliedScope === 'others') {
          setDraft(taskDraft(task, settings.taskReminderMinutesBefore));
          baseline.current = task;
        } else {
          const confirmed = { ...baseline.current };
          for (const field of dirty) Object.assign(confirmed, { [field]: normalized[field] ?? undefined });
          baseline.current = confirmed;
        }
      }
      savedDrafts.current.delete(task.id);
      if (appliedScope === 'series') toast.success('Updated all occurrences in series.');
      else if (appliedScope === 'future') toast.success('Updated this and future occurrences.');
      else if (appliedScope === 'others') toast.success('Updated all other occurrences (this one kept unchanged).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes. Please retry.');
    } finally { setSaving(false); }
  };
  const run = (action: Promise<unknown>, message: string) => { void action.catch((err) => toast.error(err instanceof Error ? err.message : message)); };
  const startFocus = async () => {
    if (dirty.size) { setError('Save or discard your changes before starting Focus.'); return; }
    try {
      const prepared = await prepareTaskForFocus(task.id);
      onClose();
      setLocation(`/focus?taskId=${encodeURIComponent(prepared.id)}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not prepare this task for focus.'); }
  };
  const remove = async () => {
    if (!window.confirm('Move this task to Trash? You can restore it later.')) return;
    try { await deleteTask(task.id); onClose(); if (inline) onRestoreFocus?.(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not delete this task.'); }
  };
  const subtasks = task.subtasks || [];
  const content = <>
    <div className="flex items-center justify-between border-b border-border/60 p-4">
      {inline ? <h2 className="text-sm font-semibold">Task details</h2> : <SheetTitle className="text-sm">Task details</SheetTitle>}
      {inline && <button type="button" onClick={close} aria-label="Close task details" className="rounded-lg p-1 focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>}
    </div>
    <div className="flex-1 space-y-5 overflow-y-auto p-4">
      {task.status === 'pending' && <Button type="button" className="w-full" disabled={saving} onClick={() => void startFocus()}><Play className="mr-2 h-4 w-4" /> Start Focus</Button>}
      <Button type="button" variant="outline" className="w-full" disabled={saving || duplicating} onClick={async () => {
        if (duplicating) return;
        setDuplicating(true);
        try { await duplicateTask(task.id); toast.success('Saved task duplicated as a new, independent task.'); }
        catch (err) { toast.error(err instanceof Error ? err.message : 'Could not duplicate task.'); }
        finally { setDuplicating(false); }
      }}><Copy className="mr-2 h-4 w-4" />{duplicating ? 'Duplicating…' : 'Duplicate task'}</Button>
      {dirty.size > 0 && <p className="text-xs text-muted-foreground">Duplication uses the saved task; save your changes first to include them.</p>}
      <div className="space-y-1.5">
        <Label>Planned date</Label>
        <div className="flex items-center justify-between gap-2"><span className="text-sm">{formatTaskDate(task.dateId) || 'Unscheduled'}</span><Button type="button" size="sm" variant="outline" onClick={() => onReschedule ? onReschedule() : setDateOpen((open) => !open)} aria-expanded={onReschedule ? undefined : dateOpen}>Reschedule</Button></div>
        {!onReschedule && dateOpen && <TaskDateOptions key={task.id} todayId={todayId} initialDateId={task.dateId || todayId} submitLabel="Move task" onSelect={(dateId) => { void moveTaskDate(task.id, dateId).then(() => setDateOpen(false)).catch((err) => toast.error(err instanceof Error ? err.message : 'Could not reschedule task')); }} />}
      </div>
      <div className="space-y-1.5"><Label htmlFor="inspector-title">Title</Label><Input id="inspector-title" value={draft.title} onChange={(e) => update('title', e.target.value)} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label htmlFor="inspector-time">Scheduled start</Label><Input id="inspector-time" type="time" value={draft.scheduledTime} onChange={(e) => update('scheduledTime', e.target.value)} /></div>
        <div className="space-y-1.5"><div className="flex items-center justify-between"><Label htmlFor="inspector-estimate">Estimate (minutes)</Label><button type="button" onClick={() => setDurationOpen(true)} className="text-xs text-primary underline">Dial</button></div><Input id="inspector-estimate" type="number" min="1" max="600" value={draft.estimatedMinutes || ''} onChange={(e) => update('estimatedMinutes', Number(e.target.value))} /></div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="inspector-deadline">Deadline</Label><DateField id="inspector-deadline" value={draft.dueDate} onChange={(e) => update('dueDate', e.target.value)} /></div>
      {(focusHistory.length > 0 || Boolean(task.actualMinutes)) && <details className="rounded-xl border border-border/60 p-3">
        <summary className="cursor-pointer text-sm font-medium">Focus history <span className="text-xs font-normal text-muted-foreground">
          {formatDurationSeconds(focusHistory.reduce((seconds, session) => seconds + session.seconds, 0) || (task.actualMinutes ?? 0) * 60)}
        </span></summary>
        {focusHistory.length > 0 && <ul className="mt-2 divide-y divide-border text-xs">
          {focusHistory.slice(0, 5).map((session) => <li className="flex justify-between gap-2 py-1.5" key={session.id}>
            <time dateTime={session.startedAt}>{new Date(session.startedAt).toLocaleDateString()}</time>
            <span>{formatDurationSeconds(session.seconds)}</span>
          </li>)}
        </ul>}
      </details>}
      <div className="space-y-3 rounded-xl border border-border/60 p-3">
        <label className="flex items-center justify-between gap-3 text-sm"><span>Remind me before this task</span><input type="checkbox" checked={draft.reminderEnabled} onChange={(e) => { update('reminderEnabled', e.target.checked); if (e.target.checked && settings.taskRemindersEnabled) void requestFocusNotificationPermission().catch(() => false); }} /></label>
        <label className="flex items-center justify-between gap-3 text-xs">Reminder lead time<select value={draft.reminderMinutesBefore} onChange={(e) => update('reminderMinutesBefore', Number(e.target.value) as 5 | 15 | 30)} className="rounded-lg border bg-background p-2"><option value={5}>5 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option></select></label>
        {!settings.taskRemindersEnabled && <p className="text-xs text-muted-foreground">Enable scheduled task reminders in Settings to receive them.</p>}
      </div>
      <div className="space-y-2"><Label htmlFor="inspector-priority">Priority</Label><select id="inspector-priority" value={draft.priority ?? ''} onChange={(e) => update('priority', e.target.value ? Number(e.target.value) as TaskPriority : undefined)} className="w-full rounded-lg border bg-background p-2 text-sm"><option value="">None</option><option value="1">High</option><option value="2">Medium</option><option value="3">Low</option></select></div>
      <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor="inspector-category">Category</Label><button type="button" onClick={() => setCategoryOpen(true)} className="text-xs text-primary underline">Manage</button></div><select id="inspector-category" value={draft.categoryId} onChange={(e) => update('categoryId', e.target.value)} className="w-full rounded-lg border bg-background p-2 text-sm"><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div className="space-y-2"><Label htmlFor="inspector-goal">Supports a goal</Label><select id="inspector-goal" value={draft.goalId} onChange={(e) => update('goalId', e.target.value)} className="w-full rounded-lg border bg-background p-2 text-sm"><option value="">No goal linked</option>{goals.filter((g) => g.status === 'active' || g.id === task.goalId).map((g) => <option key={g.id} value={g.id}>{g.title}{g.status !== 'active' ? ' (inactive)' : ''}</option>)}</select></div>
      <div className="space-y-2"><Label htmlFor="inspector-notes">Notes &amp; equations</Label><Textarea id="inspector-notes" rows={4} value={draft.notes} onChange={(e) => update('notes', e.target.value)} /></div>
      <div className="space-y-2 border-t pt-4"><div className="flex items-center justify-between"><span className="text-sm font-medium">Repeat: {getRecurrenceLabel(task.recurrence)}</span><Button type="button" variant="outline" size="sm" onClick={() => setRepeatOpen(true)}><Repeat className="mr-1 h-3 w-3" /> Configure</Button></div>{isRepeating && <label className="block text-xs">Apply repeat schedule changes to<select value={repeatScope} onChange={(e) => setRepeatScope(e.target.value as RecurrenceEditScope)} className="mt-1 w-full rounded-lg border bg-background p-2"><option value="occurrence">Only this occurrence</option><option value="future">This and future occurrences</option><option value="series">Entire series</option></select></label>}</div>
      <div className="space-y-2 border-t pt-4"><h3 className="text-sm font-medium">Checklist ({subtasks.filter((s) => s.completed).length}/{subtasks.length})</h3>{subtasks.map((st) => <div key={st.id} className="flex items-center gap-2"><button type="button" onClick={() => run(toggleSubtask(task.id, st.id), 'Could not update subtask')} aria-label={`${st.completed ? 'Reopen' : 'Complete'} ${st.title}`} className="flex flex-1 items-center gap-2 text-left text-sm"><CheckCircle2 className={`h-4 w-4 ${st.completed ? 'text-primary' : 'text-muted-foreground'}`} /><span className={st.completed ? 'line-through' : ''}>{st.title}</span></button><button type="button" aria-label={`Delete ${st.title}`} onClick={() => run(deleteSubtask(task.id, st.id), 'Could not delete subtask')} className="rounded p-1 focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button></div>)}<form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!subtaskTitle.trim()) return; void addSubtask(task.id, subtaskTitle.trim()).then(() => setSubtaskTitle('')).catch(() => toast.error('Could not add subtask')); }}><Input aria-label="New subtask" placeholder="Add subtask" value={subtaskTitle} onChange={(e) => setSubtaskTitle(e.target.value)} /><Button type="submit" size="sm" variant="secondary">Add</Button></form></div>
      {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error} Your draft is still here.</p>{dirty.size > 0 && <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" onClick={() => { baseline.current = task; setError('Latest task values loaded as the save baseline. Review your draft and save again to apply it.'); }}>Keep my draft</Button><Button type="button" size="sm" variant="outline" onClick={() => { baseline.current = task; setDraft(taskDraft(task, settings.taskReminderMinutesBefore)); setDirty(new Set()); setError(''); }}>Use latest values</Button></div>}</div>}
    </div>
    <div className="border-t border-border/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <AnimatePresence initial={false}>
        {isRepeating && dirty.size > 0 && (
          <motion.div key="repeat-edit-scope" {...collapseMotion(reducedMotion)} className="overflow-hidden">
            <div className="mb-3 space-y-2 rounded-xl border border-border/60 bg-muted/25 p-2.5">
              <p className="text-[11px] font-semibold text-foreground">Apply changes to</p>
              <div role="radiogroup" aria-label="Apply changes to repeating task" className="grid grid-cols-2 gap-1.5">
                {editScopeOptions.map((option) => {
                  const selected = editScope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={saving}
                      onClick={() => setEditScope(option.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-[background-color,border-color,color] duration-150 ${
                        selected
                          ? 'border-primary/60 bg-primary/12 text-primary'
                          : 'border-border/60 bg-background/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">{activeScopeOption.hint}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex items-center justify-between gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => void remove()}><Trash2 className="mr-1 h-4 w-4" /> Delete</Button><div className="flex gap-2"><Button type="button" size="sm" variant="outline" onClick={close}>Close</Button><Button type="button" size="sm" disabled={!dirty.size || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</Button></div></div>
    </div>
    <DurationDialModal isOpen={durationOpen} initialMinutes={draft.estimatedMinutes || 25} onClose={() => setDurationOpen(false)} onSave={(minutes) => update('estimatedMinutes', minutes)} />
    <CategoryManagerModal isOpen={categoryOpen} selectedCategoryId={draft.categoryId} onClose={() => setCategoryOpen(false)} onSelectCategory={(id) => update('categoryId', id || '')} />
    <RecurrencePickerModal isOpen={repeatOpen} initialRecurrence={task.recurrence} onClose={() => setRepeatOpen(false)} onSave={(rec) => run(editTaskRecurrence(task.id, rec ?? null, task.recurrence || task.recurrenceSeriesId ? repeatScope : 'series'), 'Could not update repeat schedule')} />
  </>;
  return inline ? <aside aria-label="Task details" className="app-glass-surface tasks-view-enter flex max-h-[calc(100dvh-11rem)] min-h-0 w-full flex-col overflow-hidden rounded-xl border border-border">{content}</aside> : <Sheet open={isOpen && Boolean(currentTask)} onOpenChange={(open) => { if (!open) close(); }}><SheetContent side="right" aria-describedby={undefined} onCloseAutoFocus={(event) => { if (onRestoreFocus) { event.preventDefault(); onRestoreFocus(); } }} className={`flex h-full w-full max-w-md flex-col gap-0 overflow-hidden p-0 data-[state=closed]:duration-150 data-[state=open]:duration-200 motion-reduce:animate-none motion-reduce:transition-none ${settings.reduceMotion ? '!animate-none !transition-none' : ''}`}>{content}</SheetContent></Sheet>;
}
