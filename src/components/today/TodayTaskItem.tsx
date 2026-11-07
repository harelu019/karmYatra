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
} from 'lucide-react';
import { SegmentTask } from '@/types/tasks';
import { Category } from '@/types/categories';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { getRecordedMinutesByTask } from '@/utils/planningFeedback';

interface TodayTaskItemProps {
  task: SegmentTask;
  category?: Category;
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
  onToggleStatus,
  onStartFocus,
  onInspect,
  onReorderEnd,
  isDraggable = true,
}: TodayTaskItemProps) {
  const completion = useSmoothCompletion(task.id);
  const settling = completion.isCompleting(task.id);
  const dragControls = useDragControls();
  const { sessions } = useFocusSessions();
  const recordedMinutes = getRecordedMinutesByTask(sessions).get(task.id) ?? 0;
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

  const itemClassName = `group relative flex items-center justify-between gap-3 p-3 sm:px-4 rounded-xl border transition-[border-color,background-color,box-shadow,opacity] duration-200 cursor-pointer ${
    isCompleted
      ? 'bg-muted/20 border-border/40 opacity-60'
      : 'bg-card/70 border-border/70 hover:border-primary/40 hover:bg-card hover:shadow-xs'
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

            {/* Recurrence icon */}
            {task.recurrence && (
              <span title="Recurring task">
                <Repeat className="w-3 h-3 text-primary/70 shrink-0" />
              </span>
            )}

            {/* Notes icon */}
            {task.notes && (
              <span title="Has notes">
                <FileText className="w-3 h-3 text-muted-foreground/60 shrink-0" />
              </span>
            )}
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
      <div className="flex items-center gap-3 shrink-0">
        {/* Time Tracking numbers (Super Productivity style) */}
        <div className="flex flex-col items-end text-right">
          <span className="text-xs font-mono font-bold text-foreground tabular-nums">
            {recordedMinutes ? `${Math.round(recordedMinutes)}m` : '-'}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
            {formatMinutes(task.estimatedMinutes)}
          </span>
        </div>

        {/* 1-Tap Play Button */}
        {!isCompleted && (
          <button
            type="button"
            onClick={handlePlayClick}
            className="w-7 h-7 rounded-lg bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground flex items-center justify-center transition-all shadow-xs group-hover:scale-105 active:scale-95"
            title="Start focus timer on this task"
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        )}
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
