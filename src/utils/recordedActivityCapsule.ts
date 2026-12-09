import { calendarDayBounds, type RecordedCalendarBlock } from './calendarFocusBlocks';

export type CapsuleBandKind = 'focus' | 'chill' | 'chill-running' | 'untracked';

export interface RecordedCapsuleBand {
  id: string;
  kind: CapsuleBandKind;
  title: string;
  from: number;
  to: number;
  startMinute: number;
  endMinute: number;
  topPct: number;
  heightPct: number;
  block?: RecordedCalendarBlock;
}

export interface RecordedActivityCapsule {
  from: number;
  to: number;
  startMinute: number;
  endMinute: number;
  bands: RecordedCapsuleBand[];
}

function blockPriority(block: RecordedCalendarBlock): number {
  if (block.kind === 'chill-running') return 3;
  if (block.kind === 'focus') return 2;
  return 1;
}

function minuteWithinDay(value: number, dayEnd: number): number {
  if (value >= dayEnd) return 1440;
  const date = new Date(value);
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

export interface CapsuleTimeSpan {
  from: number;
  to: number;
}

function buildCapsuleForWindow(
  logged: Array<RecordedCalendarBlock>,
  capsuleFrom: number,
  capsuleTo: number,
  dayEnd: number,
): RecordedActivityCapsule | null {
  if (!Number.isFinite(capsuleFrom) || !Number.isFinite(capsuleTo) || capsuleTo <= capsuleFrom) {
    return null;
  }

  const scopedLogged = logged.filter((block) => block.from < capsuleTo && block.to > capsuleFrom);
  const pointSet = new Set<number>([capsuleFrom, capsuleTo]);
  for (const block of scopedLogged) {
    const start = Math.max(capsuleFrom, Math.min(capsuleTo, block.from));
    const end = Math.max(capsuleFrom, Math.min(capsuleTo, block.to));
    if (end > start) {
      pointSet.add(start);
      pointSet.add(end);
    }
  }
  const points = [...pointSet].sort((a, b) => a - b);

  interface RawSlice {
    key: string;
    from: number;
    to: number;
    block?: RecordedCalendarBlock;
  }

  const slices: RawSlice[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;

    let winner: RecordedCalendarBlock | undefined;
    for (const candidate of scopedLogged) {
      if (candidate.from <= segStart && candidate.to >= segEnd) {
        if (!winner) {
          winner = candidate;
        } else {
          const priorityDiff = blockPriority(candidate) - blockPriority(winner);
          if (
            priorityDiff > 0 ||
            (priorityDiff === 0 && (candidate.from > winner.from || (candidate.from === winner.from && candidate.id < winner.id)))
          ) {
            winner = candidate;
          }
        }
      }
    }

    const key = winner ? winner.id : 'untracked';
    const previous = slices[slices.length - 1];
    if (previous && previous.key === key && previous.to === segStart) {
      previous.to = segEnd;
    } else {
      slices.push({ key, from: segStart, to: segEnd, block: winner });
    }
  }

  const totalMs = capsuleTo - capsuleFrom;
  const bands: RecordedCapsuleBand[] = slices.map((slice, index) => {
    const startPct = ((slice.from - capsuleFrom) / totalMs) * 100;
    const endPct = ((slice.to - capsuleFrom) / totalMs) * 100;
    return {
      id: slice.block ? `${slice.block.id}:band:${index}` : `untracked:${slice.from}:${slice.to}`,
      kind: slice.block ? (slice.block.kind as Exclude<CapsuleBandKind, 'untracked'>) : 'untracked',
      title: slice.block ? slice.block.title : 'Untracked',
      from: slice.from,
      to: slice.to,
      startMinute: minuteWithinDay(slice.from, dayEnd),
      endMinute: minuteWithinDay(slice.to, dayEnd),
      topPct: startPct,
      heightPct: Math.max(0, endPct - startPct),
      block: slice.block,
    };
  });

  return {
    from: capsuleFrom,
    to: capsuleTo,
    startMinute: minuteWithinDay(capsuleFrom, dayEnd),
    endMinute: minuteWithinDay(capsuleTo, dayEnd),
    bands,
  };
}

/**
 * Builds continuous recorded activity capsules for a day. When `wakeWindows` are supplied,
 * every elapsed waking-hour gap (even before the first log or after deleting a session) becomes
 * an interactive untracked band inside its waking capsule, while logged sessions during sleep
 * hours remain isolated without turning surrounding sleep into untracked time.
 */
export function buildRecordedActivityCapsules(input: {
  blocks: RecordedCalendarBlock[];
  dateId: string;
  isToday: boolean;
  now: number;
  wakeWindows?: readonly CapsuleTimeSpan[];
}): RecordedActivityCapsule[] {
  const { blocks, dateId, isToday, now, wakeWindows } = input;
  const [dayStart, dayEnd] = calendarDayBounds(dateId);

  const logged = blocks
    .filter((block) =>
      (block.kind === 'focus' || block.kind === 'chill' || block.kind === 'chill-running') &&
      Number.isFinite(block.from) &&
      Number.isFinite(block.to) &&
      block.to > block.from,
    )
    .map((block) => ({
      ...block,
      from: Math.max(dayStart, block.from),
      to: Math.min(dayEnd, block.to),
    }))
    .filter((block) => block.to > block.from);

  if (wakeWindows === undefined) {
    if (logged.length === 0) return [];
    const capsuleFrom = Math.min(...logged.map((block) => block.from));
    const lastLoggedEnd = Math.max(...logged.map((block) => block.to));
    const capsuleTo = isToday
      ? Math.min(dayEnd, Math.max(lastLoggedEnd, now))
      : lastLoggedEnd;
    const single = buildCapsuleForWindow(logged, capsuleFrom, capsuleTo, dayEnd);
    return single ? [single] : [];
  }

  const maxEnd = isToday ? Math.min(dayEnd, now) : dayEnd;
  const normalizedWake = wakeWindows
    .map((span) => ({
      from: Math.max(dayStart, span.from),
      to: Math.min(maxEnd, span.to),
    }))
    .filter((span) => Number.isFinite(span.from) && Number.isFinite(span.to) && span.to > span.from);

  const allSpans: CapsuleTimeSpan[] = [
    ...normalizedWake,
    ...logged.map((block) => ({ from: block.from, to: block.to })),
  ].sort((a, b) => a.from - b.from || a.to - b.to);

  if (allSpans.length === 0) return [];

  const mergedWindows: CapsuleTimeSpan[] = [];
  for (const span of allSpans) {
    const prev = mergedWindows[mergedWindows.length - 1];
    if (prev && span.from <= prev.to) {
      prev.to = Math.max(prev.to, span.to);
    } else {
      mergedWindows.push({ from: span.from, to: span.to });
    }
  }

  const capsules: RecordedActivityCapsule[] = [];
  for (const windowSpan of mergedWindows) {
    const capsule = buildCapsuleForWindow(logged, windowSpan.from, windowSpan.to, dayEnd);
    if (capsule && capsule.bands.length > 0) {
      capsules.push(capsule);
    }
  }
  return capsules;
}

/**
 * Builds a single continuous Android-style rounded capsule spanning from the first
 * logged focus/break session of the day up to now (today) or the last logged end
 * (past days), partitioning overlaps and gaps into flush full-width bands.
 */
export function buildRecordedActivityCapsule(input: {
  blocks: RecordedCalendarBlock[];
  dateId: string;
  isToday: boolean;
  now: number;
  wakeWindows?: readonly CapsuleTimeSpan[];
}): RecordedActivityCapsule | null {
  return buildRecordedActivityCapsules(input)[0] ?? null;
}

