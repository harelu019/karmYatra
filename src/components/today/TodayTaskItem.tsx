import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import * as React from 'react';
import { Reorder, motion, useDragControls } from 'framer-motion';
import { GripVertical, CalendarClock } from 'lucide-react';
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
  onReorderEnd?: () => void;
  isDraggable?: boolean;
}

export function TodayTaskItem({
  task,
  category,
  recordedMinutes,
  onToggleStatus,
  onStartFocus,
  onInspect,
  onReorderEnd,
  isDraggable = true,
}: TodayTaskItemProps) {
  const completion = useSmoothCompletion(task.id);
  const settling = completion.isCompleting(task.id);
  const dragControls = useDragControls();
  const dragEndedAt = React.useRef(0);
  const isCompleted = task.status === 'finished' || settling;
  const canDrag = isDraggable && task.status !== 'finished';

  const handleCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    completion.toggleCompletion(task.id, task.status === 'finished', e.currentTarget, () => onToggleStatus(task.id));
  };

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onStartFocus(task);
  };

  const itemClassName = `group relative flex items-center justify-between gap-3 app-row p-3 sm:px-4 transition-[background-color,opacity] duration-200 cursor-pointer ${
    isCompleted
      ? 'opacity-60'
      : ''
  }`;

  const innerContent = <TaskRowBody task={task} category={category} recordedMinutes={recordedMinutes}
    completed={isCompleted} disabled={completion.isSaving(task.id)} onComplete={handleCheckboxClick} onFocus={handlePlayClick}
    leading={canDrag ? (<button
            type="button"
            aria-label={`Drag to reorder ${task.title}`}
            title="Drag to reorder"
            className="flex h-8 w-7 shrink-0 touch-none cursor-grab items-center justify-center -ml-1 rounded-lg text-muted-foreground/45 transition-colors hover:bg-muted/70 hover:text-foreground active:cursor-grabbing sm:opacity-60 sm:group-hover:opacity-100"
            onPointerDown={(event) => {
              event.stopPropagation();
              dragControls.start(event);
            }}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>) : undefined}
    schedule={!isCompleted ? (<button
          type="button"
          draggable
          aria-label={`Schedule ${task.title}`}
          title="Drag to today's schedule, or click to set a time"
          className="flex h-8 w-8 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } })); }}
          onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData('application/x-karmyatra-task', task.id); event.dataTransfer.setData('text/plain', task.id); event.dataTransfer.effectAllowed = 'move'; window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } })); }}
          onDragEnd={event => event.stopPropagation()}
        ><CalendarClock className="h-4 w-4" /></button>) : <span className="w-8" aria-hidden="true" />} />;

  if (canDrag) {
    return (
      <Reorder.Item
        {...completionMotion()}
        data-completing={settling}
        value={task}
        id={task.id}
        dragListener={false}
        dragControls={dragControls}
        dragElastic={0.08}
        dragSnapToOrigin
        onDragEnd={() => {
          dragEndedAt.current = Date.now();
          onReorderEnd?.();
        }}
        whileDrag={{ scale: 1.015, zIndex: 2, boxShadow: '0 18px 36px -18px hsl(var(--foreground) / .35)' }}
        transition={{ layout: { type: 'spring', stiffness: 520, damping: 38, mass: 0.8 } }}
        className={itemClassName}
        onClick={() => {
          if (Date.now() - dragEndedAt.current < 250) return;
          onInspect(task);
        }}
      >
        {innerContent}
      </Reorder.Item>
    );
  }

  return (
    <motion.div
      {...completionMotion()}
      data-completing={settling}
      id={task.id}
      className={itemClassName}
      onClick={() => onInspect(task)}
    >
      {innerContent}
    </motion.div>
  );
}
