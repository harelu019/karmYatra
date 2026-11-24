import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, setDoc } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { resetPromisePIN } from '../src/utils/resetPromisePIN';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
test('device PIN reset deletes promises and security together without touching other workspace data', async () => {
  const app = initializeApp({ projectId: 'reset-pin', apiKey: 'test' }, 'reset-pin');
  const db = getFirestore(app);
  const ref = (collection: string, id: string) => doc(db, 'users', LOCAL_WORKSPACE_UID, collection, id);
  try {
    await setDoc(ref('promises', 'one'), { title: 'Commitment' });
    await setDoc(ref('userSettings', 'security'), { pinHash: 'hash' });
    await setDoc(ref('reflections', 'today'), { improve: 'Keep notes' });
    await assert.rejects(resetPromisePIN(db, LOCAL_WORKSPACE_UID, () => false), /workspace changed/);
    assert.equal((await getDoc(ref('promises', 'one'))).exists(), true);
    await resetPromisePIN(db, LOCAL_WORKSPACE_UID, () => true);
    assert.equal((await getDoc(ref('promises', 'one'))).exists(), false);
    assert.equal((await getDoc(ref('userSettings', 'security'))).exists(), false);
    assert.equal((await getDoc(ref('reflections', 'today'))).data()?.improve, 'Keep notes');
    await assert.rejects(resetPromisePIN(db, 'cloud', () => true), /Connect to the internet/);
  } finally { await deleteApp(app); }
});
