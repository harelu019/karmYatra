import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";

export interface ReflectionEntry {
  date: string; // ISO date string "YYYY-MM-DD"
  wrong: string;
  good: string;
  improve: string;
  createdAt: string;
}

// Each user's data is namespaced by their UID so multiple accounts on
// the same device never share or overwrite each other's entries.
function storageKey(uid: string) {
  return `owed_reflections_${uid}`;
}

export function useReflections() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";

  const [reflections, setReflections] = useState<ReflectionEntry[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  // Re-load whenever the signed-in user changes
  useEffect(() => {
    if (!uid) {
      setReflections([]);
      setIsLoaded(false);
      return;
    }
    try {
      const stored = localStorage.getItem(storageKey(uid));
      if (stored) {
        setReflections(JSON.parse(stored));
      } else {
        setReflections([]);
      }
    } catch (e) {
      console.error("Failed to load reflections", e);
    } finally {
      setIsLoaded(true);
    }
  }, [uid]);

  const saveReflection = useCallback(
    (entry: ReflectionEntry) => {
      if (!uid) return;
      setReflections((prev) => {
        const index = prev.findIndex((e) => e.date === entry.date);
        let updated;
        if (index >= 0) {
          updated = [...prev];
          updated[index] = entry;
        } else {
          updated = [...prev, entry];
        }

        // Sort newest first
        updated.sort((a, b) => b.date.localeCompare(a.date));

        localStorage.setItem(storageKey(uid), JSON.stringify(updated));
        return updated;
      });
    },
    [uid],
  );

  const getReflectionByDate = useCallback(
    (date: string) => {
      return reflections.find((e) => e.date === date);
    },
    [reflections],
  );

  return {
    reflections,
    isLoaded,
    saveReflection,
    getReflectionByDate,
  };
}
