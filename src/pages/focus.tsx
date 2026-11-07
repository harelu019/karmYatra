import { useAuth } from '@/context/AuthContext';
import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FocusTimerView } from "@/components/focus/FocusTimerView";
const FocusStatsView = React.lazy(() => import("@/components/focus/FocusStatsView").then(module => ({ default: module.FocusStatsView })));
import { FocusRatingModal } from "@/components/focus/FocusRatingModal";
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { useFocusTimer } from "@/hooks/useFocusTimer";
import { useLocation } from "wouter";
import { useTasks } from "@/hooks/useTasks";
import type { SegmentTask } from "@/types/tasks";
import { Timer, BarChart3, NotebookPen, Sparkles, CalendarClock, Cloud, CheckCircle2, CloudOff, LoaderCircle, RotateCw } from "lucide-react";
import { formatDurationSeconds } from "@/utils/focusTime";
import { toast } from "@/lib/toast";
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useSettings } from '@/context/SettingsContext';
import { FocusNotesHistory } from '@/components/focus/FocusNotesHistory';

export default function FocusPage() {
  const { isLocalWorkspace } = useAuth();
  const [, setLocation] = useLocation();
  const searchParams = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const initialTab = searchParams.get("tab") === "stats" ? "stats" : "timer";
  const [activeTab, setActiveTab] = React.useState<"timer" | "stats" | "notes">(initialTab);
  const [sessionSync, setSessionSync] = React.useState<{ id: string; status: "saving" | "synced" | "error"; attempt: number } | null>(null);
  const inFlightSessionSaves = React.useRef(new Map<string, Promise<void>>());
  const persistedSessionIds = React.useRef(new Set<string>());

  const {
    sessions,
    addSession,
    editSession,
    deleteSession,
    todayFocusSeconds,
    exportData,
  } = useFocusSessions();

  const timer = useFocusTimer();
  const { calendar: { events } } = useCalendarIntegration();
  const { settings } = useSettings();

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

    setSessionSync({ id: sessionId, status: "saving", attempt: 1 });
    const save = (async () => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        setSessionSync({ id: sessionId, status: "saving", attempt });
        try {
          await addSession({ ...session, recordId: sessionId });
          persistedSessionIds.current.add(sessionId);
          setSessionSync({ id: sessionId, status: "synced", attempt });
          return;
        } catch (error) {
          lastError = error;
          if (attempt < 3) await new Promise((resolve) => window.setTimeout(resolve, 700 * 2 ** (attempt - 1)));
        }
      }
      setSessionSync({ id: sessionId, status: "error", attempt: 3 });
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
    const taskId = searchParams.get("taskId");
    if (taskId && !timer.activeSession?.taskId && allTasks && allTasks.length > 0) {
      const targetTask = allTasks.find((t: SegmentTask) => t.id === taskId);
      if (targetTask) {
        timer.setLinkedTask(
          targetTask.id,
          targetTask.title,
          targetTask.segmentId ?? null,
          targetTask.segmentName ?? null,
          targetTask.categoryId ?? null
        );
        toast.info(`Linked task: ${targetTask.title}`);
      }
    }
  }, [allTasks, timer.activeSession?.taskId]);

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
      setSessionSync({ id: recordId, status: "error", attempt: 3 });
      toast.error("Focus session could not sync. Your saved record is ready to retry.");
    });
  };

  const viewSwitcher = (
    <div className="flex items-center gap-1.5 self-start bg-muted/60 p-1 rounded-2xl border border-border/40">
      <button
        type="button"
        onClick={() => setActiveTab("timer")}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
          activeTab === "timer"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Timer className="w-3.5 h-3.5 text-primary" />
        Deep work
      </button>

      <button
        type="button"
        onClick={() => setActiveTab("stats")}
        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
          activeTab === "stats"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <BarChart3 className="w-3.5 h-3.5 text-violet-400" />
        Stats
      </button>
      <button type="button" onClick={() => setActiveTab("notes")} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${activeTab === "notes" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}><NotebookPen className="h-3.5 w-3.5" />Notes</button>
    </div>
  );

  React.useEffect(() => {
    const id = 'focus-session-sync';
    if (!sessionSync) return;
    if (sessionSync.status === 'saving') toast.loading('Saving your focus session', { id, description: `Your session is saved on this device. Sync attempt ${sessionSync.attempt} of 3.`, duration: Infinity });
    else if (sessionSync.status === 'synced') toast.success(isLocalWorkspace ? 'Focus session saved' : 'Focus session synced', { id, description: 'Your focus time and task breakdown are up to date.', duration: 4000 });
    else toast.error('Focus sync needs attention', { id, description: 'Your session is kept on this device. Retry when you are ready.', duration: Infinity,
      ...(pendingSession ? { action: { label: 'Retry', onClick: () => handleRatingSubmit(pendingSession.rating, pendingSession.ratingNote) } } : {}) });
  }, [sessionSync, pendingSession, isLocalWorkspace]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <main className="relative flex min-h-0 flex-1 py-3 sm:py-4">
        <div className="mx-auto flex w-full max-w-7xl min-h-0 flex-1 flex-col gap-3 px-3 sm:px-5">
          {/* Active Tab Content */}
          <AnimatePresence mode="wait" initial={false}>
            {activeTab === "timer" ? (
              <motion.div className="flex min-h-0 flex-1 flex-col gap-2" key="focus-timer" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                {calendarConflicts.length > 0 && <section role="status" className="flex shrink-0 flex-col gap-2 rounded-2xl border border-amber-400/35 bg-amber-400/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /><div><p className="text-xs font-semibold text-amber-100">Calendar conflict</p><p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-amber-100/80">{timer.activeSession?.status === 'running' ? 'This focus block overlaps' : timer.activeSession?.status === 'paused' ? 'Resuming this focus block would overlap' : 'A focus block of this length may overlap'} {calendarConflicts.map((event) => `${event.title} (${event.isAllDay ? 'all day' : `${event.dateId} · ${event.startTime}`})`).join(', ')}.</p></div></div>
                  <button type="button" onClick={() => setLocation('/schedule')} className="self-start whitespace-nowrap text-[11px] font-semibold text-amber-100 underline underline-offset-2 sm:self-center">View schedule</button>
                </section>}
                <FocusTimerView timer={timer} viewSwitcher={viewSwitcher} />
              </motion.div>
            ) : activeTab === "notes" ? (
              <motion.div key="focus-notes" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
                {viewSwitcher}
                <FocusNotesHistory sessions={sessions} editSession={editSession} />
              </motion.div>
            ) : (
              <motion.div key="focus-stats" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className="flex min-h-0 flex-1 flex-col items-start gap-6 overflow-y-auto">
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
