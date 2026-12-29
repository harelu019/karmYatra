import { mergeFocusIntervals, type FocusInterval } from './focusIntervals';
import type { NewFocusSessionInput } from '@/hooks/useFocusSessions';
import type { ActiveChill, ChillSession } from '@/types/chill';
import type { ActiveFocusSession, FocusSession } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';
import { getElapsedSeconds } from './activeFocusSession';
import { finishChillRecord, totalChillSeconds } from './chillTime';
import { mergeBreakSessions } from './cycleBreaks';
import { focusSecondsWithin, getReviewDayBounds } from './dayReviewSummary';
import { resolveRestCutouts, type DayWindowSettings } from './dayWindow';
import { recordedFocusForCalendar } from './recordedFocusForCalendar';

export type TodayTimerStatus = 'idle' | 'running' | 'paused';

export interface TodayFocusDurationSummary {
  totalSeconds: number;
  totalMinutes: number;
  sessionCount: number;
  status: TodayTimerStatus;
  activeSessionMinutes: number;
}

export interface TodayBreakDurationSummary {
  totalSeconds: number;
  totalMinutes: number;
  status: TodayTimerStatus;
  activeSessionMinutes: number;
}

export interface TodayWakingTimelineSummary {
  wakingStartMs: number;
  dayStartMs: number;
  dayEndMs: number;
  effectiveEndMs: number;
  availableWakingMinutes: number;
  elapsedWakingMinutes: number;
  trackedWakingMinutes: number;
  untrackedMinutes: number;
  dayStartHour: number;
  dayStartMinute: number;
  beforeWakeWindow: boolean;
  isOpenOverrun: boolean;
}

function parseClockMinutes(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function subtractIntervals(spans: FocusInterval[], cutouts: FocusInterval[]): FocusInterval[] {
  let result = mergeFocusIntervals(spans);
  for (const cut of mergeFocusIntervals(cutouts)) {
    const next: FocusInterval[] = [];
    for (const span of result) {
      if (cut.end <= span.start || cut.start >= span.end) {
        next.push(span);
      } else {
        if (cut.start > span.start) next.push({ start: span.start, end: cut.start });
        if (cut.end < span.end) next.push({ start: cut.end, end: span.end });
      }
    }
    result = next;
  }
  return result;
}

function intersectIntervals(aList: FocusInterval[], bList: FocusInterval[]): FocusInterval[] {
  const aMerged = mergeFocusIntervals(aList);
  const bMerged = mergeFocusIntervals(bList);
  const result: FocusInterval[] = [];
  for (const a of aMerged) {
    for (const b of bMerged) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (end > start) result.push({ start, end });
    }
  }
  return mergeFocusIntervals(result);
}

function sumIntervalMs(spans: FocusInterval[]): number {
  return spans.reduce((total, span) => total + Math.max(0, span.end - span.start), 0);
}

export function computeTodayWakingTimelineSummary(input: {
  sessions: FocusSession[];
  pendingFocusRecords: NewFocusSessionInput[];
  chillSessions: ChillSession[];
  activeSession: ActiveFocusSession | null;
  chill: ActiveChill | null;
  remoteChill?: ActiveChill | null;
  remoteConflict?: ActiveFocusSession | null;
  todayId: string;
  settings: DayWindowSettings;
  now: number;
  actualStartTime?: string | number | null;
  actualEndTime?: string | number | null;
  isDayNotStarted?: boolean;
  /** True while the sticky day remains open (not yet closed via Day Closure). */
  isDayOpen?: boolean;
}): TodayWakingTimelineSummary {
  const {
    sessions,
    pendingFocusRecords,
    chillSessions,
    activeSession,
    chill,
    remoteChill,
    remoteConflict,
    todayId,
    settings,
    now,
    actualStartTime,
    actualEndTime,
    isDayNotStarted,
    isDayOpen,
  } = input;
  const [dayStartMs, dayEndMs] = getReviewDayBounds(todayId, settings.dayBoundaryHour ?? 4);
  const sleepCutouts = resolveRestCutouts(dayStartMs, dayEndMs, settings);
  const defaultWakingSpans = subtractIntervals([{ start: dayStartMs, end: dayEndMs }], sleepCutouts);
  const defaultWakingStartMs = defaultWakingSpans[0]?.start ?? dayStartMs;

  const parsedActualStart = typeof actualStartTime === 'number'
    ? actualStartTime
    : (actualStartTime ? Date.parse(actualStartTime) : NaN);
  const hasActualStart = Number.isFinite(parsedActualStart) && parsedActualStart > 0;

  const parsedActualEnd = typeof actualEndTime === 'number'
    ? actualEndTime
    : (actualEndTime ? Date.parse(actualEndTime) : NaN);
  const hasActualEnd = Number.isFinite(parsedActualEnd) && parsedActualEnd > 0;
  const activeOpenDay = Boolean(isDayOpen && !hasActualEnd && !isDayNotStarted);

  // If user explicitly has not started their day yet, waking elapsed and untracked are 0
  if (isDayNotStarted) {
    const wakeDate = new Date(defaultWakingStartMs);
    return {
      wakingStartMs: defaultWakingStartMs,
      dayStartMs,
      dayEndMs,
      effectiveEndMs: dayEndMs,
      availableWakingMinutes: Math.round(sumIntervalMs(defaultWakingSpans) / 60_000),
      elapsedWakingMinutes: 0,
      trackedWakingMinutes: 0,
      untrackedMinutes: 0,
      dayStartHour: wakeDate.getHours(),
      dayStartMinute: wakeDate.getMinutes(),
      beforeWakeWindow: true,
      isOpenOverrun: false,
    };
  }

  const effectiveWakingStartMs = hasActualStart ? parsedActualStart : defaultWakingStartMs;
  const wakeDate = new Date(effectiveWakingStartMs);
  const effectiveCutoff = hasActualEnd ? Math.min(now, parsedActualEnd) : now;
  const effectiveUpperBoundMs = activeOpenDay
    ? Math.max(dayEndMs, effectiveCutoff)
    : hasActualEnd
      ? Math.max(effectiveWakingStartMs, parsedActualEnd)
      : dayEndMs;
  const isOpenOverrun = activeOpenDay && effectiveCutoff > dayEndMs;

  // When a day has actually started, prior sleep cutouts never reduce waking time.
  // While that open day keeps running past expected day-end, suspend future rest cutouts
  // after actualStartTime so late-night work and breaks accrue honestly until closure.
  const effectiveCutouts = activeOpenDay
    ? []
    : hasActualStart
      ? sleepCutouts
          .filter((cutout) => cutout.end > parsedActualStart)
          .map((cutout) => ({
            start: Math.max(parsedActualStart, cutout.start),
            end: cutout.end,
          }))
          .filter((c) => c.end > c.start)
      : sleepCutouts;

  const wakingSpans = subtractIntervals(
    [{ start: effectiveWakingStartMs, end: effectiveUpperBoundMs }],
    effectiveCutouts,
  );
  const availableWakingMinutes = Math.round(sumIntervalMs(wakingSpans) / 60_000);

  const cappedNow = Math.min(effectiveUpperBoundMs, Math.max(effectiveWakingStartMs, effectiveCutoff));
  const elapsedWakingSpans = cappedNow > effectiveWakingStartMs
    ? intersectIntervals(wakingSpans, [{ start: effectiveWakingStartMs, end: cappedNow }])
    : [];
  const elapsedWakingMs = sumIntervalMs(elapsedWakingSpans);

  const localFocusSession = !chill && activeSession?.phase === 'focus' ? activeSession : null;
  const remoteFocusSession = !localFocusSession && !chill && remoteConflict?.phase === 'focus' && remoteConflict.status === 'running'
    ? remoteConflict
    : null;
  const effectiveFocusSession = localFocusSession ?? remoteFocusSession;
  const focusRecords = recordedFocusForCalendar(sessions, pendingFocusRecords, effectiveFocusSession, now);

  const liveChillSource = chill ?? remoteChill ?? null;
  const liveChillRecord = liveChillSource ? finishChillRecord(liveChillSource, now) : null;
  const localCycleBreak = !liveChillSource && activeSession && activeSession.phase !== 'focus' ? activeSession : null;
  const remoteCycleBreak = !liveChillSource && !localCycleBreak && remoteConflict && remoteConflict.phase !== 'focus' && remoteConflict.status === 'running'
    ? remoteConflict
    : null;
  const effectiveCycleBreak = localCycleBreak ?? remoteCycleBreak;
  const baseBreakRecords = liveChillRecord
    ? [...chillSessions.filter((record) => record.id !== liveChillRecord.id), liveChillRecord]
    : chillSessions;
  const breakRecords = mergeBreakSessions(baseBreakRecords, effectiveCycleBreak, now);

  const trackedRaw: FocusInterval[] = [];
  for (const record of focusRecords) {
    if (record.phase !== 'focus') continue;
    if (record.activeIntervals?.length) {
      trackedRaw.push(...record.activeIntervals);
    } else {
      const start = Date.parse(record.startedAt);
      const end = Date.parse(record.endedAt);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        trackedRaw.push({ start, end });
      }
    }
  }
  for (const record of breakRecords) {
    const start = Date.parse(record.startedAt);
    const end = Date.parse(record.endedAt);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      trackedRaw.push({ start, end });
    }
  }

  const trackedWakingSpans = elapsedWakingSpans.length
    ? intersectIntervals(elapsedWakingSpans, trackedRaw)
    : [];
  const trackedWakingMs = sumIntervalMs(trackedWakingSpans);
  const untrackedMs = Math.max(0, elapsedWakingMs - trackedWakingMs);

  return {
    wakingStartMs: effectiveWakingStartMs,
    dayStartMs,
    dayEndMs,
    effectiveEndMs: effectiveUpperBoundMs,
    availableWakingMinutes,
    elapsedWakingMinutes: Math.floor(elapsedWakingMs / 60_000),
    trackedWakingMinutes: Math.floor(trackedWakingMs / 60_000),
    untrackedMinutes: Math.floor(untrackedMs / 60_000),
    dayStartHour: wakeDate.getHours(),
    dayStartMinute: wakeDate.getMinutes(),
    beforeWakeWindow: now < effectiveWakingStartMs,
    isOpenOverrun,
  };
}

export function computeTodayFocusSummary(input: {
  sessions: FocusSession[];
  pendingFocusRecords: NewFocusSessionInput[];
  activeSession: ActiveFocusSession | null;
  chill: ActiveChill | null;
  remoteConflict?: ActiveFocusSession | null;
  todayId: string;
  dayBoundaryHour: number;
  now: number;
  isDayOpen?: boolean;
  actualStartTime?: string | number | null;
  actualEndTime?: string | number | null;
}): TodayFocusDurationSummary {
  const {
    sessions,
    pendingFocusRecords,
    activeSession,
    chill,
    remoteConflict,
    todayId,
    dayBoundaryHour,
    now,
    isDayOpen,
    actualStartTime,
    actualEndTime,
  } = input;
  const [rawDayStart, rawDayEnd] = getReviewDayBounds(todayId, dayBoundaryHour);
  const parsedStart = typeof actualStartTime === 'number' ? actualStartTime : (actualStartTime ? Date.parse(actualStartTime) : NaN);
  const parsedEnd = typeof actualEndTime === 'number' ? actualEndTime : (actualEndTime ? Date.parse(actualEndTime) : NaN);
  const hasActualStart = Number.isFinite(parsedStart) && parsedStart > 0;
  const hasActualEnd = Number.isFinite(parsedEnd) && parsedEnd > 0;
  const dayStart = hasActualStart ? parsedStart : rawDayStart;
  const rawDayEndBound = Math.max(
    dayStart,
    hasActualEnd
      ? parsedEnd
      : isDayOpen
        ? Math.max(rawDayEnd, now)
        : rawDayEnd,
  );
  // Under clock skew where `now` precedes actualStartTime, collapse the window to 0m like the waking timeline.
  const dayEnd = hasActualStart && now <= dayStart ? dayStart : rawDayEndBound;

  const localFocusSession = !chill && activeSession?.phase === 'focus' ? activeSession : null;
  const remoteFocusSession = !localFocusSession && !chill && remoteConflict?.phase === 'focus' && remoteConflict.status === 'running'
    ? remoteConflict
    : null;
  const effectiveFocusSession = localFocusSession ?? remoteFocusSession;

  let status: TodayTimerStatus = 'idle';
  if (localFocusSession) {
    if (localFocusSession.status === 'running') status = 'running';
    else if (localFocusSession.status === 'paused' && localFocusSession.elapsedSeconds > 0) status = 'paused';
  } else if (remoteFocusSession) {
    status = 'running';
  }

  const records = recordedFocusForCalendar(sessions, pendingFocusRecords, effectiveFocusSession, now);
  let totalSeconds = 0;
  let sessionCount = 0;

  for (const record of records) {
    const within = focusSecondsWithin(record, dayStart, dayEnd);
    if (within > 0) {
      totalSeconds += within;
      sessionCount += 1;
    }
  }

  const activeSessionMinutes = effectiveFocusSession && status !== 'idle'
    ? Math.floor(getElapsedSeconds(effectiveFocusSession, now) / 60)
    : 0;

  return {
    totalSeconds,
    totalMinutes: Math.floor(totalSeconds / 60),
    sessionCount,
    status,
    activeSessionMinutes,
  };
}

export function computeTodayBreakSummary(input: {
  chillSessions: ChillSession[];
  activeSession: ActiveFocusSession | null;
  chill: ActiveChill | null;
  remoteChill?: ActiveChill | null;
  remoteConflict?: ActiveFocusSession | null;
  todayId: string;
  dayBoundaryHour: number;
  now: number;
  isDayOpen?: boolean;
  actualStartTime?: string | number | null;
  actualEndTime?: string | number | null;
}): TodayBreakDurationSummary {
  const {
    chillSessions,
    activeSession,
    chill,
    remoteChill,
    remoteConflict,
    todayId,
    dayBoundaryHour,
    now,
    isDayOpen,
    actualStartTime,
    actualEndTime,
  } = input;
  const [rawDayStart, rawDayEnd] = getReviewDayBounds(todayId, dayBoundaryHour);
  const parsedStart = typeof actualStartTime === 'number' ? actualStartTime : (actualStartTime ? Date.parse(actualStartTime) : NaN);
  const parsedEnd = typeof actualEndTime === 'number' ? actualEndTime : (actualEndTime ? Date.parse(actualEndTime) : NaN);
  const hasActualStart = Number.isFinite(parsedStart) && parsedStart > 0;
  const hasActualEnd = Number.isFinite(parsedEnd) && parsedEnd > 0;
  const dayStart = hasActualStart ? parsedStart : rawDayStart;
  const rawDayEndBound = Math.max(
    dayStart,
    hasActualEnd
      ? parsedEnd
      : isDayOpen
        ? Math.max(rawDayEnd, now)
        : rawDayEnd,
  );
  const dayEnd = hasActualStart && now <= dayStart ? dayStart : rawDayEndBound;

  const liveChillSource = chill ?? remoteChill ?? null;
  const liveChillRecord = liveChillSource ? finishChillRecord(liveChillSource, now) : null;

  const localCycleBreak = !liveChillSource && activeSession && activeSession.phase !== 'focus' ? activeSession : null;
  const remoteCycleBreak = !liveChillSource && !localCycleBreak && remoteConflict && remoteConflict.phase !== 'focus' && remoteConflict.status === 'running'
    ? remoteConflict
    : null;
  const effectiveCycleBreak = localCycleBreak ?? remoteCycleBreak;

  const baseRecords = liveChillRecord
    ? [...chillSessions.filter((record) => record.id !== liveChillRecord.id), liveChillRecord]
    : chillSessions;
  const allBreakRecords = mergeBreakSessions(baseRecords, effectiveCycleBreak, now);
  const totalSeconds = totalChillSeconds(allBreakRecords, dayStart, dayEnd);

  let status: TodayTimerStatus = 'idle';
  let activeSessionMinutes = 0;
  if (liveChillSource) {
    status = 'running';
    activeSessionMinutes = Math.floor(Math.max(0, (liveChillRecord ? Date.parse(liveChillRecord.endedAt) - liveChillSource.startedAt : now - liveChillSource.startedAt)) / 60_000);
  } else if (localCycleBreak) {
    if (localCycleBreak.status === 'running') status = 'running';
    else if (localCycleBreak.status === 'paused' && localCycleBreak.elapsedSeconds > 0) status = 'paused';
    if (status !== 'idle') {
      activeSessionMinutes = Math.floor(getElapsedSeconds(localCycleBreak, now) / 60);
    }
  } else if (remoteCycleBreak) {
    status = 'running';
    activeSessionMinutes = Math.floor(getElapsedSeconds(remoteCycleBreak, now) / 60);
  }

  return {
    totalSeconds,
    totalMinutes: Math.floor(totalSeconds / 60),
    status,
    activeSessionMinutes,
  };
}

/**
 * Computes milliseconds until the next full minute rolls over for any running
 * Today focus/break indicator, avoiding per-second UI work.
 */
export function msUntilNextTodayDurationMinute(
  focus: Pick<TodayFocusDurationSummary, 'status' | 'totalSeconds'>,
  brk: Pick<TodayBreakDurationSummary, 'status' | 'totalSeconds'>,
): number | null {
  const candidates: number[] = [];
  if (focus.status === 'running') {
    const remainder = Math.floor(focus.totalSeconds) % 60;
    candidates.push((60 - remainder) * 1000);
  }
  if (brk.status === 'running') {
    const remainder = Math.floor(brk.totalSeconds) % 60;
    candidates.push((60 - remainder) * 1000);
  }
  if (!candidates.length) return null;
  return Math.max(250, Math.min(...candidates) + 50);
}
