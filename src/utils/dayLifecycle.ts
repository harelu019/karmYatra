import type { DayRecord } from '../types/dayCycle';
import { isClockPassedForDate } from './dayScheduleTiming';
import { parseLocalDateId, toLocalDateId } from './localDate';

export type HomeDayPhase =
  | 'loading'
  | 'open'
  | 'closed'
  | 'not_started_ready'
  | 'not_started_waiting';

export interface HomeDayPermissions {
  canMutateTasks: boolean;
  canStartFocus: boolean;
  canToggleBlockHabits: boolean;
  canPlanChallenges: boolean;
  canScoreChallenges: boolean;
  canEditJournal: boolean;
  isReadOnlyClosed: boolean;
}

export interface HomeDayPresentation {
  /** Sticky open day if one exists; otherwise the wall-clock activity day. */
  activeDayId: string;
  /** Date currently presented across Home metrics, summary, challenges, and journal. */
  displayDateId: string;
  displayDayRecord?: DayRecord;
  openDay?: DayRecord;
  clockTodayRecord?: DayRecord;
  yesterdayId: string;
  yesterdayRecord?: DayRecord;
  isYesterdayOpen: boolean;
  configuredStartHasPassed: boolean;
  closedSummaryRecord: DayRecord | null;
  canStartNewDayEarly: boolean;
  phase: HomeDayPhase;
  permissions: HomeDayPermissions;
}

export function shiftCalendarDateId(dateId: string, days: number): string {
  const parsed = parseLocalDateId(dateId);
  if (!parsed) return dateId;
  parsed.setDate(parsed.getDate() + days);
  return toLocalDateId(parsed);
}

/**
 * Chooses the active open day deterministically. If malformed history ever leaves
 * more than one open record, prefer the current wall-clock day, then the latest dateId.
 */
export function selectActiveOpenDay(
  dayRecords: readonly DayRecord[],
  clockTodayId: string,
): DayRecord | undefined {
  const openRecords = dayRecords.filter((record) => record.status === 'open');
  if (openRecords.length === 0) return undefined;
  const exactToday = openRecords.find((record) => record.dateId === clockTodayId);
  if (exactToday) return exactToday;
  return [...openRecords].sort((a, b) => b.dateId.localeCompare(a.dateId))[0];
}

/**
 * Keeps the active workspace pinned to an open day until the user explicitly closes it,
 * even after midnight or the configured day-boundary hour passes.
 */
export function resolveStickyActiveDayId(
  clockTodayId: string,
  openDay?: Pick<DayRecord, 'dateId' | 'status'> | null,
): string {
  if (openDay?.status === 'open' && openDay.dateId) {
    return openDay.dateId;
  }
  return clockTodayId;
}

export function isOpenDayOverdue(
  clockTodayId: string,
  openDay?: Pick<DayRecord, 'dateId' | 'status'> | null,
): boolean {
  return Boolean(openDay?.status === 'open' && openDay.dateId && openDay.dateId < clockTodayId);
}

export function getHomeDayPermissions(phase: HomeDayPhase): HomeDayPermissions {
  const isOpen = phase === 'open';
  const isNotStarted = phase === 'not_started_ready' || phase === 'not_started_waiting';
  return {
    canMutateTasks: isOpen,
    canStartFocus: isOpen,
    canToggleBlockHabits: isOpen,
    canPlanChallenges: isOpen || isNotStarted,
    canScoreChallenges: isOpen,
    canEditJournal: isOpen || isNotStarted,
    isReadOnlyClosed: phase === 'closed',
  };
}

export function resolveHomeDayPresentation(input: {
  clockTodayId: string;
  dayRecords: readonly DayRecord[];
  dayStartTime: string;
  nowMs: number;
  dayLoading?: boolean;
  earlyStartUnlocked?: boolean;
}): HomeDayPresentation {
  const {
    clockTodayId,
    dayRecords,
    dayStartTime,
    nowMs,
    dayLoading = false,
    earlyStartUnlocked = false,
  } = input;

  const openDay = selectActiveOpenDay(dayRecords, clockTodayId);
  const activeDayId = resolveStickyActiveDayId(clockTodayId, openDay);
  const isYesterdayOpen = isOpenDayOverdue(clockTodayId, openDay);
  const yesterdayId = shiftCalendarDateId(clockTodayId, -1);
  const clockTodayRecord = dayRecords.find((record) => record.dateId === clockTodayId);
  const yesterdayRecord = dayRecords.find((record) => record.dateId === yesterdayId);
  const configuredStartHasPassed = isClockPassedForDate(
    clockTodayId,
    dayStartTime,
    'start',
    undefined,
    nowMs,
  );

  // Hold the closed summary when today itself is closed OR when yesterday closed and the new
  // day's wake-up window has not arrived yet (unless the user chooses Start New Day Early).
  let closedSummaryRecord: DayRecord | null = null;
  if (!openDay) {
    if (clockTodayRecord?.status === 'closed') {
      closedSummaryRecord = clockTodayRecord;
    } else if (
      (!clockTodayRecord || clockTodayRecord.status === 'not_started') &&
      !configuredStartHasPassed &&
      !earlyStartUnlocked &&
      yesterdayRecord?.status === 'closed'
    ) {
      closedSummaryRecord = yesterdayRecord;
    }
  }

  let phase: HomeDayPhase;
  if (dayLoading && !openDay && !clockTodayRecord && !yesterdayRecord) {
    phase = 'loading';
  } else if (openDay) {
    phase = 'open';
  } else if (closedSummaryRecord) {
    phase = 'closed';
  } else if (configuredStartHasPassed || earlyStartUnlocked) {
    phase = 'not_started_ready';
  } else {
    phase = 'not_started_waiting';
  }

  const displayDateId = openDay
    ? openDay.dateId
    : closedSummaryRecord
      ? closedSummaryRecord.dateId
      : clockTodayId;

  const displayDayRecord = openDay
    ? openDay
    : closedSummaryRecord
      ? closedSummaryRecord
      : clockTodayRecord;

  const canStartNewDayEarly = Boolean(
    !openDay &&
      (!clockTodayRecord || clockTodayRecord.status === 'not_started') &&
      !configuredStartHasPassed &&
      !earlyStartUnlocked,
  );

  return {
    activeDayId,
    displayDateId,
    displayDayRecord,
    openDay,
    clockTodayRecord,
    yesterdayId,
    yesterdayRecord,
    isYesterdayOpen,
    configuredStartHasPassed,
    closedSummaryRecord,
    canStartNewDayEarly,
    phase,
    permissions: getHomeDayPermissions(phase),
  };
}
