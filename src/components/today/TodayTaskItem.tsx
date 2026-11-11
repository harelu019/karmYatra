import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import * as React from 'react';
import { Reorder, motion, useDragControls } from 'framer-motion';
import {
  Check,
  Play,
  Clock,
  GripVertical,
  Repeat,
  FileText,
  Tag,
  AlertCircle,
  MoreVertical,
  CalendarClock,
} from 'lucide-react';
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

function formatMinutes(mins?: number): string {
  if (!mins || mins <= 0) return '-';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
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
  const subtasks = task.subtasks || [];
  const completedSubtasks = subtasks.filter((s) => s.completed).length;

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

  const innerContent = (
    <>
      {/* Left: Drag Handle + Checkbox + Title + Metadata */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {/* Drag handle */}
        {canDrag && (
          <button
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
          </button>
        )}

        {/* Custom Square Checkbox (Super Productivity Style) */}
        <button
          type="button"
          onClick={handleCheckboxClick}
          role="checkbox" aria-checked={isCompleted} aria-label={`${isCompleted ? 'Reopen' : 'Complete'} ${task.title}`} disabled={completion.isSaving(task.id)}
          className={`completion-checkbox w-4 h-4 rounded-md border flex items-center justify-center transition-all shrink-0 ${
            isCompleted
              ? 'bg-primary border-primary text-primary-foreground'
              : 'border-border/80 hover:border-primary group-hover:scale-105'
          }`}
        >
          {isCompleted && <Check className="w-3 h-3 stroke-[3]" />}
        </button>

        {/* Title & Chips */}
        <div className="flex flex-col min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <span
              className={`text-xs sm:text-sm font-medium tracking-tight task-title completion-title flex-1 ${
                task.status === 'finished' ? 'line-through text-muted-foreground' : isCompleted ? 'text-muted-foreground' : 'text-foreground'
              }`}
            >
              {task.title}
            </span>

          </div>

          {/* Subtext info row */}
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {/* Category / Subject badge */}
            {category && (
              <span className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: category.color || '#6366f1' }}
                />
                {category.name}
              </span>
            )}

            {/* Priority Chip */}
            {task.priority === 1 && (
              <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 px-1.5 py-0.2 rounded border border-rose-500/20">
                !1 High
              </span>
            )}
            {task.priority === 2 && (
              <span className="text-[10px] font-bold text-amber-500 bg-amber-500/10 px-1.5 py-0.2 rounded border border-amber-500/20">
                !2 Med
              </span>
            )}

            {/* Subtasks summary */}
            {subtasks.length > 0 && (
              <span className="text-[10px] text-muted-foreground tabular-nums">
                [{completedSubtasks}/{subtasks.length}]
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Time Tracked / Estimated + Play Button */}
      <div className="grid shrink-0 grid-cols-[16px_16px_32px_40px_32px] items-center gap-1.5 sm:grid-cols-[20px_20px_32px_48px_32px] sm:gap-2">
        <span className="flex h-8 items-center justify-center" title={task.recurrence ? 'Recurring task' : undefined}>{task.recurrence && <Repeat className="h-3.5 w-3.5 text-primary/80" />}</span>
        <span className="flex h-8 items-center justify-center" title={task.notes ? 'Has notes' : undefined}>{task.notes && <FileText className="h-3.5 w-3.5 text-muted-foreground" />}</span>
        {!isCompleted ? <button
          type="button"
          draggable
          aria-label={`Schedule ${task.title}`}
          title="Drag to today's schedule, or click to set a time"
          className="flex h-8 w-8 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } })); }}
          onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData('application/x-karmyatra-task', task.id); event.dataTransfer.setData('text/plain', task.id); event.dataTransfer.effectAllowed = 'move'; window.dispatchEvent(new CustomEvent('karmyatra:open-today-agenda', { detail: { taskId: task.id } })); }}
          onDragEnd={event => event.stopPropagation()}
        ><CalendarClock className="h-4 w-4" /></button> : <span aria-hidden="true" />}
        {/* Time Tracking numbers (Super Productivity style) */}
        <div className="flex min-w-0 flex-col items-end justify-center text-right leading-tight gap-0.5">
          <span className="text-xs font-mono font-bold text-foreground tabular-nums">
            {recordedMinutes ? `${Math.round(recordedMinutes)}m` : '-'}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
            {formatMinutes(task.estimatedMinutes)}
          </span>
        </div>

        {/* 1-Tap Play Button */}
        {!isCompleted ? (
          <button
            type="button"
            onClick={handlePlayClick}
            className="w-8 h-8 rounded-xl bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground flex items-center justify-center transition-all shadow-xs group-hover:scale-105 active:scale-95"
            aria-label={`Start focus on ${task.title}`}
            title="Start focus timer on this task"
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        ) : <span aria-hidden="true" />}
      </div>
    </>
  );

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
