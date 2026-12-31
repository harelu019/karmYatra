import type { DayClosureRevertChunk, TaskRevertSnapshot } from '../types/dayCycle';
import { closureData, type ClosureWrite } from './dayClosureIntent';

/** Fields always captured for revert alongside any additional keys present in a task's closure patch. */
export const CAPTURED_REVERT_FIELDS = [
  'dateId',
  'isInbox',
  'segmentId',
  'segmentName',
  'scheduledTime',
  'status',
  'originalDateId',
  'rescheduleCount',
  'moveHistory',
  'recurrenceDateId',
  'recurrenceCarry',
  'recurrenceFieldChanges',
  'lastTaskMutationId',
  'parentTaskId',
  'updatedAt',
] as const;

/** Keep revert chunks comfortably below Firestore's 500-write batch cap and the local 450-write journal cap. */
export const CLOSURE_REVERT_CHUNK_SIZE = 400;

export function revertChunkId(closureId: string, chunkIndex: number): string {
  return `${closureId}__${String(chunkIndex).padStart(3, '0')}`;
}

export function buildTaskRevertSnapshot(write: ClosureWrite): TaskRevertSnapshot | null {
  if (write.collection !== 'segmentTasks' || write.guard || write.create || !write.before) {
    return null;
  }
  const keySet = new Set<string>([
    ...CAPTURED_REVERT_FIELDS,
    ...Object.keys(write.patch),
  ]);
  const fields: Record<string, unknown> = {};
  const deletedKeys: string[] = [];

  for (const key of keySet) {
    const beforeHasKey = Object.prototype.hasOwnProperty.call(write.before, key) && write.before[key] !== undefined;
    if (beforeHasKey) {
      fields[key] = closureData(write.before[key]);
    } else if (Object.prototype.hasOwnProperty.call(write.patch, key)) {
      // Only delete keys that were absent before closure and introduced by the closure patch.
      deletedKeys.push(key);
    }
  }

  deletedKeys.sort((a, b) => a.localeCompare(b));
  if (Object.keys(fields).length === 0 && deletedKeys.length === 0) return null;
  return { taskId: write.id, fields, deletedKeys };
}

/**
 * Builds chunked revert manifests from a prepared Day Closure so reopening a day can
 * unconditionally undo every task mutation, materialized recurrence, and pruned tomorrow priority.
 */
export function buildClosureRevertChunks(input: {
  closureId: string;
  writes: readonly ClosureWrite[];
  tomorrowDateId?: string;
  tomorrowTopPrioritiesBefore?: string[];
  chunkSize?: number;
}): DayClosureRevertChunk[] {
  const maxPerChunk = Math.max(1, Math.min(input.chunkSize ?? CLOSURE_REVERT_CHUNK_SIZE, CLOSURE_REVERT_CHUNK_SIZE));
  const taskUpdates: TaskRevertSnapshot[] = [];
  const createdTaskIds: string[] = [];

  for (const write of input.writes) {
    if (write.collection !== 'segmentTasks' || write.guard) continue;
    if (write.create || !write.before) {
      createdTaskIds.push(write.id);
      continue;
    }
    const snapshot = buildTaskRevertSnapshot(write);
    if (snapshot) taskUpdates.push(snapshot);
  }

  const hasTomorrowPriorities = Boolean(
    input.tomorrowDateId && Array.isArray(input.tomorrowTopPrioritiesBefore),
  );

  // Split updates and creations together so replaying any single chunk stays bounded <= maxPerChunk.
  type Entry =
    | { kind: 'update'; value: TaskRevertSnapshot }
    | { kind: 'create'; value: string };
  const entries: Entry[] = [
    ...taskUpdates.map((value): Entry => ({ kind: 'update', value })),
    ...createdTaskIds.map((value): Entry => ({ kind: 'create', value })),
  ];

  const grouped: Entry[][] = [];
  for (let offset = 0; offset < entries.length; offset += maxPerChunk) {
    grouped.push(entries.slice(offset, offset + maxPerChunk));
  }
  if (grouped.length === 0 && hasTomorrowPriorities) {
    grouped.push([]);
  }

  const totalChunks = grouped.length;
  return grouped.map((group, chunkIndex) => {
    const chunk: DayClosureRevertChunk = {
      closureId: input.closureId,
      chunkIndex,
      totalChunks,
      taskUpdates: group.filter((item): item is Extract<Entry, { kind: 'update' }> => item.kind === 'update').map((item) => item.value),
      createdTaskIds: group.filter((item): item is Extract<Entry, { kind: 'create' }> => item.kind === 'create').map((item) => item.value),
    };
    if (chunkIndex === 0 && hasTomorrowPriorities && input.tomorrowDateId) {
      chunk.tomorrowDateId = input.tomorrowDateId;
      chunk.tomorrowTopPrioritiesBefore = [...(input.tomorrowTopPrioritiesBefore ?? [])];
    }
    return chunk;
  });
}

/** Splits an arbitrary array into bounded batches so large closures/reverts never exceed Firestore's write cap. */
export function chunkBatchItems<T>(items: readonly T[], size = CLOSURE_REVERT_CHUNK_SIZE): T[][] {
  const safeSize = Math.max(1, size);
  const chunks: T[][] = [];
  for (let offset = 0; offset < items.length; offset += safeSize) {
    chunks.push(items.slice(offset, offset + safeSize));
  }
  return chunks;
}
