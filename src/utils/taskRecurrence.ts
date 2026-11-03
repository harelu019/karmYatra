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

export const getTaskSeriesId = (task: SegmentTask): string => task.recurrenceSeriesId || task.recurrence?.parentSeriesId || task.id;
export const getOccurrenceDate = (task: SegmentTask): string => task.recurrenceDateId ?? (task.id.startsWith('rec_') ? task.id.slice(-10) : task.dateId);
const calendarNumber = (date: string) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };

/** Zero-based occurrence index; at most six weekday checks, even years ahead. */
export function recurrenceIndex(anchor: string, target: string, rule: TaskRecurrence): number {
  const days = calendarNumber(target) - calendarNumber(anchor);
  if (days < 0 || !Number.isFinite(days)) return -1;
  if (days === 0) return 0;
  if (rule.type === 'daily') return days;
  if (rule.type === 'interval') { const interval = Math.max(1, rule.intervalDays || 1); return days % interval === 0 ? days / interval : -1; }
  const allowed = rule.type === 'weekdays' ? [1, 2, 3, 4, 5] : [...new Set(rule.daysOfWeek ?? [])];
  const startDay = new Date(`${anchor}T12:00:00`).getDay();
  if (!allowed.includes((startDay + days) % 7)) return -1;
  let count = Math.floor(days / 7) * allowed.length;
  for (let offset = 1; offset <= days % 7; offset++) if (allowed.includes((startDay + offset) % 7)) count++;
  return count;
}

const projectors = new WeakMap<SegmentTask[], (dates: string[], today: string, previews: boolean) => SegmentTask[]>();
/** Indexed once per task snapshot; navigation never writes future documents. */
export function projectRecurringTasks(tasks: SegmentTask[], dateIds: string[], todayId: string, includePreviews = true): SegmentTask[] {
  let project = projectors.get(tasks);
  if (!project) {
    const groups = new Map<string, SegmentTask[]>();
    const byDate = new Map<string, SegmentTask[]>();
    for (const task of tasks) {
      const bucket = byDate.get(task.dateId) ?? []; bucket.push(task); byDate.set(task.dateId, bucket);
      if ((!task.recurrence && !task.recurrenceSeriesId && !task.recurrenceRules) || task.isInbox || !/^\d{4}-\d{2}-\d{2}$/.test(task.dateId)) continue;
      const id = getTaskSeriesId(task); const items = groups.get(id) ?? []; items.push(task); groups.set(id, items);
    }
    const series = Array.from(groups, ([id, items]) => {
      const sorted = [...items].sort((a, b) => getOccurrenceDate(a).localeCompare(getOccurrenceDate(b)));
      const root = items.find((task) => task.id === id) ?? sorted[0];
      const anchor = getOccurrenceDate(root);
      const rules = [...(root.recurrenceRules ?? (root.recurrence ? [{ fromDate: anchor, rule: root.recurrence }] : []))].sort((a, b) => a.fromDate.localeCompare(b.fromDate));
      return { id, root, anchor, rules, occupied: new Set(items.flatMap((task) => [task.dateId, getOccurrenceDate(task)])), ids: new Set(items.map((task) => task.id)) };
    });
    const policyById = new Map(series.map((item) => [item.id, item]));
    const cache = new Map<string, SegmentTask[]>();
    project = (dates, today, previews) => {
      const key = `${previews}:${today}:${[...new Set(dates)].sort().join(',')}`;
      const cached = cache.get(key); if (cached) return cached;
      const result: SegmentTask[] = [];
      for (const date of new Set(dates)) {
        for (const task of byDate.get(date) ?? []) {
          if (task.deletedAt) continue;
          const policy = policyById.get(getTaskSeriesId(task));
          const original = getOccurrenceDate(task);
          const change = policy?.rules.filter((item) => item.fromDate <= original).at(-1);
          if (change && date >= (change.preserveBeforeDate ?? today) && task.status === 'pending' && policy?.root.recurrenceRules && !task.recurrenceException) {
            const index = change.rule ? recurrenceIndex(change.fromDate, original, change.rule) : -1;
            if (original !== change.fromDate && (index < 0 || !change.rule || isRecurrenceEnded(original, change.rule, index))) continue;
            result.push({ ...task, recurrence: change.rule ? { ...change.rule, parentSeriesId: policy.id } : undefined });
          } else result.push(task);
        }
        if (!previews || date < today || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        for (const policy of series) {
          if (policy.occupied.has(date) || policy.ids.has(getRecurrenceOccurrenceId(policy.id, date))) continue;
          const change = policy.rules.filter((item) => item.fromDate <= date).at(-1);
          if (!change?.rule) continue;
          const index = recurrenceIndex(change.fromDate, date, change.rule);
          if (index < 0 || isRecurrenceEnded(date, change.rule, index)) continue;
          result.push(createRecurringOccurrence({ ...policy.root, recurrence: change.rule }, policy.id, date));
        }
      }
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, result); return result;
    };
    projectors.set(tasks, project);
  }
  return project(dateIds, todayId, includePreviews);
}

export function createRecurringOccurrence(source: SegmentTask, seriesId: string, dateId: string): SegmentTask {
  const { completedAt, completionDates, actualMinutes, attributedDayId, deletedAt, lastTaskMutationId, recurrenceRules, recurrenceException, ...template } = source;
  return {
    ...template, id: getRecurrenceOccurrenceId(seriesId, dateId), dateId, recurrenceDateId: dateId,
    recurrenceSeriesId: seriesId, status: 'pending', isInbox: false, createdAt: new Date().toISOString(),
    recurrence: { ...source.recurrence!, parentSeriesId: seriesId },
    ...(source.dueDate ? { dueDate: dateId } : {}),
    ...(source.subtasks ? { subtasks: source.subtasks.map((task) => ({ ...task, completed: false })) } : {}),
  };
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
  const existingIds = new Set(allTasks.map((task) => task.id));
  return projectRecurringTasks(allTasks, [todayId], todayId)
    .filter((task) => task.recurrence && !existingIds.has(task.id))
    .map((task) => ({
      occurrenceId: task.id,
      seriesId: task.recurrence!.parentSeriesId!,
      sourceTask: task,
      dateId: todayId,
    }));
}
