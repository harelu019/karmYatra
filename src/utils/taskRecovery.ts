import { deleteField } from '../lib/dataStore';
import type { SegmentTask } from '../types/tasks';

export interface TaskUndoChange {
  id: string;
  before: Record<string, unknown>;
  fields: string[];
  mutationId: string;
  previousMutationId?: string;
}
export interface TaskUndoAction { uid: string; label: string; changes: TaskUndoChange[] }

export function makeTaskUndo(task: SegmentTask, patch: Record<string, unknown>, mutationId: string): TaskUndoChange {
  const before: Record<string, unknown> = {};
  const fields = Object.keys(patch).filter((key) => key !== 'updatedAt' && key !== 'lastTaskMutationId');
  for (const field of fields) {
    const value = (task as unknown as Record<string, unknown>)[field];
    if (value !== undefined) before[field] = value;
  }
  return { id: task.id, before, fields, mutationId, previousMutationId: task.lastTaskMutationId };
}
export function taskUndoPatch(change: TaskUndoChange): Record<string, unknown> {
  return Object.fromEntries(change.fields.map((key) => [key,
    Object.prototype.hasOwnProperty.call(change.before, key) ? change.before[key] : deleteField()]));
}
export function assertTaskUndoAllowed(current: Record<string, unknown> | undefined, change: TaskUndoChange): void {
  if (!current || current.lastTaskMutationId !== change.mutationId) {
    throw new Error('This task changed again. Review its current state before undoing.');
  }
}
