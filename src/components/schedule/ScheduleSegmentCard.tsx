import { ArrowRight, Check, Circle, Clock, Copy, Hourglass, ListChecks, MoreVertical, NotebookPen, Save, Scissors, Timer } from 'lucide-react';
import type { CSSProperties } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { blockSlot } from '@/utils/dailyBlockTime';
import type { useScheduleGesture, ScheduleGestureItem } from '@/hooks/useScheduleGesture';
import { DailyBlockAccent, DailyBlockCapacityFill, formatBlockClock } from '@/components/DailyBlockAppearance';
import { getCapacityLabel, getSegmentCapacity } from '@/utils/taskCapacity';
import { formatDurationSeconds } from '@/utils/focusTime';
import type { SegmentTask } from '@/types/tasks';
import type { TimeSegment } from '@/types/habits';

const DAY_MINUTES = 1440;

export function segmentTimelineBounds(segment: TimeSegment, hourHeight: number) {
  const { start, end } = blockSlot(segment, '');
  const dayHeight = 24 * hourHeight;
  const height = Math.max(28, (Math.min(end, DAY_MINUTES) - start) / 60 * hourHeight - 2);
  return { top: Math.min(start / 60 * hourHeight + 1, dayHeight - height), height };
}

type BlockAction = 'duplicate' | 'split' | 'tomorrow' | 'template' | 'track';

interface Props {
  segment: TimeSegment;
  style: CSSProperties;
  height: number;
  compact: boolean;
  target: ScheduleGestureItem;
  gesture: ReturnType<typeof useScheduleGesture>;
  onEdit: () => void;
  onAction: (action: BlockAction) => void;
  colorClass: string;
  tasks: SegmentTask[];
  onInspectTask: (task: SegmentTask) => void;
  goalTitles: string[];
}

export function ScheduleSegmentCard({
  segment, style, height, compact, target, gesture, onEdit, onAction, colorClass, tasks, onInspectTask, goalTitles,
}: Props) {
  const habits = (segment.habits ?? []).filter(habit => !habit.archivedAt);
  const times = `${formatBlockClock(segment.startTime)} – ${formatBlockClock(segment.endTime)}${target.slot.end > DAY_MINUTES ? ' next day' : ''}`;
  const capacity = getSegmentCapacity(segment, tasks);
  const capacityLabel = !segment.isLogged && getCapacityLabel(capacity);
  const showCapacity = height >= 66 && Boolean(capacityLabel);
  const showHabits = height >= (showCapacity ? 90 : 73) && habits.length > 0;
  const rows = Math.max(0, Math.floor((height - 54 - (showCapacity ? 15 : 0) - (showHabits ? 22 : 0)) / 26));
  const visibleTasks = tasks.slice(0, tasks.length > rows && rows > 1 ? rows - 1 : rows);
  const hiddenTasks = tasks.length - visibleTasks.length;
  const details = [times, capacityLabel, habits.map(habit => habit.name).join(', '),
    tasks.map(task => task.title).join(', '), goalTitles.join(', ')].filter(Boolean).join(' · ');

  return (
    <div className="schedule-entry schedule-positioned schedule-block schedule-movable" style={style}
      title={`Daily block · ${segment.name} · ${details}`}
      onPointerDown={event => {
        if (event.target instanceof Element && !event.target.closest('[data-block-control]')) gesture.start(event, target);
      }}
      onClickCapture={event => {
        if (gesture.consumeClick()) { event.preventDefault(); event.stopPropagation(); }
      }}
      onDoubleClick={event => event.stopPropagation()}>
      <DailyBlockAccent colorClass={colorClass} className="schedule-block-accent" />
      {!segment.isLogged && <DailyBlockCapacityFill capacity={capacity} />}
      <div className="schedule-block-content">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" className="schedule-block-title" onClick={onEdit}
            aria-label={`Edit ${segment.name}, ${times}`}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
            onKeyDown={event => gesture.onCardKey(event, target)}>{segment.name}</button>
          {segment.notes && !compact && <NotebookPen className="size-3 shrink-0 text-primary" aria-label="Has notes" />}
          {!compact && <div className="schedule-block-actions ml-auto" data-block-control>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><button type="button" aria-label={`More actions for ${segment.name}`} title="Block actions">
                  <MoreVertical className="size-3.5" />
                </button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {([
                    ['track', ListChecks, 'Track habits and notes'],
                    ['duplicate', Copy, 'Duplicate block'],
                    ['split', Scissors, 'Split block'],
                    ['tomorrow', ArrowRight, 'Move to tomorrow'],
                    ['template', Save, 'Save as template'],
                  ] as const).map(([action, Icon, label]) => <DropdownMenuItem key={action} onSelect={() => onAction(action)}>
                    <Icon aria-hidden="true" className="mr-2 size-4" />{label}
                  </DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
          </div>}
        </div>
        {height >= 48 && <div className="schedule-block-meta">
          <Clock className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{times}</span>
          {!compact && <><Hourglass className="size-3 shrink-0" aria-hidden="true" />
            <span className="shrink-0">{formatDurationSeconds((target.slot.end - target.slot.start) * 60)}</span></>}
        </div>}
        {showCapacity && <div className={`schedule-block-capacity truncate ${capacity.isOverbooked ? 'text-amber-700 dark:text-amber-300' : 'text-primary'}`}>{capacityLabel}</div>}
        {showHabits && <div className="schedule-block-habits">
          {habits.slice(0, 4).map(habit => <span key={habit.id} title={habit.name}>{habit.name}</span>)}
          {habits.length > 4 && <span>+{habits.length - 4}</span>}
        </div>}
        {visibleTasks.length > 0 && <div className="schedule-block-tasks">
          {visibleTasks.map(task => <button type="button" key={task.id} data-block-control
            title={task.title} onClick={() => onInspectTask(task)} className="schedule-block-task">
            {task.status === 'finished'
              ? <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-300" aria-label="Completed" />
              : <Circle className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />}
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
            {Boolean(task.estimatedMinutes) && !compact && <span className="flex items-center gap-1 text-muted-foreground">
              ~{task.estimatedMinutes}m <Timer className="size-3" aria-hidden="true" />
            </span>}
          </button>)}
          {hiddenTasks > 0 && rows > 1 && <span className="px-1 text-[10px] text-muted-foreground">+{hiddenTasks} more</span>}
        </div>}
      </div>
      <span data-block-control aria-hidden="true" className="schedule-resize-edge schedule-resize-start"
        onPointerDown={event => gesture.start(event, target, 'start')} />
      <span data-block-control aria-hidden="true" className="schedule-resize-edge schedule-resize-end"
        onPointerDown={event => gesture.start(event, target, 'end')} />
    </div>
  );
}
