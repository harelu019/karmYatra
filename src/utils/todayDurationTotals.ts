import type { NewFocusSessionInput } from '@/hooks/useFocusSessions';
import type { ActiveChill, ChillSession } from '@/types/chill';
import type { ActiveFocusSession, FocusSession } from '@/types/focus';
import { getElapsedSeconds } from './activeFocusSession';
import { finishChillRecord } from './chillTime';
import { mergeBreakSessions } from './cycleBreaks';
import { focusSecondsWithin, getReviewDayBounds } from './dayReviewSummary';
import { totalChillSeconds } from './chillTime';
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
