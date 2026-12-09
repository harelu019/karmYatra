import {
  collection, deleteDoc, doc, getDocs, query, runTransaction, where, writeBatch,
} from '@/lib/dataStore';
import type { Firestore } from 'firebase/firestore';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '@/lib/localCache';
import { getFirestoreNetworkPaused, isTransientNetworkError } from '@/lib/firebaseNetwork';
import { enqueueOfflineIntent } from '@/lib/offlineIntentQueue';
import type { Category } from '@/types/categories';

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

async function queueCategoryMergeOffline(uid: string, sourceId: string, targetId: string) {
  const cached = localCache.get<Category[]>(uid, 'categories');
  const source = cached?.find((item) => item.id === sourceId);
  const target = cached?.find((item) => item.id === targetId);
  if (cached && (!source || !target || target.archivedAt)) {
    throw new Error(!source ? 'The source category no longer exists.' : 'Choose an active destination category.');
  }
  await enqueueOfflineIntent({
    uid,
    kind: 'categoryMerge',
    label: `Merge category "${source?.name || 'Source'}" into "${target?.name || 'Target'}"`,
    payload: { sourceId, targetId },
  });
}

/** A failed merge leaves the source available; retry resumes the remaining records. */
export async function persistCategoryMerge(
  db: Firestore,
  uid: string,
  sourceId: string,
  targetId: string,
  options?: { bypassOfflineQueue?: boolean },
): Promise<void> {
  if (sourceId === targetId) return;

  const isCloudOffline =
    uid !== LOCAL_WORKSPACE_UID
    && ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused());

  if (isCloudOffline && !options?.bypassOfflineQueue) {
    await queueCategoryMergeOffline(uid, sourceId, targetId);
    return;
  }

  const sourceRef = doc(db, 'users', uid, 'categories', sourceId);
  const targetRef = doc(db, 'users', uid, 'categories', targetId);

  try {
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
      if (uid !== LOCAL_WORKSPACE_UID && snapshot.metadata.fromCache) {
        if (!options?.bypassOfflineQueue) {
          await queueCategoryMergeOffline(uid, sourceId, targetId);
          return;
        }
        throw new Error('Connect to the internet before merging categories.');
      }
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
  } catch (error) {
    if (!options?.bypassOfflineQueue && uid !== LOCAL_WORKSPACE_UID && isTransientNetworkError(error)) {
      await queueCategoryMergeOffline(uid, sourceId, targetId);
      return;
    }
    throw error;
  }
}

/** Unassigns a category from linked tasks, focus sessions, and habits before archiving it. */
export async function persistCategoryUnassignAndArchive(
  db: Firestore,
  uid: string,
  sourceId: string,
): Promise<void> {
  const sourceRef = doc(db, 'users', uid, 'categories', sourceId);
  for (const name of ['segmentTasks', 'focusSessions', 'habits']) {
    const snapshot = await getDocs(query(collection(db, 'users', uid, name), where('categoryId', '==', sourceId)));
    if (uid !== LOCAL_WORKSPACE_UID && snapshot.metadata.fromCache) {
      throw new Error('Connect to the internet before archiving categories.');
    }
    for (let offset = 0; offset < snapshot.docs.length; offset += WRITE_CHUNK_SIZE) {
      const batch = writeBatch(db);
      snapshot.docs.slice(offset, offset + WRITE_CHUNK_SIZE).forEach((item) => {
        batch.update(item.ref, {
          categoryId: null,
          ...(name === 'focusSessions' ? { subject: null } : {}),
        });
      });
      await batch.commit();
    }
  }
  const nowIso = new Date().toISOString();
  await writeBatch(db).update(sourceRef, { archivedAt: nowIso, updatedAt: nowIso }).commit();
}

/**
 * Permanently removes a category document after moving all linked tasks, focus
 * sessions, and habits to `targetCategoryId` (or unassigning them when omitted).
 */
export async function persistCategoryDelete(
  db: Firestore,
  uid: string,
  sourceId: string,
  options?: { targetCategoryId?: string | null },
): Promise<void> {
  const rawTarget = options?.targetCategoryId?.trim() || null;
  const targetId = rawTarget && rawTarget !== sourceId ? rawTarget : null;
  const sourceRef = doc(db, 'users', uid, 'categories', sourceId);
  const targetRef = targetId ? doc(db, 'users', uid, 'categories', targetId) : null;

  let targetName: string | null = null;
  if (targetRef) {
    await runTransaction(db, async transaction => {
      const targetSnap = await transaction.get(targetRef);
      if (!targetSnap.exists() || targetSnap.data().archivedAt) {
        throw new Error('Choose an active destination category.');
      }
      const rawName = targetSnap.data().name;
      targetName = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : null;
    }, { workspaceUid: uid });
  }

  for (const name of ['segmentTasks', 'focusSessions', 'habits']) {
    const snapshot = await getDocs(query(collection(db, 'users', uid, name), where('categoryId', '==', sourceId)));
    if (uid !== LOCAL_WORKSPACE_UID && snapshot.metadata.fromCache) {
      throw new Error('Connect to the internet before deleting categories.');
    }
    for (let offset = 0; offset < snapshot.docs.length; offset += WRITE_CHUNK_SIZE) {
      const references = snapshot.docs.slice(offset, offset + WRITE_CHUNK_SIZE).map(item => item.ref);
      if (targetRef && targetId) {
        await runTransaction(db, async transaction => {
          const [targetSnap, ...records] = await Promise.all([
            transaction.get(targetRef),
            ...references.map(reference => transaction.get(reference)),
          ]);
          if (!targetSnap.exists() || targetSnap.data().archivedAt) {
            throw new Error('Choose an active destination category.');
          }
          records.forEach((record, index) => {
            if (record.exists() && record.data().categoryId === sourceId) {
              transaction.update(references[index], {
                categoryId: targetId,
                ...(name === 'focusSessions' && targetName ? { subject: targetName } : {}),
              });
            }
          });
        }, { workspaceUid: uid });
      } else {
        const batch = writeBatch(db);
        references.forEach(ref => {
          batch.update(ref, {
            categoryId: null,
            ...(name === 'focusSessions' ? { subject: null } : {}),
          });
        });
        await batch.commit();
      }
    }
  }

  if (targetRef) {
    await runTransaction(db, async transaction => {
      const targetSnap = await transaction.get(targetRef);
      if (!targetSnap.exists() || targetSnap.data().archivedAt) {
        throw new Error('Choose an active destination category.');
      }
      transaction.delete(sourceRef);
    }, { workspaceUid: uid });
  } else {
    await deleteDoc(sourceRef);
  }
}

