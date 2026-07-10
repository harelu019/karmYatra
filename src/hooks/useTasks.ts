import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import { getTodayId } from './useHabits';
import type { NewSegmentTask, SegmentTask } from '../types/tasks';

const FINISHED_HISTORY_LIMIT = 15;

interface UseTasksReturn {
  /** All tasks for a given dateId, regardless of status. */
  getTasksForDate: (dateId: string) => SegmentTask[];
  /** All tasks for a given segment, regardless of status. */
  getTasksForSegment: (segmentId: string) => SegmentTask[];
  /** Today's tasks still pending (not yet finished). */
  todayTasks: SegmentTask[];
  /** Pending tasks whose dateId is before today — the day ended before they were finished. */
  pastTasks: SegmentTask[];
  /** Most recently finished tasks across all time, newest first, capped at 15. */
  recentFinishedTasks: SegmentTask[];
  loading: boolean;
  error: string | null;
  addTask: (task: NewSegmentTask) => Promise<void>;
  editTask: (taskId: string, title: string) => Promise<void>;
  toggleTaskStatus: (taskId: string) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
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
    });
  };

  const editTask = async (taskId: string, title: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const trimmed = title.trim();
    if (!trimmed) return;
    const taskRef = doc(db, 'users', uid, 'segmentTasks', taskId);
    await updateDoc(taskRef, {
      title: trimmed,
      updatedAt: new Date().toISOString(),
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
    getTasksForDate,
    getTasksForSegment,
    todayTasks,
    pastTasks,
    recentFinishedTasks,
    loading,
    error,
    addTask,
    editTask,
    toggleTaskStatus,
    deleteTask,
  };
}
