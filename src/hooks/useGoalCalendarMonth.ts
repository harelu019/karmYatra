import { useCallback, useState, useSyncExternalStore } from 'react';
import { collection, onSnapshot, query, where } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import type { DayRecord } from '@/types/dayCycle';
import { moveMonth } from '@/utils/goalCalendar';

type State = { records: DayRecord[]; loaded: boolean; error: string | null; fromCache: boolean };
type Entry = { state: State; listeners: Set<() => void>; stop?: () => void; used: number };
const months = new Map<string, Entry>();
/** One listener per mounted workspace/month; only 24 detached snapshots stay in memory. */
export function useGoalCalendarMonth(month: string) {
  const [attempt, setAttempt] = useState(0);
  const uid = useAuth().user?.uid ?? '';
  const key = `${uid}:${month}`;
  let entry = months.get(key);
  if (!entry) {
    entry = { state: { records: [], loaded: false, error: null, fromCache: true }, listeners: new Set(), used: Date.now() };
    months.set(key, entry);
  }
  const current = entry;
  const subscribe = useCallback((notify: () => void) => {
    current.listeners.add(notify); current.used = Date.now();
    if (!current.stop && uid) {
      const request = query(collection(db, 'users', uid, 'dayRecords'), where('dateId', '>=', month), where('dateId', '<', moveMonth(month, 1)));
      current.stop = onSnapshot(request, snapshot => {
        current.state = { records: snapshot.docs.map(item => ({ ...item.data(), id: item.id } as DayRecord)), loaded: true, error: null, fromCache: snapshot.metadata.fromCache };
        current.listeners.forEach(listener => listener());
      }, () => {
        current.stop?.(); current.stop = undefined;
        current.state = { ...current.state, loaded: true, error: 'Day history could not refresh.' };
        current.listeners.forEach(listener => listener());
      });
    }
    return () => {
      current.listeners.delete(notify);
      if (!current.listeners.size) { current.stop?.(); current.stop = undefined; current.used = Date.now(); }
      const detached = [...months.entries()].filter(([, item]) => !item.listeners.size).sort((a, b) => b[1].used - a[1].used);
      detached.slice(24).forEach(([id]) => months.delete(id));
    };
  // `attempt` intentionally invalidates `subscribe` so useSyncExternalStore re-attaches after a failed listener.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, uid, month, attempt]);
  const state = useSyncExternalStore(subscribe, () => current.state, () => current.state);
  return { ...state, retry: () => setAttempt(value => value + 1) };
}
