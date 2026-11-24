import type { Firestore } from 'firebase/firestore';
import { doc, runTransaction } from '@/lib/dataStore';
import type { OfflineIntentRecord } from '@/lib/offlineIntentQueue';

/** Protect only touched fields; a move/outcome also depends on the reviewed day. */
export function validateChallengeIntentReplay(current: Record<string, unknown> | undefined, intent: OfflineIntentRecord): 'apply' | 'already-saved' {
  if (!current) {
    if (intent.kind === 'challengeDelete') return 'already-saved';
    throw new Error('This challenge no longer exists.');
  }
  if (current.lastChallengeIntentId === intent.id) return 'already-saved';
  if (intent.kind === 'challengeReschedule') {
    if (current.dateId !== intent.payload.fromDateId || current.status !== 'open') {
      throw new Error('This challenge changed after your action was saved on this device. Review its latest date and outcome in Sync status.');
    }
    return 'apply';
  }
  const before = intent.payload.optimisticBefore as Record<string, unknown> | undefined;
  const patch = intent.payload.patch as Record<string, unknown> | undefined;
  const keys = intent.kind === 'challengeDelete'
    ? ['dateId', 'status', 'title', 'notes', 'pinned']
    : [...Object.keys(patch ?? {}).filter(key => key !== 'updatedAt'), ...(patch?.status !== undefined ? ['dateId'] : [])];
  if (before && keys.some(key => JSON.stringify(current[key] ?? null) !== JSON.stringify(before[key] ?? null))) {
    throw new Error('This challenge changed after your action was saved on this device. Review its latest date and outcome in Sync status.');
  }
  return 'apply';
}

export async function commitChallengeIntent(database: Firestore, intent: OfflineIntentRecord): Promise<void> {
  const reference = doc(database, 'users', intent.uid, 'dayChallenges', String(intent.payload.challengeId || ''));
  const optimistic = intent.payload.optimisticPatch as Record<string, unknown> | undefined;
  const updatedAt = typeof intent.payload.commandAt === 'string' ? intent.payload.commandAt : typeof optimistic?.updatedAt === 'string' ? optimistic.updatedAt : intent.createdAt;
  await runTransaction(database, async transaction => {
    const snapshot = await transaction.get(reference);
    if (validateChallengeIntentReplay(snapshot.exists() ? snapshot.data() : undefined, intent) === 'already-saved') return;
    if (intent.kind === 'challengeDelete') transaction.delete(reference);
    else transaction.update(reference, { ...(intent.payload.patch as Record<string, unknown>), updatedAt, lastChallengeIntentId: intent.id });
  }, { workspaceUid: intent.uid });
}
