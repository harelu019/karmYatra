import { format } from 'date-fns';
import type { RecordedCalendarBlock } from '@/utils/calendarFocusBlocks';
import { formatDurationSeconds } from '@/utils/focusTime';

export function RecordedTimeLane({ blocks, hourHeight, compact, onOpen }: {
  blocks: RecordedCalendarBlock[]; hourHeight: number; compact: boolean; onOpen: (block: RecordedCalendarBlock) => void;
}) {
  const scale = hourHeight / 60;
  return <div className={`pointer-events-none absolute inset-y-0 right-0 z-[8] border-l border-border/50 bg-muted/35 ${compact ? 'w-[38%]' : 'w-[38%] sm:w-40'}`} aria-label="Recorded time lane">
    {blocks.map(block => {
      const height = block.duration * scale;
      const label = `${block.title} · ${format(new Date(block.from), 'HH:mm')}–${format(new Date(block.to), 'HH:mm')}`;
      const duration = Math.floor((block.to - block.from) / 1000);
      const displayDuration = duration < 60 ? `${duration}s` : formatDurationSeconds(duration);
      const style = { top: block.start * scale, height: Math.max(2, height) };
      const color = block.kind === 'focus' ? 'border-amber-600/40 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
        : block.kind === 'chill-running' ? 'border-dashed border-teal-600/70 bg-teal-500/15 text-teal-800 dark:text-teal-200'
        : 'border-teal-600/40 bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200';
      return <div key={block.id}>
        {block.deadline !== undefined && <span className="absolute inset-x-0 border-t border-dashed border-teal-600/65" style={{ top: block.deadline * scale }} title="Countdown target" />}
        {block.kind === 'break' ? <div style={style} title={label} className="absolute inset-x-1 overflow-hidden rounded border border-border/45 bg-muted px-1 text-[9px] text-muted-foreground">{height >= 14 ? 'Break' : ''}</div>
          : <button type="button" style={style} title={`${label} · ${displayDuration}`} aria-label={label} onClick={() => onOpen(block)}
            className={`pointer-events-auto absolute inset-x-1 overflow-hidden rounded border-l-2 px-1 text-left text-[10px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${color}`}>
            {height >= 14 && <span className="block truncate">{block.kind === 'focus' && compact ? 'Focus' : block.title}</span>}
            {height >= 30 && !compact && <span className="block truncate font-normal tabular-nums">{format(new Date(block.from), 'HH:mm')}–{format(new Date(block.to), 'HH:mm')} · {displayDuration}</span>}
          </button>}
      </div>;
    })}
  </div>;
}
