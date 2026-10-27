import * as React from "react";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Pause, Maximize2, X, Timer, Sparkles } from "lucide-react";
import { useFocusTimer } from "@/hooks/useFocusTimer";
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { formatDigitalTimer } from "@/utils/focusTime";

export function GlobalFloatingTimer() {
  const [location, setLocation] = useLocation();
  const [minimized, setMinimized] = React.useState(false);

  const { addSession } = useFocusSessions();
  const timer = useFocusTimer(async (sessionInput) => {
    return await addSession(sessionInput);
  });

  const { activeSession, remainingSeconds, startTimer, pauseTimer, resumeTimer } = timer;

  // Do not render if on the focus page itself, or if there is no active session
  if (location === "/focus") return null;
  if (!activeSession || activeSession.status === "idle") return null;

  const isRunning = activeSession.status === "running";
  const isPaused = activeSession.status === "paused";
  const phase = activeSession.phase;

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRunning) pauseTimer();
    else if (isPaused) resumeTimer();
    else startTimer();
  };

  const handleOpenFocusPage = () => {
    setLocation("/focus");
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.9 }}
        className="fixed bottom-5 right-5 z-50 select-none"
      >
        {minimized ? (
          /* Minimized Badge Bubble */
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="group flex items-center gap-2.5 px-3.5 py-2.5 rounded-full bg-card/90 border border-primary/40 backdrop-blur-xl shadow-2xl hover:scale-105 transition-all"
            title="Expand Focus HUD"
          >
            <span className={`w-2.5 h-2.5 rounded-full ${isRunning ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
            <span className="font-mono text-xs font-bold text-foreground tabular-nums">
              {formatDigitalTimer(remainingSeconds)}
            </span>
            <Timer className="w-3.5 h-3.5 text-primary group-hover:rotate-12 transition-transform" />
          </button>
        ) : (
          /* Full Floating Card */
          <div className="w-72 rounded-2xl border border-primary/30 bg-card/90 backdrop-blur-xl p-3.5 shadow-2xl shadow-black/20 flex flex-col gap-2.5">
            {/* Top Bar */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${isRunning ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-muted-foreground">
                  {phase === "focus" ? `${activeSession.mode} Focus` : "Break Time"}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  className="p-1 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition"
                  title="Minimize HUD"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Time & Title Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0">
                <span className="font-mono text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {formatDigitalTimer(remainingSeconds)}
                </span>
                <span className="text-xs text-muted-foreground truncate font-medium">
                  {activeSession.taskTitle || "Unlinked Focus Session"}
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="w-9 h-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition"
                  title={isRunning ? "Pause Session" : "Resume Session"}
                >
                  {isRunning ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenFocusPage}
                  className="w-9 h-9 rounded-xl bg-muted/70 hover:bg-muted text-foreground flex items-center justify-center transition"
                  title="Open Focus Workspace"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
