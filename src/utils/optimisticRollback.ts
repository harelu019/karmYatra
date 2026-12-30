/**
 * Generalized version-stamped optimistic rollback helpers.
 * Restores a prior snapshot only when the live record still matches the failed write's
 * mutation stamp, so concurrent newer edits or deletes are never clobbered.
 */

export interface StampableRecord {
  id: string;
  updatedAt?: string;
}

export function rollbackOptimisticRecord<T extends StampableRecord>(
  previous: T[],
  recordId: string,
  failedStamp: string,
  replacedRecord: T | undefined,
  options?: { prependRestored?: boolean },
): T[] {
  const current = previous.find((item) => item.id === recordId);
  if (!current || current.updatedAt !== failedStamp) {
    return previous;
  }
  const withoutFailed = previous.filter((item) => item.id !== recordId);
  if (!replacedRecord) return withoutFailed;
  return options?.prependRestored ? [replacedRecord, ...withoutFailed] : [...withoutFailed, replacedRecord];
}

export interface FamilyRollbackEntry<T extends StampableRecord> {
  id: string;
  failedStamp: string;
  previous?: T;
}

/**
 * Rolls back a multi-record optimistic mutation (such as parent + subtasks nesting)
 * per record, leaving any record untouched if a newer concurrent edit superseded it.
 */
export function rollbackOptimisticFamily<T extends StampableRecord>(
  currentList: T[],
  entries: ReadonlyArray<FamilyRollbackEntry<T>>,
): T[] {
  if (!entries.length) return currentList;
  let next = currentList;
  for (const entry of entries) {
    next = rollbackOptimisticRecord(next, entry.id, entry.failedStamp, entry.previous);
  }
  return next;
}
