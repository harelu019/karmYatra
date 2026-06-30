import { useState, useEffect } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  query,
  orderBy,
  deleteField,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type { Promise as UserPromise, NewPromise } from '../types/promises';

// Wider update type that allows null to signal field deletion
type PromiseUpdate = Omit<Partial<UserPromise>, 'archivedAt' | 'completedAt' | 'deadline' | 'description'> & {
  archivedAt?: string | null;
  completedAt?: string | null;
  deadline?: string | null;
  description?: string | null;
};

export function usePromises() {
  const { user } = useAuth();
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
    const q = query(promisesRef, orderBy('order', 'asc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: UserPromise[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<UserPromise, 'id'>),
        }));
        // Sort by order, then createdAt
        const sorted = fetched.sort((a, b) => {
          if (a.order !== b.order) return a.order - b.order;
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });
        setPromises(sorted);
        localCache.set(uid, 'promises', sorted);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[usePromises] Firestore listener error:', err);
        setError('Failed to load promises. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const addPromise = async (newPromise: NewPromise): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const promisesRef = collection(db, 'users', uid, 'promises');
    const nextOrder = promises.length > 0 ? Math.max(...promises.map(p => p.order)) + 1 : 0;
    
    await addDoc(promisesRef, {
      ...newPromise,
      order: nextOrder,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  };

  const updatePromise = async (promiseId: string, updates: PromiseUpdate): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const promiseRef = doc(db, 'users', uid, 'promises', promiseId);
    
    const payload: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (updates.title !== undefined) payload.title = updates.title;
    if (updates.type !== undefined) payload.type = updates.type;
    if (updates.health !== undefined) payload.health = updates.health;
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.order !== undefined) payload.order = updates.order;
    
    if (updates.description !== undefined) {
      payload.description = updates.description === '' || updates.description === null ? deleteField() : updates.description;
    }
    if (updates.deadline !== undefined) {
      payload.deadline = updates.deadline === '' || updates.deadline === null ? deleteField() : updates.deadline;
    }
    if (updates.completedAt !== undefined) {
      payload.completedAt = updates.completedAt === null ? deleteField() : updates.completedAt;
    }
    if (updates.archivedAt !== undefined) {
      payload.archivedAt = updates.archivedAt === null ? deleteField() : updates.archivedAt;
    }

    await updateDoc(promiseRef, payload);
  };

  const deletePromise = async (promiseId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const promiseRef = doc(db, 'users', uid, 'promises', promiseId);
    const { deleteDoc } = await import('firebase/firestore');
    await deleteDoc(promiseRef);
  };

  const archivePromise = async (promiseId: string): Promise<void> => {
    await updatePromise(promiseId, {
      status: 'archived',
      archivedAt: new Date().toISOString(),
    });
  };

  const restorePromise = async (promiseId: string): Promise<void> => {
    await updatePromise(promiseId, {
      status: 'active',
      archivedAt: null as null,
    });
  };

  const getActivePromises = (): UserPromise[] =>
    promises.filter((p) => p.status !== 'archived');

  const getArchivedPromises = (): UserPromise[] =>
    promises.filter((p) => p.status === 'archived');

  return {
    promises,
    loading,
    error,
    addPromise,
    updatePromise,
    deletePromise,
    archivePromise,
    restorePromise,
    getActivePromises,
    getArchivedPromises,
  };
}
