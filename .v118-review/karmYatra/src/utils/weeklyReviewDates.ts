import { addDays, getISOWeek, getISOWeekYear, startOfISOWeek } from 'date-fns';
import { toLocalDateId } from './localDate';

/** ISO weeks follow local calendar dates, independent of the time of day or DST. */
export function getWeekId(date: Date = new Date()): string {
  return `${getISOWeekYear(date)}-W${String(getISOWeek(date)).padStart(2, '0')}`;
}

export function getWeekDates(weekId: string): { start: string; end: string } {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekId);
  if (!match) throw new Error('Invalid ISO week');
  const year = Number(match[1]);
  const week = Number(match[2]);
  const january4 = new Date(0);
  january4.setFullYear(year, 0, 4);
  january4.setHours(0, 0, 0, 0);
  const monday = addDays(startOfISOWeek(january4), (week - 1) * 7);
  // Only some ISO years have week 53. Reject invalid IDs before a review is saved.
  if (week < 1 || week > 53 || getWeekId(monday) !== weekId) throw new Error('Invalid ISO week');
  return { start: toLocalDateId(monday), end: toLocalDateId(addDays(monday, 6)) };
}
