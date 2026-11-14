import { ChillTimerView } from '@/components/chill/ChillTimerView';
import { Coffee } from 'lucide-react';
import { BreakInspirationSettings } from '@/components/focus/BreakInspiration';
import { useAuth } from '@/context/AuthContext';
import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FocusTimerView } from "@/components/focus/FocusTimerView";
const FocusStatsView = React.lazy(() => import("@/components/focus/FocusStatsView").then(module => ({ default: module.FocusStatsView })));
import { FocusRatingModal } from "@/components/focus/FocusRatingModal";
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { useFocusTimer } from "@/hooks/useFocusTimer";
import { useLocation, useSearch } from "wouter";
import { useTasks } from "@/hooks/useTasks";
import { Timer, BarChart3, NotebookPen, Sparkles, CalendarClock, Cloud, CheckCircle2, CloudOff, LoaderCircle, RotateCw } from "lucide-react";
import { formatDurationSeconds } from "@/utils/focusTime";
import { toast } from "@/lib/toast";
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useSettings } from '@/context/SettingsContext';
import { FocusNotesHistory } from '@/components/focus/FocusNotesHistory';
import { observePendingWrite } from '@/lib/pendingWrite';
import { bannerMotion, surfaceMotion } from '@/lib/uiMotion';

export default function FocusPage() {
  const { isLocalWorkspace } = useAuth();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const requestedTaskId = searchParams.get('taskId');
  const handledTaskRequest = React.useRef<string | null>(null);
  const tabParam = searchParams.get('tab');
  const requestedTab = tabParam === 'chill' ? 'break' : tabParam;
  const initialTab = requestedTab === 'stats' || requestedTab === 'notes' || requestedTab === 'break' ? requestedTab : 'timer';
  const [activeTab, setActiveTab] = React.useState<'timer' | 'stats' | 'notes' | 'break'>(initialTab);
  React.useEffect(() => { setActiveTab(initialTab); }, [initialTab]);
  React.useEffect(() => {
    const showTechnique = () => setActiveTab(current => current === 'break' ? current : 'timer');
    window.addEventListener('karmyatra:focus-session-ended', showTechnique);
    return () => window.removeEventListener('karmyatra:focus-session-ended', showTechnique);
  }, []);
  const [sessionSync, setSessionSync] = React.useState<{ id: string; status: "saving" | "queued" | "synced" | "error"; attempt: number } | null>(null);
  const inFlightSessionSaves = React.useRef(new Map<string, Promise<void>>());
  const persistedSessionIds = React.useRef(new Set<string>());
  const dismissedSyncNotices = React.useRef(new Set<string>());
  const queuedSyncNotices = React.useRef(new Set<string>());
  const currentSyncId = React.useRef<string | null>(null);

  React.useEffect(() => () => { toast.dismiss('focus-session-sync'); }, []);

  const {
    sessions,
    addSession,
    editSession,
    deleteSession,
    todayFocusSeconds,
    exportData,
  } = useFocusSessions();

  const timer = useFocusTimer();
  const linkCurrentTask = React.useRef(timer.setLinkedTask);
  linkCurrentTask.current = timer.setLinkedTask;
  const { calendar: { events } } = useCalendarIntegration();
  const { settings } = useSettings();
  const systemReducedMotion = useReducedMotion();

  const { allTasks } = useTasks();

  React.useEffect(() => {
    if (sessionSync?.status !== "synced") return;
    const syncedId = sessionSync.id;
    const timeout = window.setTimeout(() => {
      setSessionSync((current) => current?.id === syncedId && current.status === "synced" ? null : current);
    }, 3_000);
    return () => window.clearTimeout(timeout);
  }, [sessionSync]);

  const pendingSession = timer.pendingRatingSession;

  const persistSessionInBackground = React.useCallback((session: NonNullable<typeof pendingSession>) => {
    const sessionId = session.recordId ?? `${session.startedAt}:${session.endedAt}`;
    if (persistedSessionIds.current.has(sessionId)) return Promise.resolve();
    const existing = inFlightSessionSaves.current.get(sessionId);
    if (existing) return existing;

    currentSyncId.current = sessionId;
    const report = (status: NonNullable<typeof sessionSync>['status'], attempt: number) => {
      // An older queued write can settle after a more recent focus session.
      if (currentSyncId.current === sessionId) setSessionSync({ id: sessionId, status, attempt });
    };
    const save = (async () => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        report("saving", attempt);
        try {
          await observePendingWrite(addSession({ ...session, recordId: sessionId }), () => report("queued", attempt));
          persistedSessionIds.current.add(sessionId);
          report("synced", attempt);
          return;
        } catch (error) {
          lastError = error;
          if (attempt < 3) await new Promise((resolve) => window.setTimeout(resolve, 700 * 2 ** (attempt - 1)));
        }
      }
      report("error", 3);
      throw lastError instanceof Error ? lastError : new Error("Session sync failed");
    })().finally(() => {
      inFlightSessionSaves.current.delete(sessionId);
    });
    inFlightSessionSaves.current.set(sessionId, save);
    return save;
  }, [addSession]);

  const calendarConflicts = React.useMemo(() => {
    const session = timer.activeSession;
    if (session && session.phase !== 'focus') return [];
    const now = Date.now();
    const durationSeconds = session?.targetDurationSeconds
      ? session.status === 'running' ? Math.max(0, session.targetDurationSeconds - session.elapsedSeconds - Math.max(0, now - session.lastTickAt) / 1000) : Math.max(0, session.targetDurationSeconds - session.elapsedSeconds)
      : settings.pomodoroFocusDuration * 60;
    const focusEnd = session?.mode === 'flow' ? Number.POSITIVE_INFINITY : now + durationSeconds * 1000;
    const toEpoch = (dateId: string, time: string, nextDay: boolean) => {
      const [year, month, day] = dateId.split('-').map(Number);
      const [hour, minute] = time.split(':').map(Number);
      return new Date(year, month - 1, day + (nextDay ? 1 : 0), hour, minute || 0).getTime();
    };
    return events.filter((event) => {
      let eventStart: number;
      let eventEnd: number;
      if (event.isAllDay) {
        eventStart = toEpoch(event.dateId, '00:00', false);
        const [year, month, day] = event.dateId.split('-').map(Number);
        eventEnd = new Date(year, month - 1, day + 1).getTime();
      } else {
        const startMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(event.startTime);
        const endMatch = /^(24:00|([01]\d|2[0-3]):([0-5]\d))$/.exec(event.endTime);
        if (!startMatch || !endMatch) return false;
        eventStart = toEpoch(event.dateId, event.startTime, false);
        eventEnd = endMatch[1] === '24:00'
          ? toEpoch(event.dateId, '00:00', true)
          : toEpoch(event.dateId, event.endTime, false);
      }
      return eventEnd > now && eventStart < focusEnd && eventStart < eventEnd;
    }).sort((a, b) => a.dateId.localeCompare(b.dateId) || a.startTime.localeCompare(b.startTime)).slice(0, 3);
  }, [events, timer.activeSession, settings.pomodoroFocusDuration]);

  React.useEffect(() => {
    if (!requestedTaskId) { handledTaskRequest.current = null; return; }
    if (handledTaskRequest.current === requestedTaskId) return;
    const target = allTasks.find((task) => task.id === requestedTaskId && task.status === 'pending');
    if (!target) return;
    handledTaskRequest.current = requestedTaskId;
    if (timer.activeSession?.taskId === target.id) return;
    const linkTask = () => linkCurrentTask.current(target.id, target.title, target.segmentId, target.segmentName, target.categoryId ?? null);
    if (timer.activeSession?.status === 'running' && timer.activeSession.taskId) {
      toast.warning(`Focus is already running. Switch to ${target.title}?`, { action: { label: 'Switch task', onClick: linkTask } });
    } else linkTask();
  }, [allTasks, requestedTaskId, timer.activeSession?.status, timer.activeSession?.taskId]);

  const handleRatingSubmit = (rating?: number, note?: string) => {
    const session = timer.pendingRatingSession;
    if (!session) return;
    const completedSession = { ...session, rating, ratingNote: note };
    const recordId = session.recordId ?? `${session.startedAt}:${session.endedAt}`;

    // Invoke the durable write before dismissing the locally persisted prompt,
    // but never hold the modal hostage to a server acknowledgement. Firestore's
    // persistent cache (and the device workspace) can queue this while offline.
    const save = persistSessionInBackground(completedSession);
    timer.setPendingRatingSession(null);
    toast.success(navigator.onLine ? "Focus session saved" : "Focus session saved offline and queued to sync");
    void save.catch(() => {
      // Restore the complete record, including the chosen rating/reflection, so
      // a rejected permission/write cannot silently lose completed focus time.
      timer.setPendingRatingSession(completedSession);
      if (currentSyncId.current === recordId) setSessionSync({ id: recordId, status: "error", attempt: 3 });
    });
  };

  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);
  const tabPanelMotion = surfaceMotion(reducedMotion);

  const viewSwitcher = (
    <div className="flex flex-wrap items-center gap-3"><div className="app-glass-surface flex items-center gap-1.5 self-start bg-muted/60 p-1 rounded-2xl border border-border/40">
      <button
        type="button"
        aria-pressed={activeTab === "timer"}
        onClick={() => setActiveTab("timer")}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${
          activeTab === "timer"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Timer className="w-3.5 h-3.5 text-primary" />
        Deep work
      </button>
      <button type="button" aria-pressed={activeTab === 'break'} onClick={() => setActiveTab('break')}
        className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${activeTab === 'break' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
        <Coffee className="h-3.5 w-3.5 text-teal-600 dark:text-teal-300" /> Break
      </button>

      <button
        type="button"
        aria-pressed={activeTab === "stats"}
        onClick={() => setActiveTab("stats")}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${
          activeTab === "stats"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <BarChart3 className="w-3.5 h-3.5 text-violet-400" />
        Stats
      </button>
      <button type="button" aria-pressed={activeTab === "notes"} onClick={() => setActiveTab("notes")} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors duration-200 ease-out motion-reduce:transition-none ${activeTab === "notes" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><NotebookPen className="h-3.5 w-3.5" />Notes</button>
    </div><BreakInspirationSettings /></div>
  );

  React.useEffect(() => {
    const id = 'focus-session-sync';
    if (!sessionSync) { toast.dismiss(id); return; }
    if (dismissedSyncNotices.current.has(sessionSync.id)) return;
    const onDismiss = () => { dismissedSyncNotices.current.add(sessionSync.id); };
    if (sessionSync.status === 'saving') toast.loading('Saving your focus session', { id, onDismiss, description: `Your session is saved on this device. Sync attempt ${sessionSync.attempt} of 3.`, duration: Infinity });
    else if (sessionSync.status === 'queued') {
      if (queuedSyncNotices.current.has(sessionSync.id)) return;
      queuedSyncNotices.current.add(sessionSync.id);
      toast.warning(isLocalWorkspace ? 'Focus session still saving' : 'Focus session waiting to sync', { id, onDismiss, icon: <CloudOff className="h-4 w-4" />, description: isLocalWorkspace ? 'Saving on this device is taking longer than expected. Keep this window open until it finishes.' : 'Cloud sync is taking longer than expected. Your session is queued on this device and will sync automatically when the connection is available.', duration: 7000 });
    }
    else if (sessionSync.status === 'synced') toast.success(isLocalWorkspace ? 'Focus session saved' : 'Focus session synced', { id, description: 'Your focus time and task breakdown are up to date.', duration: 4000 });
    else toast.error('Focus sync needs attention', { id, onDismiss, icon: undefined, description: 'Your session is kept on this device. Retry when you are ready.', duration: Infinity,
      ...(pendingSession ? { action: { label: 'Retry', onClick: () => handleRatingSubmit(pendingSession.rating, pendingSession.ratingNote) } } : {}) });
  }, [sessionSync, pendingSession, isLocalWorkspace]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-foreground">
      <main className="workspace-page relative flex min-h-0 flex-1">
        <div className="flex w-full min-h-0 flex-1 flex-col gap-3">
          {/* Active Tab Content */}
          <AnimatePresence mode="wait" initial={false}>
            {activeTab === "timer" ? (
              <motion.div className="flex min-h-0 flex-1 flex-col gap-2" key="focus-timer" {...tabPanelMotion}>
                <AnimatePresence initial={false}>
                  {calendarConflicts.length > 0 && (
                    <motion.section key="focus-calendar-conflicts" {...bannerMotion(reducedMotion)} role="status" className="flex shrink-0 flex-col gap-2 rounded-2xl border border-amber-400/35 bg-amber-400/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /><div><p className="text-xs font-semibold text-amber-100">Calendar conflict</p><p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-amber-100/80">{timer.activeSession?.status === 'running' ? 'This focus block overlaps' : timer.activeSession?.status === 'paused' ? 'Resuming this focus block would overlap' : 'A focus block of this length may overlap'} {calendarConflicts.map((event) => `${event.title} (${event.isAllDay ? 'all day' : `${event.dateId} · ${event.startTime}`})`).join(', ')}.</p></div></div>
                      <button type="button" onClick={() => setLocation('/schedule')} className="self-start whitespace-nowrap text-[11px] font-semibold text-amber-100 underline underline-offset-2 sm:self-center">View schedule</button>
                    </motion.section>
                  )}
                </AnimatePresence>
                <AnimatePresence initial={false}>
                  {timer.chill && (
                    <motion.div key="focus-chill-running" {...bannerMotion(reducedMotion)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-600/25 p-3 text-sm">
                      <span>Break is running. Your focus session is paused.</span>
                      <button type="button" className="font-semibold text-teal-700 underline dark:text-teal-300" onClick={() => setActiveTab('break')}>View Break timer</button>
                    </motion.div>
                  )}
                </AnimatePresence>
                <FocusTimerView timer={timer} viewSwitcher={viewSwitcher} />
              </motion.div>
            ) : activeTab === "break" ? (
              <motion.div key="chill-timer" className="flex min-h-0 flex-1 flex-col" {...tabPanelMotion}>
                <ChillTimerView viewSwitcher={viewSwitcher} />
              </motion.div>
            ) : activeTab === "notes" ? (
              <motion.div key="focus-notes" {...tabPanelMotion} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
                {viewSwitcher}
                <FocusNotesHistory sessions={sessions} editSession={editSession} />
              </motion.div>
            ) : (
              <motion.div key="focus-stats" {...tabPanelMotion} className="flex min-h-0 flex-1 flex-col items-start gap-6 overflow-y-auto">
                {viewSwitcher}
                <React.Suspense fallback={<div role="status" className="p-8 text-muted-foreground">Loading focus history…</div>}><FocusStatsView sessions={sessions} onAddSession={addSession} onEditSession={editSession} onDeleteSession={deleteSession} onExport={exportData} todayFocusSeconds={todayFocusSeconds} /></React.Suspense>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Rating Modal after Focus phase completion */}
      {timer.pendingRatingSession && (
        <FocusRatingModal
          key={timer.pendingRatingSession.recordId ?? timer.pendingRatingSession.startedAt}
          session={timer.pendingRatingSession}
          onSubmit={handleRatingSubmit}
        />
      )}
    </div>
  );
}
