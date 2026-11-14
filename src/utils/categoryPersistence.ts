import {
  collection, doc, getDocs, query, runTransaction, where, writeBatch,
} from '@/lib/dataStore';
import type { Firestore } from 'firebase/firestore';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';

// Leave room below Firestore's 500-write transaction/batch limit.
const WRITE_CHUNK_SIZE = 400;

export async function persistCategoryOrder(db: Firestore, uid: string, orderedIds: string[]): Promise<void> {
  for (let offset = 0; offset < orderedIds.length; offset += WRITE_CHUNK_SIZE) {
    const batch = writeBatch(db);
    orderedIds.slice(offset, offset + WRITE_CHUNK_SIZE).forEach((id, index) => {
      batch.update(doc(db, 'users', uid, 'categories', id), { order: offset + index });
    });
    await batch.commit();
  }
}

/** A failed merge leaves the source available; retry resumes the remaining records. */
export async function persistCategoryMerge(db: Firestore, uid: string, sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return;
  const sourceRef = doc(db, 'users', uid, 'categories', sourceId);
  const targetRef = doc(db, 'users', uid, 'categories', targetId);

  // Check both categories before migrating anything, and recheck the destination
  // inside each transaction so an archived/deleted target cannot accept records.
  await runTransaction(db, async transaction => {
    const [source, target] = await Promise.all([transaction.get(sourceRef), transaction.get(targetRef)]);
    if (!source.exists()) throw new Error('The source category no longer exists.');
    if (!target.exists() || target.data().archivedAt) throw new Error('Choose an active destination category.');
  }, { workspaceUid: uid });

  for (const name of ['segmentTasks', 'focusSessions']) {
    const snapshot = await getDocs(query(collection(db, 'users', uid, name), where('categoryId', '==', sourceId)));
    // Cloud cache results can omit records. Never archive based on an offline view.
    if (uid !== LOCAL_WORKSPACE_UID && snapshot.metadata.fromCache) throw new Error('Connect to the internet before merging categories.');
    for (let offset = 0; offset < snapshot.docs.length; offset += WRITE_CHUNK_SIZE) {
      const references = snapshot.docs.slice(offset, offset + WRITE_CHUNK_SIZE).map(item => item.ref);
      await runTransaction(db, async transaction => {
        const [target, ...records] = await Promise.all([
          transaction.get(targetRef), ...references.map(reference => transaction.get(reference)),
        ]);
        if (!target.exists() || target.data().archivedAt) throw new Error('Choose an active destination category.');
        records.forEach((record, index) => {
          // A task may have been moved or deleted after the query was read.
          if (record.exists() && record.data().categoryId === sourceId) {
            transaction.update(references[index], { categoryId: targetId });
          }
        });
      }, { workspaceUid: uid });
    }
  }

  await runTransaction(db, async transaction => {
    const target = await transaction.get(targetRef);
    if (!target.exists() || target.data().archivedAt) throw new Error('Choose an active destination category.');
    transaction.update(sourceRef, { archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }, { workspaceUid: uid });
}
