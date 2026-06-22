// ─── useGoals Hook ─────────────────────────────────────────────────
// Real-time Firestore CRUD for Goal Stack feature
//
// ⚠️  IMPORTANT: Adjust the firebase import path on line 12 to match
//     your project. Common paths:
//       - '@/lib/firebase'
//       - '../lib/firebase'
//       - '../firebase'
//       - '../firebase/config'

import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
} from 'firebase/firestore';
import { getAuth, onAuthStateChanged, User } from 'firebase/auth';
import { db } from '@/lib/firebase'; // 👈 adjust this path to your firebase init file
import type { Goal, NewGoal, GoalUpdate } from '../types/goals';

interface UseGoalsReturn {
  goals: Goal[];
  loading: boolean;
  error: string | null;
  addGoal: (goal: NewGoal) => Promise<void>;
  updateGoal: (goalId: string, updates: GoalUpdate) => Promise<void>;
  deleteGoal: (goalId: string) => Promise<void>;
}

export function useGoals(): UseGoalsReturn {
  const [user, setUser] = useState<User | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── Sync auth state ──────────────────────────────────────────────
  useEffect(() => {
    const auth = getAuth();
    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        setGoals([]);
        setLoading(false);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // ── Real-time goals listener ─────────────────────────────────────
  useEffect(() => {
    if (!user) return;

    setLoading(true);
    const goalsRef = collection(db, 'users', user.uid, 'goals');
    const q = query(goalsRef, orderBy('createdAt', 'asc'));

    const unsubscribeSnapshot = onSnapshot(
      q,
      (snapshot) => {
        const fetched: Goal[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<Goal, 'id'>),
        }));
        setGoals(fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useGoals] Firestore listener error:', err);
        setError('Failed to load goals. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribeSnapshot();
  }, [user]);

  // ── CRUD Operations ──────────────────────────────────────────────

  const addGoal = useCallback(
    async (goal: NewGoal) => {
      if (!user) throw new Error('User not authenticated');
      if (goals.length >= 3) throw new Error('Maximum 3 goals allowed');

      const goalsRef = collection(db, 'users', user.uid, 'goals');
      await addDoc(goalsRef, {
        ...goal,
        createdAt: new Date().toISOString(),
      });
    },
    [user, goals.length]
  );

  const updateGoal = useCallback(
    async (goalId: string, updates: GoalUpdate) => {
      if (!user) throw new Error('User not authenticated');
      const goalRef = doc(db, 'users', user.uid, 'goals', goalId);
      await updateDoc(goalRef, updates as Record<string, unknown>);
    },
    [user]
  );

  const deleteGoal = useCallback(
    async (goalId: string) => {
      if (!user) throw new Error('User not authenticated');
      const goalRef = doc(db, 'users', user.uid, 'goals', goalId);
      await deleteDoc(goalRef);
    },
    [user]
  );

  return { goals, loading, error, addGoal, updateGoal, deleteGoal };
}
