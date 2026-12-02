import type { DayTimingStatus } from '@/types/dayCycle';
import type { HabitDefinition } from '@/types/habits';

export const SYS_HABIT_START_ON_TIME_ID = 'sys_habit_start_on_time';
export const SYS_HABIT_END_ON_TIME_ID = 'sys_habit_end_on_time';
export type SystemHabitKind = 'start_on_time' | 'end_on_time';

export const SYSTEM_HABIT_IDS = new Set<string>([
  SYS_HABIT_START_ON_TIME_ID,
  SYS_HABIT_END_ON_TIME_ID,
]);

export function isSystemHabit(
  habit?: Pick<HabitDefinition, 'id' | 'isSystemHabit' | 'systemHabitKind'> | null,
): boolean {
  if (!habit) return false;
  return Boolean(habit.isSystemHabit || habit.systemHabitKind || SYSTEM_HABIT_IDS.has(habit.id));
}

export function createDefaultSystemHabits(todayId: string, nowIso: string): Record<string, HabitDefinition> {
  return {
    [SYS_HABIT_START_ON_TIME_ID]: {
      id: SYS_HABIT_START_ON_TIME_ID,
      name: 'Start day on time',
      type: 'checkmark',
      icon: 'Sunrise',
      trackStreaks: true,
      allowSkipDays: false,
      schedule: { type: 'daily' },
      notes: 'Auto-logged when you start your day within your expected wake-up window.',
      createdOnDate: todayId,
      createdAt: nowIso,
      updatedAt: nowIso,
      isSystemHabit: true,
      systemHabitKind: 'start_on_time',
    },
    [SYS_HABIT_END_ON_TIME_ID]: {
      id: SYS_HABIT_END_ON_TIME_ID,
      name: 'End day on time',
      type: 'checkmark',
      icon: 'MoonStar',
      trackStreaks: true,
      allowSkipDays: false,
      schedule: { type: 'daily' },
      notes: 'Auto-logged when you close your day within your expected bedtime window.',
      createdOnDate: todayId,
      createdAt: nowIso,
      updatedAt: nowIso,
      isSystemHabit: true,
      systemHabitKind: 'end_on_time',
    },
  };
}

function parseClockMinutes(clock: string, fallback: string): [number, number] {
  const safe = /^([01]\d|2[0-3]):[0-5]\d$/.test(clock) ? clock : fallback;
  const [h, m] = safe.split(':').map(Number);
  return [h, m];
}

export function computeExpectedWindowTimestamp(options: {
  dateId: string;
  expectedTime: string;
  kind: 'start' | 'end';
  dayStartTime?: string;
}): Date {
  const [y, m, d] = options.dateId.split('-').map(Number);
  const [eh, em] = parseClockMinutes(
    options.expectedTime,
    options.kind === 'start' ? '07:00' : '23:00',
  );
  let dayOffset = 0;
  if (options.kind === 'end' && options.dayStartTime) {
    const [sh, sm] = parseClockMinutes(options.dayStartTime, '07:00');
    if (eh * 60 + em <= sh * 60 + sm) {
      dayOffset = 1;
    }
  }
  return new Date(y, m - 1, d + dayOffset, eh, em, 0, 0);
}

export interface DayTimingComputation {
  expectedTime: string;
  expectedAtIso: string;
  graceMinutes: number;
  varianceMinutes: number;
  status: DayTimingStatus;
}

export function computeDayTimingStatus(options: {
  dateId: string;
  timestampIso: string;
  expectedTime: string;
  graceMinutes: number;
  kind: 'start' | 'end';
  dayStartTime?: string;
}): DayTimingComputation {
  const expectedTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(options.expectedTime)
    ? options.expectedTime
    : options.kind === 'start'
      ? '07:00'
      : '23:00';
  const graceMinutes = Math.max(0, Math.round(Number(options.graceMinutes) || 0));
  const expectedDate = computeExpectedWindowTimestamp({
    dateId: options.dateId,
    expectedTime,
    kind: options.kind,
    dayStartTime: options.dayStartTime,
  });
  const actualMs = new Date(options.timestampIso).getTime();
  const safeActualMs = Number.isFinite(actualMs) ? actualMs : Date.now();
  const varianceMinutes = Math.round((safeActualMs - expectedDate.getTime()) / 60000);
  const status: DayTimingStatus = varianceMinutes <= graceMinutes ? 'on_time' : 'late';

  return {
    expectedTime,
    expectedAtIso: expectedDate.toISOString(),
    graceMinutes,
    varianceMinutes,
    status,
  };
}

export function formatVarianceLabel(
  varianceMinutes: number | undefined | null,
  status?: DayTimingStatus,
): string {
  if (typeof varianceMinutes !== 'number' || !Number.isFinite(varianceMinutes)) return '';
  if (varianceMinutes === 0) return 'Exact on time';
  const abs = Math.abs(varianceMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  const dur = hours > 0 ? (mins > 0 ? `${hours}h ${mins}m` : `${hours}h`) : `${mins}m`;
  if (varianceMinutes < 0) return `${dur} early`;
  return status === 'on_time' ? `+${dur} (within grace)` : `+${dur} late`;
}

export function isClockPassedForDate(
  dateId: string,
  expectedTime: string,
  kind: 'start' | 'end',
  dayStartTime?: string,
  nowMs: number = Date.now(),
): boolean {
  const target = computeExpectedWindowTimestamp({
    dateId,
    expectedTime,
    kind,
    dayStartTime,
  });
  return nowMs >= target.getTime();
}
