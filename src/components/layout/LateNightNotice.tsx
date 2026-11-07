import { format } from 'date-fns';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useLocation } from 'wouter';

export function LateNightNotice() {
  const { todayId, boundaryHour, isLateNight } = useActivityDay();
  const [, navigate] = useLocation();
  if (!isLateNight) return null;
  const label = format(new Date(`${todayId}T12:00:00`), 'EEE, d MMM');
  return <details className="border-b border-amber-500/20 bg-amber-500/5 px-4 py-1.5 text-xs text-foreground sm:px-6">
    <summary className="cursor-pointer select-none">Late night · {label} is still your active day until {boundaryHour}:00 AM</summary>
    <div className="flex flex-wrap items-center gap-3 pb-2 pt-3 leading-relaxed">
      <p className="max-w-2xl text-muted-foreground">The calendar date has changed. Your tasks, habits, journal and chosen Kaalchakra cross still belong to {label}. Events and deadline countdowns use the actual calendar date. An open review keeps its date after the cutoff.</p>
      <button type="button" onClick={() => navigate('/')} className="rounded-lg border border-border px-3 py-2 font-medium">Open active day</button>
      <button type="button" onClick={() => navigate('/settings')} className="rounded-lg border border-border px-3 py-2 font-medium">Change day-end time</button>
    </div>
  </details>;
}
