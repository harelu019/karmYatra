import 'fake-indexeddb/auto';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, setDoc, updateDoc } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { commitChallengeIntent } from '../src/utils/challengeIntentReplay';
import { optimisticIntentPayload, projectOfflineIntents } from '../src/utils/offlineIntentProjection';
import type { OfflineIntentRecord } from '../src/lib/offlineIntentQueue';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const app = initializeApp({ projectId: 'challenge-intents', apiKey: 'test' }, 'challenge-intents');
const db = getFirestore(app);
after(() => deleteApp(app));
const before = { id: 'challenge', title: 'Practice', notes: '', pinned: true, dateId: '2026-11-24', status: 'open', createdAt: '2026-11-24T10:00:00Z', updatedAt: '2026-11-24T10:00:00Z' };
const ref = doc(db, 'users', LOCAL_WORKSPACE_UID, 'dayChallenges', before.id);
const intent = (id: string, kind: OfflineIntentRecord['kind'], payload: Record<string, unknown>): OfflineIntentRecord => ({ id, kind, uid: LOCAL_WORKSPACE_UID, label: id, createdAt: '2026-11-24T11:00:00Z', updatedAt: '2026-11-24T11:00:00Z', state: 'pending', attempts: 0, payload: { challengeId: before.id, ...payload } });

test('move then outcome and text edits replay in order and acknowledgements do not repeat mutations', async () => {
  await setDoc(ref, before);
  const moved = { ...before, dateId: '2026-11-25' };
  const completed = { ...moved, status: 'met' };
  const commands = [
    intent('move', 'challengeReschedule', { fromDateId: before.dateId, toDateId: moved.dateId, patch: { dateId: moved.dateId }, ...optimisticIntentPayload(before, moved) }),
    intent('complete', 'challengePatch', { patch: { status: 'met' }, ...optimisticIntentPayload(moved, completed) }),
    intent('edit', 'challengePatch', { patch: { title: 'Practice daily' }, ...optimisticIntentPayload(completed, { ...completed, title: 'Practice daily' }) }),
  ];
  const projected = projectOfflineIntents([before], commands, 'challenge');
  assert.equal(projected[0].status, 'met');
  assert.equal(projected[0].dateId, moved.dateId);
  for (const command of commands) await commitChallengeIntent(db, command);
  await commitChallengeIntent(db, commands[2]);
  const saved = (await getDoc(ref)).data()!;
  assert.equal(saved.dateId, moved.dateId);
  assert.equal(saved.status, 'met');
  assert.equal(saved.title, 'Practice daily');
});

test('queued text edits preserve unrelated remote fields and retain conflicting writes for review', async () => {
  await setDoc(ref, before);
  await updateDoc(ref, { notes: 'Other device note' });
  await commitChallengeIntent(db, intent('text', 'challengePatch', { patch: { title: 'New title' }, ...optimisticIntentPayload(before, { ...before, title: 'New title' }) }));
  assert.equal((await getDoc(ref)).data()?.notes, 'Other device note');
  await assert.rejects(commitChallengeIntent(db, intent('stale-title', 'challengePatch', { patch: { title: 'Stale title' }, ...optimisticIntentPayload(before, { ...before, title: 'Stale title' }) })), /changed after your action/);
});

test('delete after move is projected immediately and replays idempotently', async () => {
  await setDoc(ref, before);
  const deletion = intent('delete', 'challengeDelete', { optimisticBefore: before, optimisticDeleted: true });
  assert.deepEqual(projectOfflineIntents([before], [deletion], 'challenge', true), []);
  await commitChallengeIntent(db, deletion);
  await commitChallengeIntent(db, deletion);
  assert.equal((await getDoc(ref)).exists(), false);
  assert.deepEqual(projectOfflineIntents([], [{ ...deletion, state: 'failed' }], 'challenge', true), [before]);
});
