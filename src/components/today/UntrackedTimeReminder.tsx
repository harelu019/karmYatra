import { useEffect, useRef, useState } from 'react';
import { Clock3, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useWallClock } from '@/hooks/useWallClock';
import { formatDurationSeconds } from '@/utils/focusTime';
import { untrackedWorkInterval } from '@/utils/untrackedWorkInterval';
import { AssignUntrackedModal } from './AssignUntrackedModal';

export function UntrackedTimeReminder() {
  const { settings } = useSettings();
  const { activeSession } = useFocusTimer();
  const running = activeSession?.status === 'running';
  const enabled = settings.untrackedReminderEnabled;
  const [idleSince, setIdleSince] = useState(() => Date.now());
  const [assignment, setAssignment] = useState<ReturnType<typeof untrackedWorkInterval>>(null);
  const previouslyRunning = useRef(running);
  const now = useWallClock(1000, enabled && !running);

  useEffect(() => {
    if (running || previouslyRunning.current || !enabled) {
      setIdleSince(Date.now());
      setAssignment(null);
    }
    previouslyRunning.current = running;
  }, [running, enabled]);

  if (!enabled || running) return null;
  const currentInterval = untrackedWorkInterval(now, idleSince, settings.sleepBlockEnd, settings.sleepBlockStart);
  const seconds = currentInterval ? Math.floor((currentInterval.endedAt - currentInterval.startedAt) / 1000) : 0;
  const threshold = settings.untrackedReminderMinutes * 60;

  function openAssignment() {
    // A late click can occur between the last visible clock tick and bedtime.
    const interval = untrackedWorkInterval(Date.now(), idleSince, settings.sleepBlockEnd, settings.sleepBlockStart);
    if (interval && interval.endedAt - interval.startedAt >= threshold * 1000) setAssignment(interval);
  }

  return (
    <>
      {currentInterval && seconds >= threshold && !assignment && (
        <section aria-label="Untracked time reminder" className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex w-[min(24rem,calc(100vw-2rem))] items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 md:bottom-5 md:right-5 dark:border-amber-500/55 dark:bg-amber-950 dark:text-amber-50">
          <span className="rounded-xl bg-amber-200/70 p-2 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200"><Clock3 aria-hidden="true" className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p role="status" className="text-sm font-semibold">Time to check in</p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 leading-tight">
              <strong className="text-3xl font-bold tabular-nums">{formatDurationSeconds(seconds)}</strong>
              <span className="text-sm font-medium text-amber-900 dark:text-amber-200">untracked</span>
            </p>
            <p className="mt-1.5 text-xs text-amber-900 dark:text-amber-100">Assign time to the task you worked on.</p>
            <button type="button" onClick={openAssignment} className="mt-3 rounded-lg bg-amber-300 px-3 py-1.5 text-sm font-semibold text-amber-950 hover:bg-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Assign time</button>
          </div>
          <button type="button" onClick={() => setIdleSince(Date.now())} aria-label="Dismiss untracked time reminder" className="rounded-lg p-1.5 text-amber-800 hover:bg-amber-200/70 focus-visible:outline focus-visible:outline-2 dark:text-amber-100 dark:hover:bg-amber-800"><X aria-hidden="true" className="h-4 w-4" /></button>
        </section>
      )}
      {assignment && <AssignUntrackedModal isOpen onClose={() => setAssignment(null)} startedAt={assignment.startedAt} endedAt={assignment.endedAt}
        onAssigned={() => { setIdleSince(assignment.endedAt); setAssignment(null); }} />}
    </>
  );
}
