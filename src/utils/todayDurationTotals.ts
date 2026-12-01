import { mergeFocusIntervals, type FocusInterval } from './focusIntervals';
import type { NewFocusSessionInput } from '@/hooks/useFocusSessions';
import type { ActiveChill, ChillSession } from '@/types/chill';
import type { ActiveFocusSession, FocusSession } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';
import { getElapsedSeconds } from './activeFocusSession';
import { finishChillRecord, totalChillSeconds } from './chillTime';
import { mergeBreakSessions } from './cycleBreaks';
import { focusSecondsWithin, getReviewDayBounds } from './dayReviewSummary';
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
  availableWakingMinutes: number;
  elapsedWakingMinutes: number;
  trackedWakingMinutes: number;
  untrackedMinutes: number;
  dayStartHour: number;
  dayStartMinute: number;
  beforeWakeWindow: boolean;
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

function resolveSleepCutouts(
  dayStartMs: number,
  dayEndMs: number,
  settings: Pick<LuminaSettings, 'sleepBlockEnabled' | 'sleepBlockStart' | 'sleepBlockEnd'>,
): FocusInterval[] {
  const sleepStart = parseClockMinutes(settings.sleepBlockStart);
  const sleepEnd = parseClockMinutes(settings.sleepBlockEnd);
  if (!settings.sleepBlockEnabled || sleepStart === null || sleepEnd === null || sleepStart === sleepEnd) {
    return [];
  }
  const cutouts: FocusInterval[] = [];
  const first = new Date(dayStartMs);
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - 1);
  for (let offset = 0; offset < 4; offset++) {
    const date = new Date(first);
    date.setDate(first.getDate() + offset);
    const a = new Date(date);
    a.setHours(Math.floor(sleepStart / 60), sleepStart % 60, 0, 0);
    const b = new Date(date);
    b.setHours(Math.floor(sleepEnd / 60), sleepEnd % 60, 0, 0);
    if (sleepEnd < sleepStart) b.setDate(b.getDate() + 1);
    const start = Math.max(dayStartMs, a.getTime());
    const end = Math.min(dayEndMs, b.getTime());
    if (end > start) cutouts.push({ start, end });
  }
  return mergeFocusIntervals(cutouts);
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
  settings: Pick<LuminaSettings, 'dayBoundaryHour' | 'sleepBlockEnabled' | 'sleepBlockStart' | 'sleepBlockEnd'>;
  now: number;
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
  } = input;
  const [dayStartMs, dayEndMs] = getReviewDayBounds(todayId, settings.dayBoundaryHour);
  const sleepCutouts = resolveSleepCutouts(dayStartMs, dayEndMs, settings);
  const wakingSpans = subtractIntervals([{ start: dayStartMs, end: dayEndMs }], sleepCutouts);
  const availableWakingMinutes = Math.round(sumIntervalMs(wakingSpans) / 60_000);
  const wakingStartMs = wakingSpans[0]?.start ?? dayStartMs;
  const wakeDate = new Date(wakingStartMs);

  const cappedNow = Math.min(dayEndMs, Math.max(dayStartMs, now));
  const elapsedWakingSpans = cappedNow > dayStartMs
    ? intersectIntervals(wakingSpans, [{ start: dayStartMs, end: cappedNow }])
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
    wakingStartMs,
    dayStartMs,
    dayEndMs,
    availableWakingMinutes,
    elapsedWakingMinutes: Math.floor(elapsedWakingMs / 60_000),
    trackedWakingMinutes: Math.floor(trackedWakingMs / 60_000),
    untrackedMinutes: Math.floor(untrackedMs / 60_000),
    dayStartHour: wakeDate.getHours(),
    dayStartMinute: wakeDate.getMinutes(),
    beforeWakeWindow: now < wakingStartMs,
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
}): TodayFocusDurationSummary {
  const { sessions, pendingFocusRecords, activeSession, chill, remoteConflict, todayId, dayBoundaryHour, now } = input;
  const [dayStart, dayEnd] = getReviewDayBounds(todayId, dayBoundaryHour);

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
}): TodayBreakDurationSummary {
  const { chillSessions, activeSession, chill, remoteChill, remoteConflict, todayId, dayBoundaryHour, now } = input;
  const [dayStart, dayEnd] = getReviewDayBounds(todayId, dayBoundaryHour);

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
