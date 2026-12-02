import { useChillSessions } from '@/hooks/useChillSessions';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useAuth } from '@/context/AuthContext';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { notificationMotion } from '@/lib/uiMotion';
import { advanceUntrackedIdleSince, readUntrackedIdleSince, untrackedActivityBoundary, untrackedIdleKey, UNTRACKED_IDLE_CHANGED } from '@/utils/untrackedIdleSince';
import { Clock3, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useWallClock } from '@/hooks/useWallClock';
import { formatDurationSeconds } from '@/utils/focusTime';
import { resolveDayBoundaryTimes } from '@/utils/dayWindow';
import { untrackedWorkInterval } from '@/utils/untrackedWorkInterval';
import { cn } from '@/lib/utils';
import { useDayCycle } from '@/hooks/useDayCycle';

const AssignUntrackedModal = lazy(() => import('./AssignUntrackedModal').then((module) => ({ default: module.AssignUntrackedModal })));

export function UntrackedTimeReminder() {
  const { settings } = useSettings();
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { activeSession, pendingFocusRecords, chill, remoteChill, getChill } = useFocusTimer();
  const { sessions: chillSessions } = useChillSessions();
  const { sessions } = useFocusSessions();
  const { todayRecord, currentDayState } = useDayCycle();
  const isDayActive = currentDayState === 'open' || Boolean(todayRecord?.startedAt && !todayRecord?.endedAt);
  const actualStartMs = todayRecord?.startedAt ? Date.parse(todayRecord.startedAt) : null;
  const actualEndMs = todayRecord?.endedAt ? Date.parse(todayRecord.endedAt) : null;
  const running = activeSession?.status === 'running' || Boolean(chill || remoteChill);
  const enabled = settings.untrackedReminderEnabled;
  const [savedIdleSince, setSavedIdleSince] = useState(() => readUntrackedIdleSince(uid));
  const [assignmentOpener, setAssignmentOpener] = useState<HTMLElement | null>(null);
  const [assignment, setAssignment] = useState<ReturnType<typeof untrackedWorkInterval>>(null);
  // Reconcile durable records too, including assignments saved just before reload.
  const activityBoundary = useMemo(() => untrackedActivityBoundary(activeSession, [...sessions, ...pendingFocusRecords, ...chillSessions].filter(session =>
    // addSession publishes an optimistic record before its durable save settles.
    // The open assignment is consumed only by its successful onAssigned callback.
    !assignment || Date.parse(session.startedAt) !== assignment.startedAt || Date.parse(session.endedAt) !== assignment.endedAt)),
    [activeSession, sessions, pendingFocusRecords, chillSessions, assignment]);
  const idleSince = Math.max(savedIdleSince, activityBoundary);
  const now = useWallClock(1000, enabled && !running && isDayActive);

  useEffect(() => {
    const sync = () => setSavedIdleSince(readUntrackedIdleSince(uid));
    const onStorage = (event: StorageEvent) => { if (event.key === untrackedIdleKey(uid)) sync(); };
    const onIdleChanged = (event: Event) => { if ((event as CustomEvent<{ uid: string }>).detail.uid === uid) sync(); };
    sync();
    window.addEventListener('storage', onStorage);
    window.addEventListener(UNTRACKED_IDLE_CHANGED, onIdleChanged);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(UNTRACKED_IDLE_CHANGED, onIdleChanged);
    };
  }, [uid]);

  useEffect(() => {
    setSavedIdleSince(advanceUntrackedIdleSince(uid, running ? Date.now() : activityBoundary));
    if (running || !isDayActive) setAssignment(null);
  }, [uid, running, isDayActive, activityBoundary]);

  function consumeThrough(boundary: number) {
    setSavedIdleSince(advanceUntrackedIdleSince(uid, boundary));
  }

  const { wakeTime, endTime } = resolveDayBoundaryTimes(settings);
  const currentInterval = enabled && !running && isDayActive
    ? untrackedWorkInterval(now, idleSince, wakeTime, endTime, actualStartMs, actualEndMs)
    : null;
  const seconds = currentInterval ? Math.floor((currentInterval.endedAt - currentInterval.startedAt) / 1000) : 0;
  const threshold = settings.untrackedReminderMinutes * 60;
  const showReminder = Boolean((enabled && !running && isDayActive && currentInterval && seconds >= threshold) || assignment);

  function openAssignment() {
    if (!isDayActive) return;
    // A late click can occur between the last visible clock tick and bedtime.
    const interval = untrackedWorkInterval(Date.now(), idleSince, wakeTime, endTime, actualStartMs, actualEndMs);
    if (interval && interval.endedAt - interval.startedAt >= threshold * 1000) setAssignment(interval);
  }

  return (
    <>
      <AnimatePresence initial={false}>
        {showReminder && (
          <motion.section
            key="untracked-time-reminder"
            {...notificationMotion(reducedMotion)}
            aria-label="Untracked time reminder"
            className={cn(
              "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-4 flex w-[min(24rem,calc(100vw-2rem))] items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-xl md:bottom-5 md:right-5 dark:border-amber-500/55 dark:bg-amber-950 dark:text-amber-50",
              assignment ? "z-[51]" : "z-40"
            )}
          >
            <span className="rounded-xl bg-amber-200/70 p-2 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200"><Clock3 aria-hidden="true" className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p role="status" className="text-sm font-semibold">Time to check in</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2 leading-tight">
                <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                  <strong className="text-3xl font-bold tabular-nums">{formatDurationSeconds(seconds)}</strong>
                  <span className="text-sm font-medium tabular-nums">{String(seconds % 60).padStart(2, '0')}s</span>
                </span>
                <span className="text-sm font-medium text-amber-900 dark:text-amber-200">untracked</span>
              </p>
              <p className="mt-1.5 text-xs text-amber-900 dark:text-amber-100">Assign time to a task or log it as Break.</p>
              <button
                type="button"
                aria-expanded={Boolean(assignment)}
                onClick={event => { setAssignmentOpener(event.currentTarget); openAssignment(); }}
                className="mt-3 rounded-lg bg-amber-300 px-3 py-1.5 text-sm font-semibold text-amber-950 hover:bg-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 transition-colors"
              >
                Assign time
              </button>
            </div>
            <button type="button" onClick={() => consumeThrough(Date.now())} aria-label="Dismiss untracked time reminder" className="rounded-lg p-1.5 text-amber-800 hover:bg-amber-200/70 focus-visible:outline focus-visible:outline-2 dark:text-amber-100 dark:hover:bg-amber-800"><X aria-hidden="true" className="h-4 w-4" /></button>
          </motion.section>
        )}
      </AnimatePresence>
      {assignment && (
        <Suspense fallback={null}>
          <AssignUntrackedModal anchorElement={assignmentOpener} isOpen onClose={() => setAssignment(null)} startedAt={assignment.startedAt} endedAt={assignment.endedAt}
            canAssign={() => Boolean(assignment) && !remoteChill && !getChill() && activeSession?.status !== 'running' && readUntrackedIdleSince(uid) <= assignment.startedAt}
            onAssigned={() => { consumeThrough(assignment.endedAt); setAssignment(null); }} />
        </Suspense>
      )}
    </>
  );
}
