import * as React from "react";
import { useLocation } from "wouter";
import { motion, useDragControls } from "framer-motion";
import { Play, Pause, Maximize2, X, Timer, GripVertical, Pin } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useFocusTimer } from "@/hooks/useFocusTimer";
import { formatDigitalTimer } from "@/utils/focusTime";
import { clampFloatingPosition } from "@/utils/viewportPosition";
import { isDesktopApp } from "@/lib/platform/runtime";
import { toast } from "sonner";

const MINIMIZED_STORAGE_KEY = "focus-floating-timer-minimized";
let minimizedAcrossMounts = false;
try {
  minimizedAcrossMounts = localStorage.getItem(MINIMIZED_STORAGE_KEY) === "true";
} catch { /* Storage may be unavailable. */ }

export function GlobalFloatingTimer() {
  const [location, setLocation] = useLocation();
  // Keep the user's dismissal across component remounts (for example, when the
  // router or auth state refreshes while a focus session is still running).
  const [minimized, setMinimized] = React.useState(() => {
    return minimizedAcrossMounts;
  });
  const setMinimizedAndPersist = (value: boolean) => {
    minimizedAcrossMounts = value;
    setMinimized(value);
    try { localStorage.setItem(MINIMIZED_STORAGE_KEY, String(value)); }
    catch { /* Ignore unavailable storage. */ }
  };
  const dragControls = useDragControls();
  const boundsRef = React.useRef<HTMLDivElement>(null);
  const [savedPosition, setSavedPosition] = React.useState({ x: 0, y: 0 });

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("focus-floating-timer-position");
      if (saved) {
        const position: unknown = JSON.parse(saved);
        if (position && typeof position === 'object' &&
            Number.isFinite((position as { x?: unknown }).x) && Number.isFinite((position as { y?: unknown }).y)) {
          const { x, y } = position as { x: number; y: number };
          // Keep a visible portion of the draggable card inside the viewport after resize/display changes.
          setSavedPosition(clampFloatingPosition({ x, y }, window.innerWidth, window.innerHeight));
        }
      }
    } catch { /* Ignore malformed saved positions. */ }
  }, []);

  const timer = useFocusTimer();

  const { activeSession, remainingSeconds, startTimer, pauseTimer, resumeTimer } = timer;
  const desktop = isDesktopApp();

  // The standalone desktop overlay has its own compact timer surface.
  if (new URLSearchParams(window.location.search).get("window") === "focus-overlay") return null;
  // Do not render on the focus page itself. Desktop users can pin a quick-start pill
  // before a session exists; browser behavior remains unchanged.
  if (location === "/focus") return null;
  if ((!activeSession || activeSession.status === "idle") && !desktop) return null;

  const isRunning = activeSession?.status === "running";
  const isPaused = activeSession?.status === "paused";
  const phase = activeSession?.phase;

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRunning) pauseTimer();
    else if (isPaused) resumeTimer();
    else startTimer();
  };

  const handleOpenFocusPage = () => {
    setLocation("/focus");
  };

  const handlePinToDesktop = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      const status = await invoke<{ pinned: boolean; visibleOnAllWorkspaces: boolean }>("show_focus_overlay");
      if (!status.pinned) toast.error("The desktop focus pill opened, but this desktop session does not support always-on-top windows.");
      else if (!status.visibleOnAllWorkspaces) toast.info("The pill is on top of other apps. Cross-workspace visibility depends on your desktop system and may be unavailable.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The desktop focus pill could not be opened.");
    }
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: { offset: { x: number; y: number } }) => {
    const next = clampFloatingPosition({
      x: savedPosition.x + info.offset.x,
      y: savedPosition.y + info.offset.y,
    }, window.innerWidth, window.innerHeight);
    setSavedPosition(next);
    try { localStorage.setItem("focus-floating-timer-position", JSON.stringify(next)); } catch { /* Position is optional. */ }
  };

  return (
    <>
      <div ref={boundsRef} className="fixed inset-0 z-50 pointer-events-none" aria-hidden="true" />
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        drag
        dragListener={false}
        dragControls={dragControls}
        dragConstraints={boundsRef}
        dragMomentum={false}
        dragElastic={0}
        onDragEnd={handleDragEnd}
        style={{ x: savedPosition.x, y: savedPosition.y }}
        className="fixed bottom-5 right-5 z-50 select-none pointer-events-auto"
      >
        {minimized ? (
          /* Minimized Badge Bubble */
          <div className="group flex items-center gap-2 rounded-full border border-primary/40 bg-card/90 px-2.5 py-1.5 shadow-2xl backdrop-blur-xl transition-all hover:scale-105">
            <button
              type="button"
              onClick={() => setMinimizedAndPersist(false)}
              onPointerDown={(event) => dragControls.start(event)}
              className="flex items-center gap-2.5 py-1 text-left"
              title="Drag to move · click to expand"
            >
              <span className={`h-2.5 w-2.5 rounded-full ${isRunning ? "animate-pulse bg-emerald-500" : "bg-amber-400"}`} />
              <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                {activeSession ? formatDigitalTimer(remainingSeconds) : "Focus"}
              </span>
              <Timer className="h-3.5 w-3.5 text-primary transition-transform group-hover:rotate-12" />
            </button>
            {desktop && <button
              type="button"
              onClick={handlePinToDesktop}
              onPointerDown={(event) => event.stopPropagation()}
              className="rounded-full p-1.5 text-primary hover:bg-primary/15"
              title="Pin focus pill above your other apps"
              aria-label="Pin focus pill above other apps"
            ><Pin className="h-3 w-3" /></button>}
          </div>
        ) : (
          /* Full Floating Card */
          <div className="w-72 rounded-2xl border border-primary/30 bg-card/90 backdrop-blur-xl p-3.5 shadow-2xl shadow-black/20 flex flex-col gap-2.5">
            {/* Top Bar */}
            <div className="flex items-center justify-between">
              <div
                className="flex items-center gap-2 cursor-grab active:cursor-grabbing touch-none"
                onPointerDown={(event) => dragControls.start(event)}
                title="Drag to move focus timer"
              >
                <GripVertical className="w-3.5 h-3.5 text-muted-foreground/60" />
                <span className={`w-2 h-2 rounded-full ${isRunning ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-muted-foreground">
                  {activeSession ? phase === "focus" ? `${activeSession.mode} Focus` : "Break Time" : "Focus timer"}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMinimizedAndPersist(true)}
                  className="p-1 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition"
                  title="Minimize HUD"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                {desktop && <button
                  type="button"
                  onClick={handlePinToDesktop}
                  className="rounded-lg p-1 text-primary transition hover:bg-primary/10"
                  title="Pin focus pill above your other apps"
                  aria-label="Pin focus pill above other apps"
                ><Pin className="h-3.5 w-3.5" /></button>}
              </div>
            </div>

            {/* Time & Title Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0">
                <span className="font-mono text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {formatDigitalTimer(remainingSeconds)}
                </span>
                <span className="text-xs text-muted-foreground truncate font-medium">
                  {activeSession?.taskTitle || (activeSession ? "Unlinked Focus Session" : "Ready when you are")}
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
    </>
  );
}
