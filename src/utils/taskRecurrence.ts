import { SegmentTask, TaskRecurrence } from '../types/tasks';

/**
 * Given a base date string "YYYY-MM-DD" and a recurrence definition,
 * calculates the next occurrence date as "YYYY-MM-DD".
 */
export function getNextRecurrenceDate(baseDateStr: string, recurrence: TaskRecurrence): string {
  const [year, month, day] = baseDateStr.split('-').map(Number);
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

/** Check if a recurrence has reached its expiration limits. */
export function isRecurrenceEnded(
  targetDateStr: string,
  recurrence: TaskRecurrence,
  totalOccurrencesSoFar: number
): boolean {
  if (recurrence.endsOnDate && targetDateStr > recurrence.endsOnDate) {
    return true;
  }
  if (
    typeof recurrence.endsAfterOccurrences === 'number' &&
    recurrence.endsAfterOccurrences > 0 &&
    totalOccurrencesSoFar >= recurrence.endsAfterOccurrences
  ) {
    return true;
  }
  return false;
}

/** Check if a specific date (YYYY-MM-DD) matches the recurrence rule relative to series start. */
export function isDateMatchingRecurrence(
  targetDateStr: string,
  recurrence: TaskRecurrence,
  seriesStartDateStr: string
): boolean {
  if (targetDateStr < seriesStartDateStr) return false;

  const [tYear, tMonth, tDay] = targetDateStr.split('-').map(Number);
  const targetDate = new Date(tYear, tMonth - 1, tDay);
  const dayOfWeek = targetDate.getDay();

  if (recurrence.type === 'daily') {
    return true;
  }

  if (recurrence.type === 'weekdays') {
    return dayOfWeek >= 1 && dayOfWeek <= 5;
  }

  if (recurrence.type === 'specific_days' && recurrence.daysOfWeek && recurrence.daysOfWeek.length > 0) {
    return recurrence.daysOfWeek.includes(dayOfWeek);
  }

  if (recurrence.type === 'interval') {
    const [sYear, sMonth, sDay] = seriesStartDateStr.split('-').map(Number);
    const startDate = new Date(sYear, sMonth - 1, sDay);
    const diffMs = targetDate.getTime() - startDate.getTime();
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
    const interval = Math.max(1, recurrence.intervalDays || 1);
    return diffDays >= 0 && diffDays % interval === 0;
  }

  return false;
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

/**
 * Generates a human-friendly label for the recurrence rule.
 */
export function getRecurrenceLabel(recurrence?: TaskRecurrence | null): string {
  if (!recurrence) return 'Never';
  let base = '';
  switch (recurrence.type) {
    case 'daily':
      base = 'Repeats daily';
      break;
    case 'weekdays':
      base = 'Repeats weekdays (Mon–Fri)';
      break;
    case 'specific_days': {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const days = (recurrence.daysOfWeek ?? []).map((d) => dayNames[d]).join(', ');
      base = days ? `Repeats on ${days}` : 'Repeats on selected days';
      break;
    }
    case 'interval':
      base = `Repeats every ${recurrence.intervalDays || 1} days`;
      break;
    default:
      base = 'Recurring';
  }

  if (recurrence.endsOnDate) {
    base += ` until ${recurrence.endsOnDate}`;
  } else if (recurrence.endsAfterOccurrences) {
    base += ` (${recurrence.endsAfterOccurrences} times)`;
  }
  return base;
}

export interface MissingOccurrencePlan {
  occurrenceId: string;
  seriesId: string;
  sourceTask: SegmentTask;
  dateId: string;
}

/**
 * Scans all recurring task series and detects if today's instance is missing.
 * If yesterday's or previous instances are pending, they will remain intact as overdue,
 * while this function identifies the missing today instance to spawn.
 */
export function findMissingRecurringOccurrencesForToday(
  allTasks: SegmentTask[],
  todayId: string
): MissingOccurrencePlan[] {
  const recurringTasks = allTasks.filter((t) => t.recurrence && t.status !== 'dropped');
  if (recurringTasks.length === 0) return [];

  // Group by series
  const seriesMap = new Map<string, SegmentTask[]>();
  for (const task of recurringTasks) {
    const seriesId = task.recurrence?.parentSeriesId || task.id;
    const existing = seriesMap.get(seriesId) || [];
    existing.push(task);
    seriesMap.set(seriesId, existing);
  }

  const missingPlans: MissingOccurrencePlan[] = [];

  for (const [seriesId, seriesTasks] of seriesMap.entries()) {
    // Check if an occurrence already exists for today
    const alreadyHasToday = seriesTasks.some((t) => t.dateId === todayId && !t.isInbox);
    if (alreadyHasToday) continue;

    // Sort series tasks chronologically to find the master/latest template
    const sorted = [...seriesTasks].sort((a, b) => {
      const aDate = a.dateId || '1970-01-01';
      const bDate = b.dateId || '1970-01-01';
      return aDate.localeCompare(bDate);
    });

    const masterTask = sorted[0];
    const latestTask = sorted[sorted.length - 1];
    const recurrence = latestTask.recurrence || masterTask.recurrence;
    if (!recurrence) continue;

    const seriesStartDate = masterTask.dateId && masterTask.dateId !== 'inbox' ? masterTask.dateId : todayId;

    // Check if recurrence matches today
    const isTodayScheduled = isDateMatchingRecurrence(todayId, recurrence, seriesStartDate);
    if (!isTodayScheduled) continue;

    // Check if recurrence ended
    const totalOccurrencesSoFar = seriesTasks.length;
    if (isRecurrenceEnded(todayId, recurrence, totalOccurrencesSoFar)) continue;

    const occurrenceId = getRecurrenceOccurrenceId(seriesId, todayId);
    // Double check it's not present under this ID
    if (allTasks.some((t) => t.id === occurrenceId)) continue;

    missingPlans.push({
      occurrenceId,
      seriesId,
      sourceTask: latestTask,
      dateId: todayId,
    });
  }

  return missingPlans;
}
