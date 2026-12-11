import { GoalCalendarProvider } from '@/context/GoalCalendarContext';
import * as React from 'react';
import type { ReactNode } from 'react';
import { TasksProvider } from '@/hooks/useTasks';
import { useTasks } from '@/hooks/useTasks';
import { FocusSessionsProvider } from '@/hooks/useFocusSessions';
import { ChillSessionsProvider } from '@/hooks/useChillSessions';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { CategoriesProvider } from '@/hooks/useCategories';
import { useCategories } from '@/hooks/useCategories';
import { GoalsProvider } from '@/hooks/useGoals';
import { useGoals } from '@/hooks/useGoals';
import { DayCycleProvider } from '@/hooks/useDayCycle';
import { useDayCycle } from '@/hooks/useDayCycle';
import { ReflectionsProvider } from '@/hooks/useReflections';
import { useReflections } from '@/hooks/useReflections';
import { CalendarIntegrationProvider } from '@/context/CalendarIntegrationContext';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useAuth } from '@/context/AuthContext';
import { getStartupProgress, reportStartupStep } from '@/lib/loadingCoordinator';
import { startBackgroundActivity, type BackgroundActivityHandle } from '@/lib/backgroundActivities';

function StartupReadinessTracker() {
  const { user } = useAuth();
  const tasks = useTasks();
  const sessions = useFocusSessions();
  const categories = useCategories();
  const goals = useGoals();
  const dayCycle = useDayCycle();
  const reflections = useReflections();
  const { calendar } = useCalendarIntegration();
  const calendarActivity = React.useRef<BackgroundActivityHandle | null>(null);
  const dataActivity = React.useRef<BackgroundActivityHandle | null>(null);

  const dataReady = !tasks.loading && !sessions.loading && !categories.loading && !goals.loading && !dayCycle.loading && reflections.isLoaded;

  React.useEffect(() => {
    const run = getStartupProgress();
    if (!user) {
      reportStartupStep('data', 'complete', 'Sign-in options are ready', run.runId);
      return;
    }
    reportStartupStep(
      'data',
      dataReady ? 'complete' : 'fallback',
      dataReady ? 'Saved workspace data is ready' : 'Saved records are loading in the app',
      run.runId,
    );
  }, [user?.uid, dataReady]);

  React.useEffect(() => {
    if (!dataReady && !dataActivity.current) {
      dataActivity.current = startBackgroundActivity({
        id: `core-data-load:${user?.uid ?? 'workspace'}`,
        title: 'Loading saved workspace data',
        detail: 'Tasks, goals, focus sessions and journal entries are opening.',
        workspaceKey: getStartupProgress().workspaceKey,
      });
    } else if (dataReady && dataActivity.current) {
      dataActivity.current.complete('Saved workspace data is ready.');
      dataActivity.current = null;
    }
  }, [dataReady, user?.uid]);

  React.useEffect(() => () => dataActivity.current?.cancel(), []);

  React.useEffect(() => {
    if (calendar.loading && !calendarActivity.current) {
      calendarActivity.current = startBackgroundActivity({
        id: `calendar-load:${user?.uid ?? 'workspace'}`,
        title: 'Loading saved calendar events',
        detail: 'Calendar data refreshes separately from the main workspace.',
        workspaceKey: getStartupProgress().workspaceKey,
      });
    } else if (!calendar.loading && calendarActivity.current) {
      calendarActivity.current.complete('Saved calendar events are ready.');
      calendarActivity.current = null;
    }
  }, [calendar.loading, user?.uid]);

  React.useEffect(() => () => calendarActivity.current?.cancel(), []);

  return null;
}

/** One owner per shared dataset; navigation never tears down these subscriptions. */
export function AppDataProviders({ children }: { children: ReactNode }) {
  return <CalendarIntegrationProvider><TasksProvider><FocusSessionsProvider><ChillSessionsProvider><CategoriesProvider><GoalsProvider><DayCycleProvider><ReflectionsProvider>
    <GoalCalendarProvider><StartupReadinessTracker />{children}</GoalCalendarProvider>
  </ReflectionsProvider></DayCycleProvider></GoalsProvider></CategoriesProvider></ChillSessionsProvider></FocusSessionsProvider></TasksProvider></CalendarIntegrationProvider>;
}
