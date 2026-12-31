import type { PracticeTrackId } from './shortcutPractice';
import { safeJsonParse } from '@/lib/safeJson';

export interface PracticeProgressState {
  completedIds: string[];
  lastTrack: PracticeTrackId;
  stepByTrack: Partial<Record<PracticeTrackId, number>>;
}

const VALID_TRACKS = new Set<PracticeTrackId>(['navigation', 'tasks', 'focus', 'schedule']);

export function practiceProgressStorageKey(uid?: string): string {
  return `karmyatra:shortcut-practice:v1:${uid || 'device'}`;
}

export function normalizePracticeProgress(
  raw: unknown,
  fallbackTrack: PracticeTrackId = 'navigation',
): PracticeProgressState {
  const defaultState: PracticeProgressState = {
    completedIds: [],
    lastTrack: VALID_TRACKS.has(fallbackTrack) ? fallbackTrack : 'navigation',
    stepByTrack: {},
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultState;
  const obj = raw as Record<string, unknown>;
  const completedIds = Array.isArray(obj.completedIds)
    ? Array.from(new Set(obj.completedIds.filter((id): id is string => typeof id === 'string' && id.length > 0)))
    : [];
  const lastTrack =
    typeof obj.lastTrack === 'string' && VALID_TRACKS.has(obj.lastTrack as PracticeTrackId)
      ? (obj.lastTrack as PracticeTrackId)
      : defaultState.lastTrack;
  const stepByTrack: Partial<Record<PracticeTrackId, number>> = {};
  if (obj.stepByTrack && typeof obj.stepByTrack === 'object' && !Array.isArray(obj.stepByTrack)) {
    for (const [track, val] of Object.entries(obj.stepByTrack as Record<string, unknown>)) {
      if (VALID_TRACKS.has(track as PracticeTrackId) && typeof val === 'number' && Number.isInteger(val) && val >= 0) {
        stepByTrack[track as PracticeTrackId] = val;
      }
    }
  }
  return { completedIds, lastTrack, stepByTrack };
}

export function loadPracticeProgress(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  uid?: string,
  fallbackTrack: PracticeTrackId = 'navigation',
): PracticeProgressState {
  if (!storage) return normalizePracticeProgress(null, fallbackTrack);
  try {
    const raw = storage.getItem(practiceProgressStorageKey(uid));
    if (!raw) return normalizePracticeProgress(null, fallbackTrack);
    return normalizePracticeProgress(safeJsonParse<unknown>(raw, { fallback: null }), fallbackTrack);
  } catch {
    return normalizePracticeProgress(null, fallbackTrack);
  }
}

export function savePracticeProgress(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  uid: string | undefined,
  state: PracticeProgressState,
): void {
  if (!storage) return;
  try {
    storage.setItem(practiceProgressStorageKey(uid), JSON.stringify(state));
  } catch {
    /* Ignore quota / private-mode storage errors while keeping in-memory progress responsive. */
  }
}
