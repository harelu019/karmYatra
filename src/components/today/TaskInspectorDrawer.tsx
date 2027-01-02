import { taskReminderEnabled } from '@/utils/taskReminders';
import { DateField } from '@/components/ui/date-field';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, CalendarClock, Check, ChevronDown, ChevronRight, ClipboardList, Copy, FileText, Layers3, Pause, Pencil, Play, Repeat, Timer, Trash2, X, type LucideIcon } from 'lucide-react';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';
import { useLocation } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useTasks, type TaskEdits } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useGoals } from '@/hooks/useGoals';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { focusKeyboardElement } from '@/utils/workspaceKeyboardFocus';
import type { RecurrenceEditScope, SegmentTask, TaskEditScope, TaskEstimateMode, TaskPriority } from '@/types/tasks';
import { getEffectiveTaskRecurrence, getOccurrenceDate, getRecurrenceLabel, isPartOfRecurrenceSeries } from '@/utils/taskRecurrence';
import { parseLocalDateId } from '@/utils/localDate';
import { compareTaskManualOrder, formatTaskDate, type ParentTrashChildStrategy } from '@/utils/taskLists';
import { formatDurationSeconds } from '@/utils/focusTime';
import { focusTaskTarget } from '@/utils/focusQueue';
import { taskEditFields } from '@/utils/taskCommandRules';
import { computeEffectiveEstimateMinutes, formatEstimateBreakdown } from '@/utils/taskHierarchy';
import { shouldPromptParentCompletion, subtaskCompletionKey, type SubtaskCompletionTarget } from '@/utils/subtaskCollapse';
import { DurationDialModal } from '@/components/modals/DurationDialModal';
import { CategoryManagerModal } from '@/components/modals/CategoryManagerModal';
import { RecurrencePickerModal } from '@/components/modals/RecurrencePickerModal';
import { SubtaskScopeDialog, type RepeatingSubtaskActionKind } from '@/components/tasks/SubtaskScopeDialog';
import { CssCollapse } from '@/components/ui/css-motion';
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
  onDeleteTask?: (task: SegmentTask, childStrategy?: ParentTrashChildStrategy) => Promise<void>;
  onMoveTaskDate?: (task: SegmentTask, dateId: string) => Promise<void>;
}

type Draft = {
  title: string;
  estimatedMinutes: number;
  estimateMode: TaskEstimateMode;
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
const fields: Field[] = ['title', 'estimatedMinutes', 'estimateMode', 'scheduledTime', 'dueDate', 'reminderEnabled', 'reminderMinutesBefore', 'priority', 'categoryId', 'goalId', 'notes'];

function taskDraft(task: SegmentTask, reminderDefault: 5 | 15 | 30): Draft {
  return {
    title: task.title || '', estimatedMinutes: task.estimatedMinutes ?? 0,
    estimateMode: !task.parentTaskId && task.estimateMode === 'sum_with_subtasks' ? 'sum_with_subtasks' : 'manual',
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
      <CollapsibleTrigger className="group flex w-full min-w-0 items-center gap-2 rounded-[inherit] px-2.5 py-2 text-left focus-visible:outline-ring sm:gap-2.5 sm:px-3.5 sm:py-3">
        <span className="task-inspector-tile-icon grid size-6 shrink-0 place-items-center rounded-md sm:size-8 sm:rounded-lg">
          <Icon aria-hidden="true" className="size-3.5 sm:size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold leading-tight sm:text-sm">{title}</span>
          {summary && <span className="mt-0.5 block truncate text-[11px] font-normal text-muted-foreground sm:text-xs">{summary}</span>}
        </span>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none sm:size-4" />
      </CollapsibleTrigger>
    </h3>
    <CollapsibleContent>
      <div className="space-y-2 border-t border-border/50 px-2.5 py-2.5 sm:space-y-3 sm:px-3.5 sm:py-3.5">{children}</div>
    </CollapsibleContent>
  </Collapsible>;
}

const fieldSelect = 'min-h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-xs focus-visible:outline-ring sm:min-h-9 sm:rounded-xl sm:px-2.5 sm:text-sm';

interface InspectorNavFrame {
  taskId: string;
  scrollTop: number;
  focusedSubtaskId?: string;
}

export function TaskInspectorDrawer({ task: initialTask, isOpen, onClose, inline = false, onRestoreFocus, onReschedule, onDeleteTask, onMoveTaskDate }: TaskInspectorDrawerProps) {
  const { allTasks, storedTasks, loading: tasksLoading, getTaskById, editTask, editTaskRecurrence, moveTaskDate, deleteTask, duplicateTask, addTask, reorderSubtasks, addRepeatingSubtask, editRepeatingSubtask, deleteRepeatingSubtask, reorderRepeatingSubtasks, toggleSubtask, deleteSubtask, promoteChecklistItem, toggleTaskStatus, unnestAndReorderTask, prepareTaskForFocus } = useTasks();
  const [navStack, setNavStack] = useState<InspectorNavFrame[]>([]);
  const [activeNavTaskId, setActiveNavTaskId] = useState<string | null>(null);
  const prevInitialTaskId = useRef<string | undefined>(initialTask?.id);
  const pendingNavRestore = useRef<InspectorNavFrame | null>(null);
  const pendingDiscardTargetRef = useRef<'close' | 'pop'>('close');
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const subtaskTitleRefs = useRef(new Map<string, HTMLButtonElement>());
  const promotedTaskCache = useRef(new Map<string, SegmentTask>());

  const targetTaskId = activeNavTaskId ?? initialTask?.id;
  const targetIsTrashed = Boolean(targetTaskId && storedTasks.find((item) => item.id === targetTaskId)?.deletedAt);
  const resolvedTask = useMemo(
    () => (
      targetTaskId && !targetIsTrashed
        ? getTaskById(targetTaskId)
          ?? allTasks.find((item) => item.id === targetTaskId)
          ?? promotedTaskCache.current.get(targetTaskId)
          ?? (!activeNavTaskId ? initialTask : null)
        : null
    ),
    [activeNavTaskId, allTasks, getTaskById, initialTask, targetIsTrashed, targetTaskId],
  );
  const currentTask = targetIsTrashed ? null : resolvedTask;
  const lastTask = useRef<SegmentTask | null>(null);
  if (inline && (!isOpen || !initialTask)) lastTask.current = null;
  else if (currentTask) lastTask.current = currentTask;
  const task = currentTask ?? lastTask.current;
  const parentTask = useMemo(
    () => (task?.parentTaskId ? getTaskById(task.parentTaskId) ?? allTasks.find((item) => item.id === task.parentTaskId && !item.deletedAt) ?? null : null),
    [allTasks, getTaskById, task?.parentTaskId],
  );
  const linkedChildTasks = useMemo(
    () => (
      task
        ? allTasks
            .filter((item) => !item.deletedAt && item.parentTaskId === task.id)
            .sort(compareTaskManualOrder)
        : []
    ),
    [allTasks, task],
  );
  const subtasks = useMemo(() => currentTask?.subtasks ?? [], [currentTask?.subtasks]);
  const { categories } = useCategories();
  const { goals } = useGoals();
  const { sessions } = useFocusSessions();
  const { activeSession, toggleFocusTask } = useFocusTimer();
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
  const [repeatScopeTouched, setRepeatScopeTouched] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'discard' | 'trash' | null>(null);
  const [showCompleteParentPrompt, setShowCompleteParentPrompt] = useState(false);
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editingSubtaskTitle, setEditingSubtaskTitle] = useState('');
  const [scopeBusy, setScopeBusy] = useState(false);
  const [pendingScopeAction, setPendingScopeAction] = useState<{
    kind: RepeatingSubtaskActionKind;
    subtaskTitle?: string;
    parentTitle?: string;
    dateLabel?: string;
    run: (scope: RecurrenceEditScope) => Promise<void>;
  } | null>(null);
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
  const subtaskFocusSeconds = useMemo(() => {
    if (!isOpen || linkedChildTasks.length === 0) return 0;
    const childIds = new Set(linkedChildTasks.map((child) => child.id));
    let total = 0;
    for (const session of sessions) {
      if (session.phase !== 'focus') continue;
      if (session.taskAttributions?.length) {
        for (const part of session.taskAttributions) {
          if (part.taskId && childIds.has(part.taskId)) total += part.durationSeconds;
        }
      } else if (session.taskId && childIds.has(session.taskId)) {
        total += session.durationSeconds;
      }
    }
    return total;
  }, [isOpen, linkedChildTasks, sessions]);

  // Reset drilldown navigation whenever the drawer closes or an external task replaces the root selection.
  useEffect(() => {
    const externalChanged = prevInitialTaskId.current !== initialTask?.id;
    prevInitialTaskId.current = initialTask?.id;
    if (!isOpen || externalChanged) {
      setNavStack([]);
      setActiveNavTaskId(null);
      pendingNavRestore.current = null;
      if (!isOpen) {
        savedDrafts.current.clear();
        promotedTaskCache.current.clear();
      }
    }
  }, [initialTask?.id, isOpen]);

  // If the inspected task or drilled-in subtask is deleted/moved externally, return smoothly to a live parent or close.
  useEffect(() => {
    if (!isOpen) return;
    if (!targetIsTrashed && currentTask) return;
    if (!targetIsTrashed && tasksLoading) return;
    if (activeNavTaskId && navStack.length > 0) {
      for (let i = navStack.length - 1; i >= 0; i -= 1) {
        const frame = navStack[i];
        const frameTrashed = storedTasks.find((item) => item.id === frame.taskId)?.deletedAt;
        const frameLive = !frameTrashed && (getTaskById(frame.taskId) || allTasks.some((item) => item.id === frame.taskId));
        if (frameLive) {
          pendingNavRestore.current = frame;
          setNavStack(navStack.slice(0, i));
          setActiveNavTaskId(frame.taskId === initialTask?.id ? null : frame.taskId);
          return;
        }
      }
    }
    setNavStack([]);
    setActiveNavTaskId(null);
    pendingNavRestore.current = null;
    onClose();
  }, [activeNavTaskId, allTasks, currentTask, getTaskById, initialTask?.id, isOpen, navStack, onClose, storedTasks, targetIsTrashed, tasksLoading]);

  // Restore exact parent scroll position and subtask trigger focus after popping back.
  useEffect(() => {
    const pending = pendingNavRestore.current;
    if (!pending || task?.id !== pending.taskId) return;
    pendingNavRestore.current = null;
    requestAnimationFrame(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = pending.scrollTop;
      if (pending.focusedSubtaskId) {
        const titleBtn = subtaskTitleRefs.current.get(pending.focusedSubtaskId);
        if (titleBtn?.isConnected) titleBtn.focus({ preventScroll: true });
      }
    });
  }, [task?.id]);

  const draftRef = useRef(draft);
  draftRef.current = draft;

  // A new selection starts a draft. Refreshes merge only fields the user has not edited.
  useEffect(() => {
    if (baseline.current?.id !== task?.id) {
      const previousDraft = draftRef.current;
      if (baseline.current && previousDraft && dirtyRef.current.size) savedDrafts.current.set(baseline.current.id, { draft: previousDraft, dirty: new Set(dirtyRef.current), baseline: baseline.current });
      if (!task) { baseline.current = null; return; }
      const saved = savedDrafts.current.get(task.id);
      baseline.current = saved?.baseline ?? task;
      setDraft(saved?.draft ?? taskDraft(task, settings.taskReminderMinutesBefore));
      setDirty(saved?.dirty ?? new Set());
      setError('');
      setSubtaskTitle('');
      setRepeatScope('future');
      setRepeatScopeTouched(false);
      setDateOpen(false);
      setDateError('');
      setRepeatOpen(false);
      setDurationOpen(false);
      setCategoryOpen(false);
      setConfirmAction(null);
      setShowCompleteParentPrompt(false);
      setEditingSubtaskId(null);
      setEditingSubtaskTitle('');
      setPendingScopeAction(null);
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

  const tasksLookup = useMemo(() => {
    const map = new Map<string, SegmentTask>();
    for (const item of storedTasks) map.set(item.id, item);
    for (const item of allTasks) map.set(item.id, item);
    return map;
  }, [allTasks, storedTasks]);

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
    setRepeatScopeTouched(false);
    setConfirmAction(null);
    setShowCompleteParentPrompt(false);
    setEditingSubtaskId(null);
    setEditingSubtaskTitle('');
    setPendingScopeAction(null);
    setNavStack([]);
    setActiveNavTaskId(null);
    pendingNavRestore.current = null;
    onClose();
    if (inline) onRestoreFocus?.();
  };

  const performPop = () => {
    savedDrafts.current.delete(task.id);
    const previous = navStack[navStack.length - 1];
    if (!previous) {
      performClose();
      return;
    }
    pendingNavRestore.current = previous;
    setNavStack((prev) => prev.slice(0, -1));
    setActiveNavTaskId(previous.taskId === initialTask?.id ? null : previous.taskId);
    setError('');
    setDateOpen(false);
    setDateError('');
    setRepeatOpen(false);
    setDurationOpen(false);
    setCategoryOpen(false);
    setSubtaskTitle('');
    setConfirmAction(null);
  };

  const openChildOrRelatedTask = (nextTaskId: string, focusedSubtaskId?: string) => {
    if (savingRef.current || moveInProgress.current) return;
    setNavStack((prev) => [
      ...prev,
      { taskId: task.id, scrollTop: bodyRef.current?.scrollTop ?? 0, focusedSubtaskId },
    ]);
    setActiveNavTaskId(nextTaskId);
    requestAnimationFrame(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    });
  };

  const close = () => {
    if (savingRef.current || moveInProgress.current) return;
    if (dirty.size) {
      pendingDiscardTargetRef.current = navStack.length > 0 ? 'pop' : 'close';
      setConfirmAction('discard');
      return;
    }
    if (navStack.length > 0) {
      performPop();
      return;
    }
    performClose();
  };
  const activeRecurrence = getEffectiveTaskRecurrence(task, tasksLookup);
  const isRepeating = Boolean(activeRecurrence);
  const parentRecurrence = parentTask ? getEffectiveTaskRecurrence(parentTask, tasksLookup) : undefined;
  const isChildOfRepeatingParent = Boolean(task.parentTaskId && (parentRecurrence || activeRecurrence));
  const belongsToSeries = isPartOfRecurrenceSeries(task);

  const save = async (scope?: TaskEditScope) => {
    if (!dirty.size || savingRef.current || moveInProgress.current || !baseline.current) return;
    if (!draft.title.trim()) { setError('Enter a task title.'); titleInput.current?.focus(); return; }
    if (draft.dueDate && !parseLocalDateId(draft.dueDate)) { setError('Enter a valid deadline in YYYY-MM-DD format.'); return; }
    const edits: TaskEdits = {};
    const expected: Partial<SegmentTask> = {};
    const allowsZeroEstimate = !task.parentTaskId && draft.estimateMode === 'sum_with_subtasks';
    const normalized: TaskEdits = {
      title: draft.title.trim(),
      estimatedMinutes: draft.estimatedMinutes > 0
        ? Math.max(1, Math.min(600, Math.round(draft.estimatedMinutes)))
        : allowsZeroEstimate ? 0 : null,
      estimateMode: !task.parentTaskId ? draft.estimateMode : undefined,
      scheduledTime: draft.scheduledTime || null,
      dueDate: draft.dueDate || null,
      reminderEnabled: draft.reminderEnabled,
      reminderMinutesBefore: draft.reminderMinutesBefore,
      priority: !task.parentTaskId ? (draft.priority ?? null) : undefined,
      categoryId: !task.parentTaskId ? (draft.categoryId || null) : undefined,
      goalId: draft.goalId || null,
      notes: draft.notes.trim() || null,
    };
    for (const field of dirty) {
      if (normalized[field] !== undefined || (field !== 'estimateMode' && field !== 'priority' && field !== 'categoryId')) {
        Object.assign(edits, { [field]: normalized[field] });
        Object.assign(expected, { [field]: baseline.current[field] });
      }
    }
    const appliedScope = isRepeating ? scope ?? 'occurrence' : undefined;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const normalizedEdits = taskEditFields(edits, settings.autoCapitalizeTasks);
      if (isChildOfRepeatingParent && appliedScope && (appliedScope === 'occurrence' || appliedScope === 'future' || appliedScope === 'series')) {
        await editRepeatingSubtask(task.id, edits, appliedScope);
      } else {
        await editTask(task.id, edits, expected, appliedScope);
      }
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
    if (onMoveTaskDate) {
      setDateOpen(false);
      setDateError('');
      await onMoveTaskDate(task, dateId);
      return;
    }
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
    try {
      await duplicateTask(task.id);
      toast.success(!task.parentTaskId && linkedChildTasks.length > 0 ? 'Task and subtasks duplicated.' : 'Task duplicated.');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not duplicate task.'); }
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
      setShowCompleteParentPrompt(false);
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
      && shouldPromptParentCompletion(
        task.status,
        current,
        { type: 'complete', target },
        successfulCompletions.current,
        pendingReopens.current,
      )
    ) {
      setShowCompleteParentPrompt(true);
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
  const performTrash = async (childStrategy?: ParentTrashChildStrategy) => {
    setConfirmAction(null);
    try {
      if (navStack.length > 0) {
        await deleteTask(task.id, childStrategy ? { childStrategy } : undefined);
        performPop();
        return;
      }
      if (onDeleteTask) {
        const snapshot = task;
        performClose();
        await onDeleteTask(snapshot, childStrategy);
        return;
      }
      await deleteTask(task.id, childStrategy ? { childStrategy } : undefined);
      performClose();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not delete this task.'); }
  };
  const isChildSubtask = Boolean(task.parentTaskId);
  const completedSubtasks = subtasks.filter((item) => item.completed).length;
  const activeLinkedChildTasks = linkedChildTasks.filter((item) => item.status !== 'dropped');
  const droppedLinkedCount = linkedChildTasks.length - activeLinkedChildTasks.length;
  const activeSubtaskTotal = activeLinkedChildTasks.length + subtasks.length;
  const completedActiveSubtasks = completedSubtasks + activeLinkedChildTasks.filter((item) => item.status === 'finished').length;
  const focusSeconds = focusHistory.reduce((total, session) => total + session.seconds, 0) || (task.actualMinutes ?? 0) * 60;
  const combinedFocusSeconds = focusSeconds + subtaskFocusSeconds;
  const estimatePreview = computeEffectiveEstimateMinutes(
    { id: task.id, parentTaskId: task.parentTaskId, estimatedMinutes: draft.estimatedMinutes, estimateMode: draft.estimateMode },
    linkedChildTasks,
  );
  const plannedDate = formatTaskDate(task.dateId) || 'Unscheduled';
  const effectivePriority = isChildSubtask && parentTask ? parentTask.priority : draft.priority;
  const effectiveCategoryId = isChildSubtask && parentTask ? (parentTask.categoryId || '') : draft.categoryId;
  const categoryName = categories.find((category) => category.id === effectiveCategoryId)?.name;
  const goalName = goals.find((goal) => goal.id === draft.goalId)?.title;
  const repeatLabel = getRecurrenceLabel(activeRecurrence);
  const repeatStart = getOccurrenceDate(task);
  const canSave = dirty.size > 0 && !saving && !movingDate;
  const content = <>
    <header className="task-inspector-header flex items-start justify-between gap-2 border-b border-border/60 px-3 py-2 sm:gap-4 sm:px-5 sm:py-3.5">
      <div className="min-w-0 pr-7 sm:pr-8">
        {navStack.length > 0 && (
          <button
            type="button"
            onClick={close}
            className="mb-1 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 focus-visible:outline-ring sm:text-xs"
          >
            <ArrowLeft aria-hidden="true" className="size-3 shrink-0 sm:size-3.5" />
            <span className="truncate">Back to {parentTask?.title || 'parent task'}</span>
          </button>
        )}
        {inline ? <h2 className="text-[13px] font-semibold sm:text-base">{isChildSubtask ? 'Subtask details' : 'Task details'}</h2> : <SheetTitle tabIndex={-1} className="text-[13px] focus:outline-none sm:text-base">{isChildSubtask ? 'Subtask details' : 'Task details'}</SheetTitle>}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted-foreground sm:mt-1 sm:gap-x-2 sm:text-xs">
          <span>{plannedDate}</span>
          <span aria-hidden="true">·</span>
          <span>{task.status === 'finished' ? 'Completed' : task.status === 'dropped' ? 'Dropped' : 'Pending'}</span>
          {isRepeating && <span className="inline-flex items-center gap-1"><Repeat aria-hidden="true" className="size-3" /> Repeating</span>}
        </div>
      </div>
      {inline && <button type="button" onClick={close} aria-label={navStack.length > 0 ? 'Return to parent task' : 'Close task details'} className="rounded-lg p-1 focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></button>}
    </header>

    <div ref={bodyRef} className="task-inspector-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-2 sm:px-5 sm:py-4" aria-busy={saving || movingDate}>
      <div className="task-inspector-grid grid items-start gap-1.5 sm:gap-2.5" key={task.id}>
        <section className="task-inspector-tile task-inspector-title min-w-0 space-y-2 p-2.5 sm:space-y-3 sm:p-3.5" data-wide>
          {isChildSubtask && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] px-2 py-1 text-[11px] sm:px-2.5 sm:py-1.5 sm:text-xs">
              {parentTask ? (
                <button
                  type="button"
                  disabled={saving || movingDate}
                  onClick={() => navStack.length > 0 ? close() : openChildOrRelatedTask(parentTask.id)}
                  className="inline-flex min-w-0 flex-1 items-center gap-1 text-left text-foreground/85 hover:text-primary focus-visible:outline-ring"
                >
                  <span className="shrink-0">Subtask of</span>
                  <strong className="truncate font-semibold text-foreground underline-offset-2 hover:underline">{parentTask.title}</strong>
                </button>
              ) : (
                <span className="min-w-0 flex-1 text-muted-foreground">
                  Linked parent task is unavailable
                </span>
              )}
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
          <div className="space-y-1 sm:space-y-1.5">
            <Label htmlFor={controlsId + '-title'} className="text-[11px] sm:text-xs">Title</Label>
            <Input ref={titleInput} id={controlsId + '-title'} value={draft.title} disabled={saving} autoComplete="off"
              aria-invalid={error === 'Enter a task title.' || undefined} onChange={(event) => update('title', event.target.value)} className="h-8 min-w-0 rounded-lg px-2.5 text-[13px] font-semibold sm:h-9 sm:rounded-xl sm:px-3 sm:text-sm" />
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            {task.status === 'pending' && <Button type="button" size="sm" className="h-8 flex-1 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] sm:h-9 sm:flex-initial sm:rounded-xl sm:px-3 sm:text-xs" disabled={saving || movingDate} onClick={() => void startFocus()}>
              <Play aria-hidden="true" className="size-3 sm:size-3.5" /> Start Focus
            </Button>}
            <Button type="button" size="sm" variant="outline" className="h-8 flex-1 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] sm:h-9 sm:flex-initial sm:rounded-xl sm:px-3 sm:text-xs" disabled={saving || movingDate || duplicating} onClick={() => void duplicate()}>
              <Copy aria-hidden="true" className="size-3 sm:size-3.5" /> {duplicating ? 'Duplicating…' : 'Duplicate'}
            </Button>
          </div>
          {dirty.size > 0 && <p className="text-[11px] text-muted-foreground sm:text-xs">Duplicates use the last saved version.</p>}
        </section>

        <div className="task-inspector-planning" data-date-open={dateOpen || undefined}>
          <InspectorTile title="Schedule & reminders" icon={CalendarClock} tone="timing"
            summary={[draft.scheduledTime, estimatePreview.effectiveEstimatedMinutes ? estimatePreview.effectiveEstimatedMinutes + ' min' : '', draft.reminderEnabled ? 'Reminder on' : ''].filter(Boolean).join(' · ') || plannedDate}>
            <fieldset disabled={saving} className="min-w-0 space-y-2 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div><p className="text-[11px] text-muted-foreground sm:text-xs">Planned date</p><p className="font-medium">{plannedDate}</p></div>
                <Button ref={rescheduleButton} type="button" size="sm" variant="outline" className="h-7 rounded-lg px-2.5 text-[11px] sm:h-8 sm:px-3 sm:text-xs" disabled={movingDate} onClick={event => {
                  if (onReschedule) onReschedule(event.currentTarget);
                  else { setDateError(''); setDateOpen((open) => !open); }
                }}
                  aria-expanded={onReschedule ? undefined : dateOpen} aria-controls={!onReschedule && dateOpen ? controlsId + '-move' : undefined}>Reschedule</Button>
              </div>
              {!onReschedule && <Collapsible open={dateOpen}>
                <CollapsibleContent id={controlsId + '-move'}>
                  <TaskDateOptions key={task.id} todayId={todayId} initialDateId={task.isInbox || !task.dateId ? 'inbox' : task.dateId} allowUnscheduled={!isRepeating || !task.recurrenceSeriesId || task.recurrenceSeriesId === task.id} disabled={movingDate}
                    submitLabel={movingDate ? 'Moving…' : 'Move task'} onSelect={(dateId) => void moveToDate(dateId)} />
                  {dateError && <p role="alert" className="mt-2 text-xs text-destructive">{dateError}</p>}
                </CollapsibleContent>
              </Collapsible>}
              <div className="space-y-1 sm:space-y-1.5">
                <Label htmlFor={controlsId + '-time'} className="text-[11px] sm:text-xs">Scheduled start</Label>
                <Input id={controlsId + '-time'} type="time" value={draft.scheduledTime} onChange={(event) => update('scheduledTime', event.target.value)} className="h-8 rounded-lg px-2.5 text-xs sm:h-9 sm:rounded-xl sm:px-3 sm:text-sm" />
              </div>
              {!isChildSubtask && (
                <div className="space-y-1 sm:space-y-1.5">
                  <span className="block text-[11px] font-medium text-muted-foreground sm:text-xs">Time estimate mode</span>
                  <div
                    role="radiogroup"
                    aria-label="Time estimate mode"
                    className="grid grid-cols-2 gap-1 rounded-xl border border-border/60 bg-muted/40 p-1"
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
                      event.preventDefault();
                      event.stopPropagation();
                      const nextMode: TaskEstimateMode =
                        event.key === 'Home' ? 'manual'
                          : event.key === 'End' ? 'sum_with_subtasks'
                            : draft.estimateMode === 'manual' ? 'sum_with_subtasks' : 'manual';
                      update('estimateMode', nextMode);
                      const nextButton = event.currentTarget.querySelector<HTMLButtonElement>(`[data-estimate-mode="${nextMode}"]`);
                      nextButton?.focus();
                    }}
                  >
                    {([
                      { id: 'manual' as const, label: 'Manual estimate' },
                      { id: 'sum_with_subtasks' as const, label: 'Own + Subtasks sum' },
                    ]).map((option) => {
                      const active = draft.estimateMode === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          data-estimate-mode={option.id}
                          tabIndex={active ? 0 : -1}
                          aria-checked={active}
                          onClick={() => update('estimateMode', option.id)}
                          className={`min-h-8 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-ring ${
                            active
                              ? 'bg-background text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="space-y-1 sm:space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <Label htmlFor={controlsId + '-estimate'} className="text-[11px] sm:text-xs">
                    {!isChildSubtask && draft.estimateMode === 'sum_with_subtasks'
                      ? 'Own / buffer estimate (minutes)'
                      : 'Estimate (minutes)'}
                  </Label>
                  <button type="button" onClick={() => setDurationOpen(true)} className="text-[11px] font-semibold text-primary hover:underline sm:text-xs">Use dial</button>
                </div>
                <Input
                  id={controlsId + '-estimate'}
                  type="number"
                  min={!isChildSubtask && draft.estimateMode === 'sum_with_subtasks' ? '0' : '1'}
                  max="600"
                  value={draft.estimatedMinutes === 0 && !(!isChildSubtask && draft.estimateMode === 'sum_with_subtasks') ? '' : draft.estimatedMinutes}
                  onChange={(event) => update('estimatedMinutes', Number(event.target.value))}
                  className="h-8 rounded-lg px-2.5 text-xs sm:h-9 sm:rounded-xl sm:px-3 sm:text-sm"
                />
                {!isChildSubtask && draft.estimateMode === 'sum_with_subtasks' && (
                  <p className="rounded-lg border border-primary/20 bg-primary/[0.06] px-2.5 py-1.5 font-mono text-[11px] font-medium tabular-nums text-foreground/90">
                    {formatEstimateBreakdown(estimatePreview.ownEstimatedMinutes, estimatePreview.subtasksEstimatedMinutes)}
                  </p>
                )}
              </div>
              <div className="space-y-1 sm:space-y-1.5">
                <Label htmlFor={controlsId + '-deadline'} className="block text-[11px] sm:text-xs">Deadline</Label>
                <DateField id={controlsId + '-deadline'} value={draft.dueDate} onDraftChange={(value) => update('dueDate', value)} className="h-8 text-xs sm:h-9 sm:text-sm" />
              </div>
              <label className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <span>Remind me before this task</span>
                <input type="checkbox" checked={draft.reminderEnabled} className="size-4 shrink-0 accent-primary" onChange={(event) => {
                  update('reminderEnabled', event.target.checked);
                  if (event.target.checked && settings.taskRemindersEnabled) void requestFocusNotificationPermission().catch(() => false);
                }} />
              </label>
              <label className="block space-y-1 text-xs sm:space-y-1.5 sm:text-sm">
                <span>Reminder lead time</span>
                <select value={draft.reminderMinutesBefore} onChange={(event) => update('reminderMinutesBefore', Number(event.target.value) as 5 | 15 | 30)} className={fieldSelect}>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                </select>
              </label>
              {!settings.taskRemindersEnabled && <p className="text-[11px] text-muted-foreground sm:text-xs">Enable scheduled task reminders in Settings to receive them.</p>}
            </fieldset>
          </InspectorTile>

          <div className="grid min-w-0 content-start gap-1.5 sm:gap-2.5">
            <InspectorTile title="Organization" icon={Layers3} tone="organize"
              summary={[effectivePriority ? ['High priority', 'Medium priority', 'Low priority'][effectivePriority - 1] : '', categoryName, goalName].filter(Boolean).join(' · ') || 'Priority, category, goal'}>
              <fieldset disabled={saving} className="min-w-0 space-y-2 sm:space-y-3">
                {isChildSubtask ? (
                  <div className="rounded-xl border border-primary/25 bg-primary/[0.06] px-3 py-2.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate font-semibold text-foreground">
                        Inherited from {parentTask?.title || 'parent task'}
                      </p>
                      {parentTask && (
                        <button
                          type="button"
                          disabled={saving || movingDate}
                          onClick={() => navStack.length > 0 ? close() : openChildOrRelatedTask(parentTask.id)}
                          className="shrink-0 font-semibold text-primary hover:underline focus-visible:outline-ring"
                        >
                          Jump to parent
                        </button>
                      )}
                    </div>
                    <p className="text-muted-foreground">
                      Priority: <strong className="font-medium text-foreground">{effectivePriority ? ['High (P1)', 'Medium (P2)', 'Low (P3)'][effectivePriority - 1] : 'None'}</strong>
                      {' · '}
                      Category: <strong className="font-medium text-foreground">{categoryName || 'None'}</strong>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Edit the parent task to update these fields, or choose Move out above to detach.
                    </p>
                  </div>
                ) : (
                  <>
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
                  </>
                )}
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
            <InspectorTile
              title="Repeat schedule"
              icon={Repeat}
              tone="organize"
              summary={isChildSubtask ? (parentTask ? getRecurrenceLabel(getEffectiveTaskRecurrence(parentTask)) : 'Mirrors parent task') : repeatLabel}
            >
              {isChildSubtask ? (
                <div className="rounded-xl border border-primary/25 bg-primary/[0.06] px-3 py-2.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate font-semibold text-foreground">
                      {parentTask ? getRecurrenceLabel(getEffectiveTaskRecurrence(parentTask)) : 'Mirrors parent task'}
                    </p>
                    {parentTask && (
                      <button
                        type="button"
                        disabled={saving || movingDate}
                        onClick={() => navStack.length > 0 ? close() : openChildOrRelatedTask(parentTask.id)}
                        className="shrink-0 font-semibold text-primary hover:underline focus-visible:outline-ring"
                      >
                        Jump to parent
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Subtasks strictly follow their parent task&apos;s repeat schedule. Edit the parent task to change or stop repeats.
                  </p>
                </div>
              ) : (
                <>
                  {(isRepeating || belongsToSeries) && <label className="block space-y-1.5 text-sm">
                    <span>Change the repeat schedule for</span>
                    <select value={repeatScope} disabled={saving} onChange={(event) => { setRepeatScope(event.target.value as RecurrenceEditScope); setRepeatScopeTouched(true); }} className={fieldSelect}>
                      <option value="occurrence">This occurrence</option>
                      <option value="future">This and future occurrences</option>
                      <option value="series">Entire series</option>
                    </select>
                  </label>}
                  <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setRepeatOpen(true)}>
                    <Repeat aria-hidden="true" /> Configure repeats
                  </Button>
                  {(isRepeating || belongsToSeries) && linkedChildTasks.length > 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      Linked subtasks mirror this repeat schedule on each occurrence.
                    </p>
                  )}
                </>
              )}
            </InspectorTile>
          </div>
        </div>

        <InspectorTile title="Notes & equations" icon={FileText} tone="notes" wide
          summary={draft.notes.trim() ? draft.notes.trim().replace(/\s+/g, ' ').slice(0, 96) : undefined}>
          <Textarea aria-label="Notes and equations" rows={3} className="min-h-[4.5rem] text-xs sm:min-h-[6rem] sm:text-sm" value={draft.notes} disabled={saving}
            placeholder="Add notes or equations…" onChange={(event) => update('notes', event.target.value)} />
        </InspectorTile>

        {(!isChildSubtask || linkedChildTasks.length > 0 || subtasks.length > 0) && (
        <InspectorTile
          title={linkedChildTasks.length > 0 ? 'Subtasks & checklist' : 'Checklist'}
          icon={ClipboardList}
          tone="activity"
          summary={`${completedActiveSubtasks} of ${activeSubtaskTotal} completed${droppedLinkedCount > 0 ? ` · ${droppedLinkedCount} dropped` : ''}`}
          wide
        >
          {linkedChildTasks.length > 0 && (
            <ul className="divide-y divide-border/50 rounded-lg border border-border/50 bg-background/40 px-2 sm:px-2.5">
              {linkedChildTasks.map((child, childIndex) => {
                const done = child.status === 'finished';
                const dropped = child.status === 'dropped';
                const isEditingTitle = editingSubtaskId === child.id;
                const childRunning = activeSession?.taskId === child.id && activeSession?.phase === 'focus' && activeSession?.status === 'running';
                const childPaused = activeSession?.taskId === child.id && activeSession?.phase === 'focus' && activeSession?.status === 'paused'
                  && (activeSession.elapsedSeconds > 0 || Boolean(activeSession.hasStarted));
                const moveChild = (delta: -1 | 1) => {
                  const targetIndex = childIndex + delta;
                  if (targetIndex < 0 || targetIndex >= linkedChildTasks.length) return;
                  const nextOrder = linkedChildTasks.map((item) => item.id);
                  const [moved] = nextOrder.splice(childIndex, 1);
                  nextOrder.splice(targetIndex, 0, moved);
                  if (isRepeating) {
                    setPendingScopeAction({
                      kind: 'reorder',
                      subtaskTitle: child.title,
                      parentTitle: task.title,
                      dateLabel: plannedDate,
                      run: async (scope) => {
                        await reorderRepeatingSubtasks(task.id, nextOrder, scope);
                      },
                    });
                  } else {
                    void run(reorderSubtasks(task.id, nextOrder), 'Could not reorder subtasks');
                  }
                };
                const commitRename = () => {
                  const trimmed = editingSubtaskTitle.trim();
                  setEditingSubtaskId(null);
                  setEditingSubtaskTitle('');
                  if (!trimmed || trimmed === child.title) return;
                  if (isRepeating) {
                    setPendingScopeAction({
                      kind: 'edit',
                      subtaskTitle: child.title,
                      parentTitle: task.title,
                      dateLabel: plannedDate,
                      run: async (scope) => {
                        await editRepeatingSubtask(child.id, { title: trimmed }, scope);
                      },
                    });
                  } else {
                    void run(editTask(child.id, { title: trimmed }, { title: child.title }), 'Could not rename subtask');
                  }
                };
                const requestDeleteChild = () => {
                  if (isRepeating) {
                    setPendingScopeAction({
                      kind: 'delete',
                      subtaskTitle: child.title,
                      parentTitle: task.title,
                      dateLabel: plannedDate,
                      run: async (scope) => {
                        await deleteRepeatingSubtask(child.id, scope);
                      },
                    });
                  } else {
                    void run(deleteTask(child.id), 'Could not delete subtask');
                  }
                };
                return (
                  <li key={child.id} className="flex items-center gap-1 py-1.5 sm:gap-1.5 sm:py-2">
                    <button
                      type="button"
                      disabled={saving || movingDate}
                      onClick={(event) => void toggleInspectorSubtask(
                        { kind: 'linked', id: child.id },
                        child.status === 'pending',
                        () => toggleTaskStatus(child.id),
                        'Could not update subtask',
                        event.currentTarget,
                      )}
                      aria-pressed={done}
                      aria-label={`Mark "${child.title}" ${done ? 'pending' : 'completed'}`}
                      className="shrink-0 rounded p-0.5 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      <span aria-hidden="true" data-checked={done} className="task-completion-checkbox size-4">
                        <Check />
                      </span>
                    </button>
                    {isEditingTitle ? (
                      <form
                        className="flex min-w-0 flex-1 items-center gap-1"
                        onSubmit={(event) => {
                          event.preventDefault();
                          commitRename();
                        }}
                      >
                        <Input
                          autoFocus
                          aria-label="Rename subtask"
                          className="h-7 min-w-0 flex-1 text-xs"
                          value={editingSubtaskTitle}
                          onChange={(event) => setEditingSubtaskTitle(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.stopPropagation();
                              setEditingSubtaskId(null);
                              setEditingSubtaskTitle('');
                            }
                          }}
                        />
                        <Button type="submit" size="sm" variant="secondary" className="h-7 px-2 text-[11px]">Save</Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-1.5 text-[11px]"
                          onClick={() => { setEditingSubtaskId(null); setEditingSubtaskTitle(''); }}
                        >
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        ref={(node) => {
                          if (node) subtaskTitleRefs.current.set(child.id, node);
                          else subtaskTitleRefs.current.delete(child.id);
                        }}
                        onClick={() => openChildOrRelatedTask(child.id, child.id)}
                        className="group flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-0.5 text-left text-xs hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring sm:gap-1.5 sm:text-sm"
                        title="Open subtask details"
                      >
                        <span className={done || dropped ? 'min-w-0 flex-1 break-words text-muted-foreground line-through' : 'min-w-0 flex-1 break-words font-medium group-hover:text-primary'}>
                          {child.title}
                        </span>
                        {dropped && (
                          <span className="shrink-0 text-[10px] font-medium text-muted-foreground">Dropped</span>
                        )}
                        {child.estimatedMinutes ? (
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                            ~{child.estimatedMinutes}m
                          </span>
                        ) : null}
                        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                      </button>
                    )}
                    {!isEditingTitle && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        {linkedChildTasks.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={saving || movingDate || childIndex === 0}
                              onClick={() => moveChild(-1)}
                              aria-label={`Move ${child.title} up`}
                              title="Move up"
                              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                            >
                              <ArrowUp className="size-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={saving || movingDate || childIndex === linkedChildTasks.length - 1}
                              onClick={() => moveChild(1)}
                              aria-label={`Move ${child.title} down`}
                              title="Move down"
                              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                            >
                              <ArrowDown className="size-3" aria-hidden="true" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={saving || movingDate}
                          onClick={() => {
                            setEditingSubtaskId(child.id);
                            setEditingSubtaskTitle(child.title);
                          }}
                          aria-label={`Rename ${child.title}`}
                          title="Rename subtask"
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                        >
                          <Pencil className="size-3" aria-hidden="true" />
                        </button>
                        {!done && !dropped && (
                          <button
                            type="button"
                            disabled={saving || movingDate}
                            onClick={async () => {
                              try {
                                const prepared = await prepareTaskForFocus(child.id);
                                toggleFocusTask(focusTaskTarget(prepared));
                              } catch {
                                toast.error('Could not start focus on subtask');
                              }
                            }}
                            data-focus-running={childRunning || undefined}
                            aria-pressed={childRunning}
                            aria-label={childRunning ? `Pause focus on ${child.title}` : childPaused ? `Resume focus on ${child.title}` : `Start focus on ${child.title}`}
                            title={childRunning ? 'Pause focus timer' : childPaused ? 'Resume focus timer' : 'Start focus timer on this subtask'}
                            className={`relative flex size-7 shrink-0 items-center justify-center rounded-lg shadow-xs transition-[background-color,color,transform] duration-150 active:scale-95 disabled:opacity-50 ${
                              childRunning
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground'
                            }`}
                          >
                            <span className="relative flex size-3.5 items-center justify-center" aria-hidden="true">
                              <Play className={`ml-0.5 absolute size-3 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${childRunning ? 'scale-50 rotate-45 opacity-0' : 'scale-100 rotate-0 opacity-100'}`} />
                              <Pause className={`absolute size-3 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${childRunning ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-45 opacity-0'}`} />
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={saving || movingDate}
                          onClick={requestDeleteChild}
                          aria-label={`Delete ${child.title}`}
                          title="Delete subtask"
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                        >
                          <Trash2 className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <CssCollapse open={showCompleteParentPrompt && task.status === 'pending'}>
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.08] px-3 py-2 text-xs"
            >
              <span className="font-medium text-foreground">All subtasks completed — mark parent task done?</span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-2.5 text-[11px]"
                  disabled={saving || movingDate}
                  onClick={() => {
                    setShowCompleteParentPrompt(false);
                    void run(toggleTaskStatus(task.id), 'Could not complete parent task');
                  }}
                >
                  Complete parent
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setShowCompleteParentPrompt(false)}
                >
                  Keep open
                </Button>
              </div>
            </div>
          </CssCollapse>
          {subtasks.length > 0 && <ul className="divide-y divide-border/50 rounded-lg border border-border/50 bg-background/40 px-2 sm:px-2.5">
            {subtasks.map((item) => <li key={item.id} className="flex items-center gap-1.5 py-1.5 sm:gap-2 sm:py-2">
              <button type="button" onClick={(event) => void toggleInspectorSubtask(
                { kind: 'checklist', id: item.id },
                !item.completed,
                () => toggleSubtask(task.id, item.id),
                'Could not update subtask',
                event.currentTarget,
              )}
                aria-pressed={item.completed}
                aria-label={`Mark "${item.title}" ${item.completed ? 'pending' : 'completed'}`}
                className="shrink-0 rounded p-0.5 focus-visible:ring-2 focus-visible:ring-ring">
                <span aria-hidden="true" data-checked={item.completed} className="task-completion-checkbox size-4">
                  <Check />
                </span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const promoted = await promoteChecklistItem(task.id, item.id);
                    if (promoted) {
                      promotedTaskCache.current.set(promoted.id, promoted);
                      openChildOrRelatedTask(promoted.id, promoted.id);
                    }
                  } catch {
                    toast.error('Could not open subtask details');
                  }
                }}
                className="group flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-0.5 text-left text-xs hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring sm:gap-1.5 sm:text-sm"
                title="Open subtask details"
              >
                <span className={item.completed ? 'min-w-0 flex-1 break-words text-muted-foreground line-through' : 'min-w-0 flex-1 break-words font-medium group-hover:text-primary'}>
                  {item.title}
                </span>
                <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </button>
              <button type="button" aria-label={'Delete ' + item.title} onClick={() => run(deleteSubtask(task.id, item.id), 'Could not delete subtask')}
                className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden="true" className="size-4" /></button>
            </li>)}
          </ul>}
          {!isChildSubtask && (
            <form className="flex min-w-0 gap-1.5" onSubmit={async (event) => {
              event.preventDefault();
              const trimmed = subtaskTitle.trim();
              if (!trimmed) return;
              if (isRepeating) {
                setPendingScopeAction({
                  kind: 'add',
                  subtaskTitle: trimmed,
                  parentTitle: task.title,
                  dateLabel: plannedDate,
                  run: async (scope) => {
                    await addRepeatingSubtask(
                      task.id,
                      {
                        title: trimmed,
                        dateId: task.dateId,
                        isInbox: task.isInbox,
                        segmentId: task.segmentId,
                        segmentName: task.segmentName,
                      },
                      scope,
                    );
                    setSubtaskTitle('');
                  },
                });
                return;
              }
              try {
                await addTask({
                  title: trimmed,
                  dateId: task.dateId,
                  isInbox: task.isInbox,
                  parentTaskId: task.id,
                  segmentId: task.segmentId,
                  segmentName: task.segmentName,
                });
                setSubtaskTitle('');
              } catch {
                toast.error('Could not add subtask');
              }
            }}>
              <Input aria-label="New subtask" className="h-8 min-w-0 text-xs sm:h-9 sm:text-sm" placeholder="Add subtask" value={subtaskTitle} onChange={(event) => setSubtaskTitle(event.target.value)} />
              <Button type="submit" size="sm" variant="secondary" className="h-8 px-2.5 text-xs sm:h-9 sm:px-3" disabled={!subtaskTitle.trim()}>Add</Button>
            </form>
          )}
        </InspectorTile>
        )}

        {combinedFocusSeconds > 0 && <InspectorTile title="Focus history" icon={Timer} tone="timing" summary={subtaskFocusSeconds > 0 ? `${formatDurationSeconds(combinedFocusSeconds)} total` : formatDurationSeconds(focusSeconds)} wide>
          {subtaskFocusSeconds > 0 && (
            <p className="rounded-lg border border-primary/20 bg-primary/[0.06] px-2.5 py-1.5 font-mono text-[11px] font-medium tabular-nums text-foreground/90">
              {formatDurationSeconds(focusSeconds)} direct + {formatDurationSeconds(subtaskFocusSeconds)} subtasks = {formatDurationSeconds(combinedFocusSeconds)} total
            </p>
          )}
          {focusHistory.length > 0 ? <ul className="divide-y divide-border/50 text-xs sm:text-sm">
            {focusHistory.slice(0, 5).map((session) => <li className="flex justify-between gap-2 py-1 sm:py-1.5" key={session.id}>
              <time dateTime={session.startedAt}>{new Date(session.startedAt).toLocaleDateString()}</time>
              <span className="tabular-nums">{formatDurationSeconds(session.seconds)}</span>
            </li>)}
          </ul> : focusSeconds > 0 ? <p className="text-xs sm:text-sm">{formatDurationSeconds(focusSeconds)} recorded</p> : <p className="text-xs text-muted-foreground">No direct sessions on this parent task yet.</p>}
        </InspectorTile>}
      </div>
    </div>

    <footer className="task-inspector-footer shrink-0 space-y-1.5 border-t border-border/60 px-3 pt-2 pb-[max(.5rem,env(safe-area-inset-bottom))] sm:space-y-2.5 sm:px-5 sm:pt-3 sm:pb-[max(.625rem,env(safe-area-inset-bottom))]">
      {error && <div role="alert" className="space-y-2 rounded-xl border border-destructive/25 bg-destructive/5 p-2.5 text-xs text-destructive">
        <p>{error}</p>
        {dirty.size > 0 && error.startsWith('This field was changed elsewhere') && <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => { baseline.current = task; setError('Review your draft and save again to apply it over the latest values.'); }}>Keep my draft</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { baseline.current = task; setDraft(taskDraft(task, settings.taskReminderMinutesBefore)); setDirty(new Set()); setError(''); }}>Use latest values</Button>
        </div>}
      </div>}
      {isRepeating && dirty.size > 0 && <div className="space-y-1.5">
        <div className="task-inspector-save-grid grid gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs sm:h-9" disabled={!canSave} onClick={() => void save('occurrence')}>Save this occurrence</Button>
          <Button type="button" size="sm" className="h-8 text-xs sm:h-9" disabled={!canSave} aria-describedby={controlsId + '-repeat-scope'} onClick={() => void save('future')}>
            {saving ? 'Saving…' : 'Save this and future'}
          </Button>
        </div>
        <p id={controlsId + '-repeat-scope'} className="text-[11px] text-muted-foreground sm:text-xs">
          {repeatStart !== task.dateId || repeatStart < todayId
            ? 'Future edits start at the original repeat date, ' + formatTaskDate(repeatStart, true) + '. '
            : ''}
          Fields customized on later occurrences keep their values.
        </p>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
        <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive sm:h-9 sm:px-3" disabled={saving || movingDate} onClick={() => void remove()}>
          <Trash2 aria-hidden="true" className="size-3.5" /> Delete
        </Button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1 sm:gap-1.5">
          <Button type="button" size="sm" variant="ghost" className="h-8 px-2.5 text-xs sm:h-9 sm:px-3" disabled={saving || movingDate} onClick={close}>
            {navStack.length > 0 ? 'Back' : 'Close'}
          </Button>
          {isRepeating ? dirty.size > 0 && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="outline" className="h-8 px-2.5 text-xs sm:h-9 sm:px-3" disabled={!canSave}>More save options <ChevronDown aria-hidden="true" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void save('series')}>Save to all occurrences</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void save('others')}>Save to all except this occurrence</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu> : <Button type="button" size="sm" className="h-8 rounded-lg px-3 text-xs sm:h-9 sm:rounded-xl sm:px-4" disabled={!canSave} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</Button>}
        </div>
      </div>
    </footer>

    {durationOpen && <DurationDialModal isOpen initialMinutes={draft.estimatedMinutes || 25} onClose={() => setDurationOpen(false)} onSave={(minutes) => update('estimatedMinutes', minutes)} />}
    {categoryOpen && <CategoryManagerModal isOpen selectedCategoryId={draft.categoryId} onClose={() => setCategoryOpen(false)} onSelectCategory={(id) => update('categoryId', id || '')} />}
    {repeatOpen && <RecurrencePickerModal isOpen initialRecurrence={activeRecurrence ?? null} onClose={() => setRepeatOpen(false)}
      onSave={(recurrence) => {
        // Clearing with Never/Clear converts the entire series to a one-time task unless the user explicitly narrowed scope.
        const scopeForRule: RecurrenceEditScope = !recurrence
          ? (repeatScopeTouched ? repeatScope : 'series')
          : (isRepeating ? repeatScope : 'series');
        return run(editTaskRecurrence(task.id, recurrence ?? null, scopeForRule), 'Could not update repeat schedule');
      }} />}
    <ConfirmDialog
      open={Boolean(confirmAction)}
      onOpenChange={(open) => { if (!open) setConfirmAction(null); }}
      title={confirmAction === 'discard' ? 'Discard unsaved task changes?' : 'Move this task to Trash?'}
      description={
        confirmAction === 'discard'
          ? 'Your edits to this task have not been saved yet.'
          : linkedChildTasks.length > 0
            ? `This task has ${linkedChildTasks.length} linked ${linkedChildTasks.length === 1 ? 'subtask' : 'subtasks'}. Move them to Trash too or keep them as standalone tasks?`
            : 'You can restore it from Trash later.'
      }
      confirmLabel={
        confirmAction === 'discard'
          ? 'Discard changes'
          : linkedChildTasks.length > 0
            ? 'Delete task & subtasks'
            : 'Move to Trash'
      }
      secondaryLabel={confirmAction === 'trash' && linkedChildTasks.length > 0 ? 'Delete task only' : undefined}
      onSecondary={confirmAction === 'trash' && linkedChildTasks.length > 0 ? () => performTrash('orphan') : undefined}
      destructive
      onConfirm={() => confirmAction === 'discard'
        ? (pendingDiscardTargetRef.current === 'pop' ? performPop() : performClose())
        : performTrash(linkedChildTasks.length > 0 ? 'cascade' : undefined)}
    />
    <SubtaskScopeDialog
      open={Boolean(pendingScopeAction)}
      action={pendingScopeAction?.kind ?? 'edit'}
      subtaskTitle={pendingScopeAction?.subtaskTitle}
      parentTitle={pendingScopeAction?.parentTitle}
      dateLabel={pendingScopeAction?.dateLabel}
      busy={scopeBusy}
      onCancel={() => { if (!scopeBusy) setPendingScopeAction(null); }}
      onConfirm={async (scope) => {
        if (!pendingScopeAction || scopeBusy) return;
        setScopeBusy(true);
        try {
          await pendingScopeAction.run(scope);
          setPendingScopeAction(null);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not update repeating subtask');
        } finally {
          setScopeBusy(false);
        }
      }}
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
    if (confirmAction || pendingScopeAction || durationOpen || categoryOpen || repeatOpen || dateOpen) return;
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
