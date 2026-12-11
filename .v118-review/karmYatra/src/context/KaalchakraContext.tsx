import * as React from 'react';
import { useAuth } from './AuthContext';
import { useGoals } from '@/hooks/useGoals';
import { localCache } from '@/lib/localCache';
import { getKaalchakraGoalSelection } from '@/utils/kaalchakra';
import { useActivityDay } from '@/hooks/useActivityDay';

function useKaalchakraState() {
  const { user } = useAuth();
  const { goals, loading, error, updateGoal } = useGoals();
  const { todayId, calendarId } = useActivityDay();
  const uid = user?.uid ?? '';
  const [selection, setSelection] = React.useState(() => uid ? localCache.get<string>(uid, 'kaalchakraSelection') ?? 'all' : 'all');
  const goalSelection = React.useMemo(() => getKaalchakraGoalSelection(goals, selection, calendarId), [goals, selection, calendarId]);
  const selectGoal = (id: string) => { setSelection(id); if (uid) localCache.set(uid, 'kaalchakraSelection', id); };
  return { ...goalSelection, selectGoal, updateGoal, loading, error, todayId, calendarId };
}
const Context = React.createContext<ReturnType<typeof useKaalchakraState> | null>(null);
export function KaalchakraProvider({ children }: { children: React.ReactNode }) { const value = useKaalchakraState(); return <Context.Provider value={value}>{children}</Context.Provider>; }
export function useKaalchakra() { const value = React.useContext(Context); if (!value) throw new Error('KaalchakraProvider is required'); return value; }

export function KaalchakraDayReview({ children }: { children: React.ReactNode }) {
  const calendar = useKaalchakra();
  const { goals, selectedId, calendarId } = calendar;
  const goalSelection = React.useMemo(() => getKaalchakraGoalSelection(goals, selectedId, calendarId, { excludeArchived: true }), [goals, selectedId, calendarId]);
  return <Context.Provider value={{ ...calendar, ...goalSelection }}>{children}</Context.Provider>;
}
