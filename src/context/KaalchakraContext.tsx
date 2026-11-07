import * as React from 'react';
import { useAuth } from './AuthContext';
import { useGoals } from '@/hooks/useGoals';
import { localCache } from '@/lib/localCache';
import { primaryKaalchakraGoal } from '@/utils/kaalchakra';
import { useActivityDay } from '@/hooks/useActivityDay';

function useKaalchakraState() {
  const { user } = useAuth();
  const { goals, loading, error, updateGoal } = useGoals();
  const { todayId, calendarId } = useActivityDay();
  const uid = user?.uid ?? '';
  const [selection, setSelection] = React.useState(() => uid ? localCache.get<string>(uid, 'kaalchakraSelection') ?? 'all' : 'all');
  const linkedGoals = React.useMemo(() => goals.filter(goal => goal.showInKaalchakra), [goals]);
  const selectedId = linkedGoals.some(goal => goal.id === selection) ? selection : 'all';
  const selectedGoals = selectedId === 'all' ? linkedGoals : linkedGoals.filter(goal => goal.id === selectedId);
  const primary = selectedId === 'all' ? primaryKaalchakraGoal(linkedGoals, calendarId) : selectedGoals[0];
  const selectGoal = (id: string) => { setSelection(id); if (uid) localCache.set(uid, 'kaalchakraSelection', id); };
  return { goals, linkedGoals, selectedGoals, selectedId, primary, selectGoal, updateGoal, loading, error, todayId, calendarId };
}
const Context = React.createContext<ReturnType<typeof useKaalchakraState> | null>(null);
export function KaalchakraProvider({ children }: { children: React.ReactNode }) { const value = useKaalchakraState(); return <Context.Provider value={value}>{children}</Context.Provider>; }
export function useKaalchakra() { const value = React.useContext(Context); if (!value) throw new Error('KaalchakraProvider is required'); return value; }
