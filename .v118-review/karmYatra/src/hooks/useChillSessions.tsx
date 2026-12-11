import { deviceStateStorage } from '@/lib/storage/deviceState';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/context/AuthContext';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query, setDoc } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { localCache } from '@/lib/localCache';
import { toast } from '@/lib/toast';
import type { ChillSession } from '@/types/chill';
import { makeChillRecord } from '@/utils/chillTime';
import { sessionTimestampMillis } from '@/utils/sessionTime';

function useChillSessionStore() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const pendingKey = `karmyatra:chill-pending:${uid}:`;
  const [saved, setSaved] = useState<ChillSession[]>(() => localCache.get(uid, 'chillSessions') ?? []);
  const [pending, setPending] = useState<ChillSession[]>([]);
  const [loading, setLoading] = useState(() => localCache.get(uid, 'chillSessions') === null);
  const [error, setError] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const writing = useRef(new Map<string, string>());

  const syncPending = useCallback(() => {
    try {
      const records = deviceStateStorage.keys().filter(key => key.startsWith(pendingKey)).flatMap(key => {
        try { return [JSON.parse(deviceStateStorage.getItem(key) ?? '') as ChillSession]; }
        catch { return []; }
      }).filter(record => record && typeof record.id === 'string');
      setPending(records);
      if (!records.length) setSyncFailed(false);
      for (const record of records) {
        const key = pendingKey + record.id;
        const raw = JSON.stringify(record);
        if (writing.current.has(key)) continue;
        writing.current.set(key, raw);
        void setDoc(doc(db, 'users', uid, 'chillSessions', record.id), record).then(() => {
          setSaved(previous => {
            const next = [...previous.filter(item => item.id !== record.id), record];
            localCache.set(uid, 'chillSessions', next);
            return next;
          });
          if (deviceStateStorage.getItem(key) === raw) deviceStateStorage.removeItem(key);
          writing.current.delete(key);
          syncPending();
        }, () => {
          writing.current.delete(key);
          setSyncFailed(true);
          toast.error('Break time is kept on this device. Retry syncing from Break history.', { id: 'chill-sync-error' });
        });
      }
    } catch { /* The saved session list still works with restricted storage. */ }
  }, [pendingKey, uid]);

  useEffect(() => {
    if (!uid) return;
    const subscription = onSnapshot(query(collection(db, 'users', uid, 'chillSessions'), orderBy('startedAt', 'desc')), snapshot => {
      const records = snapshot.docs.flatMap(item => {
        const data = item.data() as ChillSession;
        if (data.source !== 'timer' && data.source !== 'untracked') return [];
        const startedAt = sessionTimestampMillis(data.startedAt);
        const endedAt = sessionTimestampMillis(data.endedAt);
        if (startedAt === null || endedAt === null) return [];
        const record = makeChillRecord(item.id, startedAt, endedAt, data.source,
          typeof data.notes === 'string' ? data.notes : '', data.mode, data.rating, data.ratingNote, data.plannedDurationSeconds);
        return record ? [record] : [];
      });
      setSaved(records);
      localCache.set(uid, 'chillSessions', records);
      setLoading(false);
      setError(null);
    }, () => { setLoading(false); setError('Could not load synced Break sessions.'); });
    const onStorage = (event: StorageEvent) => { if (event.key?.startsWith(pendingKey)) syncPending(); };
    syncPending();
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', syncPending);
    return () => {
      subscription();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', syncPending);
    };
  }, [uid, pendingKey, syncPending]);

  const save = useCallback((record: ChillSession) => {
    if (!uid) throw new Error('Open a workspace before saving Break time.');
    deviceStateStorage.setItem(pendingKey + record.id, JSON.stringify(record));
    syncPending();
  }, [uid, pendingKey, syncPending]);

  const remove = useCallback(async (id: string) => {
    if (deviceStateStorage.getItem(pendingKey + id)) throw new Error('Wait for this session to sync before deleting it.');
    await deleteDoc(doc(db, 'users', uid, 'chillSessions', id));
    setSaved(previous => {
      const next = previous.filter(record => record.id !== id);
      localCache.set(uid, 'chillSessions', next);
      return next;
    });
  }, [uid, pendingKey]);

  const sessions = useMemo(() => [...new Map([...saved, ...pending].map(record => [record.id, record])).values()]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [saved, pending]);
  return useMemo(() => ({ sessions, loading: Boolean(uid) && loading, error, pendingCount: pending.length, syncFailed, save, remove, retry: syncPending }), [uid, sessions, loading, error, pending.length, syncFailed, save, remove, syncPending]);
}

const ChillSessionsContext = createContext<ReturnType<typeof useChillSessionStore> | null>(null);

export function ChillSessionsProvider({ children }: { children: ReactNode }) {
  const store = useChillSessionStore();
  return <ChillSessionsContext.Provider value={store}>{children}</ChillSessionsContext.Provider>;
}

export function useChillSessions() {
  const store = useContext(ChillSessionsContext);
  if (!store) throw new Error('Break sessions require a workspace.');
  return store;
}
