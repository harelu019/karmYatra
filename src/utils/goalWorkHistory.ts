import { doc, FieldPath, getDoc, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { SegmentTask } from '../types/tasks';

export async function deleteTasksWithGoalTrace(uid: string, ids: string[]) {
  for (let start = 0; start < ids.length; start += 200) {
    const batch = writeBatch(db);
    for (const id of ids.slice(start, start + 200)) {
      const ref = doc(db, 'users', uid, 'segmentTasks', id);
      const snapshot = await getDoc(ref);
      if (!snapshot.exists()) continue;
      const task = snapshot.data() as SegmentTask;
      if (task.goalId) {
        const goalRef = doc(db, 'users', uid, 'goals', task.goalId);
        if ((await getDoc(goalRef)).exists()) {
          const completedAt = typeof task.completedAt === 'string' ? task.completedAt : task.completedAt?.toDate().toISOString();
          const dates = [...new Set([...(task.completionDates ?? []), ...(completedAt ? [completedAt] : [])])];
          batch.update(goalRef, new FieldPath('workHistory', `task:${id}`), { id, kind: 'task', title: task.title, notes: task.notes ?? '', completedDates: dates, deletedAt: new Date().toISOString() });
        }
      }
      batch.delete(ref);
    }
    await batch.commit();
  }
}
