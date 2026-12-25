import * as React from 'react';
import { useAuth } from './AuthContext';
import { useGoals } from '@/hooks/useGoals';
import { localCache } from '@/lib/localCache';
import { getGoalCalendarSelection } from '@/utils/goalCalendar';
import { useActivityDay } from '@/hooks/useActivityDay';

function useGoalCalendarState() {
  const { user } = useAuth();
  const { goals, loading, error, updateGoal } = useGoals();
  const { todayId, calendarId } = useActivityDay();
  const uid = user?.uid ?? '';
  // Keep the established cache key so existing devices and older versions share selection.
  const [selection, setSelection] = React.useState(() => uid ? localCache.get<string>(uid, 'kaalchakraSelection') ?? 'all' : 'all');
  const goalSelection = React.useMemo(() => getGoalCalendarSelection(goals, selection, calendarId), [goals, selection, calendarId]);
  const selectGoal = React.useCallback((id: string) => {
    setSelection(id);
    if (uid) localCache.set(uid, 'kaalchakraSelection', id);
  }, [uid]);
  return React.useMemo(
    () => ({ ...goalSelection, selectGoal, updateGoal, loading, error, todayId, calendarId }),
    [goalSelection, selectGoal, updateGoal, loading, error, todayId, calendarId],
  );
}
const Context = React.createContext<ReturnType<typeof useGoalCalendarState> | null>(null);
export function GoalCalendarProvider({ children }: { children: React.ReactNode }) { const value = useGoalCalendarState(); return <Context.Provider value={value}>{children}</Context.Provider>; }
export function useGoalCalendar() { const value = React.useContext(Context); if (!value) throw new Error('GoalCalendarProvider is required'); return value; }

function GoalCalendarDayReviewScoped({ children }: { children: React.ReactNode }) {
  const calendar = useGoalCalendar();
  const { goals, selectedId, calendarId } = calendar;
  const goalSelection = React.useMemo(() => getGoalCalendarSelection(goals, selectedId, calendarId, { excludeArchived: true }), [goals, selectedId, calendarId]);
  const value = React.useMemo(() => ({ ...calendar, ...goalSelection }), [calendar, goalSelection]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function GoalCalendarDayReview({ children }: { children: React.ReactNode }) {
  const existing = React.useContext(Context);
  if (existing) {
    return <GoalCalendarDayReviewScoped>{children}</GoalCalendarDayReviewScoped>;
  }
  return (
    <GoalCalendarProvider>
      <GoalCalendarDayReviewScoped>{children}</GoalCalendarDayReviewScoped>
    </GoalCalendarProvider>
  );
}
