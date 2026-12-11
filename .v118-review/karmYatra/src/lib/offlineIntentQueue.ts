import {
  deleteOfflineIntentRecord,
  LOCAL_WORKSPACE_UID,
  putOfflineIntentRecord,
  readOfflineIntentRecords,
} from './storage/localDatabase';
import { getFirestoreNetworkPaused, isTransientNetworkError } from './firebaseNetwork';

export type OfflineIntentKind =
  | 'promiseStatus'
  | 'promiseHeal'
  | 'promiseRestore'
  | 'promisePatch'
  | 'promiseDelete'
  | 'challengeReschedule'
  | 'challengePatch'
  | 'challengeDelete'
  | 'checkInNotes'
  | 'categoryMerge';

export interface OfflineIntentRecord {
  id: string;
  uid: string;
  kind: OfflineIntentKind;
  label: string;
  createdAt: string;
  updatedAt: string;
  state: 'pending' | 'replaying' | 'failed';
  attempts: number;
  lastError?: string;
  payload: Record<string, unknown>;
}

export interface OfflineIntentExecutor {
  (intent: OfflineIntentRecord): Promise<void>;
}

const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;
const activeFlushes = new Map<string, Promise<{ flushed: number; failed: number }>>();
const lastIntentTimestamps = new Map<string, number>();
let enqueueTail: Promise<unknown> = Promise.resolve();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getChannel(): BroadcastChannel | undefined {
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel('karmyatra:offline-intents');
      channel.onmessage = () => notifyListeners();
    } catch {
      channel = undefined;
    }
  }
  return channel;
}

function notifyListeners() {
  for (const listener of listeners) {
    try { listener(); } catch { /* Listener errors must not break queue notifications. */ }
  }
}

export function offlineIntentResources(intent: Pick<OfflineIntentRecord, 'kind' | 'payload'>): string[] {
  const { kind, payload } = intent;
  if (kind.startsWith('promise')) return [`promise:${String(payload.promiseId || '')}`];
  if (kind.startsWith('challenge')) return [`challenge:${String(payload.challengeId || '')}`];
  if (kind === 'checkInNotes') return [`reflection:${String(payload.tomorrowDate || '')}`];
  if (kind === 'categoryMerge') return [payload.sourceId, payload.targetId].map(id => `category:${String(id || '')}`);
  return [`unknown:${kind}`];
}

function normalizeRecord(raw: Record<string, unknown>): OfflineIntentRecord | null {
  if (typeof raw.id !== 'string' || typeof raw.uid !== 'string' || typeof raw.kind !== 'string') return null;
  return {
    id: raw.id,
    uid: raw.uid,
    kind: raw.kind as OfflineIntentKind,
    label: typeof raw.label === 'string' && raw.label ? raw.label : 'Queued offline change',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    state: raw.state === 'failed' || raw.state === 'replaying' ? raw.state : 'pending',
    attempts: typeof raw.attempts === 'number' && Number.isFinite(raw.attempts) ? raw.attempts : 0,
    ...(typeof raw.lastError === 'string' && raw.lastError ? { lastError: raw.lastError } : {}),
    payload: raw.payload && typeof raw.payload === 'object' ? (raw.payload as Record<string, unknown>) : {},
  };
}

export function subscribeOfflineIntents(listener: () => void): () => void {
  listeners.add(listener);
  getChannel();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      channel?.close();
      channel = undefined;
    }
  };
}

export async function listOfflineIntents(uid?: string): Promise<OfflineIntentRecord[]> {
  if (!hasIndexedDb()) return [];
  const rows = await readOfflineIntentRecords(uid);
  return rows
    .map(normalizeRecord)
    .filter((item): item is OfflineIntentRecord => item !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function enqueueOfflineIntent(input: {
  id?: string;
  uid: string;
  kind: OfflineIntentKind;
  label: string;
  payload: Record<string, unknown>;
}): Promise<OfflineIntentRecord> {
  if (!input.uid || input.uid === LOCAL_WORKSPACE_UID) {
    throw new Error('Queued cloud intents belong to a signed-in account workspace.');
  }
  const enqueue = async () => {
    // Recovered queues may already contain timestamps ahead of this device's clock.
    const existing = await listOfflineIntents(input.uid);
    const latest = existing.reduce((maximum, item) => Math.max(maximum, Date.parse(item.createdAt) || 0), 0);
    const timestamp = Math.max(Date.now(), (lastIntentTimestamps.get(input.uid) ?? 0) + 1, latest + 1);
    lastIntentTimestamps.set(input.uid, timestamp);
    const now = new Date(timestamp).toISOString();
    const record: OfflineIntentRecord = {
      id: input.id || `intent_${crypto.randomUUID()}`,
      uid: input.uid,
      kind: input.kind,
      label: input.label,
      createdAt: now,
      updatedAt: now,
      state: 'pending',
      attempts: 0,
      payload: input.payload,
    };
    if (!hasIndexedDb()) throw new Error('Device storage is unavailable. This change could not be queued.');
    await putOfflineIntentRecord(record as unknown as Record<string, unknown>);
    notifyListeners();
    getChannel()?.postMessage({ uid: input.uid, id: record.id });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'offlineIntent', uid: input.uid, id: record.id } }));
    }
    return record;
  };
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  const operation = enqueueTail.then(() => locks ? locks.request(`karmyatra-intent-enqueue:${input.uid}`, enqueue) : enqueue());
  enqueueTail = operation.catch(() => {});
  return operation;
}

async function saveIntentUpdate(record: OfflineIntentRecord): Promise<void> {
  if (!hasIndexedDb()) throw new Error('Device storage is unavailable. This change could not be queued.');
  await putOfflineIntentRecord(record as unknown as Record<string, unknown>);
  notifyListeners();
  getChannel()?.postMessage({ uid: record.uid, id: record.id });
}

export async function dismissOfflineIntent(id: string): Promise<void> {
  await deleteOfflineIntentRecord(id);
  notifyListeners();
  getChannel()?.postMessage({ id, removed: true });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('karmyatra:workspace-mutated', { detail: { source: 'offlineIntent', id, removed: true } }));
  }
}

async function defaultExecuteIntent(intent: OfflineIntentRecord): Promise<void> {
  const [{ db }, { doc, runTransaction }] = await Promise.all([
    import('./firebase'),
    import('./dataStore'),
  ]);
  const payload = intent.payload;
  const optimisticPatch = payload.optimisticPatch as Record<string, unknown> | undefined;
  const replayIntent = { id: intent.id, createdAt: typeof payload.commandAt === 'string' ? payload.commandAt : typeof optimisticPatch?.updatedAt === 'string' ? optimisticPatch.updatedAt : intent.createdAt, before: payload.optimisticBefore as Record<string, unknown> | undefined };

  switch (intent.kind) {
    case 'promiseStatus': {
      const { commitPromiseStatus } = await import('@/utils/promiseCommands');
      await commitPromiseStatus(
        db,
        intent.uid,
        String(payload.promiseId || ''),
        payload.status as any,
        (payload.updates as Record<string, unknown>) ?? {},
        { bypassOfflineQueue: true, replayIntent },
      );
      return;
    }
    case 'promiseHeal': {
      const { commitPromiseHeal } = await import('@/utils/promiseCommands');
      await commitPromiseHeal(db, intent.uid, String(payload.promiseId || ''), { bypassOfflineQueue: true, replayIntent });
      return;
    }
    case 'promiseRestore': {
      const { commitPromiseRestore } = await import('@/utils/promiseCommands');
      await commitPromiseRestore(db, intent.uid, String(payload.promiseId || ''), { bypassOfflineQueue: true, replayIntent });
      return;
    }
    case 'promisePatch':
    case 'promiseDelete': {
      const { validatePromiseIntentReplay } = await import('@/utils/promiseIntentReplay');
      const { deleteField } = await import('./dataStore');
      const reference = doc(db, 'users', intent.uid, 'promises', String(payload.promiseId || ''));
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        if (!snapshot.exists()) {
          if (intent.kind === 'promiseDelete') return;
          throw new Error('This promise no longer exists.');
        }
        const patch = (payload.updates as Record<string, unknown>) ?? {};
        if (validatePromiseIntentReplay(snapshot.data(), replayIntent, intent.kind === 'promiseDelete' ? ['title', 'description', 'type', 'health', 'deadline'] : Object.keys(patch)) === 'already-saved') return;
        if (intent.kind === 'promiseDelete') transaction.delete(reference);
        else transaction.update(reference, { ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value === null ? deleteField() : value])), updatedAt: replayIntent.createdAt, lastPromiseIntentId: intent.id });
      }, { workspaceUid: intent.uid });
      return;
    }
    case 'challengeReschedule':
    case 'challengePatch':
    case 'challengeDelete': {
      const { commitChallengeIntent } = await import('@/utils/challengeIntentReplay');
      await commitChallengeIntent(db, intent);
      return;
    }
    case 'checkInNotes': {
      const { appendCheckInNotesBlock } = await import('@/utils/checkInNotes');
      await appendCheckInNotesBlock(
        db,
        intent.uid,
        String(payload.tomorrowDate || ''),
        String(payload.noteBlock || ''),
        { bypassOfflineQueue: true },
      );
      return;
    }
    case 'categoryMerge': {
      const { persistCategoryMerge } = await import('@/utils/categoryPersistence');
      await persistCategoryMerge(
        db,
        intent.uid,
        String(payload.sourceId || ''),
        String(payload.targetId || ''),
        { bypassOfflineQueue: true },
      );
      return;
    }
    default:
      throw new Error(`Unsupported queued action: ${String(intent.kind)}`);
  }
}

function isNetworkFailure(error: unknown): boolean {
  if (isTransientNetworkError(error)) return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /needs a (?:cloud|internet) connection|check your (?:internet )?connection|reconnect to this account/i.test(message);
}

export async function flushOfflineIntents(
  uid: string,
  options?: {
    includeFailed?: boolean;
    executor?: OfflineIntentExecutor;
    canFlush?: () => boolean;
  },
): Promise<{ flushed: number; failed: number; remaining: number }> {
  if (!uid || uid === LOCAL_WORKSPACE_UID) return { flushed: 0, failed: 0, remaining: 0 };

  const inFlight = activeFlushes.get(uid);
  if (inFlight) {
    const result = await inFlight;
    const remaining = (await listOfflineIntents(uid)).length;
    return { ...result, remaining };
  }

  const run = async (): Promise<{ flushed: number; failed: number }> => {
    const canFlush = options?.canFlush ?? (async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      if (getFirestoreNetworkPaused()) return false;
      const { isActiveAccount } = await import('./accountSync');
      return isActiveAccount(uid);
    });

    if (!(await Promise.resolve(canFlush()))) {
      return { flushed: 0, failed: 0 };
    }

    const execute = options?.executor ?? defaultExecuteIntent;
    const items = await listOfflineIntents(uid);
    let flushed = 0;
    let failed = 0;
    const blocked = new Set<string>();

    for (const item of items) {
      const resources = offlineIntentResources(item);
      if (resources.some(resource => blocked.has(resource)) || (item.state === 'failed' && !options?.includeFailed)) {
        // Preserve dependency chains (including A → B → C category merges).
        resources.forEach(resource => blocked.add(resource));
        continue;
      }
      if (!(await Promise.resolve(canFlush()))) break;

      const working: OfflineIntentRecord = {
        ...item,
        state: 'replaying',
        attempts: item.attempts + 1,
        updatedAt: new Date().toISOString(),
      };
      await saveIntentUpdate(working);

      try {
        await execute(working);
        await dismissOfflineIntent(working.id);
        flushed += 1;
      } catch (error) {
        if (isNetworkFailure(error)) {
          await saveIntentUpdate({
            ...working,
            state: 'pending',
            updatedAt: new Date().toISOString(),
          });
          break;
        }
        failed += 1;
        resources.forEach(resource => blocked.add(resource));
        await saveIntentUpdate({
          ...working,
          state: 'failed',
          lastError: error instanceof Error ? error.message : 'This queued change could not be applied.',
          updatedAt: new Date().toISOString(),
        });
      }
    }

    return { flushed, failed };
  };

  // A second window must reread the queue after the first finishes. Replaying
  // the same heal or check-in concurrently can consume a limited action twice.
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  const promise = (locks ? locks.request(`karmyatra-intents:${uid}`, run) : run()).finally(() => {
    activeFlushes.delete(uid);
  });
  activeFlushes.set(uid, promise);
  const result = await promise;
  const remaining = (await listOfflineIntents(uid)).length;
  return { ...result, remaining };
}
