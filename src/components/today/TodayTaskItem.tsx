// Renders a task in the Today agenda with the shared priority, subtask drawer, selection, and timer cues.

import { Check } from 'lucide-react';
import { shortcutHint } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import * as React from 'react';
import { TaskRowBody } from '@/components/tasks/TaskRowBody';
import { CompletionTitle } from '@/components/ui/CompletionControls';
import { SegmentTask, TaskSubtask } from '@/types/tasks';
import { Category } from '@/types/categories';
import type { TaskExitKind } from '@/lib/taskExitTransition';

interface TodayTaskItemProps {
  task: SegmentTask;
  category?: Category;
  recordedMinutes: number;
  childTasks?: readonly SegmentTask[];
  childFocusMinutes?: (childId: string) => number;
  onToggleChildTask?: (childId: string) => void | Promise<unknown>;
  onUnnestChildTask?: (child: SegmentTask) => void;
  onToggleChecklistItem?: (subtaskId: string) => void | Promise<unknown>;
  onInspectChecklistItem?: (subtask: TaskSubtask, source: HTMLButtonElement) => void | Promise<unknown>;
  subtaskPickSource?: boolean;
  subtaskPickCandidate?: boolean;
  onArrowLeftTask?: (task: SegmentTask) => void;
  onToggleStatus: (id: string) => void | Promise<void>;
  onStartFocus: (task: SegmentTask) => void;
  onInspect: (task: SegmentTask) => void;
  selected?: boolean;
  selecting?: boolean;
  onSelect?: (id: string, extend?: boolean) => void;
  activeBlockName?: string;
  todayPriority?: boolean;
  scheduledNow?: boolean;
  completion: ReturnType<typeof useSmoothCompletion>;
  listInstance?: string;
  isDraggable?: boolean;
  isDragging?: boolean;
  exiting?: TaskExitKind;
}

export function TodayTaskItem({
  task,
  category,
  recordedMinutes,
  childTasks,
  childFocusMinutes,
  onToggleChildTask,
  onUnnestChildTask,
  onToggleChecklistItem,
  onInspectChecklistItem,
  subtaskPickSource,
  subtaskPickCandidate,
  onArrowLeftTask,
  onToggleStatus,
  onStartFocus,
  onInspect,
  selected = false,
  selecting = false,
  onSelect,
  activeBlockName,
  todayPriority = false,
  scheduledNow = false,
  completion,
  listInstance,
  isDraggable = true,
  isDragging: _isDragging = false,
  exiting,
}: TodayTaskItemProps) {
  const { settings } = useSettings();
  const rowId = listInstance ? `${listInstance}-${task.id}` : task.id;
  const settling = completion.isCompleting(task.id);
  const isCompleted = (task.status === 'finished' && !completion.isReopening(task.id)) || settling;
  const canDrag = !selecting && !exiting && isDraggable && task.status !== 'finished';

  const handleCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    completion.toggleCompletion(task.id, task.status === 'finished', e.currentTarget, () => onToggleStatus(task.id));
  };

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onStartFocus(task);
  };

  const itemClassName = `group relative flex items-center justify-between gap-2 app-row px-2.5 py-2 sm:gap-3 sm:p-3 sm:px-4 transition-[background-color,box-shadow,opacity] duration-[420ms] ease-[cubic-bezier(.22,1,.36,1)] ${
    selecting ? 'cursor-pointer' : ''
  } ${
    selected ? 'bg-primary/[0.07] shadow-[inset_2px_0_hsl(var(--primary))]' : ''
  } ${
    isCompleted
      ? 'opacity-60'
      : ''
  }`;

  const innerContent = (
    <TaskRowBody
      task={task}
      category={category}
      recordedMinutes={recordedMinutes}
      todayPriority={todayPriority}
      completed={isCompleted}
      disabled={completion.isSaving(task.id) || Boolean(exiting)}
      selecting={selecting}
      childTasks={childTasks}
      childFocusMinutes={childFocusMinutes}
      onToggleChildTask={onToggleChildTask}
      onInspectChildTask={(child) => onInspect(child)}
      onStartChildFocus={onStartFocus}
      onUnnestChildTask={onUnnestChildTask}
      onToggleChecklistItem={onToggleChecklistItem}
      onInspectChecklistItem={onInspectChecklistItem}
      onComplete={handleCheckboxClick}
      onFocus={handlePlayClick}
      checkbox={selecting ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          data-selection-toggle
          className="tasks-select-hit task-status-control"
          aria-label={`Select ${task.title}`}
          onClick={(event) => {
            event.stopPropagation();
            onSelect?.(task.id, event.shiftKey);
          }}
        >
          {selected && <Check aria-hidden="true" className="size-[17px] stroke-[2.75]" />}
        </button>
      ) : undefined}
      title={(
        <CompletionTitle
          as="button"
          interactive
          completed={isCompleted}
          completing={settling}
          data-focused-delete-task={task.id}
          data-task-id={task.id}
          data-task-open
          data-keyboard-item={rowId}
          aria-keyshortcuts={shortcutHint(settings, 'list:complete', 'list:startFocus', 'list:assignUntracked', 'list:delete', ...(canDrag ? ['list:moveUp', 'list:moveDown'] : [])) || undefined}
          onKeyDown={event => {
            if (canDrag && event.altKey && event.key === 'ArrowRight') {
              event.preventDefault();
              window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } }));
              return;
            }
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              return;
            }
            if (event.key === 'ArrowRight') {
              event.preventDefault();
              event.stopPropagation();
              onInspect(task);
              return;
            }
            if (event.key === 'ArrowLeft' && onArrowLeftTask) {
              event.preventDefault();
              event.stopPropagation();
              onArrowLeftTask(task);
            }
          }}
          className={`task-title self-start max-w-full text-left text-xs font-medium tracking-tight sm:text-sm ${selecting ? 'cursor-pointer' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            if (selecting) onSelect?.(task.id, event.shiftKey);
            else onInspect(task);
          }}
        >
          {task.title}
          {activeBlockName && <span className="sr-only"> · Active block: {activeBlockName}</span>}
          {scheduledNow && !isCompleted && <span className="sr-only"> · Scheduled now</span>}
        </CompletionTitle>
      )}
    />
  );

  const row = (
    <div
      className={itemClassName}
      data-task-priority={task.priority ?? undefined}
      data-today-priority={todayPriority || undefined}
      data-selected={selected || undefined}
      data-active-block={Boolean(activeBlockName) || undefined}
      data-active-scheduled={(scheduledNow && !isCompleted) || undefined}
      data-subtask-pick-source={subtaskPickSource || undefined}
      data-subtask-pick-candidate={subtaskPickCandidate || undefined}
      data-task-reorder-content
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, input, label, a, [role="menuitem"]')) return;
        if (selecting) onSelect?.(task.id, event.shiftKey);
      }}
    >
      {innerContent}
    </div>
  );

  if (canDrag) {
    return (
      <li
        className="ui-enter-surface"
        style={{ overflow: 'visible' }}
        id={rowId}
        data-task-reorder-row={task.id}
        data-task-exiting={exiting || undefined}
        data-subtask-pick-source-row={subtaskPickSource || undefined}
        data-reorder-label={task.title}
        data-completing={settling}
      >
        {row}
      </li>
    );
  }

  const StaticRow = listInstance ? 'li' : 'div';
  return (
    <StaticRow
      className="ui-enter-surface"
      data-completing={settling}
      data-task-exiting={exiting || undefined}
      data-subtask-pick-source-row={subtaskPickSource || undefined}
      id={rowId}
    >
      {row}
    </StaticRow>
  );
}
