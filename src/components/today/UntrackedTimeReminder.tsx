import { useEffect, useRef, useState } from 'react';
import { Clock3, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useWallClock } from '@/hooks/useWallClock';
import { AssignUntrackedModal } from './AssignUntrackedModal';

export function UntrackedTimeReminder() {
  const { settings } = useSettings();
  const { activeSession } = useFocusTimer();
  const running = activeSession?.status === 'running';
  const enabled = settings.untrackedReminderEnabled;
  const [start, setStart] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [end, setEnd] = useState(0);
  const previouslyRunning = useRef(running);
  const now = useWallClock(1000, enabled && !running);

  useEffect(() => {
    if (running || previouslyRunning.current || !enabled) {
      setStart(Date.now());
      setOpen(false);
    }
    previouslyRunning.current = running;
  }, [running, enabled]);

  const reset = () => { setStart(Date.now()); setOpen(false); };
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  if (!enabled || running) return null;
  return <>
    {seconds >= settings.untrackedReminderMinutes * 60 && !open && <div role="status" className="fixed bottom-5 right-5 z-40 flex w-[min(25rem,calc(100vw-2.5rem))] items-start gap-3 rounded-2xl border border-primary/25 bg-card p-4 text-card-foreground shadow-xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2">
      <span className="rounded-xl bg-primary/10 p-2 text-primary"><Clock3 className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">Time to check in</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{Math.floor(seconds / 60)} minutes without a running focus timer. Would you like to assign this time?</p><button type="button" onClick={() => { setEnd(Date.now()); setOpen(true); }} className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Assign time</button></div>
      <button type="button" onClick={reset} aria-label="Dismiss untracked time reminder" className="rounded-lg p-1 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2"><X className="h-4 w-4" /></button>
    </div>}
    {open && <AssignUntrackedModal isOpen onClose={() => setOpen(false)} startedAt={start} endedAt={end} onAssigned={() => { setStart(end); setOpen(false); }} />}
  </>;
}
