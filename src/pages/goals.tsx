import { CalendarDays, LayoutGrid } from 'lucide-react';
import { useLocation, useSearch } from 'wouter';
import { GoalStack } from "@/components/GoalStack";
import { GoalCalendarPanel } from '@/components/goals/GoalCalendarPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function Goals() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const tab = new URLSearchParams(search).get('tab') === 'calendar' ? 'calendar' : 'wall';

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">
      <main className="workspace-page relative flex-1 w-full">
        <Tabs value={tab} onValueChange={value => setLocation(value === 'calendar' ? '/goals?tab=calendar' : '/goals')} className="w-full">
          <TabsList data-keyboard-tabs-primary aria-label="Goals views" className="mb-5 h-10 rounded-xl border border-border/60 bg-muted/50">
            <TabsTrigger value="wall" className="gap-2 rounded-lg"><LayoutGrid className="h-4 w-4" />Wall</TabsTrigger>
            <TabsTrigger value="calendar" className="gap-2 rounded-lg"><CalendarDays className="h-4 w-4" />Calendar</TabsTrigger>
          </TabsList>
          <TabsContent value="wall" className="mt-0"><GoalStack /></TabsContent>
          <TabsContent value="calendar" className="mt-0"><GoalCalendarPanel /></TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
