import type { SegmentTask } from '../types/tasks';
import type { DaySummarySnapshot, SavedFocusQueueSnapshot } from '../types/dayCycle';
import type { FocusSession } from '../types/focus';
import {
  captureBaselineFieldChanges,
  getOccurrenceDate,
  getTaskSeriesId,
  isActivelyRepeatingTask,
  isPartOfRecurrenceSeries,
  parseRecurrenceOccurrenceId,
} from '../utils/taskRecurrence';

export type TaskTriageAction = 'carry' | 'carry-both' | 'drop' | 'keep';
export const carriesTask = (action: TaskTriageAction = 'carry') => action === 'carry' || action === 'carry-both';

export type ClosureData = Record<string, unknown>;
export interface ClosureWrite {
  collection: 'segmentTasks' | 'reflections' | 'dayRecords' | 'focusSessions' | 'focusActive';
  id: string;
  before: ClosureData | null;
  patch: ClosureData;
  /** Full document used only when materializing a projected occurrence. */
  create?: ClosureData;
  /** Read-only series precondition for a projected occurrence. */
  guard?: boolean;
}
export interface PendingDayClosure {
  version: 1;
  id: string;
  uid: string;
  dateId: string;
  createdAt: string;
  triage?: Record<string, TaskTriageAction>;
  /** Tomorrow's pre-closure top priorities snapshot so Reopen Day can restore pruned entries. */
  tomorrowDateId?: string;
  tomorrowTopPrioritiesBefore?: string[];
  writes: ClosureWrite[];
  state: 'pending' | 'failed' | 'conflict';
  error?: string;
}

/** Plain, stable values work in IndexedDB and compare Firestore Timestamp values fairly. */
export function closureData(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate(): Date }).toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => closureData(item) ?? null);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, closureData(item)]),
  );
}

/** Narrows a serialized value into a plain Firestore-compatible record. */
export function closureRecord(value: unknown): ClosureData {
  const normalized = closureData(value);
  if (normalized && typeof normalized === 'object' && !Array.isArray(normalized)) {
    return normalized as ClosureData;
  }
  return {};
}

export class DayClosureConflict extends Error {
  constructor() { super('This day changed after your review was queued. Reopen the review to check the latest tasks and save again.'); this.name = 'DayClosureConflict'; }
}

export const MAX_CLOSURE_TASKS = 498;
export function validateClosureTaskCount(count: number, extraWrites = 0): void {
  const maximum = MAX_CLOSURE_TASKS - extraWrites;
  if (count > maximum) throw new Error(`This review has ${count} unfinished tasks. Move or drop some tasks first; this day review can safely include up to ${maximum}.`);
}

export function validateClosureWriteCount(intent: PendingDayClosure): void {
  if (intent.writes.filter(write => !write.guard).length > 500) throw new Error('This review has too many changes to save together. Move or drop some tasks first.');
}

export function taskTriagePatch(task: SegmentTask, action: TaskTriageAction, tomorrowId: string, now: string): ClosureData {
  if (action === 'keep') return {};
  if (action === 'drop') return { status: 'dropped', updatedAt: now };
  const occurrenceDate = getOccurrenceDate(task);
  const isRepeatingTask = isPartOfRecurrenceSeries(task);
  const fromDate = task.dateId || occurrenceDate;
  const originalDateId = task.originalDateId || (isRepeatingTask ? occurrenceDate : fromDate);
  const moveHistory = [...(task.moveHistory ?? []), { from: fromDate, to: tomorrowId, at: now, reason: 'day_closure' as const }].slice(-15);
  const rootSchedule = isActivelyRepeatingTask(task) && getTaskSeriesId(task) === task.id && task.scheduledTime
    ? captureBaselineFieldChanges(task, occurrenceDate, ['scheduledTime']) : undefined;
  return {
    dateId: tomorrowId, isInbox: false, segmentId: '', segmentName: '', scheduledTime: null, updatedAt: now,
    originalDateId,
    rescheduleCount: (task.rescheduleCount ?? 0) + 1,
    moveHistory,
    ...(isRepeatingTask ? {
      recurrenceDateId: occurrenceDate, recurrenceCarry: action === 'carry-both' ? 'keep' : 'replace',
    } : {}),
    ...(rootSchedule && { recurrenceFieldChanges: rootSchedule }),
  };
}

/**
 * Resolves a task's parent recurring series ID using a task lookup table first,
 * falling back to parsing deterministic occurrence IDs (`rec_<seriesId>_<dateId>`).
 */
export function resolveParentSeriesId(
  task: Pick<SegmentTask, 'parentTaskId'>,
  lookup: ReadonlyMap<string, SegmentTask>,
): string | null {
  const parentId = task.parentTaskId;
  if (!parentId) return null;
  const parent = lookup.get(parentId);
  if (parent) return getTaskSeriesId(parent);
  const parsed = parseRecurrenceOccurrenceId(parentId);
  if (parsed) return parsed.seriesId;
  return null;
}

export function planTaskTriage(
  today: SegmentTask[],
  tomorrow: SegmentTask[],
  actions: Readonly<Partial<Record<string, TaskTriageAction>>>,
  extraContextTasks: readonly SegmentTask[] = [],
) {
  const carried = today.filter((task) => carriesTask(actions[task.id]));
  const replacing = new Set(carried.filter((task) => actions[task.id] !== 'carry-both').map(getTaskSeriesId));
  const lookup = new Map<string, SegmentTask>();
  for (const task of extraContextTasks) lookup.set(task.id, task);
  for (const task of today) lookup.set(task.id, task);
  for (const task of tomorrow) lookup.set(task.id, task);

  const planned = tomorrow.filter((task) => {
    const isRegularOccurrence = task.dateId === getOccurrenceDate(task);
    if (!isRegularOccurrence) return true;
    // Direct series replacement: carrying a repeating parent suppresses tomorrow's fresh parent occurrence.
    if (replacing.has(getTaskSeriesId(task))) return false;
    // Child series suppression: repeating or mirrored children of a replaced parent series must not
    // become orphaned top-level cards once their parent occurrence is removed from tomorrow.
    if (task.parentTaskId && replacing.size > 0) {
      const parentSeriesId = resolveParentSeriesId(task, lookup);
      if (parentSeriesId && replacing.has(parentSeriesId)) {
        const isRecurringOrMirroredChild =
          task.id.startsWith('recsub_') || task.id.startsWith('rec_') || isPartOfRecurrenceSeries(task);
        if (isRecurringOrMirroredChild) return false;
      }
    }
    return true;
  });

  return { planned, carried };
}

/**
 * Build a triage update map for every pending task in Day Closure.
 * Preserves existing 'carry-both' recurring conflict resolutions on bulk carry.
 */
export function buildBulkTaskTriage(
  pendingTasks: readonly SegmentTask[],
  mode: 'keep' | 'carry',
  seriesKeepingBoth: ReadonlySet<string> = new Set(),
): Record<string, TaskTriageAction> {
  if (mode === 'keep') {
    return Object.fromEntries(pendingTasks.map(task => [task.id, 'keep' as const]));
  }
  return Object.fromEntries(
    pendingTasks.map(task => [
      task.id,
      seriesKeepingBoth.has(getTaskSeriesId(task)) ? ('carry-both' as const) : ('carry' as const),
    ]),
  );
}

export function restoreTaskTriage(intent?: PendingDayClosure): Record<string, TaskTriageAction> {
  if (intent?.triage) return intent.triage;
  // Older durable reviews recorded the move or drop in their task patch.
  return Object.fromEntries((intent?.writes ?? [])
    .filter(write => write.collection === 'segmentTasks' && !write.guard)
    .map(write => [write.id, write.patch.status === 'dropped' ? 'drop' as const : 'carry' as const]));
}

/** Check every precondition before writing anything. The id marker makes retries idempotent. */
export function validateClosureReplay(intent: PendingDayClosure, documents: Array<ClosureData | null>): 'apply' | 'already-saved' {
  const dayIndex = intent.writes.findIndex(write => write.collection === 'dayRecords');
  if (documents[dayIndex]?.lastClosureId === intent.id) return 'already-saved';
  if (documents.length !== intent.writes.length) throw new DayClosureConflict();
  intent.writes.forEach((write, index) => {
    if (JSON.stringify(closureData(write.before)) !== JSON.stringify(closureData(documents[index]))) throw new DayClosureConflict();
  });
  return 'apply';
}

export interface DayReviewInput {
  dayBoundaryHour?: number;
  dayStartTime?: string;
  dayEndTime?: string;
  dayScheduleGraceMinutes?: number;
  dateId: string;
  tasks: SegmentTask[];
  triage: Record<string, TaskTriageAction>;
  reflection: { good: string; wrong: string; improve: string; rating: number; journal?: string; createdAt?: string };
  snapshot: DaySummarySnapshot;
  pausedFocus?: FocusSession;
  /** True when pausedFocus was snapped from an active running timer being auto-saved on close. */
  allowRunningFocus?: boolean;
  /** Queue snapshot captured on close so Reopen Day can restore it until Start Day clears it permanently. */
  savedFocusQueue?: SavedFocusQueueSnapshot | null;
  /** Tomorrow's top priorities prior to closure pruning, restored unconditionally if the day is reopened. */
  tomorrowDateId?: string;
  tomorrowTopPrioritiesBefore?: string[];
  /** Optional gesture, checked against the local date before durable queuing. */
  ritual?: { dateId: string };
}
