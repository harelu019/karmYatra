import { deviceStateStorage } from '@/lib/storage/deviceState';
import { format, subDays } from 'date-fns';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/context/AuthContext';
import { collection, deleteDoc, doc, getFullCollectionQuery, onSnapshot, orderBy, query, setDoc, where } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { localCache } from '@/lib/localCache';
import { toast } from '@/lib/toast';
import type { ChillSession } from '@/types/chill';
import { makeChillRecord } from '@/utils/chillTime';
import { sessionTimestampMillis } from '@/utils/sessionTime';
import { HOT_DATA_WINDOW_DAYS } from '@/utils/analysisHistoryWindow';
import { safeJsonParse } from '@/lib/safeJson';

function parseChillDoc(id: string, data: ChillSession): ChillSession | null {
  if (data.source !== 'timer' && data.source !== 'untracked') return null;
  const startedAt = sessionTimestampMillis(data.startedAt);
  const endedAt = sessionTimestampMillis(data.endedAt);
  if (startedAt === null || endedAt === null) return null;
  return makeChillRecord(
    id,
    startedAt,
    endedAt,
    data.source,
    typeof data.notes === 'string' ? data.notes : '',
    data.mode,
    data.rating,
    data.ratingNote,
    data.plannedDurationSeconds,
  );
}

function useChillSessionStore() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const pendingKey = `karmyatra:chill-pending:${uid}:`;
  const [saved, setSaved] = useState<ChillSession[]>(() => localCache.get(uid, 'chillSessions') ?? []);
  const [archive, setArchive] = useState<ChillSession[]>([]);
  const [loading, setLoading] = useState(() => localCache.get(uid, 'chillSessions') === null);
  const [error, setError] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const migrating = useRef(new Set<string>());
  const fullHistoryLoadedRef = useRef(false);

  // One-time drain for any Break entries queued by the legacy deviceStateStorage retry path.
  const drainLegacyPending = useCallback(() => {
    if (!uid) return;
    try {
      const legacyKeys = deviceStateStorage.keys().filter(key => key.startsWith(pendingKey));
      setPendingCount(legacyKeys.length);
      if (!legacyKeys.length) {
        setSyncFailed(false);
        return;
      }
      for (const key of legacyKeys) {
        if (migrating.current.has(key)) continue;
        const raw = deviceStateStorage.getItem(key);
        if (!raw) continue;
        const parsed = safeJsonParse<ChillSession | null>(raw, { fallback: null });
        if (!parsed) {
          deviceStateStorage.removeItem(key);
          continue;
        }
        if (typeof parsed.id !== 'string') continue;
        const record: ChillSession = parsed;
        migrating.current.add(key);
        void setDoc(doc(db, 'users', uid, 'chillSessions', record.id), record).then(() => {
          if (deviceStateStorage.getItem(key) === raw) deviceStateStorage.removeItem(key);
          migrating.current.delete(key);
          drainLegacyPending();
        }, () => {
          migrating.current.delete(key);
          setSyncFailed(true);
          toast.error('Break time is kept on this device. Retry syncing from Break history.', { id: 'chill-sync-error' });
        });
      }
    } catch { /* Restricted storage keeps live workspace writes usable. */ }
  }, [pendingKey, uid]);

  useEffect(() => {
    fullHistoryLoadedRef.current = false;
    setArchive([]);
    if (!uid) {
      setSaved([]);
      setLoading(false);
      setPendingCount(0);
      return;
    }
    const cached = localCache.get<ChillSession[]>(uid, 'chillSessions');
    setSaved(cached ?? []);
    setLoading(cached === null);

    // Keep the always-mounted listener bounded to the active hot window (matches Focus & Reflections).
    const hotWindowStartIso = `${format(subDays(new Date(), HOT_DATA_WINDOW_DAYS), 'yyyy-MM-dd')}T00:00:00.000Z`;
    const hotQuery = query(
      collection(db, 'users', uid, 'chillSessions'),
      where('startedAt', '>=', hotWindowStartIso),
      orderBy('startedAt', 'desc'),
    );
    const subscription = onSnapshot(hotQuery, snapshot => {
      const records = snapshot.docs.flatMap(item => {
        const record = parseChillDoc(item.id, item.data() as ChillSession);
        return record ? [record] : [];
      });
      setSaved(records);
      localCache.set(uid, 'chillSessions', records);
      setLoading(false);
      setError(null);
    }, () => { setLoading(false); setError('Could not load synced Break sessions.'); });

    drainLegacyPending();
    const onStorage = (event: StorageEvent) => { if (event.key?.startsWith(pendingKey)) drainLegacyPending(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', drainLegacyPending);
    return () => {
      subscription();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', drainLegacyPending);
    };
  }, [uid, pendingKey, drainLegacyPending]);

  const loadFullHistory = useCallback(async (): Promise<ChillSession[]> => {
    if (!uid) return [];
    if (fullHistoryLoadedRef.current) return archive;
    const snapshot = await getFullCollectionQuery(query(collection(db, 'users', uid, 'chillSessions'), orderBy('startedAt', 'desc')));
    const records = snapshot.docs.flatMap(item => {
      const record = parseChillDoc(item.id, item.data() as ChillSession);
      return record ? [record] : [];
    });
    fullHistoryLoadedRef.current = true;
    setArchive(records);
    return records;
  }, [uid, archive]);

  const save = useCallback((record: ChillSession) => {
    if (!uid) throw new Error('Open a workspace before saving Break time.');
    // Persist directly through dataStore so cloud accounts commit to the unified accountSync outbox.
    setSaved(previous => {
      const next = [...previous.filter(item => item.id !== record.id), record]
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      localCache.set(uid, 'chillSessions', next);
      return next;
    });
    setSyncFailed(false);
    void setDoc(doc(db, 'users', uid, 'chillSessions', record.id), record).catch(() => {
      setSyncFailed(true);
      toast.error('Break time could not be saved. Retry syncing from Break history.', { id: 'chill-sync-error' });
    });
  }, [uid]);

  const remove = useCallback(async (id: string) => {
    if (!uid) return;
    await deleteDoc(doc(db, 'users', uid, 'chillSessions', id));
    setSaved(previous => {
      const next = previous.filter(record => record.id !== id);
      localCache.set(uid, 'chillSessions', next);
      return next;
    });
    setArchive(previous => previous.filter(record => record.id !== id));
  }, [uid]);

  const sessions = useMemo(() => {
    if (!archive.length) return saved;
    return [...new Map([...archive, ...saved].map(record => [record.id, record])).values()]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }, [saved, archive]);

  return useMemo(
    () => ({ sessions, loading: Boolean(uid) && loading, error, pendingCount, syncFailed, save, remove, retry: drainLegacyPending, loadFullHistory }),
    [uid, sessions, loading, error, pendingCount, syncFailed, save, remove, drainLegacyPending, loadFullHistory],
  );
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
