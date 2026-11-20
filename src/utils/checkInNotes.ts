import { doc, runTransaction } from '@/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { localCache } from '@/lib/localCache';
import { getFirestoreNetworkPaused, isTransientNetworkError } from '@/lib/firebaseNetwork';
import { enqueueOfflineIntent } from '@/lib/offlineIntentQueue';
import type { Firestore } from 'firebase/firestore';
import type { CheckInEntry } from '@/types/goals';

interface ReflectionCacheItem {
  id: string;
  date: string;
  wrong: string;
  good: string;
  improve: string;
  createdAt?: string;
}

function appendToLocalReflectionCache(uid: string, tomorrowDate: string, noteBlock: string) {
  const existing = localCache.get<ReflectionCacheItem[]>(uid, 'reflections') ?? [];
  const index = existing.findIndex((item) => item.date === tomorrowDate || item.id === tomorrowDate);
  if (index >= 0) {
    const current = existing[index];
    const currentImprove = typeof current.improve === 'string' ? current.improve.trim() : '';
    if (currentImprove.includes(noteBlock)) return;
    const next = [...existing];
    next[index] = {
      ...current,
      improve: [currentImprove, noteBlock].filter(Boolean).join('\n\n'),
    };
    localCache.set(uid, 'reflections', next);
    return;
  }
  localCache.set(uid, 'reflections', [
    {
      id: tomorrowDate,
      date: tomorrowDate,
      wrong: '',
      good: '',
      improve: noteBlock,
      createdAt: new Date().toISOString(),
    },
    ...existing,
  ]);
}

export async function appendCheckInNotesBlock(
  db: Firestore,
  uid: string,
  tomorrowDate: string,
  noteBlock: string,
  options?: { bypassOfflineQueue?: boolean },
): Promise<void> {
  if (!noteBlock.trim()) return;
  const isCloudOffline =
    uid !== LOCAL_WORKSPACE_UID
    && ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused());

  const queueOffline = async () => {
    appendToLocalReflectionCache(uid, tomorrowDate, noteBlock);
    await enqueueOfflineIntent({
      uid,
      kind: 'checkInNotes',
      label: `Append check-in notes for ${tomorrowDate}`,
      payload: { tomorrowDate, noteBlock },
    });
  };

  if (isCloudOffline && !options?.bypassOfflineQueue) {
    await queueOffline();
    return;
  }

  const reference = doc(db, 'users', uid, 'reflections', tomorrowDate);
  try {
    await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(reference);
      if (snapshot.exists()) {
        const existing = snapshot.data().improve;
        const trimmedExisting = typeof existing === 'string' ? existing.trim() : '';
        if (trimmedExisting.includes(noteBlock)) return;
        const improve = [trimmedExisting, noteBlock].filter(Boolean).join('\n\n');
        // Only change intentions; journal edits trigger a retry of this append.
        transaction.update(reference, { improve });
      } else {
        transaction.set(reference, {
          date: tomorrowDate, wrong: '', good: '', improve: noteBlock, createdAt: new Date().toISOString(),
        });
      }
    }, { workspaceUid: uid });
  } catch (error) {
    if (!options?.bypassOfflineQueue && uid !== LOCAL_WORKSPACE_UID && isTransientNetworkError(error)) {
      await queueOffline();
      return;
    }
    throw error;
  }
}

export async function appendCheckInNotes(
  db: Firestore, uid: string, tomorrowDate: string, checkIns: CheckInEntry[],
): Promise<void> {
  const notes = checkIns
    .map(entry => ({ title: entry.goalTitle?.trim() || 'Goal', note: entry.notes?.trim() || '' }))
    .filter(entry => entry.note.length > 0);
  if (!notes.length) return;
  const noteBlock = `Daily checkup notes:\n${notes.map(entry => `- ${entry.title}: ${entry.note}`).join('\n')}`;
  await appendCheckInNotesBlock(db, uid, tomorrowDate, noteBlock);
}
