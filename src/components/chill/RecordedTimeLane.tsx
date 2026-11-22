import { format } from 'date-fns';
import { Star } from 'lucide-react';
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
  const duration = Math.floor((block.to - block.from) / 1000);
  const displayDuration = duration < 60 ? `${duration}s` : formatDurationSeconds(duration);
  const overtimeSeconds = block.overtimeSeconds ?? 0;
  const hasSplitOvertime = (block.kind === 'chill' || block.kind === 'chill-running') && block.plannedFraction !== undefined && block.plannedFraction < 1 && overtimeSeconds > 0;
  const plannedSeconds = hasSplitOvertime && block.chill?.plannedDurationSeconds !== undefined ? block.chill.plannedDurationSeconds : undefined;
  const overtimeDisplay = overtimeSeconds < 60 ? `${overtimeSeconds}s` : formatDurationSeconds(overtimeSeconds);
  const overtimeNote = hasSplitOvertime
    ? `${plannedSeconds !== undefined ? ` · Planned ${plannedSeconds < 60 ? `${plannedSeconds}s` : formatDurationSeconds(plannedSeconds)}` : ''} · Overtime +${overtimeDisplay}`
    : '';
  const rating = block.session?.rating ?? block.chill?.rating;
  const note = block.session?.ratingNote || block.session?.notes || block.chill?.ratingNote || block.chill?.notes;
  const ratingLabel = typeof rating === 'number' ? ` · ★ ${rating}/5` : '';
  const noteSnippet = note && typeof note === 'string' && note.trim() ? note.trim() : null;
  const label = `${block.title} · ${format(new Date(block.from), 'HH:mm')}–${format(new Date(block.to), 'HH:mm')}${overtimeNote}${ratingLabel}${noteSnippet ? ` · "${noteSnippet}"` : ''}`;
  const color = hasSplitOvertime
    ? block.kind === 'chill-running'
      ? 'border-dashed border-amber-500/75 text-teal-950 dark:text-amber-100'
      : 'border-teal-600/40 text-teal-950 dark:text-amber-100'
    : block.kind === 'focus' ? 'border-amber-600/40 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
    : block.kind === 'chill-running' ? 'border-dashed border-teal-600/70 bg-[linear-gradient(rgba(20,184,166,0.16),rgba(20,184,166,0.16)),hsl(var(--card))] text-teal-800 dark:text-teal-200'
    : 'border-teal-600/40 bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200';
  const verticalPad = height >= 36 ? 'py-1' : height >= 16 ? 'py-0.5' : 'py-0';
  const plannedPct = hasSplitOvertime ? Math.max(0, Math.min(100, (block.plannedFraction ?? 0) * 100)) : 100;

  return (
    <Fragment>
      {block.deadline !== undefined && (
        <span
          className="absolute border-t border-dashed border-teal-600/65"
          style={{ ...style, top: block.deadline * scale, height: 0 }}
          title="Countdown target"
        />
      )}
      {block.kind === 'break' ? (
        <div
          style={style}
          title={label}
          className="absolute flex items-start overflow-hidden rounded border border-border/45 bg-muted px-1.5 text-[9px] leading-tight text-muted-foreground ring-1 ring-background/85"
        >
          {height >= 14 ? block.title : ''}
        </div>
      ) : (
        <button
          type="button"
          style={style}
          title={`${label} · ${displayDuration}`}
          aria-label={label}
          onClick={(event) => onOpen(block, event.currentTarget)}
          className={`pointer-events-auto absolute flex flex-col items-start justify-start overflow-hidden rounded ${hasSplitOvertime ? '' : 'border-l-2'} px-1.5 ${verticalPad} text-left text-[10px] font-semibold leading-tight ring-1 ring-background/85 shadow-sm transition-colors duration-200 ease-out motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${color}`}
        >
          {hasSplitOvertime && (
            <>
              {plannedPct > 0 && (
                <span
                  aria-hidden="true"
                  style={{ height: `${plannedPct.toFixed(2)}%` }}
                  className="pointer-events-none absolute inset-x-0 top-0 border-l-2 border-teal-600/55 bg-teal-100 dark:bg-teal-950"
                />
              )}
              <span
                aria-hidden="true"
                style={{ top: `${plannedPct.toFixed(2)}%` }}
                className={`pointer-events-none absolute inset-x-0 bottom-0 border-l-2 border-amber-500/80 ${plannedPct > 0 ? 'border-t border-dashed border-amber-600/50' : ''} ${block.kind === 'chill-running' ? 'bg-[linear-gradient(rgba(245,158,11,0.22),rgba(245,158,11,0.22)),hsl(var(--card))]' : 'bg-amber-100/95 dark:bg-amber-950/90'}`}
              />
            </>
          )}
          <div className="relative z-10 flex w-full flex-col items-start">
            {height >= 14 && (
              <div className="flex w-full items-center justify-between gap-1 overflow-hidden">
                <span className="truncate">{block.kind === 'focus' && compact ? 'Focus' : block.title}</span>
                {hasSplitOvertime && height < 44 && !compact && (
                  <span className="shrink-0 font-mono text-[9px] font-bold tabular-nums text-amber-800 dark:text-amber-200">
                    +{overtimeDisplay}
                  </span>
                )}
                {typeof rating === 'number' && height < 28 && (
                  <span className="flex shrink-0 items-center gap-0.5 text-[9px] font-bold text-amber-600 dark:text-amber-300">
                    <Star className="h-2 w-2 fill-amber-400 text-amber-500 dark:fill-amber-400 dark:text-amber-300" aria-hidden="true" />
                    {rating}
                  </span>
                )}
              </div>
            )}
            {typeof rating === 'number' && height >= 28 && (
              <div className="mt-0.5 flex shrink-0 items-center gap-0.5" aria-label={`Rating: ${rating} of 5 stars`}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-2.5 w-2.5 ${star <= rating ? 'fill-amber-400 text-amber-500 dark:fill-amber-400 dark:text-amber-300' : 'text-foreground/20'}`}
                    aria-hidden="true"
                  />
                ))}
                <span className="ml-0.5 font-mono text-[9px] font-bold tabular-nums opacity-90">{rating}/5</span>
              </div>
            )}
            {height >= 44 && !compact && (
              <span className="mt-0.5 block w-full truncate font-normal tabular-nums opacity-90">
                {format(new Date(block.from), 'HH:mm')}–{format(new Date(block.to), 'HH:mm')} · {displayDuration}{hasSplitOvertime ? ` (+${overtimeDisplay} overtime)` : ''}
              </span>
            )}
            {noteSnippet && height >= 52 && (
              <p className="mt-0.5 line-clamp-2 w-full text-[9px] font-normal italic leading-snug opacity-90 break-words">
                "{noteSnippet}"
              </p>
            )}
          </div>
        </button>
      )}
    </Fragment>
  );
}
