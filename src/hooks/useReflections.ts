import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createLatestActionMap } from '@/utils/focusLatestActions';
import { format, subDays } from "date-fns";
import {
  collection, doc, getDoc, getFullCollectionQuery, limit, onSnapshot, setDoc, query, orderBy, where,
} from "@/lib/dataStore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import { reportNonFatal } from "@/lib/diagnostics";
import { useOfflineIntentRecords } from "./useOfflineIntentRecords";
import { projectCheckInNotes } from "@/utils/checkInNotesProjection";
import { HOT_DATA_WINDOW_DAYS } from "@/utils/analysisHistoryWindow";
import { acquireHistoryLease, createHistoryLeaseScope, type HistoryLease, type HistoryLeaseScope } from "@/utils/historyLease";

export const REFLECTION_ARCHIVE_PAGE_SIZE = 36;

export interface ReflectionEntry {
  date: string;
  wrong: string;
  good: string;
  improve: string;
  createdAt: string;
  favorite?: boolean;
  favoriteWrong?: boolean;
  favoriteGood?: boolean;
  favoriteImprove?: boolean;
  /** Day rating, 0-5 stars. 0 (or missing) means unrated. */
  rating?: number;
  journal?: string;
}

function mergeReflections(hot: ReflectionEntry[], archive: ReflectionEntry[]): ReflectionEntry[] {
  const byDate = new Map<string, ReflectionEntry>();
  for (const item of archive) byDate.set(item.date, item);
  for (const item of hot) byDate.set(item.date, item);
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function mergeReflectionSources(
  hot: ReflectionEntry[],
  pagedArchive: ReflectionEntry[],
  fullArchive: ReflectionEntry[],
): ReflectionEntry[] {
  return mergeReflections(mergeReflections(pagedArchive, fullArchive), hot);
}

function useReflectionsState() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const activeUidRef = useRef(uid);
  activeUidRef.current = uid;

  // Seed state immediately from cache so the page renders with real data
  // before Firebase responds.
  const cached = uid ? localCache.get<ReflectionEntry[]>(uid, 'reflections') : null;

  const [reflections, setReflections] = useState<ReflectionEntry[]>(cached ?? []);
  const reflectionsRef = useRef<ReflectionEntry[]>(reflections);
  reflectionsRef.current = reflections;
  const [baseUid, setBaseUid] = useState(uid);
  const queued = useOfflineIntentRecords(uid);
  const visibleReflections = useMemo(() => baseUid === uid ? projectCheckInNotes(reflections, queued.items) : [], [baseUid, uid, reflections, queued.items]);
  // isLoaded=true immediately when we have cached data — no skeleton on repeat visits
  const [isLoaded, setIsLoaded] = useState(cached !== null);
  // isFetching=true while the background Firebase fetch is in-flight
  const [isFetching, setIsFetching] = useState(true);
  const [hasFullHistory, setHasFullHistory] = useState(false);
  const hasFullHistoryRef = useRef(false);
  const [hasOlderEntries, setHasOlderEntries] = useState(true);
  const hasPagedOlderEntriesRef = useRef(true);
  const [loadingOlderEntries, setLoadingOlderEntries] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hotReflectionsRef = useRef<ReflectionEntry[]>(cached ?? []);
  const pagedArchiveReflectionsRef = useRef<ReflectionEntry[]>([]);
  const fullArchiveReflectionsRef = useRef<ReflectionEntry[]>([]);
  const historyScopeRef = useRef<HistoryLeaseScope>(createHistoryLeaseScope(uid));
  if (historyScopeRef.current.uid !== uid) historyScopeRef.current = createHistoryLeaseScope(uid);
  const loadedHistoryScopeRef = useRef<HistoryLeaseScope | null>(null);
  const historyPromiseRef = useRef<{ scope: HistoryLeaseScope; promise: Promise<ReflectionEntry[]> } | null>(null);
  const olderPagePromiseRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const pagedArchiveGenerationRef = useRef(0);

  useEffect(() => {
    setBaseUid(uid);
    hasFullHistoryRef.current = false;
    setHasFullHistory(false);
    setHasOlderEntries(true);
    hasPagedOlderEntriesRef.current = true;
    setLoadingOlderEntries(false);
    const pendingCurrentUidHistory = historyPromiseRef.current?.scope.uid === uid;
    setLoadingHistory(pendingCurrentUidHistory);
    pagedArchiveReflectionsRef.current = [];
    fullArchiveReflectionsRef.current = [];
    loadedHistoryScopeRef.current = null;
    if (historyPromiseRef.current?.scope.uid !== uid) historyPromiseRef.current = null;
    olderPagePromiseRef.current = null;

    if (!uid) {
      hotReflectionsRef.current = [];
      setReflections([]);
      setIsLoaded(false);
      setIsFetching(false);
      setError(null);
      return;
    }

    // If uid changed (account switch), clear stale cache and reset
    const freshCached = localCache.get<ReflectionEntry[]>(uid, 'reflections');
    if (freshCached !== null) {
      hotReflectionsRef.current = freshCached;
      setReflections(freshCached);
      setIsLoaded(true);
    } else {
      hotReflectionsRef.current = [];
      setReflections([]);
      setIsLoaded(false);
    }

    setIsFetching(true);
    setError(null);

    const hotWindowStartDate = format(subDays(new Date(), HOT_DATA_WINDOW_DAYS), 'yyyy-MM-dd');
    const reflectionsRef = collection(db, "users", uid, "reflections");
    const q = query(reflectionsRef, where("date", ">=", hotWindowStartDate), orderBy("date", "desc"));
    return onSnapshot(q, snapshot => {
      if (activeUidRef.current !== uid) return;
      const entries = snapshot.docs.map(item => item.data() as ReflectionEntry);
      hotReflectionsRef.current = entries;
      const merged = mergeReflectionSources(entries, pagedArchiveReflectionsRef.current, fullArchiveReflectionsRef.current);
      setReflections(merged);
      localCache.set(uid, 'reflections', entries);
      setIsLoaded(true);
      setIsFetching(false);
      setError(null);
    }, () => {
      if (activeUidRef.current !== uid) return;
      setError('Your journal could not be refreshed. Saved entries are still available on this device.');
      setIsLoaded(true);
      setIsFetching(false);
    });
  }, [uid]);

  const loadFullHistory = useCallback(async (scope: HistoryLeaseScope): Promise<ReflectionEntry[]> => {
    if (!uid) return [];
    if (loadedHistoryScopeRef.current === scope && hasFullHistoryRef.current) {
      return mergeReflectionSources(hotReflectionsRef.current, pagedArchiveReflectionsRef.current, fullArchiveReflectionsRef.current);
    }
    if (historyPromiseRef.current?.scope === scope) {
      setLoadingHistory(true);
      return historyPromiseRef.current.promise;
    }
    const targetUid = uid;
    setLoadingHistory(true);
    const request: Promise<ReflectionEntry[]> = (async () => {
      try {
        const reflectionsCollection = collection(db, "users", targetUid, "reflections");
        const snapshot = await getFullCollectionQuery(query(reflectionsCollection, orderBy("date", "desc")));
        if (activeUidRef.current !== targetUid || historyScopeRef.current !== scope || scope.consumers === 0) return [];
        const all = snapshot.docs.map(item => item.data() as ReflectionEntry);
        fullArchiveReflectionsRef.current = all;
        const merged = mergeReflectionSources(hotReflectionsRef.current, pagedArchiveReflectionsRef.current, all);
        loadedHistoryScopeRef.current = scope;
        hasFullHistoryRef.current = true;
        setHasFullHistory(true);
        setHasOlderEntries(false);
        reflectionsRef.current = merged;
        setReflections(merged);
        return merged;
      } catch (err) {
        reportNonFatal('useReflections.loadFullHistory', err);
        return reflectionsRef.current;
      } finally {
        if (activeUidRef.current === targetUid && historyScopeRef.current === scope) setLoadingHistory(false);
      }
    })();
    const promise = request.finally(() => {
      if (historyPromiseRef.current?.promise === promise) historyPromiseRef.current = null;
    });
    historyPromiseRef.current = { scope, promise };
    return promise;
  }, [uid]);

  const acquireFullHistory = useCallback((): HistoryLease<ReflectionEntry[]> => {
    const scope = historyScopeRef.current;
    return acquireHistoryLease(scope, () => loadFullHistory(scope), () => {
      if (historyScopeRef.current !== scope || activeUidRef.current !== scope.uid) return;
      fullArchiveReflectionsRef.current = [];
      loadedHistoryScopeRef.current = null;
      hasFullHistoryRef.current = false;
      setHasFullHistory(false);
      setLoadingHistory(false);
      const merged = mergeReflectionSources(
        hotReflectionsRef.current,
        pagedArchiveReflectionsRef.current,
        [],
      );
      reflectionsRef.current = merged;
      setReflections(merged);
      setHasOlderEntries(hasPagedOlderEntriesRef.current);
    });
  }, [loadFullHistory]);

  const loadOlderEntries = useCallback(async (): Promise<void> => {
    if (!uid || hasFullHistoryRef.current || !hasOlderEntries) return;
    if (olderPagePromiseRef.current?.uid === uid) return olderPagePromiseRef.current.promise;

    const targetUid = uid;
    const currentEntries = mergeReflections(hotReflectionsRef.current, pagedArchiveReflectionsRef.current);
    const oldestDate = currentEntries.reduce<string | null>(
      (oldest, entry) => (!oldest || entry.date < oldest ? entry.date : oldest),
      null,
    );
    if (!oldestDate) {
      setHasOlderEntries(false);
      hasPagedOlderEntriesRef.current = false;
      return;
    }

    setLoadingOlderEntries(true);
    const generation = pagedArchiveGenerationRef.current;
    const request: Promise<void> = (async () => {
      try {
        const reflectionsRef = collection(db, "users", targetUid, "reflections");
        const snapshot = await getFullCollectionQuery(query(
          reflectionsRef,
          where("date", "<", oldestDate),
          orderBy("date", "desc"),
          limit(REFLECTION_ARCHIVE_PAGE_SIZE + 1),
        ));
        if (activeUidRef.current !== targetUid || pagedArchiveGenerationRef.current !== generation) return;
        const fetched = snapshot.docs.map(item => item.data() as ReflectionEntry);
        const page = fetched.slice(0, REFLECTION_ARCHIVE_PAGE_SIZE);
        pagedArchiveReflectionsRef.current = mergeReflections(pagedArchiveReflectionsRef.current, page);
        const merged = mergeReflectionSources(hotReflectionsRef.current, pagedArchiveReflectionsRef.current, fullArchiveReflectionsRef.current);
        setReflections(merged);
        const hasOlder = fetched.length > REFLECTION_ARCHIVE_PAGE_SIZE || snapshot.metadata.fromCache;
        hasPagedOlderEntriesRef.current = hasOlder;
        setHasOlderEntries(hasFullHistoryRef.current ? false : hasOlder);
      } catch (err) {
        reportNonFatal('useReflections.loadOlderArchive', err);
        if (activeUidRef.current === targetUid) setError('Older journal entries could not be loaded. Please try again.');
      } finally {
        if (activeUidRef.current === targetUid) setLoadingOlderEntries(false);
      }
    })();
    const promise = request.finally(() => {
      if (olderPagePromiseRef.current?.promise === promise) olderPagePromiseRef.current = null;
    });
    olderPagePromiseRef.current = { uid: targetUid, promise };
    return promise;
  }, [uid, hasOlderEntries]);

  const loadReflectionByDate = useCallback(async (date: string): Promise<ReflectionEntry | null> => {
    if (!uid || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const existing = reflectionsRef.current.find(entry => entry.date === date);
    if (existing) return existing;
    const generation = pagedArchiveGenerationRef.current;
    try {
      const snapshot = await getDoc(doc(db, "users", uid, "reflections", date));
      if (activeUidRef.current !== uid || pagedArchiveGenerationRef.current !== generation || !snapshot.exists()) return null;
      const entry = snapshot.data() as ReflectionEntry;
      pagedArchiveReflectionsRef.current = mergeReflections(pagedArchiveReflectionsRef.current, [entry]);
      setReflections(mergeReflectionSources(hotReflectionsRef.current, pagedArchiveReflectionsRef.current, fullArchiveReflectionsRef.current));
      return entry;
    } catch (err) {
      reportNonFatal('useReflections.loadLinkedArchiveEntry', err);
      return null;
    }
  }, [uid]);

  const releasePagedHistory = useCallback(() => {
    pagedArchiveGenerationRef.current += 1;
    pagedArchiveReflectionsRef.current = [];
    olderPagePromiseRef.current = null;
    hasPagedOlderEntriesRef.current = true;
    const merged = mergeReflectionSources(hotReflectionsRef.current, [], fullArchiveReflectionsRef.current);
    reflectionsRef.current = merged;
    setReflections(merged);
    setHasOlderEntries(hasFullHistoryRef.current ? false : true);
    setLoadingOlderEntries(false);
  }, []);

  const saveReflection = useCallback(
    async (entry: ReflectionEntry) => {
      if (!uid) return;
      const docRef = doc(db, "users", uid, "reflections", entry.date);
      await setDoc(docRef, entry);
      hotReflectionsRef.current = [entry, ...hotReflectionsRef.current.filter(e => e.date !== entry.date)]
        .sort((a, b) => b.date.localeCompare(a.date));
      if (pagedArchiveReflectionsRef.current.some(e => e.date === entry.date)) {
        pagedArchiveReflectionsRef.current = [entry, ...pagedArchiveReflectionsRef.current.filter(e => e.date !== entry.date)]
          .sort((a, b) => b.date.localeCompare(a.date));
      }
      if (fullArchiveReflectionsRef.current.some(e => e.date === entry.date)) {
        fullArchiveReflectionsRef.current = [entry, ...fullArchiveReflectionsRef.current.filter(e => e.date !== entry.date)]
          .sort((a, b) => b.date.localeCompare(a.date));
      }
      setReflections((prev) => {
        const index = prev.findIndex((e) => e.date === entry.date);
        let updated;
        if (index >= 0) {
          updated = [...prev];
          updated[index] = entry;
        } else {
          updated = [...prev, entry];
        }
        const sorted = updated.sort((a, b) => b.date.localeCompare(a.date));
        localCache.set(uid, 'reflections', hotReflectionsRef.current);
        return sorted;
      });
    },
    [uid]
  );

  const getReflectionByDate = useCallback(
    (date: string) => visibleReflections.find((e) => e.date === date),
    [visibleReflections]
  );

  const actionsRef = useRef<Record<string, unknown>>({});
  actionsRef.current = {
    loadOlderEntries,
    loadReflectionByDate,
    releasePagedHistory,
    acquireFullHistory,
    saveReflection,
    getReflectionByDate,
  };
  const [getAction] = useState(() => createLatestActionMap(() => actionsRef.current));

  return useMemo(() => ({
    reflections: visibleReflections,
    isLoaded,
    isFetching,
    hasFullHistory,
    hasOlderEntries,
    loadingOlderEntries,
    loadOlderEntries: getAction('loadOlderEntries') as typeof loadOlderEntries,
    loadReflectionByDate: getAction('loadReflectionByDate') as typeof loadReflectionByDate,
    releasePagedHistory: getAction('releasePagedHistory') as typeof releasePagedHistory,
    loadingHistory,
    acquireFullHistory: getAction('acquireFullHistory') as typeof acquireFullHistory,
    error,
    saveReflection: getAction('saveReflection') as typeof saveReflection,
    getReflectionByDate: getAction('getReflectionByDate') as typeof getReflectionByDate,
  }), [visibleReflections, isLoaded, isFetching, hasFullHistory, hasOlderEntries, loadingOlderEntries, loadingHistory, error, getAction]);
}

const ReflectionsContext = createContext<ReturnType<typeof useReflectionsState> | null>(null);
export function ReflectionsProvider({ children }: { children: ReactNode }) {
  const value = useReflectionsState();
  return createElement(ReflectionsContext.Provider, { value }, children);
}
export function useReflections() {
  const value = useContext(ReflectionsContext);
  if (!value) throw new Error("useReflections requires ReflectionsProvider");
  return value;
}
