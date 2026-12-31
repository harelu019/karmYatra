import { format } from 'date-fns';
import { Coffee, Hourglass, Star, Timer } from 'lucide-react';
import type { RecordedCalendarBlock } from '@/utils/calendarFocusBlocks';
import type { RecordedActivityCapsule, RecordedCapsuleBand } from '@/utils/recordedActivityCapsule';
import { formatDurationSeconds } from '@/utils/focusTime';
import type { TimelinePlacement } from '@/utils/timelineLayout';
import type { CSSProperties } from 'react';

function formatBandDuration(seconds: number): string {
  return seconds < 60 ? `${seconds}s` : formatDurationSeconds(seconds);
}

export function RecordedTimeTile({ placement, style, hourHeight, compact, onOpen }: {
  placement: TimelinePlacement<RecordedCalendarBlock>; style: CSSProperties; hourHeight: number;
  compact: boolean; onOpen: (block: RecordedCalendarBlock, anchor: HTMLElement) => void;
}) {
  const block = placement.item;
  const seconds = Math.floor((block.to - block.from) / 1000);
  const duration = formatBandDuration(seconds);
  const overtime = block.overtimeSeconds ?? 0;
  const extra = formatBandDuration(overtime);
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
          {placement.height >= 43 && overtime > 0 && <span className="block truncate text-[10px] font-medium text-amber-700 dark:text-amber-300">+&#8202;{extra} overtime</span>}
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

export function RecordedActivityCapsuleView({
  capsule,
  hourHeight,
  onOpen,
  onAssignUntracked,
}: {
  capsule: RecordedActivityCapsule;
  hourHeight: number;
  onOpen: (block: RecordedCalendarBlock, anchor: HTMLElement) => void;
  onAssignUntracked?: (band: RecordedCapsuleBand, anchor: HTMLElement) => void;
}) {
  const topPx = (capsule.startMinute / 60) * hourHeight;
  const rawHeightPx = ((capsule.endMinute - capsule.startMinute) / 60) * hourHeight;
  const capsuleHeightPx = Math.max(24, rawHeightPx);
  const runningDeadlines = capsule.bands
    .map((band) => band.block?.deadline)
    .filter((deadline): deadline is number => typeof deadline === 'number');

  const renderBand = (band: RecordedCapsuleBand, isLast: boolean) => {
    const seconds = Math.max(1, Math.round((band.to - band.from) / 1000));
    const duration = formatBandDuration(seconds);
    const time = `${format(band.from, 'HH:mm')}–${format(band.to, 'HH:mm')}`;
    const sliceHeightPx = (band.heightPct / 100) * capsuleHeightPx;
    const bandStyle: CSSProperties = {
      top: `${band.topPct}%`,
      height: `${band.heightPct}%`,
    };

    if (band.kind === 'untracked') {
      const label = `Untracked · ${time} · ${duration} — Click to log as Focus or Break`;
      return (
        <button
          key={band.id}
          type="button"
          style={bandStyle}
          data-kind="untracked"
          data-last={isLast || undefined}
          title={label}
          aria-label={label}
          onClick={(event) => onAssignUntracked?.(band, event.currentTarget)}
          className="schedule-capsule-band schedule-capsule-band-interactive"
        >
          {sliceHeightPx >= 24 ? (
            <>
              <Hourglass className="schedule-capsule-icon opacity-70" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium">Untracked</span>
                {sliceHeightPx >= 42 && (
                  <span className="block truncate text-[10px] opacity-75">{time} · {duration}</span>
                )}
              </span>
              {sliceHeightPx < 42 && (
                <span className="shrink-0 text-[10px] tabular-nums opacity-80">{duration}</span>
              )}
            </>
          ) : sliceHeightPx >= 11 ? (
            <span className="truncate text-left text-[10px] font-medium opacity-80">Untracked · {duration}</span>
          ) : null}
        </button>
      );
    }

    const block = band.block!;
    const overtime = block.overtimeSeconds ?? 0;
    const extra = formatBandDuration(overtime);
    const rating = block.session?.rating ?? block.chill?.rating;
    const label = [
      block.title,
      time,
      duration,
      overtime ? `Overtime +${extra}` : '',
      typeof rating === 'number' ? `Rating ${rating}/5` : '',
    ].filter(Boolean).join(' · ');
    const isFocus = band.kind === 'focus';
    const Icon = isFocus ? Timer : Coffee;

    return (
      <button
        key={band.id}
        type="button"
        data-keyboard-item={`recorded:${block.id}`}
        data-kind={band.kind}
        data-running={band.kind === 'chill-running' || undefined}
        data-last={isLast || undefined}
        aria-label={label}
        title={label}
        style={bandStyle}
        onClick={(event) => onOpen(block, event.currentTarget)}
        className="schedule-capsule-band schedule-capsule-band-interactive"
      >
        {sliceHeightPx >= 24 ? (
          <>
            <Icon className="schedule-capsule-icon" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate font-semibold">{block.title}</span>
              {sliceHeightPx >= 42 && (
                <span className="block truncate text-[10px] text-muted-foreground">{time} · {duration}</span>
              )}
              {sliceHeightPx >= 56 && overtime > 0 && (
                <span className="block truncate text-[10px] font-medium text-amber-700 dark:text-amber-300">
                  +&#8202;{extra} overtime
                </span>
              )}
            </span>
            {sliceHeightPx < 42 && (
              <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{duration}</span>
            )}
            {sliceHeightPx >= 42 && typeof rating === 'number' && (
              <span className="flex shrink-0 items-center gap-0.5 text-[10px]">
                <Star className="size-2.5 fill-amber-500 text-amber-600" aria-hidden="true" />
                {rating}
              </span>
            )}
          </>
        ) : sliceHeightPx >= 11 ? (
          <>
            <Icon className="schedule-capsule-icon" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-left text-[10px] font-semibold">
              {block.title}
            </span>
            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{duration}</span>
          </>
        ) : null}
        {overtime > 0 && block.plannedFraction !== undefined && (
          <span
            aria-hidden="true"
            className="schedule-overtime-accent"
            style={{ top: `${block.plannedFraction * 100}%` }}
          />
        )}
      </button>
    );
  };

  return (
    <>
      {runningDeadlines.map((deadline) => (
        <span
          key={`deadline:${deadline}`}
          className="schedule-recorded-deadline"
          style={{ left: 6, right: 6, top: (deadline / 60) * hourHeight, height: 0 }}
          title="Break countdown target"
        />
      ))}
      <div
        role="region"
        aria-label="Continuous Focus activity capsule"
        className="schedule-activity-capsule"
        style={{ top: topPx, height: capsuleHeightPx }}
      >
        {capsule.bands.map((band, index) => renderBand(band, index === capsule.bands.length - 1))}
      </div>
    </>
  );
}

export function RecordedUntrackedRail({
  bands,
  hourHeight,
  onAssignUntracked,
}: {
  bands: RecordedCapsuleBand[];
  hourHeight: number;
  onAssignUntracked: (band: RecordedCapsuleBand, anchor: HTMLElement) => void;
}) {
  if (bands.length === 0) return null;
  return (
    <div className="schedule-untracked-rail" aria-label="Untracked waking intervals">
      {bands.map((band) => {
        const seconds = Math.max(1, Math.round((band.to - band.from) / 1000));
        const duration = formatBandDuration(seconds);
        const time = `${format(band.from, 'HH:mm')}–${format(band.to, 'HH:mm')}`;
        const topPx = (band.startMinute / 60) * hourHeight;
        const heightPx = Math.max(10, ((band.endMinute - band.startMinute) / 60) * hourHeight);
        const label = `Untracked · ${time} · ${duration} — Click to log as Focus or Break`;
        return (
          <button
            key={band.id}
            type="button"
            title={label}
            aria-label={label}
            style={{ top: topPx, height: heightPx }}
            onClick={(event) => onAssignUntracked(band, event.currentTarget)}
            className="schedule-untracked-rail-band"
          />
        );
      })}
    </div>
  );
}

