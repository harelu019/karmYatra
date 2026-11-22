import { ArrowRight, CalendarRange, Copy, Ellipsis, ListChecks, Save, Scissors } from 'lucide-react';
import type { CSSProperties } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { blockSlot } from '@/utils/dailyBlockTime';
import type { useScheduleGesture, ScheduleGestureItem } from '@/hooks/useScheduleGesture';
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
  taskCount: number;
  goalTitles: string[];
}

export function ScheduleSegmentCard({ segment, style, height, compact, target, gesture, onEdit, onAction, taskCount, goalTitles }: Props) {
  const habitCount = segment.habits?.length ?? 0;
  const times = `${segment.startTime}–${segment.endTime}${target.slot.end > DAY_MINUTES ? ' next day' : ''}`;
  const links = [
    taskCount ? `${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}` : '',
    habitCount ? `${habitCount} ${habitCount === 1 ? 'habit' : 'habits'}` : '',
    goalTitles.length ? `${goalTitles.length} ${goalTitles.length === 1 ? 'goal' : 'goals'}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="schedule-entry schedule-positioned schedule-block schedule-movable" style={style}
      title={`Daily block · ${segment.name} · ${times}${links ? ` · ${links}` : ''}`}
      onPointerDown={event => {
        if (event.target instanceof Element && !event.target.closest('[data-block-control]')) gesture.start(event, target);
      }}
      onClickCapture={event => {
        if (gesture.consumeClick()) { event.preventDefault(); event.stopPropagation(); }
      }}
      onDoubleClick={event => event.stopPropagation()}>
      <CalendarRange className="schedule-entry-icon" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <button type="button" className="schedule-block-title" onClick={onEdit}
          aria-label={`Edit ${segment.name}, ${times}`}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+Shift+ArrowUp Alt+Shift+ArrowDown"
          onKeyDown={event => gesture.onCardKey(event, target)}>{segment.name}</button>
        {height >= 43 && <div className="schedule-block-meta">{times}</div>}
        {height >= 62 && links && <div className="schedule-block-meta">{links}</div>}
      </div>
      {!compact && <div className="schedule-block-actions" data-block-control>
        {habitCount > 0 && height >= 32 && <button type="button" onClick={() => onAction('track')}
          aria-label={`Track habits in ${segment.name}`} title="Track habits"><ListChecks className="size-3.5" /></button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" aria-label={`More actions for ${segment.name}`} title="Block actions">
            <Ellipsis className="size-4" />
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
      <span data-block-control aria-hidden="true" className="schedule-resize-edge schedule-resize-start"
        onPointerDown={event => gesture.start(event, target, 'start')} />
      <span data-block-control aria-hidden="true" className="schedule-resize-edge schedule-resize-end"
        onPointerDown={event => gesture.start(event, target, 'end')} />
    </div>
  );
}
