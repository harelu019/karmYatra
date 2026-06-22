import { useState, useEffect, useCallback } from "react";
import {
  collection, doc, getDocs, setDoc, query, orderBy
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";

export interface ReflectionEntry {
  date: string;
  wrong: string;
  good: string;
  improve: string;
  createdAt: string;
}

export function useReflections() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";

  const [reflections, setReflections] = useState<ReflectionEntry[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    if (!uid) {
      setReflections([]);
      setIsLoaded(false);
      return;
    }

    const reflectionsRef = collection(db, "users", uid, "reflections");
    const q = query(reflectionsRef, orderBy("date", "desc"));

    getDocs(q)
      .then((snapshot) => {
        const entries: ReflectionEntry[] = snapshot.docs.map(
          (d) => d.data() as ReflectionEntry
        );
        setReflections(entries);
      })
      .catch((e) => console.error("Failed to load reflections", e))
      .finally(() => setIsLoaded(true));
  }, [uid]);

  const saveReflection = useCallback(
    async (entry: ReflectionEntry) => {
      if (!uid) return;
      // date string is the document ID — natural upsert behaviour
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
        return updated.sort((a, b) => b.date.localeCompare(a.date));
      });
    },
    [uid]
  );

  const getReflectionByDate = useCallback(
    (date: string) => reflections.find((e) => e.date === date),
    [reflections]
  );

  return { reflections, isLoaded, saveReflection, getReflectionByDate };
}