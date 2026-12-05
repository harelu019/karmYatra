import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { format, subDays } from "date-fns";
import {
  collection, doc, getFullCollectionQuery, onSnapshot, setDoc, query, orderBy, where,
} from "@/lib/dataStore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import { useOfflineIntentRecords } from "./useOfflineIntentRecords";
import { projectCheckInNotes } from "@/utils/checkInNotesProjection";

const HOT_WINDOW_DAYS = 90;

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
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hotReflectionsRef = useRef<ReflectionEntry[]>(cached ?? []);
  const archiveReflectionsRef = useRef<ReflectionEntry[]>([]);
  const historyPromiseRef = useRef<{ uid: string; promise: Promise<ReflectionEntry[]> } | null>(null);

  useEffect(() => {
    setBaseUid(uid);
    hasFullHistoryRef.current = false;
    setHasFullHistory(false);
    setLoadingHistory(false);
    archiveReflectionsRef.current = [];
    historyPromiseRef.current = null;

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

    const hotWindowStartDate = format(subDays(new Date(), HOT_WINDOW_DAYS), 'yyyy-MM-dd');
    const reflectionsRef = collection(db, "users", uid, "reflections");
    const q = query(reflectionsRef, where("date", ">=", hotWindowStartDate), orderBy("date", "desc"));
    return onSnapshot(q, snapshot => {
      if (activeUidRef.current !== uid) return;
      const entries = snapshot.docs.map(item => item.data() as ReflectionEntry);
      hotReflectionsRef.current = entries;
      const merged = mergeReflections(entries, archiveReflectionsRef.current);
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

  const loadFullHistory = useCallback(async (): Promise<ReflectionEntry[]> => {
    if (!uid) return [];
    if (hasFullHistoryRef.current) return reflectionsRef.current;
    if (historyPromiseRef.current?.uid === uid) return historyPromiseRef.current.promise;
    const targetUid = uid;
    setLoadingHistory(true);
    let promise!: Promise<ReflectionEntry[]>;
    promise = (async () => {
      try {
        const reflectionsRef = collection(db, "users", targetUid, "reflections");
        const snapshot = await getFullCollectionQuery(query(reflectionsRef, orderBy("date", "desc")));
        if (activeUidRef.current !== targetUid) return [];
        const all = snapshot.docs.map(item => item.data() as ReflectionEntry);
        archiveReflectionsRef.current = all;
        const merged = mergeReflections(hotReflectionsRef.current, all);
        hasFullHistoryRef.current = true;
        setHasFullHistory(true);
        setReflections(merged);
        return merged;
      } catch (err) {
        console.error('[useReflections] Failed to load full history:', err);
        return reflectionsRef.current;
      } finally {
        if (activeUidRef.current === targetUid) setLoadingHistory(false);
        if (historyPromiseRef.current?.promise === promise) historyPromiseRef.current = null;
      }
    })();
    historyPromiseRef.current = { uid: targetUid, promise };
    return promise;
  }, [uid]);

  const saveReflection = useCallback(
    async (entry: ReflectionEntry) => {
      if (!uid) return;
      const docRef = doc(db, "users", uid, "reflections", entry.date);
      await setDoc(docRef, entry);
      hotReflectionsRef.current = [entry, ...hotReflectionsRef.current.filter(e => e.date !== entry.date)]
        .sort((a, b) => b.date.localeCompare(a.date));
      if (archiveReflectionsRef.current.some(e => e.date === entry.date)) {
        archiveReflectionsRef.current = [entry, ...archiveReflectionsRef.current.filter(e => e.date !== entry.date)]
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

  return {
    reflections: visibleReflections,
    isLoaded,
    isFetching,
    hasFullHistory,
    loadingHistory,
    loadFullHistory,
    error,
    saveReflection,
    getReflectionByDate,
  };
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
