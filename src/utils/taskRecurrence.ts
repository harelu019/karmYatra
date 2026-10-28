import { TaskRecurrence } from '../types/tasks';

/**
 * Given a base date string "YYYY-MM-DD" and a recurrence definition,
 * calculates the next occurrence date as "YYYY-MM-DD".
 */
export function getNextRecurrenceDate(baseDateStr: string, recurrence: TaskRecurrence): string {
  const [year, month, day] = baseDateStr.split('-').map(Number);
  // Using Date with year, monthIndex, day
  const date = new Date(year, month - 1, day);

  if (recurrence.type === 'daily') {
    date.setDate(date.getDate() + 1);
    return formatDateId(date);
  }

  if (recurrence.type === 'weekdays') {
    do {
      date.setDate(date.getDate() + 1);
    } while (date.getDay() === 0 || date.getDay() === 6); // 0=Sun, 6=Sat
    return formatDateId(date);
  }

  if (recurrence.type === 'specific_days' && recurrence.daysOfWeek && recurrence.daysOfWeek.length > 0) {
    const targetDays = recurrence.daysOfWeek;
    let attempts = 0;
    do {
      date.setDate(date.getDate() + 1);
      attempts++;
    } while (!targetDays.includes(date.getDay()) && attempts < 14);
    return formatDateId(date);
  }

  if (recurrence.type === 'interval') {
    const days = Math.max(1, recurrence.intervalDays || 1);
    date.setDate(date.getDate() + days);
    return formatDateId(date);
  }

  // Fallback: 1 day ahead
  date.setDate(date.getDate() + 1);
  return formatDateId(date);
}

/** Stable identity makes retries or two tabs completing the same occurrence idempotent. */
export function getRecurrenceOccurrenceId(seriesId: string, dateId: string): string {
  if (!seriesId) throw new Error('Invalid recurring task series ID');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateId) || formatDateId(new Date(`${dateId}T12:00:00`)) !== dateId) {
    throw new Error('Invalid recurring task date');
  }
  return `rec_${encodeURIComponent(seriesId)}_${dateId}`;
}

export function formatDateId(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
