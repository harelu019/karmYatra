import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, setDoc, runTransaction } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { appendCheckInNotes } from '../src/utils/checkInNotes';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });

test('concurrent check-in appends preserve both notes and the latest journal fields', async () => {
  const app = initializeApp({ projectId: 'check-in-test', apiKey: 'test', appId: 'test' }, 'check-in-test');
  const db = getFirestore(app);
  const reference = doc(db, 'users', LOCAL_WORKSPACE_UID, 'reflections', '2030-01-02');
  try {
    await setDoc(reference, { date: '2030-01-02', wrong: 'old', good: 'win', improve: 'Original intentions', createdAt: 'created', favorite: true });
    await Promise.all([
      appendCheckInNotes(db, LOCAL_WORKSPACE_UID, '2030-01-02', [{ goalId: 'one', goalTitle: 'One', health: 'on-track', notes: 'first' }]),
      runTransaction(db, async transaction => {
        await transaction.get(reference);
        transaction.update(reference, { wrong: 'Latest journal edit', good: 'Latest win' });
      }, { workspaceUid: LOCAL_WORKSPACE_UID }),
      appendCheckInNotes(db, LOCAL_WORKSPACE_UID, '2030-01-02', [{ goalId: 'two', goalTitle: 'Two', health: 'at-risk', notes: 'second' }]),
    ]);
    const saved = (await getDoc(reference)).data()!;
    assert.equal(saved.wrong, 'Latest journal edit');
    assert.equal(saved.good, 'Latest win');
    assert.equal(saved.favorite, true);
    assert.equal(saved.createdAt, 'created');
    assert.ok(saved.improve.startsWith('Original intentions'));
    assert.equal(saved.improve.split('- One: first').length, 2);
    assert.equal(saved.improve.split('- Two: second').length, 2);
  } finally { await deleteApp(app); }
});

test('blank check-in notes create no journal; the first real note creates a complete entry', async () => {
  const app = initializeApp({ projectId: 'check-in-create', apiKey: 'test', appId: 'test' }, 'check-in-create');
  const db = getFirestore(app);
  const reference = doc(db, 'users', LOCAL_WORKSPACE_UID, 'reflections', '2030-01-03');
  try {
    await appendCheckInNotes(db, LOCAL_WORKSPACE_UID, '2030-01-03', [{ goalId: 'one', health: 'on-track', notes: '  ' }]);
    assert.equal((await getDoc(reference)).exists(), false);
    await appendCheckInNotes(db, LOCAL_WORKSPACE_UID, '2030-01-03', [{ goalId: 'one', health: 'on-track', notes: '  Keep going  ' }]);
    const saved = (await getDoc(reference)).data()!;
    assert.equal(saved.improve, 'Daily checkup notes:\n- Goal: Keep going');
    assert.equal(saved.date, '2030-01-03');
    assert.equal(saved.good, '');
    assert.equal(saved.wrong, '');
    assert.ok(saved.createdAt);
  } finally { await deleteApp(app); }
});
