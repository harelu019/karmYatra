import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import * as React from 'react';
import { motion } from 'framer-motion';
import { TaskRowBody } from '@/components/tasks/TaskRowBody';
import { SegmentTask } from '@/types/tasks';
import { Category } from '@/types/categories';

interface TodayTaskItemProps {
  task: SegmentTask;
  category?: Category;
  recordedMinutes: number;
  onToggleStatus: (id: string) => void | Promise<void>;
  onStartFocus: (task: SegmentTask) => void;
  onInspect: (task: SegmentTask) => void;
  activeBlockName?: string;
  isDraggable?: boolean;
  isDragging?: boolean;
}

export function TodayTaskItem({
  task,
  category,
  recordedMinutes,
  onToggleStatus,
  onStartFocus,
  onInspect,
  activeBlockName,
  isDraggable = true,
  isDragging = false,
}: TodayTaskItemProps) {
  const completion = useSmoothCompletion(task.id);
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

  const innerContent = <TaskRowBody task={task} category={category} recordedMinutes={recordedMinutes}
    completed={isCompleted} disabled={completion.isSaving(task.id)}
    onComplete={handleCheckboxClick} onFocus={handlePlayClick}
    title={<button type="button" data-task-open aria-keyshortcuts={canDrag ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowRight' : undefined}
      onKeyDown={event => {
        if (!canDrag || !event.altKey || event.key !== 'ArrowRight') return;
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } }));
      }}
      className={`task-title task-detail-trigger completion-title self-start max-w-full text-left text-xs font-medium tracking-tight sm:text-sm ${isCompleted ? 'line-through text-muted-foreground' : 'text-foreground'}`}
      onClick={(event) => { event.stopPropagation(); onInspect(task); }}>{task.title}{activeBlockName && <span className="sr-only"> · Active block: {activeBlockName}</span>}</button>} />;

  const row = <div className={itemClassName} data-active-block={Boolean(activeBlockName) || undefined} data-task-reorder-content>{innerContent}</div>;

  const rowMotion = completionMotion();
  if (canDrag) return <motion.li {...rowMotion} layout={isDragging ? false : rowMotion.layout} style={{ overflow: 'visible' }}
    id={task.id} data-task-reorder-row={task.id} data-completing={settling}>{row}</motion.li>;

  return (
    <motion.div
      {...completionMotion()}
      data-completing={settling}
      id={task.id}
    >
      {row}
    </motion.div>
  );
}
