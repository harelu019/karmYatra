import { useState, useEffect } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  query,
  orderBy,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type { Goal, GoalHorizon, NewGoal } from '../types/goals';
import { HORIZON_CONFIG } from '../types/goals';

interface GoalUpdate {
  title?: string;
  horizon?: GoalHorizon;
  health?: Goal['health'];
  status?: Goal['status'];
  type?: Goal['type'];
  deadline?: string | null;
  why?: string;
  metrics?: string;
  archivedAt?: string | null;
  completedAt?: string | null;
}

export function useGoals() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<Goal[]>(uid, 'goals') : null;

  const [goals, setGoals] = useState<Goal[]>(cached ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setGoals([]);
      setLoading(false);
      return;
    }

    // Seed from cache immediately on uid change (account switch handled)
    const freshCached = localCache.get<Goal[]>(uid, 'goals');
    if (freshCached !== null) {
      setGoals(freshCached);
      setLoading(false);
    } else {
      setGoals([]);
      setLoading(true);
    }

    const goalsRef = collection(db, 'users', uid, 'goals');
    const q = query(goalsRef, orderBy('createdAt', 'asc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: Goal[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<Goal, 'id'>),
        }));
        setGoals(fetched);
        localCache.set(uid, 'goals', fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useGoals] Firestore listener error:', err);
        setError('Failed to load goals. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const addGoal = async (goal: NewGoal): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const goalsRef = collection(db, 'users', uid, 'goals');
    await addDoc(goalsRef, {
      ...goal,
      createdAt: serverTimestamp(),
    });
  };

  const updateGoal = async (goalId: string, updates: GoalUpdate): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const goalRef = doc(db, 'users', uid, 'goals', goalId);
    const payload: Record<string, unknown> = {
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    if (updates.deadline === null) payload.deadline = deleteField();
    if (updates.archivedAt === null) payload.archivedAt = deleteField();
    if (updates.completedAt === null) payload.completedAt = deleteField();

    await updateDoc(goalRef, payload);
  };

  const archiveGoal = async (goalId: string): Promise<void> => {
    await updateGoal(goalId, {
      status: 'archived',
      archivedAt: new Date().toISOString(),
    });
  };

  const restoreGoal = async (goalId: string, horizon?: GoalHorizon): Promise<void> => {
    const payload: GoalUpdate = {
      status: 'active',
      archivedAt: null,
    };
    if (horizon) payload.horizon = horizon;
    await updateGoal(goalId, payload);
  };

  const getActiveGoals = (): Goal[] =>
    goals.filter((goal) => goal.status !== 'archived');

  const getActiveGoalsByHorizon = (horizon: GoalHorizon): Goal[] =>
    getActiveGoals().filter((goal) => goal.horizon === horizon);

  const getArchivedGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'archived');

  const getCheckInGoals = (): Goal[] =>
    goals.filter((goal) => goal.status !== 'archived' && goal.status !== 'completed');

  const canAddToTier = (horizon: GoalHorizon): boolean =>
    getActiveGoalsByHorizon(horizon).length < HORIZON_CONFIG[horizon].maxGoals;

  const deleteGoal = async (goalId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const goalRef = doc(db, 'users', uid, 'goals', goalId);
    const { deleteDoc } = await import('firebase/firestore');
    await deleteDoc(goalRef);
  };

  return {
    goals,
    loading,
    error,
    addGoal,
    updateGoal,
    deleteGoal,
    archiveGoal,
    restoreGoal,
    getActiveGoalsByHorizon,
    getArchivedGoals,
    getCheckInGoals,
    canAddToTier,
  };
}
