import type { Firestore } from 'firebase/firestore';
import { arrayRemove, collection, deleteField, doc, getDocs, query, where, writeBatch, type DocumentReference } from '@/lib/dataStore';

/** Discover links from storage so deletion works before the goal wall has hydrated.
 * Delete the parent in the final batch, allowing an interrupted cleanup to be retried. */
export async function deleteGoalAndUnlink(database: Firestore, uid: string, goalId: string) {
  const goals = collection(database, 'users', uid, 'goals');
  const [children, tasks, events] = await Promise.all([
    getDocs(query(goals, where('parentGoalId', '==', goalId))),
    getDocs(query(collection(database, 'users', uid, 'segmentTasks'), where('goalId', '==', goalId))),
    getDocs(query(collection(database, 'users', uid, 'calendarEvents'), where('goalIds', 'array-contains', goalId))),
  ]);
  const now = new Date().toISOString();
  const links: {ref: DocumentReference; fields: Record<string,unknown>}[] = [
    ...children.docs.map(child => ({ref:child.ref, fields:{parentGoalId:deleteField(), updatedAt:now}})),
    ...tasks.docs.map(task => ({ref:task.ref, fields:{goalId:deleteField(), updatedAt:now}})),
    ...events.docs.map(event => ({ref:event.ref, fields:{goalIds:arrayRemove(goalId)}})),
  ];
  const batchSize = 449;
  // Even a goal without links needs a final delete.
  for (let start = 0; start < Math.max(1, links.length); start += batchSize) {
    const batch = writeBatch(database);
    for (const link of links.slice(start, start + batchSize)) batch.update(link.ref, link.fields);
    if (start + batchSize >= links.length) batch.delete(doc(goals, goalId));
    await batch.commit();
  }
}
