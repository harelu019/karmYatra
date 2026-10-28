// ─── useRandomEntry Hook ─────────────────────────────────────────────
// Feature 4: Random Past Entry ("Flashback")
//
// Picks a random reflection that's 30+ days old, avoiding the last 5
// picks (cached in localStorage) so consecutive clicks of "Get Another"
// don't repeat the same entry.

import { useCallback, useMemo, useState } from "react";
import { differenceInCalendarDays, parseISO } from "date-fns";
import type { ReflectionEntry } from "@/hooks/useReflections";
import { getLocalTodayId } from "@/utils/localDate";

const CACHE_KEY = "lumina-recent-random-entries";
const CACHE_SIZE = 5;
const MIN_AGE_DAYS = 30;

function readCache(): string[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function writeCache(dates: string[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(dates.slice(-CACHE_SIZE)));
  } catch {
    // localStorage unavailable — silently ignore, caching is a nice-to-have
  }
}

interface UseRandomEntryReturn {
  oldEntries: ReflectionEntry[];
  totalEntries: number;
  currentPick: ReflectionEntry | null;
  pickRandom: () => void;
  isLoaded: boolean;
}

export function useRandomEntry(reflections: ReflectionEntry[], isLoaded: boolean): UseRandomEntryReturn {
  const [currentPick, setCurrentPick] = useState<ReflectionEntry | null>(null);

  const today = useMemo(() => getLocalTodayId(), []);

  const oldEntries = useMemo(
    () =>
      reflections.filter(
        (e) => differenceInCalendarDays(parseISO(today), parseISO(e.date)) >= MIN_AGE_DAYS
      ),
    [reflections, today]
  );

  const pickRandom = useCallback(() => {
    if (oldEntries.length === 0) {
      setCurrentPick(null);
      return;
    }

    const recentlyShown = readCache();
    let pool = oldEntries.filter((e) => !recentlyShown.includes(e.date));

    // If every old entry has been shown recently (small pool), reset the cache.
    if (pool.length === 0) {
      pool = oldEntries;
    }

    const choice = pool[Math.floor(Math.random() * pool.length)];
    setCurrentPick(choice);
    writeCache([...recentlyShown, choice.date]);
  }, [oldEntries]);

  return {
    oldEntries,
    totalEntries: reflections.length,
    currentPick,
    pickRandom,
    isLoaded,
  };
}
