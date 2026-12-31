import type { NewFocusSessionInput } from '@/hooks/useFocusSessions';
import { readActiveSession } from '@/utils/activeFocusSession';
import { collection, doc, getDocs, runTransaction, FieldPath, deleteField } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import type { ActiveFocusSession, FocusSession } from '@/types/focus';
import type { SegmentTask } from '@/types/tasks';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { getFirestoreNetworkPaused } from '@/lib/firebaseNetwork';
import { deviceStateStorage } from '@/lib/storage/deviceState';
import { getOccurrenceDate, isPartOfRecurrenceSeries } from '@/utils/taskRecurrence';
import { safeJsonParse } from '@/lib/safeJson';

export async function purgeTrashedTask(uid: string, id: string, expectedDeletedAt: string) {
  if (uid !== LOCAL_WORKSPACE_UID && ((typeof navigator !== 'undefined' && !navigator.onLine) || getFirestoreNetworkPaused())) {
    throw new Error('Reconnect before permanently deleting an account task. It remains safely in Trash on this device.');
  }
  let local: ActiveFocusSession | null = null;
  let pending: NewFocusSessionInput[] = [];
  try {
    local = readActiveSession(deviceStateStorage.getItem(`lumina:focusActiveSession:${uid}`));
    const value = safeJsonParse<NewFocusSessionInput | NewFocusSessionInput[] | null>(
      deviceStateStorage.getItem(`lumina:pendingFocusRating:${uid}`),
      { fallback: null },
    );
    pending = value ? (Array.isArray(value) ? value : [value]) : [];
  } catch { /* The workspace may be running without persistent browser storage. */ }
  if (local?.taskId === id || local?.taskWork?.some(part => part.taskId === id) ||
    pending.some(session => session.taskId === id || session.taskAttributions?.some(part => part.taskId === id))) {
    throw new Error('Finish and review the linked Focus session before permanently deleting this task.');
  }
  const taskRef = doc(db, 'users', uid, 'segmentTasks', id);
  const activeRef = doc(db, 'users', uid, 'focusActive', 'current');
  const sessions = await getDocs(collection(db, 'users', uid, 'focusSessions'));
  const linked = sessions.docs.filter(snapshot => {
    const session = snapshot.data() as FocusSession;
    return session.taskId === id || session.taskAttributions?.some(part => part.taskId === id);
  });

  await runTransaction(db, async tx => {
    const [taskDoc, activeDoc] = await Promise.all([tx.get(taskRef), tx.get(activeRef)]);
    const task = taskDoc.data() as SegmentTask | undefined;
    if (!task || task.purged) return;
    if (task.deletedAt !== expectedDeletedAt) throw new Error('The task changed. Refresh Trash and try again.');
    const active = activeDoc.data() as ActiveFocusSession | undefined;
    if (active?.taskId === id || active?.taskWork?.some(part => part.taskId === id)) {
      throw new Error('Finish the linked Focus session before permanently deleting this task.');
    }
    const seriesMember = isPartOfRecurrenceSeries(task);
    const seriesId = seriesMember ? (task.recurrenceSeriesId ?? task.recurrence?.parentSeriesId ?? id) : '';
    const seriesRootRef = seriesMember && seriesId && seriesId !== id
      ? doc(db, 'users', uid, 'segmentTasks', seriesId)
      : undefined;
    const goalRef = task.goalId ? doc(db, 'users', uid, 'goals', task.goalId) : undefined;
    const [goal, seriesRootDoc, ...currentSessions] = await Promise.all([
      goalRef ? tx.get(goalRef) : undefined,
      seriesRootRef ? tx.get(seriesRootRef) : undefined,
      ...linked.map(session => tx.get(session.ref)),
    ]);
    if (goalRef && goal?.exists()) tx.update(goalRef, new FieldPath('workHistory', `task:${id}`), deleteField());
    if (active?.focusQueue?.some(item => item.taskId === id)) {
      tx.update(activeRef, { focusQueue: active.focusQueue.filter(item => item.taskId !== id) });
    }
    for (const snapshot of currentSessions) {
      const session = snapshot?.data() as FocusSession | undefined;
      if (!snapshot || !session) continue;
      tx.update(snapshot.ref, {
        ...(session.taskId === id ? { taskId: null, taskTitle: null } : {}),
        taskAttributions: (session.taskAttributions ?? []).filter(part => part.taskId !== id),
      });
    }
    if (seriesMember) {
      const slotDate = getOccurrenceDate({ id, dateId: task.dateId, recurrenceDateId: task.recurrenceDateId });
      // Keep the slot date on the active series root so projections stay suppressed even after this tombstone ages out of hot queries.
      const seriesRoot = seriesRootDoc?.data() as SegmentTask | undefined;
      if (seriesRootRef && seriesRootDoc?.exists() && seriesRoot && !seriesRoot.purged && slotDate) {
        const mergedDates = [...new Set([...(seriesRoot.recurrencePurgedDates ?? []), slotDate])];
        tx.update(seriesRootRef, { recurrencePurgedDates: mergedDates });
      }
      // Keep only the recurrence slot so materialization cannot recreate a purged occurrence.
      tx.set(taskRef, {
        id, purged: true, title: '', status: 'dropped',
        dateId: task.dateId, createdAt: task.createdAt, deletedAt: expectedDeletedAt,
        recurrenceSeriesId: seriesId || id,
        ...(task.recurrenceDateId ? { recurrenceDateId: task.recurrenceDateId } : {}),
      });
    } else tx.delete(taskRef);
  }, { workspaceUid: uid });
}
