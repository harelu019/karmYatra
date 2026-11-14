import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, setDoc, onSnapshot, getCloudReadHealth } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });

test('joining a populated local subscription settles read health and unsubscribe stops cached delivery', async () => {
  const app = initializeApp({ projectId: 'local-health-test', apiKey: 'test', appId: 'test' }, 'local-health-test');
  const reference = doc(getFirestore(app), 'users', LOCAL_WORKSPACE_UID, 'tests', 'cached-health');
  const cleanup: Array<() => void> = [];
  try {
    await setDoc(reference, { title: 'Local record' });
    await new Promise<void>(resolve => { cleanup.push(onSnapshot(reference, () => resolve())); });
    assert.equal(getCloudReadHealth().pendingLocalReads, 0);
    await new Promise<void>(resolve => { cleanup.push(onSnapshot(reference, () => resolve())); });
    assert.equal(getCloudReadHealth().pendingLocalReads, 0);
    let called = false;
    const unsubscribe = onSnapshot(reference, () => { called = true; });
    assert.equal(getCloudReadHealth().pendingLocalReads, 1);
    unsubscribe();
    await Promise.resolve();
    assert.equal(called, false);
    assert.equal(getCloudReadHealth().pendingLocalReads, 0);
  } finally {
    cleanup.forEach(unsubscribe => unsubscribe());
    await deleteApp(app);
  }
});
