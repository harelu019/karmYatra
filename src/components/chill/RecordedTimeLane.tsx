import { format } from 'date-fns';
import { Coffee, Star, Timer } from 'lucide-react';
import type { RecordedCalendarBlock } from '@/utils/calendarFocusBlocks';
import { formatDurationSeconds } from '@/utils/focusTime';
import type { TimelinePlacement } from '@/utils/timelineLayout';
import type { CSSProperties } from 'react';

export function RecordedTimeTile({ placement, style, hourHeight, compact, onOpen }: {
  placement: TimelinePlacement<RecordedCalendarBlock>; style: CSSProperties; hourHeight: number;
  compact: boolean; onOpen: (block: RecordedCalendarBlock, anchor: HTMLElement) => void;
}) {
  const block = placement.item;
  const seconds = Math.floor((block.to - block.from) / 1000);
  const duration = seconds < 60 ? `${seconds}s` : formatDurationSeconds(seconds);
  const overtime = block.overtimeSeconds ?? 0;
  const extra = overtime < 60 ? `${overtime}s` : formatDurationSeconds(overtime);
  const time = `${format(block.from, 'HH:mm')}–${format(block.to, 'HH:mm')}`;
  const rating = block.session?.rating ?? block.chill?.rating;
  const label = [block.title, time, duration, overtime ? `Overtime +${extra}` : '',
    typeof rating === 'number' ? `Rating ${rating}/5` : ''].filter(Boolean).join(' · ');
  const focus = block.kind === 'focus';
  const Icon = focus ? Timer : Coffee;

  if (block.kind === 'break') return <div style={style} title={label} className="schedule-positioned schedule-recorded-gap">
    {placement.height >= 17 && 'Session gap'}
  </div>;

  return <>
    {block.deadline !== undefined && <span className="schedule-recorded-deadline"
      style={{ ...style, top: block.deadline / 60 * hourHeight, height: 0 }} title="Break countdown target" />}
    <button type="button" data-keyboard-item={`recorded:${block.id}`} aria-label={label} title={label}
      style={{ ...style, '--calendar-accent': focus ? '#b7790e' : '#078b75' } as CSSProperties}
      onClick={event => onOpen(block, event.currentTarget)}
      className="schedule-entry schedule-positioned schedule-recorded-entry"
      data-running={block.kind === 'chill-running' || undefined}>
      {placement.height >= 15 && <>
        <Icon className="schedule-entry-icon" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{block.title}</span>
          {placement.height >= 38 && <span className="block truncate text-[10px] text-muted-foreground">{compact ? duration : `${time} · ${duration}`}</span>}
          {placement.height >= 43 && overtime > 0 && <span className="block truncate text-[10px] font-medium text-amber-700 dark:text-amber-300">+ {extra} overtime</span>}
        </span>
        {placement.height < 38 && <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{duration}</span>}
        {placement.height >= 38 && typeof rating === 'number' && !compact && <span className="flex shrink-0 items-center gap-0.5 text-[10px]">
          <Star className="size-2.5 fill-amber-500 text-amber-600" aria-hidden="true" />{rating}
        </span>}
      </>}
      {overtime > 0 && block.plannedFraction !== undefined && <span aria-hidden="true" className="schedule-overtime-accent"
        style={{ top: `${block.plannedFraction * 100}%` }} />}
    </button>
  </>;
}
