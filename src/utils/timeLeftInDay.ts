import { getReviewDayBounds } from './dayReviewSummary';

/** Total waking minutes in the configured daily sleep schedule. */
export function availableWorkMinutes(enabled: boolean, sleepStart: string, sleepEnd: string): number | null {
  if (!enabled || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sleepStart) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sleepEnd)) return null;
  const toMinutes = (time: string) => {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  };
  const sleep = (toMinutes(sleepEnd) - toMinutes(sleepStart) + 1440) % 1440;
  return sleep ? 1440 - sleep : null;
}

export function workHoursPercent(minutes: number | null, available: number | null): string {
  return minutes === null || available === null ? '—' : `${Math.round(Math.max(0, minutes) / available * 100)}%`;
}

/** Bedtime belongs to the active planning day, including bedtimes after midnight. */
export function timeLeftInDayMinutes(dateId: string, sleepTime: string, dayBoundaryHour: number, now: number): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sleepTime)) return null;
  const [start] = getReviewDayBounds(dateId, dayBoundaryHour);
  const [hours, minutes] = sleepTime.split(':').map(Number);
  const bedtime = new Date(start);
  bedtime.setHours(hours, minutes, 0, 0);
  if (bedtime.getTime() < start) bedtime.setDate(bedtime.getDate() + 1);
  return Math.max(0, Math.ceil((bedtime.getTime() - now) / 60000));
}
