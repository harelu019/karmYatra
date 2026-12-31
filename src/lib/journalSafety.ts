/**
 * Pure journal safety, undo/redo history, and persistent local snapshot helpers.
 * Keeps destructive-clear protection and version recovery completely independent of React/DOM.
 */

import { deviceStateStorage } from '@/lib/storage/deviceState';
import { safeJsonParse } from '@/lib/safeJson';
import {
  areJournalMethodsEqual,
  journalForEntry,
  journalPatch,
  normalizeJournalMethod,
  type JournalContent,
  type JournalMethod,
} from '@/utils/journalMethods';
import type { ReflectionEntry } from '@/hooks/useReflections';

export const JOURNAL_SNAPSHOT_LIMIT = 12;
export const JOURNAL_UNDO_LIMIT = 40;
export const JOURNAL_UNDO_COALESCE_MS = 1200;

export type JournalSnapshotReason =
  | 'autosave'
  | 'before-clear'
  | 'before-method-change'
  | 'manual-restore'
  | 'closure-sync';

export interface JournalSnapshot {
  id: string;
  savedAt: string;
  reason: JournalSnapshotReason;
  method: JournalMethod;
  answers: string[];
  rating: number;
}

export interface JournalRevisionState {
  content: JournalContent;
  rating: number;
}

export interface JournalUndoHistory {
  past: JournalRevisionState[];
  future: JournalRevisionState[];
  lastPushAt: number;
  lastChangedIndex: number | null;
}

export function createJournalUndoHistory(): JournalUndoHistory {
  return {
    past: [],
    future: [],
    lastPushAt: 0,
    lastChangedIndex: null,
  };
}

/** Counts trimmed non-empty words across all prompt answers in a journal entry. */
export function countJournalWords(content: Pick<JournalContent, 'answers'>): number {
  let total = 0;
  for (const answer of content.answers) {
    const trimmed = answer.trim();
    if (!trimmed) continue;
    total += trimmed.split(/\s+/).length;
  }
  return total;
}

/** Counts how many prompts contain non-whitespace user text. */
export function countAnsweredPrompts(content: Pick<JournalContent, 'answers'>): number {
  let count = 0;
  for (const answer of content.answers) {
    if (answer.trim()) count += 1;
  }
  return count;
}

/** True when at least one prompt answer or positive rating exists. */
export function hasMeaningfulJournalData(
  content: Pick<JournalContent, 'answers'>,
  rating: number,
): boolean {
  return content.answers.some((answer) => answer.trim().length > 0) || rating > 0;
}

/** True when an existing reflection record holds meaningful writing or rating. */
export function reflectionHasMeaningfulContent(entry?: Partial<ReflectionEntry> | null): boolean {
  if (!entry) return false;
  const parsed = journalForEntry(entry);
  return hasMeaningfulJournalData(parsed, entry.rating ?? 0);
}

/** Exact equality check on method structure, prompt answers (preserving spaces while typing), and rating. */
export function areJournalRevisionsEqual(a: JournalRevisionState, b: JournalRevisionState): boolean {
  if (a.rating !== b.rating) return false;
  if (!areJournalMethodsEqual(a.content.method, b.content.method)) return false;
  if (a.content.answers.length !== b.content.answers.length) return false;
  return a.content.answers.every((value, idx) => value === b.content.answers[idx]);
}

function cloneRevision(state: JournalRevisionState): JournalRevisionState {
  return {
    rating: state.rating,
    content: {
      method: {
        name: state.content.method.name,
        stars: state.content.method.stars,
        prompts: state.content.method.prompts.map((p) => ({ ...p })),
      },
      answers: [...state.content.answers],
    },
  };
}

function findSingleChangedPromptIndex(prevAnswers: string[], nextAnswers: string[]): number | null {
  if (prevAnswers.length !== nextAnswers.length) return null;
  let changed: number | null = null;
  for (let i = 0; i < prevAnswers.length; i += 1) {
    if (prevAnswers[i] !== nextAnswers[i]) {
      if (changed !== null) return null;
      changed = i;
    }
  }
  return changed;
}

/**
 * Records a user edit onto the in-session Undo stack.
 * Rapid typing in the same prompt coalesces into one step after ~1.2s of pause,
 * UNLESS text shrinks significantly (e.g. Select-All + Backspace) or rating/method changes,
 * so accidental deletions remain recoverable in a single crisp Undo step.
 */
export function pushJournalUndoState(
  history: JournalUndoHistory,
  previous: JournalRevisionState,
  next: JournalRevisionState,
  now = Date.now(),
): JournalUndoHistory {
  if (areJournalRevisionsEqual(previous, next)) return history;

  const changedIdx = findSingleChangedPromptIndex(previous.content.answers, next.content.answers);
  const sameMethod = areJournalMethodsEqual(previous.content.method, next.content.method);
  const sameRating = previous.rating === next.rating;
  const prevLen = changedIdx !== null ? previous.content.answers[changedIdx]?.length ?? 0 : 0;
  const nextLen = changedIdx !== null ? next.content.answers[changedIdx]?.length ?? 0 : 0;
  const largeDeletion = prevLen - nextLen >= 8 || (prevLen > 0 && nextLen === 0);

  const canCoalesce =
    history.past.length > 0 &&
    sameMethod &&
    sameRating &&
    changedIdx !== null &&
    changedIdx === history.lastChangedIndex &&
    !largeDeletion &&
    now - history.lastPushAt <= JOURNAL_UNDO_COALESCE_MS;

  if (canCoalesce) {
    return {
      past: history.past,
      future: [],
      lastPushAt: now,
      lastChangedIndex: changedIdx,
    };
  }

  const nextPast = [...history.past, cloneRevision(previous)];
  if (nextPast.length > JOURNAL_UNDO_LIMIT) {
    nextPast.splice(0, nextPast.length - JOURNAL_UNDO_LIMIT);
  }

  return {
    past: nextPast,
    future: [],
    lastPushAt: now,
    lastChangedIndex: changedIdx,
  };
}

/** Reverts one step in the Undo stack, returning updated state and remaining history. */
export function stepJournalUndo(
  history: JournalUndoHistory,
  current: JournalRevisionState,
): { history: JournalUndoHistory; state: JournalRevisionState } | null {
  if (history.past.length === 0) return null;
  const previous = history.past[history.past.length - 1];
  const nextPast = history.past.slice(0, -1);
  const nextFuture = [cloneRevision(current), ...history.future].slice(0, JOURNAL_UNDO_LIMIT);
  return {
    state: cloneRevision(previous),
    history: {
      past: nextPast,
      future: nextFuture,
      lastPushAt: 0,
      lastChangedIndex: null,
    },
  };
}

/** Advances one step forward in the Redo stack. */
export function stepJournalRedo(
  history: JournalUndoHistory,
  current: JournalRevisionState,
): { history: JournalUndoHistory; state: JournalRevisionState } | null {
  if (history.future.length === 0) return null;
  const [nextState, ...restFuture] = history.future;
  const nextPast = [...history.past, cloneRevision(current)].slice(-JOURNAL_UNDO_LIMIT);
  return {
    state: cloneRevision(nextState),
    history: {
      past: nextPast,
      future: restFuture,
      lastPushAt: 0,
      lastChangedIndex: null,
    },
  };
}

export interface ClearGuardDecision {
  shouldHoldAutoSave: boolean;
  isClearedFromNonEmpty: boolean;
}

/**
 * Prevents accidental wipeout of an existing non-empty journal when user clears
 * all prompts and rating to zero/empty without confirming the clear action.
 */
export function evaluateClearGuard(options: {
  nextContent: JournalContent;
  nextRating: number;
  hadSavedNonEmptyBaseline: boolean;
  clearConfirmed: boolean;
}): ClearGuardDecision {
  const nextMeaningful = hasMeaningfulJournalData(options.nextContent, options.nextRating);
  const isClearedFromNonEmpty = options.hadSavedNonEmptyBaseline && !nextMeaningful;
  return {
    isClearedFromNonEmpty,
    shouldHoldAutoSave: isClearedFromNonEmpty && !options.clearConfirmed,
  };
}

/** Normalized snapshot key for deduplicating consecutive identical snapshots. */
function snapshotSignature(snapshot: Pick<JournalSnapshot, 'method' | 'answers' | 'rating'>): string {
  return JSON.stringify(journalPatch({ method: snapshot.method, answers: snapshot.answers }, snapshot.rating));
}

/** Appends a non-empty snapshot to the persistent ring buffer if it differs from the latest one. */
export function appendJournalSnapshot(
  existing: readonly JournalSnapshot[],
  candidate: {
    content: JournalContent;
    rating: number;
    reason: JournalSnapshotReason;
    savedAt?: string;
    id?: string;
  },
  limit = JOURNAL_SNAPSHOT_LIMIT,
): JournalSnapshot[] {
  if (!hasMeaningfulJournalData(candidate.content, candidate.rating)) {
    return [...existing];
  }
  const normalizedMethod = normalizeJournalMethod(candidate.content.method);
  const normalizedAnswers = normalizedMethod.prompts.map((_, i) => candidate.content.answers[i] ?? '');
  const nextEntry: JournalSnapshot = {
    id: candidate.id ?? `jsnap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: candidate.savedAt ?? new Date().toISOString(),
    reason: candidate.reason,
    method: normalizedMethod,
    answers: normalizedAnswers,
    rating: Math.min(normalizedMethod.stars, Math.max(0, candidate.rating)),
  };

  if (existing.length > 0 && snapshotSignature(existing[0]) === snapshotSignature(nextEntry)) {
    return [...existing];
  }

  return [nextEntry, ...existing].slice(0, Math.max(1, limit));
}

export function journalHistoryStorageKey(uid: string, dateId: string): string {
  return `lumina:${uid}:journal-history:${dateId}`;
}

export function loadJournalSnapshots(uid: string, dateId: string): JournalSnapshot[] {
  if (!uid || !dateId) return [];
  try {
    const raw = deviceStateStorage.getItem(journalHistoryStorageKey(uid, dateId));
    if (!raw) return [];
    const parsed = safeJsonParse<unknown>(raw, { fallback: null });
    if (!Array.isArray(parsed)) return [];
    const result: JournalSnapshot[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const method = normalizeJournalMethod((item as Partial<JournalSnapshot>).method);
      const rawAnswers = Array.isArray((item as Partial<JournalSnapshot>).answers)
        ? ((item as Partial<JournalSnapshot>).answers as unknown[])
        : [];
      const answers = method.prompts.map((_, i) => (typeof rawAnswers[i] === 'string' ? (rawAnswers[i] as string) : ''));
      const rating = typeof (item as Partial<JournalSnapshot>).rating === 'number' ? (item as Partial<JournalSnapshot>).rating! : 0;
      if (!hasMeaningfulJournalData({ answers }, rating)) continue;
      result.push({
        id: typeof (item as Partial<JournalSnapshot>).id === 'string' ? (item as Partial<JournalSnapshot>).id! : `jsnap_${result.length}`,
        savedAt: typeof (item as Partial<JournalSnapshot>).savedAt === 'string' ? (item as Partial<JournalSnapshot>).savedAt! : new Date().toISOString(),
        reason: ((item as Partial<JournalSnapshot>).reason as JournalSnapshotReason) ?? 'autosave',
        method,
        answers,
        rating,
      });
    }
    return result.slice(0, JOURNAL_SNAPSHOT_LIMIT);
  } catch {
    return [];
  }
}

export function saveJournalSnapshots(uid: string, dateId: string, snapshots: readonly JournalSnapshot[]): void {
  if (!uid || !dateId) return;
  try {
    const trimmed = snapshots.slice(0, JOURNAL_SNAPSHOT_LIMIT);
    if (trimmed.length === 0) {
      deviceStateStorage.removeItem(journalHistoryStorageKey(uid, dateId));
    } else {
      deviceStateStorage.setItem(journalHistoryStorageKey(uid, dateId), JSON.stringify(trimmed));
    }
  } catch {
    /* Storage quota or unavailable storage must not break typing. */
  }
}

/** Produces a concise preview snippet for a snapshot in the Version History restore list. */
export function summarizeJournalSnapshot(snapshot: Pick<JournalSnapshot, 'answers' | 'rating' | 'method'>): string {
  const firstNonEmpty = snapshot.answers.map((a) => a.trim()).find(Boolean);
  const words = countJournalWords({ answers: snapshot.answers });
  const answered = countAnsweredPrompts({ answers: snapshot.answers });
  const metaParts: string[] = [];
  if (answered > 0) metaParts.push(`${words} ${words === 1 ? 'word' : 'words'}`);
  if (snapshot.rating > 0 && snapshot.method.stars > 0) metaParts.push(`${snapshot.rating}/${snapshot.method.stars}★`);
  const snippet = firstNonEmpty
    ? firstNonEmpty.length > 68
      ? `${firstNonEmpty.slice(0, 65)}…`
      : firstNonEmpty
    : 'Rating only';
  return metaParts.length > 0 ? `${snippet} · ${metaParts.join(' · ')}` : snippet;
}
