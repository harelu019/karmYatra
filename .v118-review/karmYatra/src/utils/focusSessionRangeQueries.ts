import { Timestamp } from 'firebase/firestore';
import type { CollectionReference, Query } from 'firebase/firestore';
import { orderBy, query, where } from '@/lib/dataStore';

/**
 * Build bounded schedule queries for sessions starting in or just before a
 * visible range, plus sessions ending inside it. Current records use ISO text,
 * while legacy documents can retain Firestore Timestamp values; query both.
 */
export function focusSessionRangeQueries(
  sessionsCollection: CollectionReference,
  rangeStartMs: number,
  rangeEndMs: number,
): Query[] {
  const rangeStart = new Date(rangeStartMs);
  const rangeEnd = new Date(rangeEndMs);
  if (!Number.isFinite(rangeStart.getTime()) || !Number.isFinite(rangeEnd.getTime()) || rangeEndMs <= rangeStartMs) {
    throw new RangeError('Focus session range must contain valid increasing dates.');
  }

  // A focus session can cross midnight. Query the prior local day for starts,
  // and the visible range for ends, so overnight sessions remain discoverable.
  const priorDay = new Date(rangeStartMs);
  priorDay.setDate(priorDay.getDate() - 1);
  const startIso = rangeStart.toISOString();
  const endIso = rangeEnd.toISOString();
  const priorDayIso = priorDay.toISOString();
  const priorDayTimestamp = Timestamp.fromMillis(priorDay.getTime());
  const startTimestamp = Timestamp.fromMillis(rangeStartMs);
  const endTimestamp = Timestamp.fromMillis(rangeEndMs);

  return [
    query(sessionsCollection, where('startedAt', '>=', priorDayIso), where('startedAt', '<', endIso), orderBy('startedAt', 'desc')),
    query(sessionsCollection, where('endedAt', '>=', startIso), where('endedAt', '<=', endIso), orderBy('endedAt', 'desc')),
    query(sessionsCollection, where('startedAt', '>=', priorDayTimestamp), where('startedAt', '<', endTimestamp), orderBy('startedAt', 'desc')),
    query(sessionsCollection, where('endedAt', '>=', startTimestamp), where('endedAt', '<=', endTimestamp), orderBy('endedAt', 'desc')),
  ];
}
