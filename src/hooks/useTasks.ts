import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDoc,
  query,
  orderBy,
  deleteField,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import { getTodayId } from './useHabits';
import type { NewSegmentTask, SegmentTask } from '../types/tasks';
import type { TimeSegment } from '../types/habits';

const FINISHED_HISTORY_LIMIT = 15;

interface TaskEdits {
  title?: string;
  /** number to set it, null to explicitly clear it, undefined/omitted to leave it untouched. */
  estimatedMinutes?: number | null;
  /** string to set notes, null or empty string to explicitly clear it, undefined to leave untouched. */
  notes?: string | null;
}

interface UseTasksReturn {
  /** All tasks loaded for the user across all dates/statuses. */
  allTasks: SegmentTask[];
  /** All tasks for a given dateId, regardless of status. */
  getTasksForDate: (dateId: string) => SegmentTask[];
  /** All tasks for a given segment, regardless of status. */
  getTasksForSegment: (segmentId: string) => SegmentTask[];
  /** Today's tasks still pending (not yet finished). */
  todayTasks: SegmentTask[];
  /** Pending tasks whose dateId is before today — the day ended before they were finished. */
  pastTasks: SegmentTask[];
  /** Tasks scheduled for a date after today, soonest first. */
  futureTasks: SegmentTask[];
  /** Most recently finished tasks across all time, newest first, capped at 15. */
  recentFinishedTasks: SegmentTask[];
  loading: boolean;
  error: string | null;
  addTask: (task: NewSegmentTask) => Promise<void>;
  editTask: (taskId: string, edits: TaskEdits) => Promise<void>;
  toggleTaskStatus: (taskId: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  /** Attaches a task to a specific segment on today's calendar, moving its dateId to today. */
  assignTaskToTodaySegment: (taskId: string, segmentId: string, segmentName: string) => Promise<void>;
}

export function useTasks(): UseTasksReturn {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<SegmentTask[]>(uid, 'segmentTasks') : null;

  const [tasks, setTasks] = useState<SegmentTask[]>(cached ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setTasks([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<SegmentTask[]>(uid, 'segmentTasks');
    if (freshCached !== null) {
      setTasks(freshCached);
      setLoading(false);
    } else {
      setTasks([]);
      setLoading(true);
    }

    const tasksRef = collection(db, 'users', uid, 'segmentTasks');
    const q = query(tasksRef, orderBy('createdAt', 'desc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: SegmentTask[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SegmentTask, 'id'>),
        }));
        setTasks(fetched);
        localCache.set(uid, 'segmentTasks', fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useTasks] Firestore listener error:', err);
        setError('Failed to load tasks. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const addTask = async (task: NewSegmentTask): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const title = task.title.trim();
    if (!title) return;
    const tasksRef = collection(db, 'users', uid, 'segmentTasks');
    await addDoc(tasksRef, {
      segmentId: task.segmentId,
      segmentName: task.segmentName,
      dateId: task.dateId,
      title,
      status: 'pending',
      createdAt: new Date().toISOString(),
      ...(typeof task.estimatedMinutes === 'number' ? { estimatedMinutes: task.estimatedMinutes } : {}),
      ...(task.linkedTemplateId
        ? { linkedTemplateId: task.linkedTemplateId, linkedTemplateName: task.linkedTemplateName ?? '', resolved: false }
        : {}),
    });
  };

  const editTask = async (taskId: string, edits: TaskEdits): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    const payload: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if (edits.title !== undefined) {
      const trimmed = edits.title.trim();
      if (!trimmed) return; // preserve existing behavior: empty title edits are ignored
      payload.title = trimmed;
    }

    if (edits.estimatedMinutes !== undefined) {
      payload.estimatedMinutes = edits.estimatedMinutes === null ? deleteField() : edits.estimatedMinutes;
    }

    if (edits.notes !== undefined) {
      payload.notes = edits.notes === null || edits.notes.trim() === '' ? deleteField() : edits.notes.trim();
    }

    await updateDoc(taskRef, payload);
  };

  const assignTaskToTodaySegment = async (
    taskId: string,
    segmentId: string,
    segmentName: string
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    await updateDoc(taskRef, {
      segmentId,
      segmentName,
      dateId: getTodayId(),
      updatedAt: new Date().toISOString(),
      // Manually assigning supersedes any pending auto-link to a future template.
      linkedTemplateId: deleteField(),
      linkedTemplateName: deleteField(),
      resolved: deleteField(),
    });
  };

  const toggleTaskStatus = async (taskId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    const nextStatus = task.status === 'finished' ? 'pending' : 'finished';
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    await updateDoc(taskRef, {
      status: nextStatus,
      updatedAt: new Date().toISOString(),
      completedAt: nextStatus === 'finished' ? new Date().toISOString() : null,
    });
  };

  const deleteTask = async (taskId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    await deleteDoc(taskRef);
  };

  const getTasksForDate = (dateId: string): SegmentTask[] =>
    tasks.filter((task) => task.dateId === dateId);

  const getTasksForSegment = (segmentId: string): SegmentTask[] =>
    tasks.filter((task) => task.segmentId === segmentId);

  const todayId = getTodayId();

  const todayTasks = useMemo(
    () => tasks.filter((task) => task.dateId === todayId),
    [tasks, todayId]
  );

  const pastTasks = useMemo(
    () => tasks.filter((task) => task.status === 'pending' && task.dateId < todayId),
    [tasks, todayId]
  );

  const futureTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.dateId > todayId)
        .sort((a, b) => a.dateId.localeCompare(b.dateId)),
    [tasks, todayId]
  );

  // ── Resolve arrived future tasks ────────────────────────────────────
  // A future task linked to a saved segment template needs to find its home
  // once its day arrives: look up that day's actual segments and, if one
  // matches the template by name, attach the task to it. If no match is
  // found the task is left as a general (unlinked) task for that day —
  // either way it's marked resolved so we don't keep re-checking it.
  useEffect(() => {
    if (!uid) return;

    const arrivedUnresolved = tasks.filter(
      (task) => task.linkedTemplateId && !task.resolved && task.dateId <= todayId
    );
    if (arrivedUnresolved.length === 0) return;

    let cancelled = false;

    (async () => {
      // Group by dateId so each day's segments are fetched once, even if
      // several linked tasks share that day.
      const byDate = new Map<string, SegmentTask[]>();
      arrivedUnresolved.forEach((task) => {
        const bucket = byDate.get(task.dateId) ?? [];
        bucket.push(task);
        byDate.set(task.dateId, bucket);
      });

      for (const [dateId, tasksForDate] of byDate) {
        if (cancelled) return;
        try {
          const dayRef = doc(db, 'users', uid, 'dailyHabits', dateId);
          const daySnap = await getDoc(dayRef);
          const rawSegments = (daySnap.exists() ? daySnap.data()?.segments : []) as
            | TimeSegment[]
            | undefined;
          // Defensive: skip any malformed segment entries (missing/non-string `name`)
          // so one bad doc can't abort resolution for the whole day's task batch.
          const daySegments = Array.isArray(rawSegments)
            ? rawSegments.filter((segment): segment is TimeSegment => typeof segment?.name === 'string')
            : [];

          for (const task of tasksForDate) {
            if (cancelled) return;
            try {
              const targetName = (task.linkedTemplateName ?? '').trim().toLowerCase();
              const match = daySegments.find((segment) => segment.name.trim().toLowerCase() === targetName);
              const taskRef = doc(db, 'users', uid, 'segmentTasks', task.id);
              await updateDoc(taskRef, {
                resolved: true,
                ...(match ? { segmentId: match.id, segmentName: match.name } : {}),
              });
            } catch (taskErr) {
              // Isolate failures per-task so one bad write doesn't stop the rest
              // of this day's batch (or other days) from resolving.
              console.error('[useTasks] Failed to resolve individual future task:', task.id, taskErr);
            }
          }
        } catch (err) {
          console.error('[useTasks] Failed to resolve future task segment link:', err);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tasks, todayId, uid]);

  const recentFinishedTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.status === 'finished')
        .sort((a, b) => {
          const aTime = new Date((a.completedAt as string) ?? (a.createdAt as string)).getTime();
          const bTime = new Date((b.completedAt as string) ?? (b.createdAt as string)).getTime();
          return bTime - aTime;
        })
        .slice(0, FINISHED_HISTORY_LIMIT),
    [tasks]
  );

  return {
    allTasks: tasks,
    getTasksForDate,
    getTasksForSegment,
    todayTasks,
    pastTasks,
    futureTasks,
    recentFinishedTasks,
    loading,
    error,
    addTask,
    editTask,
    toggleTaskStatus,
    deleteTask,
    assignTaskToTodaySegment,
  };
}
