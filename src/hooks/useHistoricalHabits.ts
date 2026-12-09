// Loads past habit records on demand so closed history views do not hold extra subscriptions.

import { useCallback, useSyncExternalStore } from 'react';
import { collection, onSnapshot } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { localCache } from '@/lib/localCache';
import { collectHistoricalHabits, resolveHabitLibrary } from '@/utils/habitLibrary';
import type { HabitDefinition } from '@/types/habits';

// One account-scoped subscription, shared by Today, Tracker, header and pickers.
// It does not restart when the activity-day boundary changes.
type Snapshot = { habits: HabitDefinition[]; loading: boolean; error: string | null };
type Store = { snapshot: Snapshot; listeners: Set<() => void>; stop?: () => void };
const stores = new Map<string, Store>();
const empty: Snapshot = { habits: [], loading: false, error: null };
function storeFor(uid: string) {
  let store = stores.get(uid);
  if (!store) {
    const cached = localCache.get<HabitDefinition[]>(uid, 'habitLibraryHistory');
    store = { snapshot: { habits: cached ?? [], loading: cached === null, error: null }, listeners: new Set() };
    stores.set(uid, store);
  }
  return store;
}
/** Closed screens can opt out so they do not keep the shared history listener alive. */
export function useHistoricalHabits(uid: string, enabled = true): Snapshot {
  const store = uid ? storeFor(uid) : undefined;
  const subscribe = useCallback((listener: () => void) => {
    if (!store || !enabled) return () => {};
    store.listeners.add(listener);
    if (!store.stop) {
      const notify = () => store.listeners.forEach(update => update());
      store.stop = onSnapshot(collection(db, 'users', uid, 'dailyHabits'), snapshot => {
        const incoming = collectHistoricalHabits(snapshot.docs.map(day => ({ ...day.data(), date: day.id })));
        const habits = snapshot.metadata?.fromCache
          ? resolveHabitLibrary(store.snapshot.habits, incoming, {}) : incoming;
        store.snapshot = { habits, loading: false, error: null };
        localCache.set(uid, 'habitLibraryHistory', habits);
        notify();
      }, () => {
        store.snapshot = { ...store.snapshot, loading: false, error: 'Could not load saved habits from previous days.' };
        notify();
      });
    }
    return () => {
      store.listeners.delete(listener);
      if (!store.listeners.size) { store.stop?.(); store.stop = undefined; }
    };
  }, [store, uid, enabled]);
  return useSyncExternalStore(subscribe, () => store?.snapshot ?? empty, () => empty);
}
