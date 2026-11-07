import { normalizeCommitmentImages, validateCommitmentImages, type CommitmentImage } from '@/utils/commitmentImages';
import { createContext, createElement, useContext, type ReactNode } from "react";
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
  arrayRemove,
  type DocumentReference,
} from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type { Goal, GoalTerm, NewGoal } from '../types/goals';
import { normalizeGoalHealth, termFromHorizon } from '../types/goals';

export interface GoalUpdate {
  images?: CommitmentImage[];
  title?: string;
  term?: GoalTerm;
  showInHeader?: boolean;
  showInKaalchakra?: boolean;
  kaalchakraPinnedAt?: string | null;
  wallColumn?: number;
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

function normalizeCachedGoals(cached: Goal[] | null): Goal[] | null {
  if (!cached) return null;
  return cached.map((goal) => ({
    ...goal,
    term: goal.term === 'short' || goal.term === 'long' ? goal.term : termFromHorizon(goal.horizon),
    health: normalizeGoalHealth(goal.health),
    showInHeader: goal.showInHeader === true,
    showInKaalchakra: goal.showInKaalchakra === true,
  })).sort((a, b) => (Number.isFinite(a.order) ? a.order : 0) - (Number.isFinite(b.order) ? b.order : 0) || a.createdAt.localeCompare(b.createdAt));
}

function useGoalsState() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? normalizeCachedGoals(localCache.get<Goal[]>(uid, 'goals')) : null;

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
    const freshCached = normalizeCachedGoals(localCache.get<Goal[]>(uid, 'goals'));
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
            images: normalizeCommitmentImages(data.images),
            type: data.type || 'committed',
            status: data.status || 'active',
            health: normalizeGoalHealth(data.health),
            horizon: data.horizon || 'weekly',
            term: data.term === 'short' || data.term === 'long' ? data.term : termFromHorizon(data.horizon),
            showInHeader: data.showInHeader === true,
            showInKaalchakra: data.showInKaalchakra === true,
            kaalchakraPinnedAt: typeof data.kaalchakraPinnedAt === "string" ? data.kaalchakraPinnedAt : undefined,
            wallColumn: typeof data.wallColumn === 'number' ? data.wallColumn : undefined,
            workHistory: data.workHistory ?? undefined,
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

        // Saved wall position, with creation time as a stable fallback for older goals.
        const sorted = fetched.sort((a, b) => {
          return a.order - b.order || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });

        setGoals(sorted);
        localCache.set(uid, 'goals', sorted.map(({ images: _images, ...metadata }) => metadata));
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
    if (goal.images) validateCommitmentImages(goal.images);
    const goalsRef = collection(db, 'users', uid, 'goals');
    
    // Prune undefined values to prevent Firestore validation crashes
    const cleanedGoal = { ...goal } as Record<string, any>;
    Object.keys(cleanedGoal).forEach((key) => {
      if (cleanedGoal[key] === undefined) {
        delete cleanedGoal[key];
      }
    });

    const nowISO = new Date().toISOString();
    const nextOrder = goals.reduce((max, item) => Math.max(max, Number.isFinite(item.order) ? item.order : 0), -1) + 1;

    await addDoc(goalsRef, {
      ...cleanedGoal,
      horizon: goal.term === 'long' ? 'ultimate' : 'weekly',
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

    if (updates.images !== undefined) payload.images = validateCommitmentImages(updates.images);
    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.term !== undefined) {
      payload.term = updates.term;
      payload.horizon = updates.term === 'long' ? 'ultimate' : 'weekly';
    }
    if (updates.showInKaalchakra !== undefined) payload.showInKaalchakra = updates.showInKaalchakra;
    if (updates.kaalchakraPinnedAt !== undefined) payload.kaalchakraPinnedAt = updates.kaalchakraPinnedAt || deleteField();
    if (updates.showInHeader !== undefined) payload.showInHeader = updates.showInHeader;
    if (updates.wallColumn !== undefined) payload.wallColumn = updates.wallColumn;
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

  const restoreGoal = async (goalId: string): Promise<void> => {
    const payload: GoalUpdate = {
      status: 'active',
      archivedAt: null,
      completedAt: null,
      health: 'on-track',
    };
    await updateGoal(goalId, payload);
  };

  // Archived goals have their own section; completed goals form the wall's foundation.
  const getArchivedGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'archived');

  const getCompletedGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'completed');

  const getCheckInGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'active');

  const getWishlistGoals = (): Goal[] =>
    goals.filter((goal) => goal.status === 'wishlist');

  const reorderGoals = async (orderedIds: string[], placement?: { goalId: string; column: number }): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const now = new Date().toISOString();
    for (let start = 0; start < orderedIds.length; start += 450) {
      const batch = writeBatch(db);
      orderedIds.slice(start, start + 450).forEach((id, index) => {
        batch.update(doc(db, 'users', uid, 'goals', id), { order: start + index, updatedAt: now, ...(placement?.goalId === id ? { wallColumn: placement.column } : {}) });
      });
      await batch.commit();
    }
  };

  const deleteGoal = async (goalId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const now = new Date().toISOString();
    const [linkedTasks, linkedEvents] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'segmentTasks'), where('goalId', '==', goalId))),
      getDocs(query(collection(db, 'users', uid, 'calendarEvents'), where('goalIds', 'array-contains', goalId))),
    ]);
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
      ...linkedEvents.docs.map(event => ({ kind: 'update' as const, ref: event.ref, data: { goalIds: arrayRemove(goalId) } })),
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
    getArchivedGoals,
    getCompletedGoals,
    getCheckInGoals,
    getWishlistGoals,
    reorderGoals,
  };
}

const GoalsContext = createContext<ReturnType<typeof useGoalsState> | null>(null);
export function GoalsProvider({ children }: { children: ReactNode }) {
  const value = useGoalsState();
  return createElement(GoalsContext.Provider, { value }, children);
}
export function useGoals() {
  const value = useContext(GoalsContext);
  if (!value) throw new Error("useGoals requires GoalsProvider");
  return value;
}
