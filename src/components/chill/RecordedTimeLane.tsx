import { format } from 'date-fns';
import type { RecordedCalendarBlock } from '@/utils/calendarFocusBlocks';
import { formatDurationSeconds } from '@/utils/focusTime';
import type { TimelinePlacement } from '@/utils/timelineLayout';
import { Fragment, type CSSProperties } from 'react';

export function RecordedTimeTile({ placement, style, hourHeight, compact, onOpen }: {
  placement: TimelinePlacement<RecordedCalendarBlock>; style: CSSProperties; hourHeight: number; compact: boolean; onOpen: (block: RecordedCalendarBlock, anchor: HTMLElement) => void;
}) {
  const scale = hourHeight / 60;
  const block = placement.item;
      const height = placement.height;
      const label = `${block.title} · ${format(new Date(block.from), 'HH:mm')}–${format(new Date(block.to), 'HH:mm')}`;
      const duration = Math.floor((block.to - block.from) / 1000);
      const displayDuration = duration < 60 ? `${duration}s` : formatDurationSeconds(duration);
      const color = block.kind === 'focus' ? 'border-amber-600/40 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
        : block.kind === 'chill-running' ? 'border-dashed border-teal-600/70 bg-[linear-gradient(rgba(20,184,166,0.16),rgba(20,184,166,0.16)),hsl(var(--card))] text-teal-800 dark:text-teal-200'
        : 'border-teal-600/40 bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200';
      const verticalPad = height >= 28 ? 'py-1' : height >= 16 ? 'py-0.5' : 'py-0';
      return <Fragment>
        {block.deadline !== undefined && <span className="absolute border-t border-dashed border-teal-600/65" style={{ ...style, top: block.deadline * scale, height: 0 }} title="Countdown target" />}
        {block.kind === 'break' ? <div style={style} title={label} className="absolute flex items-start overflow-hidden rounded border border-border/45 bg-muted px-1.5 text-[9px] leading-tight text-muted-foreground ring-1 ring-background/85">{height >= 14 ? block.title : ''}</div>
          : <button type="button" style={style} title={`${label} · ${displayDuration}`} aria-label={label} onClick={event => onOpen(block, event.currentTarget)}
            className={`pointer-events-auto absolute flex flex-col items-start justify-start overflow-hidden rounded border-l-2 px-1.5 ${verticalPad} text-left text-[10px] font-semibold leading-tight ring-1 ring-background/85 shadow-sm transition-colors duration-200 ease-out motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${color}`}>
            {height >= 14 && <span className="block w-full truncate">{block.kind === 'focus' && compact ? 'Focus' : block.title}</span>}
            {height >= 30 && !compact && <span className="mt-0.5 block w-full truncate font-normal tabular-nums opacity-90">{format(new Date(block.from), 'HH:mm')}–{format(new Date(block.to), 'HH:mm')} · {displayDuration}</span>}
          </button>}
      </Fragment>;
}
