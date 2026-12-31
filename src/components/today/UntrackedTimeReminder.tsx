import { useChillSessions } from '@/hooks/useChillSessions';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CssPresence } from '@/components/ui/css-motion';
import { useAuth } from '@/context/AuthContext';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { advanceUntrackedIdleSince, readUntrackedIdleSince, untrackedActivityBoundary, untrackedIdleKey, UNTRACKED_IDLE_CHANGED } from '@/utils/untrackedIdleSince';
import { Clock3, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useWallClock } from '@/hooks/useWallClock';
import { formatDurationSeconds } from '@/utils/focusTime';
import { resolveDayBoundaryTimes } from '@/utils/dayWindow';
import { untrackedWorkInterval } from '@/utils/untrackedWorkInterval';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useImmersiveActive } from '@/hooks/useImmersiveActive';
import { focusKeyboardElement } from '@/utils/workspaceKeyboardFocus';

const AssignUntrackedModal = lazy(() => import('./AssignUntrackedModal').then((module) => ({ default: module.AssignUntrackedModal })));
const MANUAL_ALLOCATE_MIN_MS = 60_000;

export function UntrackedTimeReminder() {
  const { settings } = useSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { activeSession, pendingFocusRecords, chill, remoteChill, getChill } = useFocusTimer();
  const { sessions: chillSessions } = useChillSessions();
  const { sessions } = useFocusSessions();
  const { activeDayRecord, currentDayState } = useDayCycle();
  const isDayActive = currentDayState === 'open' || Boolean(activeDayRecord?.startedAt && !activeDayRecord?.endedAt);
  const actualStartMs = activeDayRecord?.startedAt ? Date.parse(activeDayRecord.startedAt) : null;
  const actualEndMs = activeDayRecord?.endedAt ? Date.parse(activeDayRecord.endedAt) : null;
  const running = activeSession?.status === 'running' || Boolean(chill || remoteChill);
  const enabled = settings.untrackedReminderEnabled;
  const [savedIdleSince, setSavedIdleSince] = useState(() => readUntrackedIdleSince(uid));
  const [assignmentOpener, setAssignmentOpener] = useState<HTMLElement | null>(null);
  const [assignment, setAssignment] = useState<{ startedAt: number; endedAt: number; initialTaskId?: string; allowTimeAdjustment?: boolean } | null>(null);
  // Reconcile durable records too, including assignments saved just before reload.
  const activityBoundary = useMemo(() => untrackedActivityBoundary(activeSession, [...sessions, ...pendingFocusRecords, ...chillSessions].filter(session =>
    // addSession publishes an optimistic record before its durable save settles.
    // The open assignment is consumed only by its successful onAssigned callback.
    !assignment || Date.parse(session.startedAt) !== assignment.startedAt || Date.parse(session.endedAt) !== assignment.endedAt)),
    [activeSession, sessions, pendingFocusRecords, chillSessions, assignment]);
  const idleSince = Math.max(savedIdleSince, activityBoundary);
  const immersiveActive = useImmersiveActive();
  // Keep ticking through Immersion/Zen so the reminder threshold fires and elapsed seconds stay live.
  const now = useWallClock(1000, enabled && !running && isDayActive, 0, true);
  const latestRef = useRef({
    uid,
    isDayActive,
    running,
    idleSince,
    actualStartMs,
    actualEndMs,
    settings,
  });
  latestRef.current = { uid, isDayActive, running, idleSince, actualStartMs, actualEndMs, settings };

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

  // Allow Alt+S on any focused task row to allocate live untracked time even if the passive reminder banner is disabled.
  useEffect(() => {
    const onAssignTask = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: string; anchorElement?: HTMLElement | null }>).detail;
      const taskId = detail?.taskId;
      if (!taskId) return;
      const state = latestRef.current;
      if (!state.isDayActive) {
        toast.info('Start your day first to allocate untracked time.');
        return;
      }
      if (state.running) {
        toast.info('Pause your active session before allocating untracked time.');
        return;
      }
      const { wakeTime, endTime } = resolveDayBoundaryTimes(state.settings);
      const interval = untrackedWorkInterval(
        Date.now(),
        Math.max(readUntrackedIdleSince(state.uid), state.idleSince),
        wakeTime,
        endTime,
        state.actualStartMs,
        state.actualEndMs,
        state.isDayActive,
      );
      if (!interval || interval.endedAt - interval.startedAt < MANUAL_ALLOCATE_MIN_MS) {
        toast.info('No untracked time to allocate right now (less than 1 minute since last activity).');
        return;
      }
      setAssignmentOpener(detail?.anchorElement ?? null);
      setAssignment({
        startedAt: interval.startedAt,
        endedAt: interval.endedAt,
        initialTaskId: taskId,
        allowTimeAdjustment: true,
      });
    };
    window.addEventListener('karmyatra:assign-untracked-task', onAssignTask);
    return () => window.removeEventListener('karmyatra:assign-untracked-task', onAssignTask);
  }, []);

  function consumeThrough(boundary: number) {
    setSavedIdleSince(advanceUntrackedIdleSince(uid, boundary));
  }

  const { wakeTime, endTime } = resolveDayBoundaryTimes(settings);
  const currentInterval = enabled && !running && isDayActive
    ? untrackedWorkInterval(now, idleSince, wakeTime, endTime, actualStartMs, actualEndMs, isDayActive)
    : null;
  const seconds = currentInterval ? Math.floor((currentInterval.endedAt - currentInterval.startedAt) / 1000) : 0;
  const threshold = settings.untrackedReminderMinutes * 60;
  // Keep the untracked time reminder visible across all routes and above open drawers/dialogs.
  // Clicking Assign time hides only this card while AssignUntrackedModal takes focus directly above it.
  const showReminder = Boolean((enabled && !running && isDayActive && currentInterval && seconds >= threshold) || (assignment && !assignment.initialTaskId));

  function openAssignment() {
    if (!isDayActive) return;
    // A late click can occur between the last visible clock tick and bedtime.
    const interval = untrackedWorkInterval(Date.now(), idleSince, wakeTime, endTime, actualStartMs, actualEndMs, isDayActive);
    if (interval && interval.endedAt - interval.startedAt >= threshold * 1000) {
      setAssignment({ startedAt: interval.startedAt, endedAt: interval.endedAt, allowTimeAdjustment: true });
    }
  }

  function closeAssignment() {
    const opener = assignmentOpener;
    setAssignment(null);
    if (opener?.isConnected) {
      requestAnimationFrame(() => focusKeyboardElement(opener));
    }
  }

  const reminderCard = (
    <CssPresence open={showReminder}>
      {(state) => (
        <section
          key="untracked-time-reminder"
          data-state={state}
          data-floating-layer="true"
          data-compact={immersiveActive ? "true" : undefined}
          aria-label="Untracked time reminder"
          className={cn(
            "ui-presence-surface fixed bottom-[calc(3.5rem+env(safe-area-inset-bottom))] left-2.5 right-2.5 z-[10020] flex rounded-xl border border-amber-300 bg-amber-50 text-amber-950 shadow-xl sm:left-auto sm:right-4 sm:rounded-2xl md:bottom-5 md:right-5 [@media(max-height:540px)]:bottom-[calc(3.25rem+env(safe-area-inset-bottom))] [@media(max-height:540px)]:left-auto [@media(max-height:540px)]:right-3 [@media(max-height:540px)]:w-auto [@media(max-height:540px)]:max-w-[calc(100vw-1.5rem)] [@media(max-height:540px)]:items-center [@media(max-height:540px)]:px-2.5 [@media(max-height:540px)]:py-2 dark:border-amber-500/55 dark:bg-amber-950 dark:text-amber-50",
            immersiveActive
              ? "items-center gap-2 px-2.5 py-1.5 sm:w-auto sm:max-w-[calc(100vw-2rem)] sm:gap-2.5 sm:px-3 sm:py-2"
              : "items-start gap-2 p-2.5 sm:w-[min(22rem,calc(100vw-2rem))] sm:gap-2.5 sm:p-3.5",
            assignment ? "pointer-events-none invisible" : "pointer-events-auto",
          )}
        >
          <span className={cn("shrink-0 rounded-lg bg-amber-200/70 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200", immersiveActive ? "p-1.5" : "p-1.5 sm:rounded-xl sm:p-2")}><Clock3 aria-hidden="true" className={cn(immersiveActive ? "h-4 w-4" : "h-4 w-4 sm:h-5 sm:w-5")} /></span>
          <div className={cn("min-w-0 flex-1 [@media(max-height:540px)]:flex [@media(max-height:540px)]:items-center [@media(max-height:540px)]:gap-2.5", immersiveActive && "flex items-center justify-between gap-2.5")}>
            <div className={cn("min-w-0", immersiveActive && "flex items-baseline gap-1.5")}>
              <p role="status" className={cn("font-semibold leading-tight [@media(max-height:540px)]:text-[11px] [@media(max-height:540px)]:uppercase [@media(max-height:540px)]:tracking-wide [@media(max-height:540px)]:opacity-85", immersiveActive ? "sr-only" : "text-xs sm:text-sm")}>Time to check in</p>
              <p className={cn("flex flex-wrap items-baseline gap-x-1.5 leading-tight", immersiveActive ? "mt-0 flex-nowrap" : "mt-0.5 sm:mt-1 sm:gap-x-2")}>
                <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                  <strong className={cn("font-bold tabular-nums [@media(max-height:540px)]:text-base", immersiveActive ? "text-sm sm:text-base" : "text-lg sm:text-2xl")}>{formatDurationSeconds(seconds)}</strong>
                  <span className="text-xs font-medium tabular-nums sm:text-sm">{String(seconds % 60).padStart(2, '0')}s</span>
                </span>
                <span className={cn("font-medium text-amber-900 dark:text-amber-200", immersiveActive ? "text-[11px] sm:text-xs" : "text-xs sm:text-sm")}>untracked</span>
              </p>
            </div>
            {!immersiveActive && (
              <p className="mt-1 text-[11px] text-amber-900 sm:mt-1.5 sm:text-xs [@media(max-height:540px)]:hidden dark:text-amber-100">Assign time to a task or log it as Break.</p>
            )}
            <button
              type="button"
              aria-expanded={Boolean(assignment)}
              onClick={event => { setAssignmentOpener(event.currentTarget); openAssignment(); }}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-lg bg-amber-300 font-semibold text-amber-950 transition-colors hover:bg-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 [@media(max-height:540px)]:mt-0",
                immersiveActive ? "mt-0 px-2.5 py-1 text-xs" : "mt-2 px-2.5 py-1 text-xs sm:mt-2.5 sm:px-3 sm:py-1.5 sm:text-sm",
              )}
            >
              Assign time
            </button>
          </div>
          <button type="button" onClick={() => consumeThrough(Date.now())} aria-label="Dismiss untracked time reminder" className="shrink-0 rounded-lg p-1 text-amber-800 hover:bg-amber-200/70 focus-visible:outline focus-visible:outline-2 sm:p-1.5 dark:text-amber-100 dark:hover:bg-amber-800"><X aria-hidden="true" className="h-3.5 w-3.5 sm:h-4 sm:w-4" /></button>
        </section>
      )}
    </CssPresence>
  );

  return (
    <>
      {typeof document !== 'undefined' ? createPortal(reminderCard, document.body) : reminderCard}
      {assignment && (
        <Suspense fallback={null}>
          <AssignUntrackedModal
            anchorElement={assignmentOpener}
            isOpen
            onClose={closeAssignment}
            startedAt={assignment.startedAt}
            endedAt={assignment.endedAt}
            initialTaskId={assignment.initialTaskId}
            allowTimeAdjustment={assignment.allowTimeAdjustment}
            canAssign={() => Boolean(assignment) && !remoteChill && !getChill() && activeSession?.status !== 'running' && readUntrackedIdleSince(uid) <= assignment.startedAt}
            onAssigned={(assignedEndMs) => { consumeThrough(assignedEndMs ?? assignment.endedAt); closeAssignment(); }}
          />
        </Suspense>
      )}
    </>
  );
}
