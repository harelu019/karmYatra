import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { collection, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { persistCategoryMerge, persistCategoryOrder } from '../src/utils/categoryPersistence';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });

test('category migration handles more than one Firestore batch and archives only after success', async (t) => {
  const app = initializeApp({ projectId: 'category-test', apiKey: 'test', appId: 'test' }, 'category-test');
  const db = getFirestore(app);
  const category = (id: string) => doc(db, 'users', LOCAL_WORKSPACE_UID, 'categories', id);
  try {
    await setDoc(category('large-source'), { name: 'Source', archivedAt: null });
    await setDoc(category('large-target'), { name: 'Target', archivedAt: null });
    for (let offset = 0; offset < 901; offset += 300) {
      const batch = writeBatch(db);
      for (let index = offset; index < Math.min(offset + 300, 901); index++) {
        batch.set(doc(db, 'users', LOCAL_WORKSPACE_UID, 'segmentTasks', `large-task-${index}`), { categoryId: 'large-source', title: `Task ${index}` });
      }
      await batch.commit();
    }
    await setDoc(doc(db, 'users', LOCAL_WORKSPACE_UID, 'focusSessions', 'large-session'), { categoryId: 'large-source', duration: 30 });
    const writesByTransaction = new Map<IDBTransaction, number>();
    const originalPut = IDBObjectStore.prototype.put;
    const put = t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      writesByTransaction.set(this.transaction, (writesByTransaction.get(this.transaction) ?? 0) + 1);
      return originalPut.call(this, value, key);
    });
    await persistCategoryMerge(db, LOCAL_WORKSPACE_UID, 'large-source', 'large-target');
    put.mock.restore();
    assert.ok(Math.max(...writesByTransaction.values()) <= 400, 'migration transactions must stay below Firestore write limits');
    assert.ok((await getDoc(category('large-source'))).data()!.archivedAt);
    const moved = await getDocs(query(collection(db, 'users', LOCAL_WORKSPACE_UID, 'segmentTasks'), where('categoryId', '==', 'large-target')));
    assert.equal(moved.size, 901);
    assert.equal((await getDoc(doc(db, 'users', LOCAL_WORKSPACE_UID, 'focusSessions', 'large-session'))).data()!.categoryId, 'large-target');
    assert.equal(moved.docs[0].data().title.startsWith('Task '), true);
  } finally { await deleteApp(app); }
});

test('a failed session migration leaves the source active and retry completes remaining references', async (t) => {
  const app = initializeApp({ projectId: 'category-retry', apiKey: 'test', appId: 'test' }, 'category-retry');
  const db = getFirestore(app);
  const category = (id: string) => doc(db, 'users', LOCAL_WORKSPACE_UID, 'categories', id);
  const task = doc(db, 'users', LOCAL_WORKSPACE_UID, 'segmentTasks', 'retry-task');
  const session = doc(db, 'users', LOCAL_WORKSPACE_UID, 'focusSessions', 'retry-session');
  try {
    await setDoc(category('retry-source'), { archivedAt: null });
    await setDoc(category('retry-target'), { archivedAt: null });
    await setDoc(task, { categoryId: 'retry-source' });
    await setDoc(session, { categoryId: 'retry-source' });
    const originalPut = IDBObjectStore.prototype.put;
    const put = t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, value: { path?: string; data?: { categoryId?: string } }, key?: IDBValidKey) {
      if (value.path === session.path && value.data?.categoryId === 'retry-target') throw new Error('Disk write failed');
      return originalPut.call(this, value, key);
    });
    await assert.rejects(persistCategoryMerge(db, LOCAL_WORKSPACE_UID, 'retry-source', 'retry-target'), /Disk write failed/);
    put.mock.restore();
    assert.equal((await getDoc(category('retry-source'))).data()!.archivedAt, null);
    assert.equal((await getDoc(task)).data()!.categoryId, 'retry-target');
    assert.equal((await getDoc(session)).data()!.categoryId, 'retry-source');
    await persistCategoryMerge(db, LOCAL_WORKSPACE_UID, 'retry-source', 'retry-target');
    assert.ok((await getDoc(category('retry-source'))).data()!.archivedAt);
    assert.equal((await getDoc(session)).data()!.categoryId, 'retry-target');
  } finally { await deleteApp(app); }
});

test('invalid merge targets reject before modifying source references', async () => {
  const app = initializeApp({ projectId: 'category-invalid', apiKey: 'test', appId: 'test' }, 'category-invalid');
  const db = getFirestore(app);
  const category = (id: string) => doc(db, 'users', LOCAL_WORKSPACE_UID, 'categories', id);
  try {
    await setDoc(category('invalid-source'), { archivedAt: null });
    await assert.rejects(persistCategoryMerge(db, LOCAL_WORKSPACE_UID, 'invalid-source', 'missing-target'), /active destination/);
    await setDoc(category('archived-target'), { archivedAt: 'yesterday' });
    await assert.rejects(persistCategoryMerge(db, LOCAL_WORKSPACE_UID, 'invalid-source', 'archived-target'), /active destination/);
    assert.equal((await getDoc(category('invalid-source'))).data()!.archivedAt, null);
    await assert.rejects(persistCategoryOrder(db, LOCAL_WORKSPACE_UID, ['invalid-source', 'missing-category']));
    assert.equal((await getDoc(category('invalid-source'))).data()!.order, undefined, 'a failed order batch must not partially publish');
  } finally { await deleteApp(app); }
});
