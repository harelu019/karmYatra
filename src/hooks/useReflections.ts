import { createContext, createElement, useContext, type ReactNode } from "react";
import { useState, useEffect, useCallback, useMemo } from "react";
import {
  collection, doc, onSnapshot, setDoc, query, orderBy
} from "@/lib/dataStore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";
import { useOfflineIntentRecords } from "./useOfflineIntentRecords";
import { projectCheckInNotes } from "@/utils/checkInNotesProjection";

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

function useReflectionsState() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";

  // Seed state immediately from cache so the page renders with real data
  // before Firebase responds.
  const cached = uid ? localCache.get<ReflectionEntry[]>(uid, 'reflections') : null;

  const [reflections, setReflections] = useState<ReflectionEntry[]>(cached ?? []);
  const [baseUid, setBaseUid] = useState(uid);
  const queued = useOfflineIntentRecords(uid);
  const visibleReflections = useMemo(() => baseUid === uid ? projectCheckInNotes(reflections, queued.items) : [], [baseUid, uid, reflections, queued.items]);
  // isLoaded=true immediately when we have cached data — no skeleton on repeat visits
  const [isLoaded, setIsLoaded] = useState(cached !== null);
  // isFetching=true while the background Firebase fetch is in-flight
  const [isFetching, setIsFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBaseUid(uid);
    if (!uid) {
      setReflections([]);
      setIsLoaded(false);
      setIsFetching(false);
      setError(null);
      return;
    }

    // If uid changed (account switch), clear stale cache and reset
    const freshCached = localCache.get<ReflectionEntry[]>(uid, 'reflections');
    if (freshCached !== null) {
      setReflections(freshCached);
      setIsLoaded(true);
    } else {
      setReflections([]);
      setIsLoaded(false);
    }

    setIsFetching(true);
    setError(null);

    const reflectionsRef = collection(db, "users", uid, "reflections");
    const q = query(reflectionsRef, orderBy("date", "desc"));
    return onSnapshot(q, snapshot => {
      const entries = snapshot.docs.map(item => item.data() as ReflectionEntry);
      setReflections(entries);
      localCache.set(uid, 'reflections', entries);
      setIsLoaded(true);
      setIsFetching(false);
      setError(null);
    }, () => {
      setError('Your journal could not be refreshed. Saved entries are still available on this device.');
      setIsLoaded(true);
      setIsFetching(false);
    });
  }, [uid]);

  const saveReflection = useCallback(
    async (entry: ReflectionEntry) => {
      if (!uid) return;
      const docRef = doc(db, "users", uid, "reflections", entry.date);
      await setDoc(docRef, entry);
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
        localCache.set(uid, 'reflections', sorted);
        return sorted;
      });
    },
    [uid]
  );

  const getReflectionByDate = useCallback(
    (date: string) => visibleReflections.find((e) => e.date === date),
    [visibleReflections]
  );

  return { reflections: visibleReflections, isLoaded, isFetching, error, saveReflection, getReflectionByDate };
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
