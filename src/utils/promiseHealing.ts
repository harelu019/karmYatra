export const DEFAULT_PROMISE_HEAL_LIMIT = 2;
const MAX_RECENT_HEAL_DATES = 32;

type PromiseLifecycle = {
  status?: unknown;
  healCount?: unknown;
  healLimit?: unknown;
  breakCount?: unknown;
  healedAt?: unknown;
  archivedStatus?: unknown;
  completedAt?: unknown;
};

export function normalizePromiseHealLimit(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : DEFAULT_PROMISE_HEAL_LIMIT;
}

/** The allowance belongs to the promise; later preference changes affect new promises only. */
export function promiseHealLimit(promise: PromiseLifecycle): number {
  return normalizePromiseHealLimit(promise.healLimit);
}

/** Historical use is never clamped to today's configurable budget. */
export function promiseHealCount(promise: PromiseLifecycle): number {
  if (promise.healedAt !== undefined && !Array.isArray(promise.healedAt)) return Number.MAX_SAFE_INTEGER;
  const historyCount = Array.isArray(promise.healedAt) ? promise.healedAt.length : 0;
  const count = promise.healCount === undefined ? 0 : typeof promise.healCount === 'number' && Number.isSafeInteger(promise.healCount) && promise.healCount >= 0 ? promise.healCount : Number.MAX_SAFE_INTEGER;
  return Math.max(count, historyCount);
}

/** Old records can reconstruct a minimum break total from heals and an unresolved break. */
export function promiseBreakCount(promise: PromiseLifecycle): number {
  const unresolved = promise.status === 'broken' || (promise.status === 'archived' && promise.archivedStatus === 'broken');
  const inferred = Math.min(Number.MAX_SAFE_INTEGER, promiseHealCount(promise) + (unresolved ? 1 : 0));
  const saved = typeof promise.breakCount === 'number' && Number.isSafeInteger(promise.breakCount) && promise.breakCount >= 0 ? promise.breakCount : 0;
  return Math.max(saved, inferred);
}

/** Counts follow 1, 3, 4, 6… and stay between breaks and one-and-a-half times breaks. */
export function promiseCrackCount(promise: PromiseLifecycle): number {
  const breaks = promiseBreakCount(promise);
  return breaks + Math.floor(breaks / 2);
}

export function promiseHealUpdate(promise: PromiseLifecycle, now: string) {
  if (promise.status !== 'broken') throw new Error('Only a broken promise can be healed.');
  const used = promiseHealCount(promise);
  const limit = promiseHealLimit(promise);
  if (used >= limit) throw new Error(`This promise has used its ${limit} allowed ${limit === 1 ? 'heal' : 'heals'}. Its lifetime allowance cannot be reset.`);
  const history = Array.isArray(promise.healedAt) ? promise.healedAt.filter((value): value is string => typeof value === 'string') : [];
  return {
    status: 'active' as const, health: 'on-track' as const, healCount: used + 1, healLimit: limit,
    breakCount: promiseBreakCount(promise),
    // Keep the document bounded while the lifetime total remains authoritative.
    healedAt: [...history, now].slice(-MAX_RECENT_HEAL_DATES), updatedAt: now,
  };
}

/** Ordinary edits and archive/restore cannot turn a broken promise into a fresh one. */
export function promiseStatusUpdate(promise: PromiseLifecycle, status: 'active' | 'completed' | 'archived' | 'broken', now: string) {
  const previous = promise.status === 'archived' ? promise.archivedStatus : promise.status;
  if (previous === 'broken' && (status === 'active' || status === 'completed')) {
    throw new Error('Use Heal promise to give this broken promise another chance.');
  }
  const breaks = promiseBreakCount(promise);
  if (status === 'broken' && previous !== 'broken' && breaks === Number.MAX_SAFE_INTEGER) throw new Error('The saved promise history is invalid. Please restore a valid backup.');
  return {
    status,
    breakCount: breaks + (status === 'broken' && previous !== 'broken' ? 1 : 0),
    ...(status === 'completed' ? { health: 'completed' } : status === 'broken' ? { health: 'off-track' } : {}),
    completedAt: status === 'completed' ? now : status === 'archived' && previous === 'completed' ? promise.completedAt || null : null,
    archivedAt: status === 'archived' ? now : null,
    archivedStatus: status === 'archived' ? previous || 'active' : null,
  };
}
