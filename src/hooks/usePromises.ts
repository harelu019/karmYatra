import { normalizeCommitmentImages, validateCommitmentImages, type CommitmentImage } from '@/utils/commitmentImages';
import { cleanSerializableUpdates, commitPromiseHeal, commitPromiseRestore, commitPromiseStatus } from '@/utils/promiseCommands';
import { useState, useEffect, useMemo } from 'react';
import { useOfflineIntentRecords } from './useOfflineIntentRecords';
import { matchingIntents, optimisticIntentPayload, projectOfflineIntents } from '@/utils/offlineIntentProjection';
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
import { enqueueOfflineIntent, listOfflineIntents } from '@/lib/offlineIntentQueue';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '../lib/localCache';
import { reportNonFatal } from '@/lib/diagnostics';
import { normalizePromiseHealLimit, promiseHealLimit, promiseHealCount, promiseBreakCount } from '@/utils/promiseHealing';
import type { Promise as UserPromise, NewPromise } from '../types/promises';

export type PromiseUpdate = Omit<Partial<UserPromise>, 'archivedAt' | 'completedAt' | 'deadline' | 'description' | 'healCount' | 'healLimit' | 'breakCount' | 'healedAt' | 'archivedStatus'> & {
  archivedAt?: string | null;
  completedAt?: string | null;
  deadline?: string | null;
  description?: string | null;
};

export function usePromises(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;
  const { user } = useAuth();
  const { settings } = useSettings();
  const uid = user?.uid ?? '';

  const cached = enabled && uid ? localCache.get<UserPromise[]>(uid, 'promises') : null;

  const [promises, setPromises] = useState<UserPromise[]>(() => cached ?? []);
  const [baseUid, setBaseUid] = useState(uid);
  const [loading, setLoading] = useState(enabled && cached === null);
  const [error, setError] = useState<string | null>(null);
  const [snapshotUid, setSnapshotUid] = useState('');
  const queued = useOfflineIntentRecords(enabled ? uid : undefined);
  const visiblePromises = useMemo(() => enabled && baseUid === uid ? projectOfflineIntents(promises, queued.items, 'promise', snapshotUid !== uid) : [], [enabled, promises, queued.items, snapshotUid, uid, baseUid]);
  const promiseIntents = matchingIntents(queued.items, 'promise');
  const pendingChanges = promiseIntents.filter(item => item.state !== 'failed').length;
  const failedChanges = promiseIntents.filter(item => item.state === 'failed');

  useEffect(() => {
    if (enabled && uid && baseUid === uid && !loading) localCache.set(uid, 'promises', visiblePromises.map(({ images: _images, ...metadata }) => metadata));
  }, [enabled, uid, baseUid, loading, visiblePromises]);

  useEffect(() => {
    setBaseUid(uid);
    if (!enabled) {
      setPromises([]);
      setSnapshotUid('');
      setLoading(false);
      setError(null);
      return;
    }
    if (!uid) {
      setPromises([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<UserPromise[]>(uid, 'promises');
    setSnapshotUid('');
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
        setSnapshotUid(uid);
        setLoading(false);
        setError(null);
      },
      (err) => {
        reportNonFatal('usePromises.listener', err);
        setError('Failed to load promises. Please try again.');
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [uid, enabled]);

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

  const queueAfterLifecycle = async (promiseId: string, updates?: Record<string, unknown>): Promise<boolean> => {
    if (uid === LOCAL_WORKSPACE_UID) return false;
    const intents = (await listOfflineIntents(uid)).filter(intent => intent.kind.startsWith('promise') && intent.payload.promiseId === promiseId);
    if (!intents.length) return false;
    if (intents.some(intent => intent.state === 'failed')) throw new Error('Review this promise’s queued conflict in Sync status before editing it again.');
    const cachedPromises = localCache.get<UserPromise[]>(uid, 'promises') ?? visiblePromises;
    const current = projectOfflineIntents(cachedPromises, intents, 'promise', true).find(item => item.id === promiseId);
    if (!current) throw new Error('This promise is not available on this device. Reopen it before editing.');
    const patch = updates ? cleanSerializableUpdates(updates) : undefined;
    const next = patch ? { ...current, updatedAt: new Date().toISOString() } : undefined;
    if (next && patch) for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete (next as unknown as Record<string, unknown>)[key];
      else (next as unknown as Record<string, unknown>)[key] = value;
    }
    await enqueueOfflineIntent({ uid, kind: patch ? 'promisePatch' : 'promiseDelete', label: `${patch ? 'Edit' : 'Delete'} promise "${current.title}"`,
      payload: { promiseId, ...(patch ? { updates: patch, ...optimisticIntentPayload(current, next!) } : { optimisticBefore: current, optimisticDeleted: true }) },
    });
    localCache.set(uid, 'promises', [...cachedPromises.filter(item => item.id !== promiseId), ...(next ? [next] : [])]);
    return true;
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
      if (await queueAfterLifecycle(promiseId, payload)) return;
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
    if (await queueAfterLifecycle(promiseId)) return;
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
    visiblePromises.filter((p) => p.status !== 'archived');

  const getArchivedPromises = (): UserPromise[] =>
    visiblePromises.filter((p) => p.status === 'archived');

  return {
    promises: visiblePromises,
    pendingChanges,
    queuedChangeErrors: [...(queued.error ? [queued.error] : []), ...failedChanges.map(item => `${item.label}: ${item.lastError || 'This change needs review in Sync status.'}`)],
    statusNeedsConnection: Boolean(uid && uid !== LOCAL_WORKSPACE_UID),
    loading: enabled && loading,
    error: enabled ? error : null,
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
