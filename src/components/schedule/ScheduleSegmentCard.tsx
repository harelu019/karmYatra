import { shortcutHint, useShortcutHints } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { ArrowRight, Check, Circle, Clock, Copy, Hourglass, ListChecks, MoreVertical, NotebookPen, Save, Scissors, Timer, Trash2 } from 'lucide-react';
import type { CSSProperties } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { useScheduleGesture, ScheduleGestureItem } from '@/hooks/useScheduleGesture';
import { DailyBlockAccent, DailyBlockCapacityFill, formatBlockClock } from '@/components/DailyBlockAppearance';
import { getCapacityLabel, getSegmentCapacity } from '@/utils/taskCapacity';
import { formatDurationSeconds } from '@/utils/focusTime';
import type { SegmentTask } from '@/types/tasks';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import type { HabitDefinition, HabitState, TimeSegment } from '@/types/habits';

const DAY_MINUTES = 1440;

export type BlockAction = 'duplicate' | 'split' | 'tomorrow' | 'template' | 'track' | 'delete';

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
  onToggleTask: (id: string) => Promise<void>;
  habitStates: Readonly<Record<string, HabitState | undefined>>;
  onToggleHabit: (habit: HabitDefinition, state: HabitState) => Promise<void>;
  goalTitles: string[];
}

export function ScheduleSegmentCard({
  segment, style, height, compact, target, gesture, onEdit, onAction, colorClass, tasks, onInspectTask, onToggleTask, habitStates, onToggleHabit, goalTitles,
}: Props) {
  const { settings } = useSettings();
  const showHints = useShortcutHints(settings);
  const bindings = shortcutHint(settings, 'schedule:earlier', 'schedule:later', 'schedule:shorter', 'schedule:longer');
  const completion = useSmoothCompletion(segment.id);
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
        <div className="flex min-w-0 items-center gap-1.5">
          <button type="button" className="schedule-block-title task-detail-trigger" data-keyboard-item={`block:${segment.id}`} onClick={onEdit}
            aria-label={`Edit ${segment.name}, ${times}`}
            aria-keyshortcuts={bindings || undefined} title={showHints && bindings ? `Move or resize · ${bindings}` : undefined}
            onKeyDown={event => gesture.onCardKey(event, target)}>{segment.name}</button>
          {segment.notes && !compact && <NotebookPen className="size-3 shrink-0 text-primary" aria-label="Has notes" />}
          <div className="schedule-block-actions ml-auto" data-block-control>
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
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onAction('delete')}>
                    <Trash2 aria-hidden="true" className="mr-2 size-4" />Delete block
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
          </div>
        </div>
        {height >= 48 && <div className="schedule-block-meta">
          <Clock className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{times}</span>
          {!compact && <><Hourglass className="size-3 shrink-0" aria-hidden="true" />
            <span className="shrink-0">{formatDurationSeconds((target.slot.end - target.slot.start) * 60)}</span></>}
        </div>}
        {showCapacity && <div className={`schedule-block-capacity truncate ${capacity.isOverbooked ? 'text-amber-700 dark:text-amber-300' : 'text-primary'}`}>{capacityLabel}</div>}
        {showHabits && <div className="schedule-block-habits">
          {habits.slice(0, 4).map(habit => {
            const state = habitStates[habit.id] ?? { status: 'pending' };
            const scheduled = isScheduledOnDate(habit, new Date(`${target.slot.dateId}T12:00:00`));
            const checked = completion.isCompleting(habit.id) || (!completion.isReopening(habit.id) && state.status === 'finished');
            return <button type="button" key={habit.id} data-block-control data-completed={checked || undefined}
              disabled={!scheduled || completion.isSaving(habit.id)} role={habit.type === 'checkmark' ? 'checkbox' : undefined}
              aria-checked={habit.type === 'checkmark' ? checked : undefined}
              title={!scheduled ? `${habit.name} is not scheduled` : habit.name}
              onClick={event => {
                if (habit.type !== 'checkmark') { onAction('track'); return; }
                completion.toggleCompletion(habit.id, state.status === 'finished', event.currentTarget,
                  () => onToggleHabit(habit, { ...state, status: state.status === 'finished' ? 'pending' : 'finished' }));
              }}>{habit.name}</button>;
          })}
          {habits.length > 4 && <span>+{habits.length - 4}</span>}
        </div>}
        {visibleTasks.length > 0 && <div className="schedule-block-tasks">
          {visibleTasks.map(task => {
            const done = completion.isCompleting(task.id) || (!completion.isReopening(task.id) && task.status === 'finished');
            return <div key={task.id} className="schedule-block-task" data-block-control>
              <button type="button" className="grid size-5 shrink-0 place-items-center rounded-full" role="checkbox"
                aria-checked={done} disabled={completion.isSaving(task.id)}
                aria-label={`${done ? 'Reopen' : 'Complete'} ${task.title}`}
                onClick={event => completion.toggleCompletion(task.id, task.status === 'finished', event.currentTarget, () => onToggleTask(task.id))}>
                {done ? <Check className="size-3 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                  : <Circle className="size-3 text-muted-foreground" aria-hidden="true" />}
              </button>
              <button type="button" title={task.title} onClick={() => onInspectTask(task)}
                className={`min-w-0 flex-1 truncate text-start hover:underline ${done ? 'line-through' : ''}`}>{task.title}</button>
              {Boolean(task.estimatedMinutes) && !compact && <span className="flex items-center gap-1 text-muted-foreground">
                ~{task.estimatedMinutes}m <Timer className="size-3" aria-hidden="true" />
              </span>}
            </div>;
          })}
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
