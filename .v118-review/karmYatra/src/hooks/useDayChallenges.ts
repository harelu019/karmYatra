import { useEffect, useState, useMemo } from 'react';
import { useOfflineIntentRecords } from './useOfflineIntentRecords';
import { matchingIntents, optimisticIntentPayload, projectOfflineIntents } from '@/utils/offlineIntentProjection';
import { useAuth } from '@/context/AuthContext';
import { collection, deleteDoc, doc, getDocFromCache, onSnapshot, query, runTransaction, setDoc, updateDoc, where } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '@/lib/localCache';
import { isTransientNetworkError } from '@/lib/firebaseNetwork';
import { enqueueOfflineIntent, listOfflineIntents } from '@/lib/offlineIntentQueue';
import {
  createDayChallenge, DAY_CHALLENGES_COLLECTION, editChallengeText, readDayChallenge, rescheduleChallenge,
  type ChallengeStatus, type ChallengeText, type DayChallenge,
} from '@/utils/dayChallenges';

interface ChallengeResults {
  challenges: DayChallenge[];
  loading: boolean;
  error: boolean;
  fromSnapshot?: boolean;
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
  const queued = useOfflineIntentRecords(enabled ? uid : undefined);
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
      setResults({ key, challenges, loading: false, error: false, fromSnapshot: true });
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
  const challenges = useMemo(() => projectOfflineIntents(current?.challenges ?? emptyChallenges, queued.items, 'challenge', !current?.fromSnapshot)
    .filter(item => item.dateId >= startDateId && item.dateId <= endDateId)
    .sort((a, b) => b.dateId.localeCompare(a.dateId) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)), [current?.challenges, current?.fromSnapshot, queued.items, startDateId, endDateId]);
  const relevant = matchingIntents(queued.items, 'challenge').filter(item => [item.payload.fromDateId, item.payload.toDateId].some(date => typeof date === 'string' && date >= startDateId && date <= endDateId));
  return { challenges, loading: Boolean(key) && !current, error: current?.error ?? false, pendingChanges: relevant.filter(item => item.state !== 'failed').length,
    queuedChangeErrors: [...(queued.error ? [queued.error] : []), ...relevant.filter(item => item.state === 'failed').map(item => `${item.label}: ${item.lastError || 'This change needs review in Sync status.'}`)],
    reload: () => setRetry(attempt => attempt + 1) };
}

export function useChallengeActions() {
  const { user } = useAuth();
  const uid = user?.uid;

  const challengesRef = () => {
    if (!uid) throw new Error('Open your workspace before editing challenges.');
    return collection(db, 'users', uid, DAY_CHALLENGES_COLLECTION);
  };

  // The data store resolves after durable device persistence, including cloud
  // workspaces. Surface storage errors before dismissing the editor.
  const waitForWrite = (write: Promise<void>) => write;

  const create = (data: Omit<DayChallenge, 'id'>) => waitForWrite(setDoc(doc(challengesRef()), data));
  const add = async (dateId: string, draft: ChallengeText) => create(createDayChallenge(dateId, draft, new Date().toISOString()));

  const readCurrent = async (id: string) => {
    if (!uid) throw new Error('Open your workspace before editing challenges.');
    const intents = await listOfflineIntents(uid);
    if (intents.some(intent => intent.payload.challengeId === id && intent.state === 'failed')) {
      throw new Error('Review this challenge’s queued conflict in Sync status before editing it again.');
    }
    let cached = localCache.get<DayChallenge[]>(uid, 'dayChallenges') ?? [];
    if (!cached.some(item => item.id === id)) {
      const snapshot = await getDocFromCache(doc(challengesRef(), id));
      const item = snapshot.exists() ? readDayChallenge(id, snapshot.data()) : null;
      if (item) cached = [...cached, item];
    }
    const current = projectOfflineIntents(cached, intents, 'challenge', true).find(item => item.id === id);
    if (!current) throw new Error('This challenge is not available on this device. Reopen its day and try again.');
    return current;
  };

  const queueMutation = async (current: DayChallenge, fields?: Record<string, unknown>) => {
    if (!uid) throw new Error('Open your workspace before editing challenges.');
    const now = new Date().toISOString();
    const updated = fields ? { ...current, ...fields, updatedAt: now } as DayChallenge : undefined;
    await enqueueOfflineIntent({ uid, kind: fields ? 'challengePatch' : 'challengeDelete',
      label: `${fields ? 'Update' : 'Delete'} challenge "${current.title}"`,
      payload: { challengeId: current.id, commandAt: now, fromDateId: current.dateId, toDateId: current.dateId,
        ...(fields ? { patch: fields, ...optimisticIntentPayload(current, updated!) } : { optimisticBefore: current, optimisticDeleted: true }) },
    });
    const existing = localCache.get<DayChallenge[]>(uid, 'dayChallenges') ?? [];
    localCache.set(uid, 'dayChallenges', [...existing.filter(item => item.id !== current.id), ...(updated ? [updated] : [])]);
    notifyChallengeCacheUpdate(uid);
  };

  const patch = async (id: string, fields: Partial<ChallengeText & Pick<DayChallenge, 'pinned' | 'status'>>) => {
    if (!Object.keys(fields).length) return;
    if (uid && uid !== LOCAL_WORKSPACE_UID) return queueMutation(await readCurrent(id), fields);
    await waitForWrite(updateDoc(doc(challengesRef(), id), { ...fields, updatedAt: new Date().toISOString() }));
  };

  return {
    add,
    edit: async (challenge: DayChallenge, draft: ChallengeText) => patch(challenge.id, editChallengeText(challenge, draft)),
    pin: (id: string, pinned: boolean) => patch(id, { pinned }),
    setStatus: (id: string, status: ChallengeStatus) => patch(id, { status }),
    reschedule: async (challenge: DayChallenge, dateId: string) => {
      if (uid && uid !== LOCAL_WORKSPACE_UID) challenge = await readCurrent(challenge.id);
      const now = new Date().toISOString();
      const operation = rescheduleChallenge(challenge, dateId, now);
      if (operation.kind === 'repeat') return create(operation.fields);

      const queueRescheduleOffline = async () => {
        if (!uid) throw new Error('Open your workspace before editing challenges.');
        if (challenge.status !== 'open') {
          throw new Error('This challenge changed. Review its latest date and outcome before moving it.');
        }
        const existing = localCache.get<DayChallenge[]>(uid, 'dayChallenges') ?? [];
        const updatedList = [...existing.filter(item => item.id !== challenge.id), { ...challenge, ...operation.fields, updatedAt: now } as DayChallenge];
        await enqueueOfflineIntent({
          uid,
          kind: 'challengeReschedule',
          label: `Move challenge "${challenge.title || 'Challenge'}" to ${dateId}`,
          payload: {
            challengeId: challenge.id,
            commandAt: now,
            fromDateId: challenge.dateId,
            toDateId: dateId,
            patch: operation.fields as unknown as Record<string, unknown>,
            ...optimisticIntentPayload(challenge, { ...challenge, ...operation.fields, updatedAt: now }),
          },
        });
        localCache.set(uid, 'dayChallenges', updatedList);
        notifyChallengeCacheUpdate(uid);
      };

      if (uid && uid !== LOCAL_WORKSPACE_UID) {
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
    remove: async (id: string) => {
      if (uid && uid !== LOCAL_WORKSPACE_UID) return queueMutation(await readCurrent(id));
      await waitForWrite(deleteDoc(doc(challengesRef(), id)));
    },
  };
}
