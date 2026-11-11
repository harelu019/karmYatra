import { getReviewDayBounds } from './dayReviewSummary';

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
