// Loads past habit records on demand via a single cached read so closed or long-running
// sessions do not hold an unbounded real-time listener over the entire dailyHabits collection.

import { useCallback, useSyncExternalStore } from 'react';
import { collection, getDocs } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { localCache } from '@/lib/localCache';
import { collectHistoricalHabits, resolveHabitLibrary } from '@/utils/habitLibrary';
import type { HabitDefinition } from '@/types/habits';

type Snapshot = { habits: HabitDefinition[]; loading: boolean; error: string | null };
type Store = {
  snapshot: Snapshot;
  listeners: Set<() => void>;
  loaded: boolean;
  inFlight?: Promise<void>;
};

const stores = new Map<string, Store>();
const empty: Snapshot = { habits: [], loading: false, error: null };

function storeFor(uid: string): Store {
  let store = stores.get(uid);
  if (!store) {
    const cached = localCache.get<HabitDefinition[]>(uid, 'habitLibraryHistory');
    store = {
      snapshot: { habits: cached ?? [], loading: cached === null, error: null },
      listeners: new Set(),
      loaded: false,
    };
    stores.set(uid, store);
  }
  return store;
}

function notify(store: Store) {
  store.listeners.forEach(update => update());
}

/** Fetches historical habit definitions once per account session when enabled. */
export function useHistoricalHabits(uid: string, enabled = true): Snapshot {
  const store = uid ? storeFor(uid) : undefined;
  const subscribe = useCallback((listener: () => void) => {
    if (!store || !enabled) return () => {};
    store.listeners.add(listener);
    if (!store.loaded && !store.inFlight) {
      let active = true;
      store.inFlight = getDocs(collection(db, 'users', uid, 'dailyHabits'))
        .then(snapshot => {
          const incoming = collectHistoricalHabits(
            snapshot.docs.map(day => ({ ...day.data(), date: day.id })),
          );
          const habits = snapshot.metadata?.fromCache
            ? resolveHabitLibrary(store.snapshot.habits, incoming, {})
            : incoming;
          store.loaded = true;
          store.snapshot = { habits, loading: false, error: null };
          localCache.set(uid, 'habitLibraryHistory', habits);
          if (active || store.listeners.size > 0) notify(store);
        })
        .catch(() => {
          store.snapshot = {
            ...store.snapshot,
            loading: false,
            error: 'Could not load saved habits from previous days.',
          };
          if (active || store.listeners.size > 0) notify(store);
        })
        .finally(() => {
          store.inFlight = undefined;
          active = false;
        });
    }
    return () => {
      store.listeners.delete(listener);
    };
  }, [store, uid, enabled]);

  return useSyncExternalStore(subscribe, () => store?.snapshot ?? empty, () => empty);
}
