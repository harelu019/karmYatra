// Renders a task's main content, priority cues, expandable notes, and expandable subtasks inside Today and Tasks rows.

import { useEffect, useId, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { Bell, Check, FileText, GripVertical, ListTree, Pause, Play, Repeat, Target } from 'lucide-react';
import { useGoals } from '@/hooks/useGoals';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { taskReminderEnabled } from '@/utils/taskReminders';
import { useSettings } from '@/context/SettingsContext';
import { CssCollapse } from '@/components/ui/css-motion';
import { CompletionCheckbox, CompletionTitle } from '@/components/ui/CompletionControls';
import { isKeyboardNavigation } from '@/utils/workspaceKeyboardFocus';
import { shouldPromptParentCompletion, subtaskCompletionKey, type SubtaskCompletionTarget } from '@/utils/subtaskCollapse';
import { getEffectiveTaskRecurrence, getRecurrenceLabel } from '@/utils/taskRecurrence';
import type { SegmentTask, TaskSubtask } from '@/types/tasks';
const EMPTY_CHECKLIST: TaskSubtask[] = [];
import type { Category } from '@/types/categories';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';

import {
  computeEffectiveEstimateMinutes,
  formatCompactMinutes,
  formatEstimateBreakdown,
} from '@/utils/taskHierarchy';

interface TaskRowBodyProps {
  task: SegmentTask;
  category?: Category;
  goal?: { title: string } | null;
  recordedMinutes: number;
  completed: boolean;
  todayPriority?: boolean;
  disabled?: boolean;
  selecting?: boolean;
  title?: ReactNode;
  checkbox?: ReactNode;
  metadata?: ReactNode;
  trailing?: ReactNode;
  childTasks?: readonly SegmentTask[];
  parentTask?: SegmentTask | null;
  childFocusMinutes?: (childId: string) => number;
  onToggleChildTask?: (childId: string) => void | Promise<unknown>;
  onInspectChildTask?: (child: SegmentTask, source: HTMLButtonElement) => void;
  onStartChildFocus?: (child: SegmentTask) => void;
  onUnnestChildTask?: (child: SegmentTask) => void;
  onToggleChecklistItem?: (subtaskId: string) => void | Promise<unknown>;
  onInspectChecklistItem?: (subtask: TaskSubtask, source: HTMLButtonElement) => void | Promise<unknown>;
  onComplete: MouseEventHandler<HTMLButtonElement>;
  onFocus: MouseEventHandler<HTMLButtonElement>;
}

function duration(minutes?: number) {
  if (!minutes || minutes <= 0) return '–';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h${rest ? ` ${rest}m` : ''}` : `${minutes}m`;
}

/** The same task presentation in Today and the extended task lists. */
export function TaskRowBody({
  task,
  category,
  goal: resolvedGoal,
  recordedMinutes,
  completed,
  disabled,
  selecting,
  title,
  checkbox,
  todayPriority = false,
  metadata,
  trailing,
  childTasks = [],
  parentTask,
  childFocusMinutes,
  onToggleChildTask,
  onInspectChildTask,
  onStartChildFocus,
  onUnnestChildTask,
  onToggleChecklistItem,
  onInspectChecklistItem,
  onComplete,
  onFocus,
}: TaskRowBodyProps) {
  const { settings } = useSettings();
  const { goals } = useGoals();
  const { activeSession } = useFocusTimer();
  const goal = resolvedGoal !== undefined
    ? resolvedGoal ?? undefined
    : task.goalId ? goals.find((item) => item.id === task.goalId) : undefined;
  const [notesOpen, setNotesOpen] = useState(false);
  const [subtasksOpen, setSubtasksOpen] = useState(true);
  const [showCompleteParentPrompt, setShowCompleteParentPrompt] = useState(false);
  const [expandedChildNotes, setExpandedChildNotes] = useState<Set<string>>(() => new Set());
  const drawerInteractionVersion = useRef(0);
  const completionAttempts = useRef(new Set<string>());
  const successfulCompletions = useRef(new Set<string>());
  const pendingReopens = useRef(new Set<string>());
  const notesId = useId();
  const subtasksId = useId();
  const parentLookup = parentTask ? new Map([[parentTask.id, parentTask]]) : undefined;
  const effectiveRecurrence = getEffectiveTaskRecurrence(task, parentLookup);

  const checklistItems = task.subtasks ?? EMPTY_CHECKLIST;
  const estimateInfo = computeEffectiveEstimateMinutes(task, childTasks);
  const combinedSubtaskFocusMinutes = childFocusMinutes
    ? childTasks.reduce((sum, child) => sum + (childFocusMinutes(child.id) || 0), 0)
    : 0;
  const totalFocusMinutes = recordedMinutes + combinedSubtaskFocusMinutes;
  const subtaskSnapshot = { linkedChildren: childTasks, checklistItems };
  const latestSubtaskSnapshot = useRef(subtaskSnapshot);
  latestSubtaskSnapshot.current = subtaskSnapshot;
  const activeChildTasks = childTasks.filter((item) => item.status !== 'dropped');
  const droppedChildCount = childTasks.length - activeChildTasks.length;
  const totalSubtaskCount = activeChildTasks.length + checklistItems.length;
  const completedSubtaskCount =
    activeChildTasks.filter((item) => item.status === 'finished').length
    + checklistItems.filter((item) => item.completed).length;
  const hasSubtasks = childTasks.length > 0 || checklistItems.length > 0;

  useEffect(() => {
    const currentChildIds = new Set(childTasks.map((child) => child.id));
    const currentKeys = new Set([
      ...childTasks.map((child) => subtaskCompletionKey({ kind: 'linked', id: child.id })),
      ...checklistItems.map((item) => subtaskCompletionKey({ kind: 'checklist', id: item.id })),
    ]);
    for (const key of completionAttempts.current) {
      if (!currentKeys.has(key)) completionAttempts.current.delete(key);
    }
    for (const key of successfulCompletions.current) {
      if (!currentKeys.has(key)) successfulCompletions.current.delete(key);
    }
    setExpandedChildNotes((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (currentChildIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [childTasks, checklistItems]);

  useEffect(() => {
    if (completed || task.status !== 'pending' || (totalSubtaskCount > 0 && completedSubtaskCount < totalSubtaskCount)) {
      setShowCompleteParentPrompt(false);
    }
  }, [completed, task.status, totalSubtaskCount, completedSubtaskCount]);

  const toggleSubtask = (target: SubtaskCompletionTarget, completing: boolean, toggle: () => void | Promise<unknown>, triggerElement?: Element | null) => {
    const key = subtaskCompletionKey(target);
    if (!completing) {
      setShowCompleteParentPrompt(false);
      successfulCompletions.current.delete(key);
      if (completionAttempts.current.has(key)) return;
      completionAttempts.current.add(key);
      pendingReopens.current.add(key);
      const finishReopen = () => {
        completionAttempts.current.delete(key);
        pendingReopens.current.delete(key);
      };
      try {
        const result = toggle();
        if (result && typeof result.then === 'function') {
          void result.then(finishReopen, (error: unknown) => {
            finishReopen();
            throw error;
          });
        } else {
          finishReopen();
        }
      } catch (error) {
        finishReopen();
        throw error;
      }
      return;
    }
    if (completionAttempts.current.has(key)) return;

    if (triggerElement) fireConfettiAtElement(triggerElement);
    playCompletionChime();
    completionAttempts.current.add(key);
    const interactionVersion = drawerInteractionVersion.current;
    const finish = (result: unknown) => {
      completionAttempts.current.delete(key);
      if (result === false) return;

      const current = latestSubtaskSnapshot.current;
      const stillExists = target.kind === 'linked'
        ? current.linkedChildren.some((child) => child.id === target.id)
        : current.checklistItems.some((item) => item.id === target.id);
      if (!stillExists) return;

      successfulCompletions.current.add(key);
      if (
        interactionVersion === drawerInteractionVersion.current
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

    try {
      const result = toggle();
      if (result && typeof result.then === 'function') {
        void result.then(finish, (error: unknown) => {
          completionAttempts.current.delete(key);
          throw error;
        });
      } else {
        finish(result);
      }
    } catch (error) {
      completionAttempts.current.delete(key);
      throw error;
    }
  };

  const trimmedNotes = task.notes?.trim() ?? '';
  const hasNotes = trimmedNotes.length > 0;
  const isThisTaskRunning = activeSession?.taskId === task.id && activeSession?.phase === 'focus' && activeSession?.status === 'running';
  const isThisTaskPaused = activeSession?.taskId === task.id && activeSession?.phase === 'focus' && activeSession?.status === 'paused'
    && (activeSession.elapsedSeconds > 0 || Boolean(activeSession.hasStarted));

  return (
    <div
      className="flex w-full min-w-0 flex-col"
      onFocusCapture={(event) => {
        if (!hasSubtasks || subtasksOpen) return;
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target?.matches('[data-task-open]')) return;
        // Expand subtasks automatically on keyboard traversal without altering pointer clicks.
        if (isKeyboardNavigation() || target.matches(':focus-visible')) {
          setSubtasksOpen(true);
        }
      }}
    >
      {/* Mobile uses a stacked 2–3 row grid so titles stay wide and pills stay single-line; sm+ restores the compact single-row desktop layout. */}
      <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:gap-x-3 sm:gap-y-0.5">
        <div className="col-start-1 row-start-1 flex shrink-0 items-center self-center sm:row-span-2 sm:pr-2">
          {checkbox ?? (
            <CompletionCheckbox
              checked={completed}
              size="lg"
              data-keyboard-complete
              label={`${completed || task.status === 'dropped' ? 'Reopen' : 'Complete'} ${task.title}`}
              disabled={disabled}
              onClick={onComplete as MouseEventHandler<HTMLElement>}
            />
          )}
        </div>

        <div className="col-start-2 row-start-1 min-w-0 self-center">
          {title ?? (
            <CompletionTitle
              completed={task.status === 'finished' || task.status === 'dropped'}
              completing={completed && task.status !== 'finished'}
              interactive={false}
              className="task-title block text-[12px] font-medium leading-snug tracking-tight break-words sm:text-sm"
            >
              {task.title}
            </CompletionTitle>
          )}
        </div>

        <div className="col-start-3 row-start-1 flex shrink-0 items-center justify-end gap-0.5 self-center sm:col-start-4 sm:row-span-2 sm:gap-1.5">
          {!selecting && !completed && task.status !== 'dropped' ? <button type="button" disabled={disabled} onClick={onFocus}
            data-keyboard-start-focus data-focus-running={isThisTaskRunning || undefined}
            aria-pressed={isThisTaskRunning}
            aria-label={isThisTaskRunning ? `Pause focus on ${task.title}` : isThisTaskPaused ? `Resume focus on ${task.title}` : `Start focus on ${task.title}`}
            title={isThisTaskRunning ? 'Pause focus timer' : isThisTaskPaused ? 'Resume focus timer' : 'Start focus timer on this task'}
            className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-lg shadow-xs transition-[background-color,color,transform,box-shadow] duration-200 active:scale-95 disabled:opacity-50 sm:h-8 sm:w-8 sm:rounded-xl ${
              isThisTaskRunning
                ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                : 'bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground'
            }`}>
            <span className="relative flex size-3.5 items-center justify-center sm:size-4" aria-hidden="true">
              <Play className={`ml-0.5 absolute size-3 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none sm:size-3.5 ${isThisTaskRunning ? 'scale-50 rotate-45 opacity-0' : 'scale-100 rotate-0 opacity-100'}`} />
              <Pause className={`absolute size-3 fill-current transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none sm:size-3.5 ${isThisTaskRunning ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-45 opacity-0'}`} />
            </span>
          </button> : <span className="w-6 sm:w-8" aria-hidden="true" />}
          {trailing}
        </div>

        <div className="col-start-2 col-span-2 row-start-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] leading-tight text-muted-foreground empty:hidden sm:col-span-1 sm:col-start-2 sm:mt-0.5 sm:gap-x-2 [&>*]:whitespace-nowrap">
          {category && <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: category.color || '#6366f1' }} />{category.name}</span>}
          {todayPriority && <span title="Chosen as one of today’s top priorities" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.5 font-semibold text-primary"><Target className="size-2.5 shrink-0" aria-hidden="true" />Today priority</span>}
          {task.priority === 1 && <span className="shrink-0 whitespace-nowrap rounded border border-rose-500/25 bg-rose-500/10 px-1.5 py-0.5 font-bold text-rose-700 dark:text-rose-300">P1 High</span>}
          {task.priority === 2 && <span className="shrink-0 whitespace-nowrap rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-bold text-amber-800 dark:text-amber-300">P2 Med</span>}
          {task.priority === 3 && <span className="shrink-0 whitespace-nowrap rounded border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 font-bold text-sky-800 dark:text-sky-300">P3 Low</span>}
          {metadata}
          {(task.isInbox || !task.dateId || task.dateId === 'inbox') && effectiveRecurrence && (
            <span className="shrink-0 whitespace-nowrap text-primary/85">{getRecurrenceLabel(effectiveRecurrence)} · No start date</span>
          )}
          {task.scheduledTime && taskReminderEnabled(task) && <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-muted px-1.5 py-0.5" title="Start reminder"><Bell className="size-2.5 shrink-0" aria-hidden="true" /><span>{task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore}m before</span></span>}
          {goal && <span className="inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap rounded-full bg-violet-500/10 px-1.5 py-0.5 text-violet-800 dark:text-violet-300" title={goal.title}><Target className="size-2.5 shrink-0" aria-hidden="true" /><span className="truncate">{goal.title}</span></span>}
        </div>

        <div className="col-start-2 col-span-2 row-start-3 flex min-w-0 flex-wrap items-center justify-between gap-1.5 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:row-span-2 sm:flex-nowrap sm:justify-end sm:self-center sm:gap-2 sm:pt-0 sm:pr-1">
          <div className="flex items-center gap-1 sm:gap-1.5">
            {effectiveRecurrence ? (
              <span className="inline-flex h-6 w-5 items-center justify-center sm:w-4" title={getRecurrenceLabel(effectiveRecurrence)}>
                <Repeat className="h-3 w-3 text-primary/80 sm:h-3.5 sm:w-3.5" />
              </span>
            ) : (
              <span className="hidden w-4 sm:flex" aria-hidden="true" />
            )}
            {hasSubtasks && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  drawerInteractionVersion.current += 1;
                  setSubtasksOpen((open) => !open);
                }}
                onPointerDown={(event) => event.stopPropagation()}
                aria-expanded={subtasksOpen}
                aria-controls={subtasksOpen ? subtasksId : undefined}
                aria-label={subtasksOpen ? `Hide subtasks for ${task.title}` : `Show subtasks for ${task.title}`}
                title={subtasksOpen ? 'Hide subtasks' : 'Show subtasks'}
                className={`inline-flex h-6 min-w-6 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-semibold tabular-nums transition-[background-color,color,transform] duration-150 active:scale-95 sm:h-8 sm:min-w-8 sm:px-2 sm:text-xs ${
                  subtasksOpen
                    ? 'bg-primary/15 text-primary'
                    : 'bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground sm:bg-transparent'
                }`}
              >
                <ListTree className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span>{totalSubtaskCount > 0 ? `${completedSubtaskCount}/${totalSubtaskCount}` : `${droppedChildCount}`}</span>
              </button>
            )}
            {hasNotes ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setNotesOpen((open) => !open);
                }}
                onPointerDown={(event) => event.stopPropagation()}
                aria-expanded={notesOpen}
                aria-controls={notesOpen ? notesId : undefined}
                aria-label={notesOpen ? `Hide notes for ${task.title}` : `Show notes for ${task.title}`}
                title={notesOpen ? 'Hide notes' : 'Show notes'}
                className={`flex h-6 w-6 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 active:scale-95 sm:h-8 sm:w-8 ${
                  notesOpen
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }`}
              >
                <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <span className="hidden w-7 sm:block" aria-hidden="true" />
            )}
          </div>
          <div
            className="flex shrink-0 items-center gap-1 whitespace-nowrap font-mono leading-tight sm:min-w-12 sm:flex-col sm:items-end sm:gap-0.5 sm:text-right"
            title={
              estimateInfo.estimateMode === 'sum_with_subtasks'
                ? `${formatEstimateBreakdown(estimateInfo.ownEstimatedMinutes, estimateInfo.subtasksEstimatedMinutes)}${combinedSubtaskFocusMinutes > 0 ? ` · Focus: ${Math.round(recordedMinutes)}m direct, ${Math.round(totalFocusMinutes)}m total` : ''}`
                : combinedSubtaskFocusMinutes > 0
                  ? `Focus: ${Math.round(recordedMinutes)}m direct + ${Math.round(combinedSubtaskFocusMinutes)}m subtasks = ${Math.round(totalFocusMinutes)}m total`
                  : undefined
            }
            aria-label={
              combinedSubtaskFocusMinutes > 0
                ? `${Math.round(totalFocusMinutes)} minutes focused total (${Math.round(recordedMinutes)}m direct, ${Math.round(combinedSubtaskFocusMinutes)}m subtasks), ${estimateInfo.effectiveEstimatedMinutes} minutes estimated`
                : `${Math.round(recordedMinutes)} minutes focused, ${estimateInfo.effectiveEstimatedMinutes} minutes estimated`
            }
          >
            <span className="text-[11px] font-bold tabular-nums text-foreground sm:text-xs">{totalFocusMinutes > 0 ? `${Math.round(totalFocusMinutes)}m` : '–'}</span>
            <span aria-hidden="true" className="text-[10px] text-muted-foreground/60 sm:hidden">/</span>
            <span className={`text-[10px] tabular-nums ${estimateInfo.estimateMode === 'sum_with_subtasks' ? 'font-semibold text-primary/85' : 'text-muted-foreground'}`}>
              {duration(estimateInfo.effectiveEstimatedMinutes)}
            </span>
          </div>
        </div>
      </div>

      {hasNotes && (
        <CssCollapse open={notesOpen}>
          <div
            id={notesId}
            data-task-notes
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <div className="mt-2 ml-0 mr-0 rounded-xl border border-border/50 bg-muted/25 px-3 py-2 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-words select-text sm:mt-2.5 sm:ml-10 sm:mr-1">
              {trimmedNotes}
            </div>
          </div>
        </CssCollapse>
      )}

      {hasSubtasks && (
        <CssCollapse open={subtasksOpen}>
          <div
            id={subtasksId}
            data-task-subtasks
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mt-2 ml-0 mr-0 rounded-xl border border-border/60 bg-muted/25 p-1.5 sm:mt-2.5 sm:ml-10 sm:mr-1 sm:p-2.5 space-y-1.5">
              <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-muted-foreground">
                <span>Subtasks</span>
                <span className="font-mono tabular-nums">
                  {completedSubtaskCount} of {totalSubtaskCount} done{droppedChildCount > 0 ? ` · ${droppedChildCount} dropped` : ''}
                </span>
              </div>

              {childTasks.length > 0 && (
                <ul
                  className="max-h-[22rem] space-y-1.5 overflow-y-auto overscroll-contain pr-0.5"
                  aria-label={`Linked subtasks for ${task.title}`}
                >
                  {childTasks.map((child) => {
                    const childDone = child.status === 'finished';
                    const childDropped = child.status === 'dropped';
                    const childFocusMins = childFocusMinutes ? childFocusMinutes(child.id) : 0;
                    const childNotes = child.notes?.trim() ?? '';
                    const childHasNotes = childNotes.length > 0;
                    const childNotesOpen = expandedChildNotes.has(child.id);
                    const childRunning = activeSession?.taskId === child.id && activeSession?.phase === 'focus' && activeSession?.status === 'running';
                    const childPaused = activeSession?.taskId === child.id && activeSession?.phase === 'focus' && activeSession?.status === 'paused'
                      && (activeSession.elapsedSeconds > 0 || Boolean(activeSession.hasStarted));
                    return (
                      <li
                        key={child.id}
                        data-subtask-drag-id={child.id}
                        data-subtask-parent-id={task.id}
                        data-reorder-label={child.title}
                        className="flex flex-col rounded-lg border border-border/50 bg-[var(--app-subtask-fill)] px-1.5 py-1.5 transition-colors hover:border-primary/35 has-[[data-subtask-open]:focus-visible]:border-primary/50 has-[[data-subtask-open]:focus-visible]:bg-primary/[0.06] sm:rounded-xl sm:px-2.5 sm:py-2"
                      >
                        <div className="grid min-h-[1.75rem] w-full min-w-0 grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-0.5 sm:min-h-[2.25rem] sm:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] sm:gap-x-2 sm:gap-y-1">
                          {/* Subtask extra #1: dedicated drag/reorder handle scoped strictly to siblings */}
                          <span
                            data-subtask-reorder-handle
                            role="button"
                            tabIndex={-1}
                            aria-label={`Reorder subtask ${child.title}. Use Alt+Up or Alt+Down to move.`}
                            title="Drag to reorder subtask (or Alt+↑/↓)"
                            className="col-start-1 row-start-1 flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/60 hover:text-primary active:cursor-grabbing touch-none sm:h-7 sm:w-5"
                          >
                            <GripVertical className="size-3.5" aria-hidden="true" />
                          </span>

                          {onToggleChildTask ? (
                            <CompletionCheckbox
                              checked={childDone}
                              size="md"
                              disabled={disabled}
                              label={`${childDone || childDropped ? 'Reopen' : 'Complete'} subtask ${child.title}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                toggleSubtask({ kind: 'linked', id: child.id }, child.status === 'pending',
                                  () => onToggleChildTask(child.id), event.currentTarget);
                              }}
                              className="col-start-2 row-start-1"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              data-checked={childDone}
                              className="task-completion-checkbox col-start-2 row-start-1 size-5 shrink-0"
                            >
                              <Check />
                            </span>
                          )}

                          <div className="col-start-3 row-start-1 flex min-w-0 flex-col gap-0.5">
                            <CompletionTitle
                              as="button"
                              interactive
                              completed={childDone || childDropped}
                              data-subtask-open
                              data-subtask-parent-id={task.id}
                              data-keyboard-item={subtasksOpen ? child.id : undefined}
                              onKeyDown={(event) => {
                                if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  return;
                                }
                                if (event.key === 'ArrowRight') {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  onInspectChildTask?.(child, event.currentTarget as HTMLButtonElement);
                                  return;
                                }
                                if (event.key === 'ArrowLeft' && onUnnestChildTask) {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  onUnnestChildTask(child);
                                }
                              }}
                              onClick={(event) => {
                                event.stopPropagation();
                                onInspectChildTask?.(child, event.currentTarget as HTMLButtonElement);
                              }}
                              className="self-start max-w-full text-left text-[11.5px] sm:text-sm font-medium leading-snug break-words"
                            >
                              {child.title}
                            </CompletionTitle>
                          </div>

                          <div className="col-start-3 col-span-2 row-start-2 flex shrink-0 flex-wrap items-center gap-1.5 sm:col-start-4 sm:col-span-1 sm:row-start-1 sm:flex-nowrap sm:justify-end sm:gap-1">
                            {childDropped && (
                              <span className="shrink-0 whitespace-nowrap text-[10px] font-medium text-muted-foreground">Dropped</span>
                            )}
                            {childHasNotes && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setExpandedChildNotes((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(child.id)) next.delete(child.id);
                                    else next.add(child.id);
                                    return next;
                                  });
                                }}
                                onPointerDown={(event) => event.stopPropagation()}
                                aria-expanded={childNotesOpen}
                                aria-label={childNotesOpen ? `Hide notes for ${child.title}` : `Show notes for ${child.title}`}
                                title={childNotesOpen ? 'Hide notes' : 'Show notes'}
                                className={`flex h-6 w-6 items-center justify-center rounded-lg transition-colors sm:h-7 sm:w-7 ${
                                  childNotesOpen ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                                }`}
                              >
                                <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {(childFocusMins > 0 || (child.estimatedMinutes ?? 0) > 0) && (
                              <div
                                className="flex shrink-0 items-center gap-1 whitespace-nowrap font-mono leading-tight sm:min-w-9 sm:flex-col sm:items-end sm:gap-0.5 sm:text-right"
                                aria-label={`${Math.round(childFocusMins)} minutes focused, ${child.estimatedMinutes || 0} minutes estimated`}
                              >
                                <span className="text-[10.5px] font-bold tabular-nums text-foreground sm:text-[11px]">{childFocusMins > 0 ? `${Math.round(childFocusMins)}m` : '–'}</span>
                                <span aria-hidden="true" className="text-[9.5px] text-muted-foreground/60 sm:hidden">/</span>
                                <span className="text-[10px] tabular-nums text-muted-foreground">{formatCompactMinutes(child.estimatedMinutes)}</span>
                              </div>
                            )}
                            {!selecting && onUnnestChildTask && (
                              <button
                                type="button"
                                disabled={disabled}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onUnnestChildTask(child);
                                }}
                                onPointerDown={(event) => event.stopPropagation()}
                                aria-label={`Move ${child.title} out of ${task.title}`}
                                title="Move out to standalone task"
                                className="hidden h-7 items-center whitespace-nowrap rounded-lg px-1.5 text-[10px] font-semibold text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground disabled:opacity-50 sm:inline-flex"
                              >
                                Move out
                              </button>
                            )}
                          </div>

                          <div className="col-start-4 row-start-1 flex shrink-0 items-center justify-end sm:col-start-5">
                            {!selecting && !childDone && !childDropped && onStartChildFocus && (
                              <button
                                type="button"
                                disabled={disabled}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onStartChildFocus(child);
                                }}
                                onPointerDown={(event) => event.stopPropagation()}
                                data-focus-running={childRunning || undefined}
                                aria-pressed={childRunning}
                                aria-label={childRunning ? `Pause focus on ${child.title}` : childPaused ? `Resume focus on ${child.title}` : `Start focus on ${child.title}`}
                                title={childRunning ? 'Pause focus timer' : childPaused ? 'Resume focus timer' : 'Start focus timer on this subtask'}
                                className={`relative flex h-7 w-7 items-center justify-center rounded-lg shadow-xs transition-[background-color,color,transform] duration-150 active:scale-95 disabled:opacity-50 ${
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
                          </div>
                        </div>

                        {childHasNotes && (
                          <CssCollapse open={childNotesOpen}>
                            <div
                              onClick={(event) => event.stopPropagation()}
                              onPointerDown={(event) => event.stopPropagation()}
                              className="mt-1.5 ml-6 mr-0 rounded-lg border border-border/50 bg-muted/25 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap break-words select-text sm:ml-11 sm:mr-1"
                            >
                              {childNotes}
                            </div>
                          </CssCollapse>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {checklistItems.length > 0 && (
                <ul className="space-y-1.5" aria-label={`Checklist for ${task.title}`}>
                  {checklistItems.map((item) => (
                    <li
                      key={item.id}
                      data-checklist-drag-id={item.id}
                      data-subtask-parent-id={task.id}
                      data-reorder-label={item.title}
                      className="flex min-h-[2.375rem] items-center gap-2 rounded-xl border border-border/50 bg-[var(--app-subtask-fill)] px-2 py-1.5 transition-colors hover:border-primary/35 has-[[data-subtask-open]:focus-visible]:border-primary/50 has-[[data-subtask-open]:focus-visible]:bg-primary/[0.06] sm:min-h-[2.75rem] sm:gap-2.5 sm:px-2.5 sm:py-2"
                    >
                      <span
                        data-subtask-reorder-handle
                        role="button"
                        tabIndex={-1}
                        aria-label={`Reorder checklist item ${item.title}`}
                        title="Drag to reorder subtask"
                        className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/60 hover:text-primary active:cursor-grabbing touch-none sm:h-7 sm:w-5"
                      >
                        <GripVertical className="size-3.5" aria-hidden="true" />
                      </span>
                      {onToggleChecklistItem ? (
                        <CompletionCheckbox
                          checked={item.completed}
                          size="md"
                          label={`${item.completed ? 'Uncheck' : 'Complete'} ${item.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleSubtask({ kind: 'checklist', id: item.id }, !item.completed,
                              () => onToggleChecklistItem(item.id), event.currentTarget);
                          }}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          data-checked={item.completed}
                          className="task-completion-checkbox size-5 shrink-0 sm:size-6"
                        >
                          <Check />
                        </span>
                      )}
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        {onInspectChecklistItem ? (
                          <CompletionTitle
                            as="button"
                            interactive
                            completed={item.completed}
                            data-subtask-open
                            data-subtask-parent-id={task.id}
                            onKeyDown={(event) => {
                              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                return;
                              }
                              if (event.key === 'ArrowRight') {
                                event.preventDefault();
                                event.stopPropagation();
                                void onInspectChecklistItem(item, event.currentTarget as HTMLButtonElement);
                              }
                            }}
                            onClick={(event) => {
                              event.stopPropagation();
                              void onInspectChecklistItem(item, event.currentTarget as HTMLButtonElement);
                            }}
                            className="self-start max-w-full text-left text-xs sm:text-sm font-medium leading-snug break-words"
                          >
                            {item.title}
                          </CompletionTitle>
                        ) : (
                          <CompletionTitle
                            completed={item.completed}
                            interactive={false}
                            className="text-left text-xs sm:text-sm font-medium leading-snug break-words"
                          >
                            {item.title}
                          </CompletionTitle>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <CssCollapse open={showCompleteParentPrompt && task.status === 'pending' && !completed}>
                <div
                  role="status"
                  aria-live="polite"
                  className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/[0.08] px-2.5 py-2 text-xs"
                >
                  <span className="font-medium text-foreground">All subtasks completed — mark parent task done?</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={(event) => {
                        event.stopPropagation();
                        setShowCompleteParentPrompt(false);
                        onComplete(event);
                      }}
                      className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground transition-transform active:scale-95 hover:bg-primary/90 disabled:opacity-50"
                    >
                      Complete parent
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setShowCompleteParentPrompt(false);
                      }}
                      className="rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      Keep open
                    </button>
                  </div>
                </div>
              </CssCollapse>
            </div>
          </div>
        </CssCollapse>
      )}
    </div>
  );
}
