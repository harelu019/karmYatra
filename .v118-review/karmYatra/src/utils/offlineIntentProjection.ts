import type { OfflineIntentRecord } from '@/lib/offlineIntentQueue';
import { promiseBreakCount, promiseHealUpdate, promiseStatusUpdate } from './promiseHealing';

type Item = { id: string };
type Target = 'promise' | 'challenge';

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function optimisticIntentPayload(before: object, after: object) {
  const previous = before as Record<string, unknown>;
  const next = after as Record<string, unknown>;
  const optimisticPatch: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) optimisticPatch[key] = next[key] ?? null;
  }
  return { optimisticBefore: before, optimisticPatch };
}

export function matchingIntents(intents: OfflineIntentRecord[], target: Target) {
  return intents.filter(intent => target === 'promise' ? intent.kind.startsWith('promise') : intent.kind.startsWith('challenge'));
}

/** Stored patches make repeated snapshots harmless: counters are never incremented twice. */
export function projectOfflineIntents<T extends Item>(base: T[], intents: OfflineIntentRecord[], target: Target, cachedBase = false): T[] {
  const queued = matchingIntents(intents, target);
  const idOf = (intent: OfflineIntentRecord) => String(intent.payload[target === 'promise' ? 'promiseId' : 'challengeId'] || '');
  const items = new Map(base.map(item => [item.id, item]));
  const restored = new Set<string>();
  const blocked = new Set<string>();
  for (const intent of queued) {
    const id = idOf(intent);
    const before = record(intent.payload.optimisticBefore);
    if (!restored.has(id)) {
      if (before && (cachedBase || (!items.has(id) && target === 'challenge' && intent.state !== 'failed'))) {
        items.set(id, { ...before, id } as T);
      }
      restored.add(id);
    }
    if (intent.state === 'failed') blocked.add(id);
    if (blocked.has(id)) continue;
    if ((intent.kind === 'challengeDelete' || intent.kind === 'promiseDelete')) { items.delete(id); continue; }
    const item = items.get(id);
    if (!item) continue;
    let patch = record(intent.payload.optimisticPatch);
    if (!patch) {
      // Older queues predate stored projections. Derive only valid transitions.
      const current = item as unknown as Record<string, unknown>;
      try {
        if (intent.kind === 'promisePatch') patch = record(intent.payload.updates);
        else if (intent.kind === 'challengePatch') patch = record(intent.payload.patch);
        else if (intent.kind === 'challengeReschedule') patch = { ...record(intent.payload.patch), dateId: intent.payload.toDateId };
        else if (intent.kind === 'promiseStatus') patch = { ...record(intent.payload.updates), ...promiseStatusUpdate(current, intent.payload.status as any, intent.createdAt) };
        else if (intent.kind === 'promiseHeal' && current.status === 'broken') patch = { ...promiseHealUpdate(current, intent.createdAt), archivedAt: null, archivedStatus: null, completedAt: null };
        else if (intent.kind === 'promiseRestore' && current.status === 'archived') {
          const status = current.archivedStatus === 'broken' ? 'broken' : current.archivedStatus === 'completed' ? 'completed' : 'active';
          patch = { status, breakCount: promiseBreakCount(current), health: status === 'completed' ? 'completed' : status === 'broken' ? 'off-track' : 'on-track', archivedAt: null, archivedStatus: null };
        }
      } catch { /* The server will surface a stale command as a reviewable conflict. */ }
    }
    if (!patch) continue;
    const updated = { ...item } as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (value === null) delete updated[key];
      else if (value !== undefined) updated[key] = value;
    }
    items.set(id, updated as T);
  }
  return [...items.values()];
}
