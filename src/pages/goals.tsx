import { useState } from 'react';
import { CalendarDays, LayoutGrid, Plus } from 'lucide-react';
import { useLocation, useSearch } from 'wouter';
import { GoalStack } from "@/components/GoalStack";
import { GoalCalendarPanel } from '@/components/goals/GoalCalendarPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function Goals() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const tab = new URLSearchParams(search).get('tab') === 'calendar' ? 'calendar' : 'wall';
  const [addGoalRequest, setAddGoalRequest] = useState(0);

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">
      <main className="workspace-page relative flex-1 w-full">
        <Tabs value={tab} onValueChange={value => setLocation(value === 'calendar' ? '/goals?tab=calendar' : '/goals')} className="w-full">
          <div className="mb-3 sm:mb-5 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <TabsList data-keyboard-tabs-primary aria-label="Goals views" className="h-9 sm:h-10 rounded-xl border border-border/60 bg-muted/50">
              <TabsTrigger value="wall" className="gap-2 rounded-lg"><LayoutGrid className="h-4 w-4" />Wall</TabsTrigger>
              <TabsTrigger value="calendar" className="gap-2 rounded-lg"><CalendarDays className="h-4 w-4" />Calendar</TabsTrigger>
            </TabsList>
            <button
              type="button"
              onClick={() => {
                if (tab !== 'wall') setLocation('/goals');
                setAddGoalRequest((count) => count + 1);
              }}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-violet-500"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add goal
            </button>
          </div>
          <TabsContent value="wall" className="mt-0">
            <GoalStack addGoalRequest={addGoalRequest} />
          </TabsContent>
          <TabsContent value="calendar" className="mt-0"><GoalCalendarPanel /></TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
