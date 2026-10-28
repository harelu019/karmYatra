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
import { Timer, BarChart3, Sparkles, CalendarClock } from "lucide-react";
import { formatDurationSeconds } from "@/utils/focusTime";
import { toast } from "sonner";
import { useCalendarEvents } from '@/hooks/useCalendarEvents';
import { useSettings } from '@/context/SettingsContext';

export default function FocusPage() {
  const [, setLocation] = useLocation();
  const searchParams = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const initialTab = searchParams.get("tab") === "stats" ? "stats" : "timer";
  const [activeTab, setActiveTab] = React.useState<"timer" | "stats">(initialTab);

  const {
    sessions,
    addSession,
    editSession,
    deleteSession,
    getFocusSecondsForTask,
    todayFocusSeconds,
    exportData,
  } = useFocusSessions();

  const timer = useFocusTimer();
  const { events } = useCalendarEvents();
  const { settings } = useSettings();

  const { allTasks } = useTasks();

  const calendarConflicts = React.useMemo(() => {
    const session = timer.activeSession;
    if (session && session.phase !== 'focus') return [];
    const now = Date.now();
    const durationSeconds = session?.targetDurationSeconds
      ? session.status === 'running' ? timer.remainingSeconds : Math.max(0, session.targetDurationSeconds - session.elapsedSeconds)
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

  const handleRatingSubmit = async (rating?: number, note?: string) => {
    if (!timer.pendingRatingSession) return;
    try {
      await addSession({
        ...timer.pendingRatingSession,
        rating,
        ratingNote: note,
      });
      timer.setPendingRatingSession(null);
      toast.success("Focus session logged!");
    } catch {
      toast.error("Failed to save session record");
      throw new Error("Focus session could not be saved");
    }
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
    </div>
  );

  return (
    <div className="flex flex-col bg-background text-foreground">
      <main className="relative flex flex-1 py-5 sm:py-8">
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 sm:px-6 md:px-8">
          {/* Active Tab Content */}
          <AnimatePresence mode="wait" initial={false}>
            {activeTab === "timer" ? (
              <motion.div key="focus-timer" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                {calendarConflicts.length > 0 && <section role="status" className="mb-5 flex flex-col gap-2 rounded-2xl border border-amber-400/35 bg-amber-400/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /><div><p className="text-xs font-semibold text-amber-100">Calendar conflict</p><p className="mt-1 text-[11px] leading-relaxed text-amber-100/80">{timer.activeSession?.status === 'running' ? 'This focus block overlaps' : timer.activeSession?.status === 'paused' ? 'Resuming this focus block would overlap' : 'A focus block of this length may overlap'} {calendarConflicts.map((event) => `${event.title} (${event.isAllDay ? 'all day' : `${event.dateId} · ${event.startTime}`})`).join(', ')}.</p></div></div>
                  <button type="button" onClick={() => setLocation('/schedule')} className="self-start whitespace-nowrap text-[11px] font-semibold text-amber-100 underline underline-offset-2 sm:self-center">View schedule</button>
                </section>}
                <FocusTimerView timer={timer} getTaskFocusSeconds={getFocusSecondsForTask} viewSwitcher={viewSwitcher} />
              </motion.div>
            ) : (
              <motion.div key="focus-stats" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className="flex flex-col items-start gap-6">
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
