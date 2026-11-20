import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { collection, deleteDoc, doc, onSnapshot, query, runTransaction, setDoc, updateDoc, where } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '@/lib/localCache';
import { getFirestoreNetworkPaused, isTransientNetworkError } from '@/lib/firebaseNetwork';
import { enqueueOfflineIntent } from '@/lib/offlineIntentQueue';
import { toast } from '@/lib/toast';
import {
  createDayChallenge, DAY_CHALLENGES_COLLECTION, editChallengeText, readDayChallenge, rescheduleChallenge,
  type ChallengeStatus, type ChallengeText, type DayChallenge,
} from '@/utils/dayChallenges';

interface ChallengeResults {
  challenges: DayChallenge[];
  loading: boolean;
  error: boolean;
}

const emptyChallenges: DayChallenge[] = [];

function notifyChallengeCacheUpdate(uid: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('karmyatra:day-challenges-updated', { detail: { uid } }));
}

function readCachedRange(uid: string, startDateId: string, endDateId: string): DayChallenge[] {
  const all = localCache.get<DayChallenge[]>(uid, 'dayChallenges');
  if (!Array.isArray(all)) return emptyChallenges;
  return all
    .filter((item) => item.dateId >= startDateId && item.dateId <= endDateId)
    .sort((a, b) => b.dateId.localeCompare(a.dateId) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function mergeCachedChallenges(uid: string, startDateId: string, endDateId: string, incoming: DayChallenge[]) {
  const existing = localCache.get<DayChallenge[]>(uid, 'dayChallenges') ?? [];
  const outsideRange = existing.filter((item) => item.dateId < startDateId || item.dateId > endDateId);
  localCache.set(uid, 'dayChallenges', [...outsideRange, ...incoming]);
}

/** Subscribe to one day or a bounded history view, using only the dateId index. */
export function useDayChallenges(startDateId: string, endDateId = startDateId, enabled = true) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [retry, setRetry] = useState(0);
  const key = uid && enabled ? `${uid}:${startDateId}:${endDateId}:${retry}` : '';
  const [results, setResults] = useState<(ChallengeResults & { key: string }) | null>(() => {
    if (!uid || !key) return null;
    const cached = localCache.get<DayChallenge[]>(uid, 'dayChallenges');
    if (cached === null) return null;
    return { key, challenges: readCachedRange(uid, startDateId, endDateId), loading: false, error: false };
  });

  useEffect(() => {
    if (!uid || !key) return;
    const cached = localCache.get<DayChallenge[]>(uid, 'dayChallenges');
    if (cached !== null) {
      setResults({ key, challenges: readCachedRange(uid, startDateId, endDateId), loading: false, error: false });
    }
    const source = collection(db, 'users', uid, DAY_CHALLENGES_COLLECTION);
    const range = startDateId === endDateId
      ? query(source, where('dateId', '==', startDateId))
      : query(source, where('dateId', '>=', startDateId), where('dateId', '<=', endDateId));
    let active = true;
    const stop = onSnapshot(range, snapshot => {
      if (!active) return;
      const challenges = snapshot.docs.flatMap(item => {
        const challenge = readDayChallenge(item.id, item.data());
        return challenge ? [challenge] : [];
      }).sort((a, b) => b.dateId.localeCompare(a.dateId) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      mergeCachedChallenges(uid, startDateId, endDateId, challenges);
      setResults({ key, challenges, loading: false, error: false });
    }, () => {
      if (active) setResults(previous => ({ key, challenges: previous?.key === key ? previous.challenges : readCachedRange(uid, startDateId, endDateId), loading: false, error: true }));
    });
    const handleCacheUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string }>).detail;
      if (!active || (detail?.uid && detail.uid !== uid)) return;
      setResults({ key, challenges: readCachedRange(uid, startDateId, endDateId), loading: false, error: false });
    };
    window.addEventListener('karmyatra:day-challenges-updated', handleCacheUpdate);
    return () => {
      active = false;
      stop();
      window.removeEventListener('karmyatra:day-challenges-updated', handleCacheUpdate);
    };
  }, [uid, key, startDateId, endDateId]);

  const current = results?.key === key ? results : undefined;
  return { challenges: current?.challenges ?? emptyChallenges, loading: Boolean(key) && !current, error: current?.error ?? false, reload: () => setRetry(attempt => attempt + 1) };
}

export function useChallengeActions() {
  const { user } = useAuth();
  const uid = user?.uid;

  const challengesRef = () => {
    if (!uid) throw new Error('Open your workspace before editing challenges.');
    return collection(db, 'users', uid, DAY_CHALLENGES_COLLECTION);
  };

  const waitForWrite = async (write: Promise<void>) => {
    if (uid !== LOCAL_WORKSPACE_UID && ((typeof navigator !== 'undefined' && !navigator.onLine) || getFirestoreNetworkPaused())) {
      // Firestore queues these document mutations in its persistent cache.
      void write.catch(() => toast.error('Could not sync a challenge change.', { id: 'challenge-sync-error' }));
      return;
    }
    await write;
  };

  const create = (data: Omit<DayChallenge, 'id'>) => waitForWrite(setDoc(doc(challengesRef()), data));
  const add = async (dateId: string, draft: ChallengeText) => create(createDayChallenge(dateId, draft, new Date().toISOString()));

  const patch = async (id: string, fields: Partial<ChallengeText & Pick<DayChallenge, 'pinned' | 'status'>>) => {
    if (!Object.keys(fields).length) return;
    await waitForWrite(updateDoc(doc(challengesRef(), id), { ...fields, updatedAt: new Date().toISOString() }));
  };

  return {
    add,
    edit: async (challenge: DayChallenge, draft: ChallengeText) => patch(challenge.id, editChallengeText(challenge, draft)),
    pin: (id: string, pinned: boolean) => patch(id, { pinned }),
    setStatus: (id: string, status: ChallengeStatus) => patch(id, { status }),
    reschedule: async (challenge: DayChallenge, dateId: string) => {
      const now = new Date().toISOString();
      const operation = rescheduleChallenge(challenge, dateId, now);
      if (operation.kind === 'repeat') return create(operation.fields);

      const queueRescheduleOffline = async () => {
        if (!uid) throw new Error('Open your workspace before editing challenges.');
        if (challenge.status !== 'open') {
          throw new Error('This challenge changed. Review its latest date and outcome before moving it.');
        }
        const existing = localCache.get<DayChallenge[]>(uid, 'dayChallenges') ?? [];
        const updatedList = existing.map((item) =>
          item.id === challenge.id ? ({ ...item, ...operation.fields, updatedAt: now } as DayChallenge) : item,
        );
        localCache.set(uid, 'dayChallenges', updatedList);
        notifyChallengeCacheUpdate(uid);
        await enqueueOfflineIntent({
          uid,
          kind: 'challengeReschedule',
          label: `Move challenge "${challenge.title || 'Challenge'}" to ${dateId}`,
          payload: {
            challengeId: challenge.id,
            fromDateId: challenge.dateId,
            toDateId: dateId,
            patch: operation.fields as unknown as Record<string, unknown>,
          },
        });
      };

      if (uid && uid !== LOCAL_WORKSPACE_UID && ((typeof navigator !== 'undefined' && !navigator.onLine) || getFirestoreNetworkPaused())) {
        await queueRescheduleOffline();
        return;
      }

      const reference = doc(challengesRef(), challenge.id);
      try {
        await runTransaction(db, async transaction => {
          const current = (await transaction.get(reference)).data();
          if (current?.dateId !== challenge.dateId || current.status !== 'open') {
            throw new Error('This challenge changed. Review its latest date and outcome before moving it.');
          }
          transaction.update(reference, { ...operation.fields, updatedAt: now });
        }, { workspaceUid: uid });
      } catch (failure) {
        if (uid && uid !== LOCAL_WORKSPACE_UID && isTransientNetworkError(failure)) {
          await queueRescheduleOffline();
          return;
        }
        throw failure;
      }
    },
    remove: async (id: string) => waitForWrite(deleteDoc(doc(challengesRef(), id))),
  };
}
