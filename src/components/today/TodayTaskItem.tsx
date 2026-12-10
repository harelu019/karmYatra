// Renders a task in the Today agenda with the shared priority, subtask drawer, and timer cues.

import { shortcutHint } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import * as React from 'react';
import { TaskRowBody } from '@/components/tasks/TaskRowBody';
import { SegmentTask } from '@/types/tasks';
import { Category } from '@/types/categories';

interface TodayTaskItemProps {
  task: SegmentTask;
  category?: Category;
  recordedMinutes: number;
  childTasks?: readonly SegmentTask[];
  childFocusMinutes?: (childId: string) => number;
  onToggleChildTask?: (childId: string) => void;
  onToggleChecklistItem?: (subtaskId: string) => void;
  onToggleStatus: (id: string) => void | Promise<void>;
  onStartFocus: (task: SegmentTask) => void;
  onInspect: (task: SegmentTask) => void;
  activeBlockName?: string;
  todayPriority?: boolean;
  scheduledNow?: boolean;
  completion: ReturnType<typeof useSmoothCompletion>;
  listInstance?: string;
  isDraggable?: boolean;
  isDragging?: boolean;
}

export function TodayTaskItem({
  task,
  category,
  recordedMinutes,
  childTasks,
  childFocusMinutes,
  onToggleChildTask,
  onToggleChecklistItem,
  onToggleStatus,
  onStartFocus,
  onInspect,
  activeBlockName,
  todayPriority = false,
  scheduledNow = false,
  completion,
  listInstance,
  isDraggable = true,
  isDragging = false,
}: TodayTaskItemProps) {
  const { settings } = useSettings();
  const rowId = listInstance ? `${listInstance}-${task.id}` : task.id;
  const settling = completion.isCompleting(task.id);
  const isCompleted = (task.status === 'finished' && !completion.isReopening(task.id)) || settling;
  const canDrag = isDraggable && task.status !== 'finished';

  const handleCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    completion.toggleCompletion(task.id, task.status === 'finished', e.currentTarget, () => onToggleStatus(task.id));
  };

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onStartFocus(task);
  };

  const itemClassName = `group relative flex items-center justify-between gap-3 app-row p-3 sm:px-4 transition-[background-color,box-shadow,opacity] duration-200 ${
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
      disabled={completion.isSaving(task.id)}
      childTasks={childTasks}
      childFocusMinutes={childFocusMinutes}
      onToggleChildTask={onToggleChildTask}
      onInspectChildTask={(child) => onInspect(child)}
      onToggleChecklistItem={onToggleChecklistItem}
      onComplete={handleCheckboxClick}
      onFocus={handlePlayClick}
      title={(
        <button
          type="button"
          data-focused-delete-task={task.id}
          data-task-open
          data-keyboard-item={rowId}
          aria-keyshortcuts={shortcutHint(settings, 'list:complete', 'list:startFocus', 'list:delete', ...(canDrag ? ['list:moveUp', 'list:moveDown'] : [])) || undefined}
          onKeyDown={event => {
            if (!canDrag || !event.altKey || event.key !== 'ArrowRight') return;
            event.preventDefault();
            window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } }));
          }}
          className={`task-title task-detail-trigger completion-title self-start max-w-full text-left text-xs font-medium tracking-tight sm:text-sm ${isCompleted ? 'line-through text-muted-foreground' : 'text-foreground'}`}
          onClick={(event) => { event.stopPropagation(); onInspect(task); }}
        >
          {task.title}
          {activeBlockName && <span className="sr-only"> · Active block: {activeBlockName}</span>}
          {scheduledNow && !isCompleted && <span className="sr-only"> · Scheduled now</span>}
        </button>
      )}
    />
  );

  const row = (
    <div
      className={itemClassName}
      data-task-priority={task.priority ?? undefined}
      data-today-priority={todayPriority || undefined}
      data-active-block={Boolean(activeBlockName) || undefined}
      data-active-scheduled={(scheduledNow && !isCompleted) || undefined}
      data-task-reorder-content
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
      id={rowId}
    >
      {row}
    </StaticRow>
  );
}
