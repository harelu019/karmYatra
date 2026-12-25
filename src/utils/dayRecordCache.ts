import type { DayRecord } from '@/types/dayCycle';

export type DayRecordSource =
  | { source: 'hot-window'; record: DayRecord }
  | { source: 'fetch'; record: undefined };

/**
 * Reuse the live DayRecord already held by useDayCycle when the requested date
 * falls inside the hot window, avoiding a duplicate Firestore listener.
 */
export function resolveTargetDayRecordSource(
  dayRecords: readonly DayRecord[],
  targetDateId: string,
): DayRecordSource {
  const match = dayRecords.find((record) => record.dateId === targetDateId);
  if (match) return { source: 'hot-window', record: match };
  return { source: 'fetch', record: undefined };
}
