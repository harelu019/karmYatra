import { useState } from 'react';
import { format } from 'date-fns';
import { Moon } from 'lucide-react';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export function LateNightNotice() {
  const { todayId: clockTodayId, boundaryHour, isLateNight } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  if (!isLateNight) return null;
  const label = format(new Date(todayId + 'T12:00:00'), 'EEE, d MMM');
  const go = (path: string) => { setOpen(false); navigate(path); };

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button type="button" size="icon" variant="outline" aria-label="Late-night active day" title="Late-night active day"
        className="touch-target-expand relative size-9 shrink-0 rounded-[10px] border-amber-500/45 bg-amber-400/15 text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-amber-300 sm:size-8">
        <Moon aria-hidden="true" className="size-4 fill-current" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" sideOffset={9} aria-label="Late-night active day"
      className="w-[min(22rem,calc(100vw-2rem))] space-y-3 rounded-2xl motion-reduce:animate-none">
      <p className="text-sm font-semibold">{label} is active until {boundaryHour}:00 AM</p>
      <p className="text-xs leading-relaxed text-muted-foreground">Tasks, habits and your journal stay on the active day. Events and goal deadlines follow the calendar date. An open Day Closure keeps its date after the cutoff.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => go('/')}>Open active day</Button>
        <Button variant="outline" size="sm" onClick={() => go('/settings?category=dayRhythm')}>Change day-end time</Button>
      </div>
    </PopoverContent>
  </Popover>;
}
