import type { ReactNode } from 'react';
import { TasksProvider } from '@/hooks/useTasks';
import { FocusSessionsProvider } from '@/hooks/useFocusSessions';
import { CategoriesProvider } from '@/hooks/useCategories';
import { GoalsProvider } from '@/hooks/useGoals';
import { DayCycleProvider } from '@/hooks/useDayCycle';
import { ReflectionsProvider } from '@/hooks/useReflections';

/** One owner per shared dataset; navigation never tears down these subscriptions. */
export function AppDataProviders({ children }: { children: ReactNode }) {
  return <TasksProvider><FocusSessionsProvider><CategoriesProvider><GoalsProvider><DayCycleProvider><ReflectionsProvider>
    {children}
  </ReflectionsProvider></DayCycleProvider></GoalsProvider></CategoriesProvider></FocusSessionsProvider></TasksProvider>;
}
