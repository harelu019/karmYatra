import { deleteField } from '../lib/dataStore';
import type { SegmentTask } from '../types/tasks';

export interface TaskUndoChange {
  id: string;
  before: Record<string, unknown>;
  fields: string[];
  after?: Record<string, unknown>;
  mutationId: string;
  previousMutationId?: string;
}
export interface TaskUndoSideEffect {
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}
export interface TaskUndoAction {
  uid: string;
  label: string;
  changes: TaskUndoChange[];
  sideEffect?: TaskUndoSideEffect;
}

export function makeTaskUndo(task: SegmentTask, patch: Record<string, unknown>, mutationId: string, afterTask?: SegmentTask): TaskUndoChange {
  const before: Record<string, unknown> = {};
  const fields = Object.keys(patch).filter((key) => key !== 'updatedAt' && key !== 'lastTaskMutationId');
  for (const field of fields) {
    const value = (task as unknown as Record<string, unknown>)[field];
    if (value !== undefined) before[field] = value;
  }
  const after = afterTask && Object.fromEntries(fields.map((key) => [key, afterTask[key as keyof SegmentTask]]));
  return { id: task.id, before, fields, after, mutationId, previousMutationId: task.lastTaskMutationId };
}
export function taskUndoPatch(change: TaskUndoChange): Record<string, unknown> {
  return Object.fromEntries(change.fields.map((key) => [key,
    Object.prototype.hasOwnProperty.call(change.before, key) ? change.before[key] : deleteField()]));
}
export function taskValuesEqual(first: unknown, second: unknown): boolean {
  if (Object.is(first, second)) return true;
  if (!first || !second || typeof first !== 'object' || typeof second !== 'object') return false;
  if (Array.isArray(first) !== Array.isArray(second)) return false;
  const entries = Object.entries(first);
  return entries.length === Object.keys(second).length && entries.every(([key, value]) =>
    Object.prototype.hasOwnProperty.call(second, key) && taskValuesEqual(value, (second as Record<string, unknown>)[key]));
}

export function assertTaskUndoAllowed(current: Record<string, unknown> | undefined, change: TaskUndoChange): void {
  if (!current || current.lastTaskMutationId !== change.mutationId ||
    (change.after && change.fields.some((key) => !taskValuesEqual(current[key], change.after?.[key])))) {
    throw new Error('This task changed again. Review its current state before undoing.');
  }
}
