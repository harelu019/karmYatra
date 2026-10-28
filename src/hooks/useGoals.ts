import { useState, useEffect } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  query,
  getDocs,
  where,
  deleteField,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type { Goal, GoalHorizon, NewGoal } from '../types/goals';
import { HORIZON_CONFIG } from '../types/goals';

export interface GoalUpdate {
  title?: string;
  horizon?: GoalHorizon;
  health?: Goal['health'];
  status?: Goal['status'];
  type?: Goal['type'];
  description?: string | null;
  deadline?: string | null;
  parentGoalId?: string | null;
  currentValue?: number | null;
  targetValue?: number | null;
  progressUnit?: string | null;
  why?: string | null;
  metrics?: string | null;
  archivedAt?: string | null;
  completedAt?: string | null;
  order?: number;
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

    // Seed from cache immediately on uid change
    const freshCached = localCache.get<Goal[]>(uid, 'goals');
    if (freshCached !== null) {
      setGoals(freshCached);
      setLoading(false);
    } else {
      setGoals([]);
      setLoading(true);
    }

    const goalsRef = collection(db, 'users', uid, 'goals');
    // Query without rigid orderBy so documents missing createdAt aren't filtered out by Firestore
    const q = query(goalsRef);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: Goal[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();

          let createdAt = new Date().toISOString();
          if (data.createdAt) {
            if (typeof data.createdAt === 'string') {
              createdAt = data.createdAt;
            } else if (typeof data.createdAt?.toDate === 'function') {
              createdAt = data.createdAt.toDate().toISOString();
            } else if (data.createdAt?.seconds) {
              createdAt = new Date(data.createdAt.seconds * 1000).toISOString();
            }
          }

          let updatedAt = createdAt;
          if (data.updatedAt) {
            if (typeof data.updatedAt === 'string') {
              updatedAt = data.updatedAt;
            } else if (typeof data.updatedAt?.toDate === 'function') {
              updatedAt = data.updatedAt.toDate().toISOString();
            } else if (data.updatedAt?.seconds) {
              updatedAt = new Date(data.updatedAt.seconds * 1000).toISOString();
            }
          }

          return {
            id: docSnap.id,
            userId: uid,
            title: data.title || '',
            description: data.description || undefined,
            type: data.type || 'committed',
            status: data.status || 'active',
            health: data.health || 'on-track',
            horizon: data.horizon || 'weekly',
            deadline: data.deadline || undefined,
            parentGoalId: data.parentGoalId || undefined,
            currentValue: typeof data.currentValue === 'number' && Number.isFinite(data.currentValue) ? data.currentValue : undefined,
            targetValue: typeof data.targetValue === 'number' && Number.isFinite(data.targetValue) ? data.targetValue : undefined,
            progressUnit: typeof data.progressUnit === 'string' ? data.progressUnit : undefined,
            order: typeof data.order === 'number' && !isNaN(data.order) ? data.order : 0,
            completedAt: data.completedAt || undefined,
            archivedAt: data.archivedAt || undefined,
            checkInNotes: Array.isArray(data.checkInNotes) ? data.checkInNotes : undefined,
            createdAt,
            updatedAt,
          };
        });

        // Sort by createdAt ascending
        const sorted = fetched.sort((a, b) => {
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });

        setGoals(sorted);
        localCache.set(uid, 'goals', sorted);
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
    
    // Prune undefined values to prevent Firestore validation crashes
    const cleanedGoal = { ...goal } as Record<string, any>;
    Object.keys(cleanedGoal).forEach((key) => {
      if (cleanedGoal[key] === undefined) {
        delete cleanedGoal[key];
      }
    });

    const nowISO = new Date().toISOString();
    const nextOrder = goals.length > 0
      ? Math.max(0, ...goals.map(g => (typeof g.order === 'number' && !isNaN(g.order) ? g.order : 0))) + 1
      : 0;

    await addDoc(goalsRef, {
      ...cleanedGoal,
      order: nextOrder,
      createdAt: nowISO,
      updatedAt: nowISO,
    });
  };

  const updateGoal = async (goalId: string, updates: GoalUpdate): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const goalRef = doc(db, 'users', uid, 'goals', goalId);
    
    const payload: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.horizon !== undefined) payload.horizon = updates.horizon;
    if (updates.health !== undefined) payload.health = updates.health;
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.type !== undefined) payload.type = updates.type;
    if (updates.order !== undefined) payload.order = updates.order;
    
    if (updates.description !== undefined) {
      payload.description = (!updates.description) ? deleteField() : updates.description;
    }
    if (updates.deadline !== undefined) {
      payload.deadline = (!updates.deadline) ? deleteField() : updates.deadline;
    }
    if (updates.parentGoalId !== undefined) {
      payload.parentGoalId = (!updates.parentGoalId) ? deleteField() : updates.parentGoalId;
    }
    if (updates.currentValue !== undefined) {
      payload.currentValue = updates.currentValue === null ? deleteField() : updates.currentValue;
    }
    if (updates.targetValue !== undefined) {
      payload.targetValue = updates.targetValue === null ? deleteField() : updates.targetValue;
    }
    if (updates.progressUnit !== undefined) {
      payload.progressUnit = (!updates.progressUnit) ? deleteField() : updates.progressUnit.trim();
    }
    if (updates.why !== undefined) {
      payload.why = (!updates.why) ? deleteField() : updates.why;
    }
    if (updates.metrics !== undefined) {
      payload.metrics = (!updates.metrics) ? deleteField() : updates.metrics;
    }
    if (updates.archivedAt !== undefined) {
      payload.archivedAt = (!updates.archivedAt) ? deleteField() : updates.archivedAt;
    }
    if (updates.completedAt !== undefined) {
      payload.completedAt = (!updates.completedAt) ? deleteField() : updates.completedAt;
    }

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
      completedAt: null,
      health: 'on-track',
    };
    if (horizon) payload.horizon = horizon;
    await updateGoal(goalId, payload);
  };

  const getActiveGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'active');

  const getActiveGoalsByHorizon = (horizon: GoalHorizon): Goal[] =>
    getActiveGoals().filter((goal) => goal.horizon === horizon);

  // Archived + completed goals both appear in the Archive section
  const getArchivedGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'archived' || goal.status === 'completed');

  const getCheckInGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'active');

  const getWishlistGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'wishlist');

  const canAddToTier = (horizon: GoalHorizon): boolean =>
    getActiveGoalsByHorizon(horizon).length < HORIZON_CONFIG[horizon].maxGoals;

  const deleteGoal = async (goalId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const now = new Date().toISOString();
    const linkedTasks = await getDocs(query(collection(db, 'users', uid, 'segmentTasks'), where('goalId', '==', goalId)));
    const operations: Array<
      | { kind: 'update'; ref: DocumentReference; data: Record<string, unknown> }
      | { kind: 'delete'; ref: DocumentReference }
    > = [
      ...goals.filter((goal) => goal.parentGoalId === goalId).map((childGoal) => ({
        kind: 'update' as const,
        ref: doc(db, 'users', uid, 'goals', childGoal.id),
        data: { parentGoalId: deleteField(), updatedAt: now },
      })),
      ...linkedTasks.docs.map((task) => ({
        kind: 'update' as const,
        ref: task.ref,
        data: { goalId: deleteField(), updatedAt: now },
      })),
      { kind: 'delete' as const, ref: doc(db, 'users', uid, 'goals', goalId) },
    ];

    // Keep each Firestore batch below the 500-write service limit.
    for (let start = 0; start < operations.length; start += 450) {
      const batch = writeBatch(db);
      operations.slice(start, start + 450).forEach((operation) => {
        if (operation.kind === 'delete') batch.delete(operation.ref);
        else batch.update(operation.ref, operation.data);
      });
      await batch.commit();
    }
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
    getWishlistGoals,
    canAddToTier,
  };
}
