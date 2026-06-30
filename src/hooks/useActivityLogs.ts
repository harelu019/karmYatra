import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';

export type ActivityType = 'focus_session' | 'habit_check' | 'discipline_score';

export interface ActivityLog {
  id: string;
  userId: string;
  type: ActivityType;
  date: string;       // yyyy-MM-dd
  createdAt: string;  // ISO timestamp
  
  // For type = 'focus_session'
  durationMinutes?: number;
  focusRating?: number;  // 1-10
  distractions?: number; // count
  subject?: string;      // 'Math' | 'Physics' | 'Chemistry'
  topic?: string;
  
  // For type = 'habit_check'
  habitId?: string;
  habitName?: string;
  
  // For type = 'discipline_score'
  score?: number;      // 0-100
}

export function useActivityLogs() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<ActivityLog[]>(uid, 'activityLogs') : null;

  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(cached ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setActivityLogs([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<ActivityLog[]>(uid, 'activityLogs');
    if (freshCached !== null) {
      setActivityLogs(freshCached);
      setLoading(false);
    } else {
      setActivityLogs([]);
      setLoading(true);
    }

    const activityLogsRef = collection(db, 'users', uid, 'activityLogs');
    // Sort primarily by date (for chronological streaks) and then by createdAt
    const q = query(activityLogsRef, orderBy('date', 'desc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: ActivityLog[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<ActivityLog, 'id'>),
        }));
        
        // Cache the activity logs
        setActivityLogs(fetched);
        localCache.set(uid, 'activityLogs', fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useActivityLogs] Firestore listener error:', err);
        setError('Failed to load activity logs.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const addActivityLog = useCallback(async (
    newLog: Omit<ActivityLog, 'id' | 'userId' | 'createdAt'>
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const activityLogsRef = collection(db, 'users', uid, 'activityLogs');
    await addDoc(activityLogsRef, {
      ...newLog,
      userId: uid,
      createdAt: new Date().toISOString(),
    });
  }, [uid]);

  const deleteActivityLog = useCallback(async (logId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const logRef = doc(db, 'users', uid, 'activityLogs', logId);
    await deleteDoc(logRef);
  }, [uid]);

  const clearAllActivityLogs = useCallback(async (): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const activityLogsRef = collection(db, 'users', uid, 'activityLogs');
    const snapshot = await getDocs(activityLogsRef);
    const batch = writeBatch(db);
    snapshot.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    await batch.commit();
  }, [uid]);

  return {
    activityLogs,
    loading,
    error,
    addActivityLog,
    deleteActivityLog,
    clearAllActivityLogs,
  };
}
