import { normalizeCommitmentImages, validateCommitmentImages, type CommitmentImage } from '@/utils/commitmentImages';
import { commitPromiseHeal, commitPromiseRestore, commitPromiseStatus } from '@/utils/promiseCommands';
import { useState, useEffect } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  query,
  deleteField,
  deleteDoc,
  writeBatch,
} from '@/lib/dataStore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '../lib/localCache';
import { normalizePromiseHealLimit, promiseHealLimit, promiseHealCount, promiseBreakCount } from '@/utils/promiseHealing';
import type { Promise as UserPromise, NewPromise } from '../types/promises';

export type PromiseUpdate = Omit<Partial<UserPromise>, 'archivedAt' | 'completedAt' | 'deadline' | 'description' | 'healCount' | 'healLimit' | 'breakCount' | 'healedAt' | 'archivedStatus'> & {
  archivedAt?: string | null;
  completedAt?: string | null;
  deadline?: string | null;
  description?: string | null;
};

export function usePromises() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<UserPromise[]>(uid, 'promises') : null;

  const [promises, setPromises] = useState<UserPromise[]>(cached ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setPromises([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<UserPromise[]>(uid, 'promises');
    if (freshCached !== null) {
      setPromises(freshCached);
      setLoading(false);
    } else {
      setPromises([]);
      setLoading(true);
    }

    const promisesRef = collection(db, 'users', uid, 'promises');
    const q = query(promisesRef);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: UserPromise[] = snapshot.docs.map((docSnap) => {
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
            health: data.health || 'on-track',
            order: typeof data.order === 'number' && !isNaN(data.order) ? data.order : 0,
            wallColumn: typeof data.wallColumn === 'number' ? data.wallColumn : undefined,
            deadline: data.deadline || undefined,
            healCount: promiseHealCount(data),
            healLimit: promiseHealLimit(data),
            breakCount: promiseBreakCount(data),
            healedAt: Array.isArray(data.healedAt) ? data.healedAt.filter((value: unknown) => typeof value === 'string').slice(-32) : [],
            archivedStatus: data.archivedStatus,
            completedAt: data.completedAt || undefined,
            archivedAt: data.archivedAt || undefined,
            createdAt,
            updatedAt,
          };
        });

        // Sort by order, then createdAt
        const sorted = fetched.sort((a, b) => {
          const orderA = typeof a.order === 'number' ? a.order : 0;
          const orderB = typeof b.order === 'number' ? b.order : 0;
          if (orderA !== orderB) return orderA - orderB;
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });

        setPromises(sorted);
        localCache.set(uid, 'promises', sorted.map(({ images: _images, ...metadata }) => metadata));
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[usePromises] Firestore listener error:', err);
        setError('Failed to load promises. Please try again.');
        setLoading(false);
      }
    );

    const handleOptimistic = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string }>).detail;
      if (detail?.uid && detail.uid !== uid) return;
      const updated = localCache.get<UserPromise[]>(uid, 'promises');
      if (updated !== null) setPromises(updated);
    };
    window.addEventListener('karmyatra:promises-optimistic', handleOptimistic);

    return () => {
      unsubscribe();
      window.removeEventListener('karmyatra:promises-optimistic', handleOptimistic);
    };
  }, [uid]);

  const addPromise = async (newPromise: NewPromise): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    if (newPromise.images) validateCommitmentImages(newPromise.images);
    const promisesRef = collection(db, 'users', uid, 'promises');
    const nextOrder = promises.length > 0 
      ? Math.max(0, ...promises.map(p => (typeof p.order === 'number' && !isNaN(p.order) ? p.order : 0))) + 1 
      : 0;

    const nowISO = new Date().toISOString();
    
    // Prune undefined values
    const cleanedPromise = { ...newPromise } as Record<string, any>;
    Object.keys(cleanedPromise).forEach((key) => {
      if (cleanedPromise[key] === undefined) {
        delete cleanedPromise[key];
      }
    });

    await addDoc(promisesRef, {
      ...cleanedPromise,
      healCount: 0,
      healLimit: normalizePromiseHealLimit(settings.promiseHealLimit),
      breakCount: newPromise.status === 'broken' ? 1 : 0,
      healedAt: [],
      order: nextOrder,
      createdAt: nowISO,
      updatedAt: nowISO,
    });
  };

  const updatePromise = async (promiseId: string, updates: PromiseUpdate): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const promiseRef = doc(db, 'users', uid, 'promises', promiseId);
    
    const payload: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (updates.images !== undefined) payload.images = validateCommitmentImages(updates.images);
    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.type !== undefined) payload.type = updates.type;
    if (updates.health !== undefined) payload.health = updates.health;
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.wallColumn !== undefined) payload.wallColumn = updates.wallColumn;
    if (updates.order !== undefined) payload.order = updates.order;
    
    if (updates.description !== undefined) {
      payload.description = (!updates.description) ? deleteField() : updates.description;
    }
    if (updates.deadline !== undefined) {
      payload.deadline = (!updates.deadline) ? deleteField() : updates.deadline;
    }
    if (updates.completedAt !== undefined) {
      payload.completedAt = (!updates.completedAt) ? deleteField() : updates.completedAt;
    }
    if (updates.archivedAt !== undefined) {
      payload.archivedAt = (!updates.archivedAt) ? deleteField() : updates.archivedAt;
    }

    if (updates.status !== undefined) {
      await commitPromiseStatus(db, uid, promiseId, updates.status, payload);
    } else {
      await updateDoc(promiseRef, payload);
    }
  };

  const reorderPromises = async (orderedIds: string[], placement: { goalId: string; column: number }): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const now = new Date().toISOString();
    for (let start = 0; start < orderedIds.length; start += 450) {
      const batch = writeBatch(db);
      orderedIds.slice(start, start + 450).forEach((id, index) => {
        batch.update(doc(db, 'users', uid, 'promises', id), {
          order: start + index, updatedAt: now,
          ...(placement.goalId === id ? { wallColumn: placement.column } : {}),
        });
      });
      await batch.commit();
    }
  };

  const deletePromise = async (promiseId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const promiseRef = doc(db, 'users', uid, 'promises', promiseId);
    await deleteDoc(promiseRef);
  };

  const archivePromise = async (promiseId: string): Promise<void> => {
    await updatePromise(promiseId, {
      status: 'archived',
      archivedAt: new Date().toISOString(),
    });
  };

  const restorePromise = async (promiseId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    await commitPromiseRestore(db, uid, promiseId);
  };

  const healPromise = async (promiseId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    await commitPromiseHeal(db, uid, promiseId);
  };

  const getActivePromises = (): UserPromise[] =>
    promises.filter((p) => p.status !== 'archived');

  const getArchivedPromises = (): UserPromise[] =>
    promises.filter((p) => p.status === 'archived');

  return {
    promises,
    statusNeedsConnection: Boolean(uid && uid !== LOCAL_WORKSPACE_UID),
    loading,
    error,
    addPromise,
    updatePromise,
    deletePromise,
    archivePromise,
    restorePromise,
    healPromise,
    reorderPromises,
    getActivePromises,
    getArchivedPromises,
  };
}
