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
import type { Goal, GoalHorizon, NewGoal } from '../types/goals';

export function useGoals() {
  const { user } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setGoals([]);
      setLoading(false);
      return;
    }

    const goalsRef = collection(db, 'users', user.uid, 'goals');
    const q = query(goalsRef, orderBy('createdAt', 'asc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const now = new Date();
        const allGoals = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ...data,
            createdAt:
              data.createdAt?.toDate?.()?.toISOString() ??
              new Date().toISOString(),
            updatedAt:
              data.updatedAt?.toDate?.()?.toISOString() ??
              new Date().toISOString(),
            completedAt: data.completedAt?.toDate?.()?.toISOString(),
            archivedAt: data.archivedAt?.toDate?.()?.toISOString(),
          } as Goal;
        });

        // Auto-archive: completed goals past their deadline
        allGoals.forEach((goal) => {
          if (
            goal.status === 'completed' &&
            goal.deadline &&
            new Date(goal.deadline) < now
          ) {
            updateDoc(doc(db, 'users', user.uid, 'goals', goal.id), {
              status: 'archived',
              archivedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        });

        setGoals(allGoals);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  async function addGoal(newGoal: NewGoal) {
    if (!user) throw new Error('Not authenticated');

    const tierGoals = goals.filter(
      (g) => g.horizon === newGoal.horizon && g.status !== 'archived'
    );
    const maxOrder =
      tierGoals.length > 0 ? Math.max(...tierGoals.map((g) => g.order)) : -1;

    const goalsRef = collection(db, 'users', user.uid, 'goals');
    await addDoc(goalsRef, {
      ...newGoal,
      userId: user.uid,
      order: maxOrder + 1,
      status: newGoal.status ?? 'active',
      health: newGoal.health ?? 'on-track',
      type: newGoal.type ?? 'committed',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  async function updateGoal(goalId: string, updates: Partial<Goal>) {
    if (!user) throw new Error('Not authenticated');
    const goalRef = doc(db, 'users', user.uid, 'goals', goalId);

    const firestoreUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() };
    for (const [key, value] of Object.entries(updates)) {
      firestoreUpdates[key] = value === undefined ? deleteField() : value;
    }
    await updateDoc(goalRef, firestoreUpdates);
  }

  async function archiveGoal(goalId: string) {
    await updateGoal(goalId, {
      status: 'archived',
      archivedAt: new Date().toISOString(),
    });
  }

  async function restoreGoal(goalId: string, horizon: GoalHorizon) {
    const maxCap = horizon === 'ultimate' ? 1 : 3;
    const tierGoals = goals.filter(
      (g) => g.horizon === horizon && g.status !== 'archived'
    );
    if (tierGoals.length >= maxCap) {
      throw new Error('Tier is full. Archive or complete a goal first.');
    }
    if (!user) throw new Error('Not authenticated');
    const goalRef = doc(db, 'users', user.uid, 'goals', goalId);
    await updateDoc(goalRef, {
      status: 'active',
      archivedAt: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  function getActiveGoalsByHorizon(horizon: GoalHorizon): Goal[] {
    return goals
      .filter((g) => g.horizon === horizon && g.status !== 'archived')
      .sort((a, b) => a.order - b.order);
  }

  function getArchivedGoals(): Goal[] {
    return goals
      .filter((g) => g.status === 'archived')
      .sort(
        (a, b) =>
          new Date(b.archivedAt ?? b.updatedAt).getTime() -
          new Date(a.archivedAt ?? a.updatedAt).getTime()
      );
  }

  function getCheckInGoals(): Goal[] {
    return goals.filter(
      (g) =>
        (g.horizon === 'weekly' || g.horizon === 'monthly') &&
        g.status === 'active'
    );
  }

  function canAddToTier(horizon: GoalHorizon): boolean {
    const maxCap = horizon === 'ultimate' ? 1 : 3;
    const tierGoals = goals.filter(
      (g) => g.horizon === horizon && g.status !== 'archived'
    );
    return tierGoals.length < maxCap;
  }

  return {
    goals,
    loading,
    error,
    addGoal,
    updateGoal,
    archiveGoal,
    restoreGoal,
    getActiveGoalsByHorizon,
    getArchivedGoals,
    getCheckInGoals,
    canAddToTier,
  };
}
