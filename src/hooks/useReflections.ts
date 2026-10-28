import { useState, useEffect, useCallback } from "react";
import {
  collection, doc, getDocs, setDoc, query, orderBy
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { localCache } from "@/lib/localCache";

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
}

export function useReflections() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";

  // Seed state immediately from cache so the page renders with real data
  // before Firebase responds.
  const cached = uid ? localCache.get<ReflectionEntry[]>(uid, 'reflections') : null;

  const [reflections, setReflections] = useState<ReflectionEntry[]>(cached ?? []);
  // isLoaded=true immediately when we have cached data — no skeleton on repeat visits
  const [isLoaded, setIsLoaded] = useState(cached !== null);
  // isFetching=true while the background Firebase fetch is in-flight
  const [isFetching, setIsFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
    let cancelled = false;

    getDocs(q)
      .then((snapshot) => {
        if (cancelled) return;
        const entries: ReflectionEntry[] = snapshot.docs.map(
          (d) => d.data() as ReflectionEntry
        );
        setReflections(entries);
        localCache.set(uid, 'reflections', entries);
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        console.error("Failed to load reflections", e);
        setError("Your journal entries could not be refreshed. Showing saved entries from this device, if available.");
      })
      .finally(() => {
        if (cancelled) return;
        setIsLoaded(true);
        setIsFetching(false);
      });

    return () => { cancelled = true; };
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
    (date: string) => reflections.find((e) => e.date === date),
    [reflections]
  );

  return { reflections, isLoaded, isFetching, error, saveReflection, getReflectionByDate };
}
