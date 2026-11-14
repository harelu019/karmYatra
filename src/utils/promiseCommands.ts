import type { Firestore } from 'firebase/firestore';
import { deleteField, doc, runTransaction, type ApplicationTransaction } from '@/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { promiseBreakCount, promiseHealUpdate, promiseStatusUpdate } from './promiseHealing';
import type { Promise as UserPromise } from '@/types/promises';

export function assertPromiseStatusConnection(workspaceUid: string) {
  if (workspaceUid !== LOCAL_WORKSPACE_UID && typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Cloud promise status changes and healing need an internet connection. Reconnect and try again.');
  }
}

async function lifecycleTransaction(database: Firestore, workspaceUid: string, update: (transaction: ApplicationTransaction) => Promise<void>) {
  assertPromiseStatusConnection(workspaceUid);
  try {
    await runTransaction(database, update, { workspaceUid, maxAttempts: 3 });
  } catch (failure) {
    const code = failure && typeof failure === 'object' && 'code' in failure ? String(failure.code) : '';
    if (workspaceUid !== LOCAL_WORKSPACE_UID && ['unavailable', 'deadline-exceeded'].includes(code)) {
      throw new Error('The server could not confirm this promise change. Check your connection and try again.');
    }
    throw failure;
  }
}

/** Re-read the promise's fixed lifetime budget inside the storage transaction. */
export async function commitPromiseHeal(database: Firestore, workspaceUid: string, promiseId: string) {
  const reference = doc(database, 'users', workspaceUid, 'promises', promiseId);
  await lifecycleTransaction(database, workspaceUid, async transaction => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error('This promise no longer exists.');
    transaction.update(reference, {
      ...promiseHealUpdate(snapshot.data(), new Date().toISOString()),
      archivedAt: deleteField(), archivedStatus: deleteField(), completedAt: deleteField(),
    });
  });
}

/** All status writes share the live guard so stale edits cannot bypass a break. */
export async function commitPromiseStatus(database: Firestore, workspaceUid: string, promiseId: string, status: UserPromise['status'], updates: Record<string, unknown> = {}) {
  const reference = doc(database, 'users', workspaceUid, 'promises', promiseId);
  await lifecycleTransaction(database, workspaceUid, async transaction => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error('This promise no longer exists.');
    const now = new Date().toISOString();
    const payload: Record<string, unknown> = { ...updates, updatedAt: now };
    delete payload.healCount;
    delete payload.healLimit;
    delete payload.healedAt;
    delete payload.breakCount;
    for (const [key, value] of Object.entries(promiseStatusUpdate(snapshot.data(), status, now))) {
      if (value !== undefined) payload[key] = value === null ? deleteField() : value;
    }
    transaction.update(reference, payload);
  });
}

/** Archive restores preserve broken/completed state and never reset the lifetime budget. */
export async function commitPromiseRestore(database: Firestore, workspaceUid: string, promiseId: string) {
  const reference = doc(database, 'users', workspaceUid, 'promises', promiseId);
  await lifecycleTransaction(database, workspaceUid, async transaction => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error('This promise no longer exists.');
    const current = snapshot.data();
    if (current.status !== 'archived') throw new Error('This promise is no longer archived.');
    const status = current.archivedStatus === 'broken' ? 'broken' : current.archivedStatus === 'completed' ? 'completed' : 'active';
    transaction.update(reference, {
      status,
      breakCount: promiseBreakCount(current),
      health: status === 'completed' ? 'completed' : status === 'broken' ? 'off-track' : current.health === 'completed' ? 'on-track' : current.health || 'on-track',
      archivedAt: deleteField(), archivedStatus: deleteField(), updatedAt: new Date().toISOString(),
    });
  });
}
