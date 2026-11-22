import type { FocusSession } from '@/types/focus';
import type { ActiveChill, ChillSession } from '@/types/chill';
import { chillDeadline } from './chillTime';

export interface RecordedCalendarBlock {
  id: string;
  title: string;
  start: number;
  duration: number;
  from: number;
  to: number;
  kind: 'focus' | 'break' | 'chill' | 'chill-running';
  session?: FocusSession;
  chill?: ChillSession;
  deadline?: number;
  plannedFraction?: number;
  overtimeSeconds?: number;
}

export function calendarDayBounds(dateId: string): [number, number] {
  const start = new Date(`${dateId}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return [start.getTime(), end.getTime()];
}

function splitBreakTiming(rawFrom: number, rawTo: number, dayFrom: number, dayTo: number, plannedEndMs: number | null) {
  if (plannedEndMs === null || rawTo - plannedEndMs < 1000 || dayTo <= dayFrom) return {};
  const overtimeSeconds = Math.floor((rawTo - plannedEndMs) / 1000);
  if (overtimeSeconds < 1) return {};
  const clampedPlannedEnd = Math.min(dayTo, Math.max(dayFrom, plannedEndMs));
  const plannedFraction = Math.max(0, Math.min(1, (clampedPlannedEnd - dayFrom) / (dayTo - dayFrom)));
  return plannedFraction < 1 ? { plannedFraction, overtimeSeconds } : {};
}

/** Calendar placement clips to local midnight; reporting can use a different study-day boundary. */
export function calendarFocusBlocks(
  sessions: FocusSession[], dateId: string, chillSessions: ChillSession[] = [], activeChill?: ActiveChill | null, now = Date.now(),
): RecordedCalendarBlock[] {
  const [start, end] = calendarDayBounds(dateId);
  const minute = (value: number) => {
    if (value === end) return 1440;
    const date = new Date(value);
    return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  };
  const blocks: RecordedCalendarBlock[] = [];
  const add = (block: Omit<RecordedCalendarBlock, 'start' | 'duration'>, plannedEndMs: number | null = null) => {
    const from = Math.max(start, block.from), to = Math.min(end, block.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
    blocks.push({
      ...block,
      ...splitBreakTiming(block.from, block.to, from, to, plannedEndMs),
      from,
      to,
      start: minute(from),
      duration: Math.max(0.1, minute(to) - minute(from)),
    });
  };
  for (const session of chillSessions) {
    const rawFrom = Date.parse(session.startedAt);
    const rawTo = Date.parse(session.endedAt);
    const plannedEndMs = typeof session.plannedDurationSeconds === 'number' && Number.isFinite(session.plannedDurationSeconds)
      ? rawFrom + session.plannedDurationSeconds * 1000
      : null;
    add({ id: `chill:${session.id}`, title: 'Break', kind: 'chill', from: rawFrom, to: rawTo, chill: session }, plannedEndMs);
  }
  if (activeChill && !chillSessions.some(session => session.id === activeChill.id)) {
    const deadline = chillDeadline(activeChill);
    const rawTo = Math.max(now, activeChill.startedAt + 1000);
    add({ id: `chill:${activeChill.id}`, title: 'Break · Running', kind: 'chill-running',
      from: activeChill.startedAt, to: rawTo,
      ...(deadline && deadline >= start && deadline < end ? { deadline: minute(deadline) } : {}),
    }, deadline);
  }
  const chillBlocks = [...blocks].sort((a, b) => a.from - b.from);
  const runs = new Map<string, FocusSession[]>();
  for (const session of sessions) {
    if (session.phase !== 'focus' || Date.parse(session.endedAt) <= start || Date.parse(session.startedAt) >= end) continue;
    const key = session.focusRunId || `legacy:${session.id}`;
    const run = runs.get(key) ?? [];
    if (!runs.has(key)) runs.set(key, run);
    run.push(session);
  }
  for (const run of runs.values()) {
    const ordered = [...run].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    ordered.forEach((session, index) => {
      const intervals = session.activeIntervals?.length ? session.activeIntervals : [{ start: Date.parse(session.startedAt), end: Date.parse(session.endedAt) }];
      intervals.forEach((interval, part) => add({ id: `focus:${session.id}:${part}`, title: session.taskTitle || 'Focus', kind: 'focus', from: interval.start, to: interval.end, session }));
      if (index === 0) return;
      const previous = ordered[index - 1];
      let from = previous.activeIntervals?.at(-1)?.end ?? Date.parse(previous.endedAt);
      const to = intervals[0].start;
      for (const chill of chillBlocks) {
        if (chill.from >= to || chill.to <= from) continue;
        add({ id: `break:${session.id}:${from}`, title: 'Session gap', kind: 'break', from, to: chill.from });
        from = Math.max(from, chill.to);
      }
      add({ id: `break:${session.id}:${from}`, title: 'Session gap', kind: 'break', from, to });
    });
  }
  return blocks;
}
