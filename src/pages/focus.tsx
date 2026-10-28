import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FocusTimerView } from "@/components/focus/FocusTimerView";
import { FocusStatsView } from "@/components/focus/FocusStatsView";
import { FocusRatingModal } from "@/components/focus/FocusRatingModal";
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { useFocusTimer } from "@/hooks/useFocusTimer";
import { useLocation } from "wouter";
import { useTasks } from "@/hooks/useTasks";
import type { SegmentTask } from "@/types/tasks";
import { Timer, BarChart3, Sparkles } from "lucide-react";
import { formatDurationSeconds } from "@/utils/focusTime";
import { toast } from "sonner";

export default function FocusPage() {
  const [location] = useLocation();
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

  const timer = useFocusTimer(async (sessionInput) => {
    return await addSession(sessionInput);
  });

  const { allTasks } = useTasks();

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
                <FocusTimerView timer={timer} getTaskFocusSeconds={getFocusSecondsForTask} viewSwitcher={viewSwitcher} />
              </motion.div>
            ) : (
              <motion.div key="focus-stats" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className="flex flex-col items-start gap-6">
                {viewSwitcher}
                <FocusStatsView sessions={sessions} onAddSession={addSession} onEditSession={editSession} onDeleteSession={deleteSession} onExport={exportData} todayFocusSeconds={todayFocusSeconds} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Rating Modal after Focus phase completion */}
      {timer.pendingRatingSession && (
        <FocusRatingModal
          session={timer.pendingRatingSession}
          onSubmit={handleRatingSubmit}
          onClose={() => timer.setPendingRatingSession(null)}
        />
      )}
    </div>
  );
}
