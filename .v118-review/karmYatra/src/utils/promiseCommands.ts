import type { Firestore } from 'firebase/firestore';
import { deleteField, doc, runTransaction, type ApplicationTransaction } from '@/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '@/lib/localCache';
import { getFirestoreNetworkPaused, isTransientNetworkError } from '@/lib/firebaseNetwork';
import { enqueueOfflineIntent } from '@/lib/offlineIntentQueue';
import { promiseBreakCount, promiseHealUpdate, promiseStatusUpdate } from './promiseHealing';
import type { Promise as UserPromise } from '@/types/promises';
import { validatePromiseIntentReplay, type PromiseReplayIntent } from './promiseIntentReplay';
import { optimisticIntentPayload } from './offlineIntentProjection';

export interface PromiseCommandOptions {
  bypassOfflineQueue?: boolean;
  replayIntent?: PromiseReplayIntent;
}

function isCloudOffline(workspaceUid: string): boolean {
  return (
    workspaceUid !== LOCAL_WORKSPACE_UID
    && ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused())
  );
}

export function assertPromiseStatusConnection(workspaceUid: string) {
  if (isCloudOffline(workspaceUid)) {
    throw Object.assign(new Error('This promise is not available offline. Load it with an internet connection and try again.'), { code: 'unavailable' });
  }
}

function notifyOptimisticPromises(workspaceUid: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('karmyatra:promises-optimistic', { detail: { uid: workspaceUid } }));
}

function readCachedPromise(workspaceUid: string, promiseId: string): { list: UserPromise[]; index: number; item: UserPromise } | null {
  const list = localCache.get<UserPromise[]>(workspaceUid, 'promises');
  if (!Array.isArray(list)) return null;
  const index = list.findIndex((item) => item.id === promiseId);
  if (index === -1) return null;
  return { list, index, item: list[index] };
}

function writeCachedPromise(workspaceUid: string, list: UserPromise[], index: number, updated: UserPromise) {
  const next = [...list];
  next[index] = updated;
  localCache.set(workspaceUid, 'promises', next);
  notifyOptimisticPromises(workspaceUid);
}

async function lifecycleTransaction(
  database: Firestore,
  workspaceUid: string,
  update: (transaction: ApplicationTransaction) => Promise<void>,
) {
  assertPromiseStatusConnection(workspaceUid);
  try {
    await runTransaction(database, update, { workspaceUid, maxAttempts: 3 });
  } catch (failure) {
    const code = failure && typeof failure === 'object' && 'code' in failure ? String(failure.code) : '';
    if (workspaceUid !== LOCAL_WORKSPACE_UID && (['unavailable', 'deadline-exceeded'].includes(code) || isTransientNetworkError(failure))) {
      throw Object.assign(new Error('The server could not confirm this promise change. Check your connection and try again.'), {
        code: code || 'unavailable', cause: failure,
      });
    }
    throw failure;
  }
}

/** Re-read the promise's fixed lifetime budget inside the storage transaction. */
export async function commitPromiseHeal(
  database: Firestore,
  workspaceUid: string,
  promiseId: string,
  options?: PromiseCommandOptions,
) {
  if (!options?.bypassOfflineQueue && workspaceUid !== LOCAL_WORKSPACE_UID && (isCloudOffline(workspaceUid) || readCachedPromise(workspaceUid, promiseId))) {
    const cached = readCachedPromise(workspaceUid, promiseId);
    if (!cached) assertPromiseStatusConnection(workspaceUid);
    const now = new Date().toISOString();
    const healPatch = promiseHealUpdate(cached!.item as unknown as Record<string, unknown>, now);
    const updated: UserPromise = { ...cached!.item, ...healPatch } as UserPromise;
    delete updated.archivedAt;
    delete updated.archivedStatus;
    delete updated.completedAt;
    await enqueueOfflineIntent({
      uid: workspaceUid,
      kind: 'promiseHeal',
      label: `Heal promise "${cached!.item.title || 'Commitment'}"`,
      payload: { promiseId, commandAt: now, ...optimisticIntentPayload(cached!.item, updated) },
    });
    writeCachedPromise(workspaceUid, cached!.list, cached!.index, updated);
    return;
  }

  const reference = doc(database, 'users', workspaceUid, 'promises', promiseId);
  try {
    await lifecycleTransaction(database, workspaceUid, async transaction => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists()) throw new Error('This promise no longer exists.');
      if (validatePromiseIntentReplay(snapshot.data(), options?.replayIntent) === 'already-saved') return;
      transaction.update(reference, {
        ...promiseHealUpdate(snapshot.data(), options?.replayIntent?.createdAt ?? new Date().toISOString()),
        ...(options?.replayIntent ? { lastPromiseIntentId: options.replayIntent.id } : {}),
        archivedAt: deleteField(), archivedStatus: deleteField(), completedAt: deleteField(),
      });
    });
  } catch (error) {
    if (!options?.bypassOfflineQueue && isTransientNetworkError(error)) {
      const cached = readCachedPromise(workspaceUid, promiseId);
      if (cached) {
        const now = new Date().toISOString();
        const healPatch = promiseHealUpdate(cached.item as unknown as Record<string, unknown>, now);
        const updated: UserPromise = { ...cached.item, ...healPatch } as UserPromise;
        delete updated.archivedAt;
        delete updated.archivedStatus;
        delete updated.completedAt;
        await enqueueOfflineIntent({
          uid: workspaceUid,
          kind: 'promiseHeal',
          label: `Heal promise "${cached.item.title || 'Commitment'}"`,
          payload: { promiseId, commandAt: now, ...optimisticIntentPayload(cached.item, updated) },
        });
        writeCachedPromise(workspaceUid, cached.list, cached.index, updated);
        return;
      }
    }
    throw error;
  }
}

export function cleanSerializableUpdates(updates: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined || ['healCount', 'healLimit', 'healedAt', 'breakCount'].includes(key)) continue;
    // Strip Firestore FieldValue sentinels (e.g. deleteField()); represent deletions as null for replay.
    if (value && typeof value === 'object' && '_methodName' in value) {
      safe[key] = null;
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

/** All status writes share the live guard so stale edits cannot bypass a break. */
export async function commitPromiseStatus(
  database: Firestore,
  workspaceUid: string,
  promiseId: string,
  status: UserPromise['status'],
  updates: Record<string, unknown> = {},
  options?: PromiseCommandOptions,
) {
  const queueOffline = async (cached: NonNullable<ReturnType<typeof readCachedPromise>>) => {
    const now = new Date().toISOString();
    const statusPatch = promiseStatusUpdate(cached.item as unknown as Record<string, unknown>, status, now);
    const serializable = cleanSerializableUpdates(updates);
    const updated: UserPromise = { ...cached.item, updatedAt: now };
    for (const [key, value] of Object.entries({ ...serializable, ...statusPatch })) {
      if (value === null) delete (updated as unknown as Record<string, unknown>)[key];
      else if (value !== undefined) (updated as unknown as Record<string, unknown>)[key] = value;
    }
    await enqueueOfflineIntent({
      uid: workspaceUid,
      kind: 'promiseStatus',
      label: `Update promise "${cached.item.title || 'Commitment'}"`,
      payload: { promiseId, commandAt: now, status, updates: serializable, ...optimisticIntentPayload(cached.item, updated) },
    });
    writeCachedPromise(workspaceUid, cached.list, cached.index, updated);
  };

  if (!options?.bypassOfflineQueue && workspaceUid !== LOCAL_WORKSPACE_UID && (isCloudOffline(workspaceUid) || readCachedPromise(workspaceUid, promiseId))) {
    const cached = readCachedPromise(workspaceUid, promiseId);
    if (!cached) assertPromiseStatusConnection(workspaceUid);
    await queueOffline(cached!);
    return;
  }

  const reference = doc(database, 'users', workspaceUid, 'promises', promiseId);
  try {
    await lifecycleTransaction(database, workspaceUid, async transaction => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists()) throw new Error('This promise no longer exists.');
      if (validatePromiseIntentReplay(snapshot.data(), options?.replayIntent, Object.keys(cleanSerializableUpdates(updates))) === 'already-saved') return;
      const now = options?.replayIntent?.createdAt ?? new Date().toISOString();
      const payload: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(updates)) {
        payload[key] = value === null ? deleteField() : value;
      }
      payload.updatedAt = now;
      if (options?.replayIntent) payload.lastPromiseIntentId = options.replayIntent.id;
      delete payload.healCount;
      delete payload.healLimit;
      delete payload.healedAt;
      delete payload.breakCount;
      for (const [key, value] of Object.entries(promiseStatusUpdate(snapshot.data(), status, now))) {
        if (value !== undefined) payload[key] = value === null ? deleteField() : value;
      }
      transaction.update(reference, payload);
    });
  } catch (error) {
    if (!options?.bypassOfflineQueue && isTransientNetworkError(error)) {
      const cached = readCachedPromise(workspaceUid, promiseId);
      if (cached) {
        await queueOffline(cached);
        return;
      }
    }
    throw error;
  }
}

/** Archive restores preserve broken/completed state and never reset the lifetime budget. */
export async function commitPromiseRestore(
  database: Firestore,
  workspaceUid: string,
  promiseId: string,
  options?: PromiseCommandOptions,
) {
  const applyRestoreOptimistic = (current: UserPromise): UserPromise => {
    if (current.status !== 'archived') throw new Error('This promise is no longer archived.');
    const status = current.archivedStatus === 'broken' ? 'broken' : current.archivedStatus === 'completed' ? 'completed' : 'active';
    const next: UserPromise = {
      ...current,
      status,
      breakCount: promiseBreakCount(current as unknown as Record<string, unknown>),
      health: status === 'completed' ? 'completed' : status === 'broken' ? 'off-track' : current.health === 'completed' ? 'on-track' : current.health || 'on-track',
      updatedAt: new Date().toISOString(),
    };
    delete next.archivedAt;
    delete next.archivedStatus;
    return next;
  };

  if (!options?.bypassOfflineQueue && workspaceUid !== LOCAL_WORKSPACE_UID && (isCloudOffline(workspaceUid) || readCachedPromise(workspaceUid, promiseId))) {
    const cached = readCachedPromise(workspaceUid, promiseId);
    if (!cached) assertPromiseStatusConnection(workspaceUid);
    const restored = applyRestoreOptimistic(cached!.item);
    await enqueueOfflineIntent({
      uid: workspaceUid,
      kind: 'promiseRestore',
      label: `Restore promise "${cached!.item.title || 'Commitment'}"`,
      payload: { promiseId, commandAt: restored.updatedAt, ...optimisticIntentPayload(cached!.item, restored) },
    });
    writeCachedPromise(workspaceUid, cached!.list, cached!.index, restored);
    return;
  }

  const reference = doc(database, 'users', workspaceUid, 'promises', promiseId);
  try {
    await lifecycleTransaction(database, workspaceUid, async transaction => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists()) throw new Error('This promise no longer exists.');
      const current = snapshot.data();
      if (validatePromiseIntentReplay(current, options?.replayIntent) === 'already-saved') return;
      if (current.status !== 'archived') throw new Error('This promise is no longer archived.');
      const status = current.archivedStatus === 'broken' ? 'broken' : current.archivedStatus === 'completed' ? 'completed' : 'active';
      transaction.update(reference, {
        status,
        breakCount: promiseBreakCount(current),
        health: status === 'completed' ? 'completed' : status === 'broken' ? 'off-track' : current.health === 'completed' ? 'on-track' : current.health || 'on-track',
        archivedAt: deleteField(), archivedStatus: deleteField(), updatedAt: options?.replayIntent?.createdAt ?? new Date().toISOString(),
        ...(options?.replayIntent ? { lastPromiseIntentId: options.replayIntent.id } : {}),
      });
    });
  } catch (error) {
    if (!options?.bypassOfflineQueue && isTransientNetworkError(error)) {
      const cached = readCachedPromise(workspaceUid, promiseId);
      if (cached) {
        const restored = applyRestoreOptimistic(cached.item);
        await enqueueOfflineIntent({
          uid: workspaceUid,
          kind: 'promiseRestore',
          label: `Restore promise "${cached.item.title || 'Commitment'}"`,
          payload: { promiseId, commandAt: restored.updatedAt, ...optimisticIntentPayload(cached.item, restored) },
        });
        writeCachedPromise(workspaceUid, cached.list, cached.index, restored);
        return;
      }
    }
    throw error;
  }
}
