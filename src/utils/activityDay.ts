import { toLocalDateId } from './localDate';

export function normalizeDayBoundary(hour: number): number {
  return Number.isFinite(hour) ? Math.min(6, Math.max(0, Math.floor(hour))) : 4;
}

/** Local calendar arithmetic keeps DST nights and month/year boundaries correct. */
export function activityDateId(now = new Date(), boundaryHour = 4): string {
  const day = new Date(now);
  if (day.getHours() < normalizeDayBoundary(boundaryHour)) day.setDate(day.getDate() - 1);
  return toLocalDateId(day);
}
