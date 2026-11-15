import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import * as React from 'react';
import { Check, SquareCheckBig } from 'lucide-react';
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
  isDraggable?: boolean;
  isDragging?: boolean;
  selecting?: boolean;
  selected?: boolean;
  onSelect?: (id: string, extend?: boolean) => void;
}

export function TodayTaskItem({
  task,
  category,
  recordedMinutes,
  onToggleStatus,
  onStartFocus,
  onInspect,
  isDraggable = true,
  isDragging = false,
  selecting = false,
  selected = false,
  onSelect,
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

  const itemClassName = `group relative flex items-center justify-between gap-3 app-row p-3 sm:px-4 transition-[background-color,opacity] duration-200 ${
    isCompleted
      ? 'opacity-60'
      : ''
  }`;

  const innerContent = <TaskRowBody task={task} category={category} recordedMinutes={recordedMinutes}
    completed={isCompleted} disabled={completion.isSaving(task.id)} selecting={selecting}
    checkbox={selecting ? <button type="button" role="checkbox" aria-checked={selected} aria-label={`Select ${task.title}`}
      className="tasks-select-hit task-status-control" onClick={event => onSelect?.(task.id, event.shiftKey)}>{selected && <Check className="size-4" />}</button> : undefined}
    trailing={!selecting && onSelect ? <button type="button" className="today-task-select" aria-label={`Select ${task.title} for bulk editing`}
      title="Select for bulk editing" onClick={() => onSelect(task.id)}><SquareCheckBig className="size-4" /></button> : null} onComplete={handleCheckboxClick} onFocus={handlePlayClick}
    title={<button type="button" data-task-open aria-keyshortcuts={canDrag ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowRight' : undefined}
      onKeyDown={event => {
        if (!canDrag || !event.altKey || event.key !== 'ArrowRight') return;
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } }));
      }}
      className={`task-title task-detail-trigger completion-title self-start max-w-full text-left text-xs font-medium tracking-tight sm:text-sm ${isCompleted ? 'line-through text-muted-foreground' : 'text-foreground'}`}
      onClick={(event) => { event.stopPropagation(); if (selecting) onSelect?.(task.id, event.shiftKey); else onInspect(task); }}>{task.title}</button>} />;

  const row = <div className={itemClassName} data-selected={selected || undefined} data-task-reorder-content onClick={event => { if (selecting && !(event.target as HTMLElement).closest("button, a, input, textarea, select")) onSelect?.(task.id, event.shiftKey); }}>{innerContent}</div>;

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
