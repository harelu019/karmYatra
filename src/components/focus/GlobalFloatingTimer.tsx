import { ChillClock } from '@/components/chill/ChillClock';
import * as React from "react";
import { useLocation } from "wouter";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "framer-motion";
import { Maximize2, X, Timer, GripVertical, Pin } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useFocusTimer, useFocusTimerDisplay } from "@/hooks/useFocusTimer";
import { formatDigitalTimer } from "@/utils/focusTime";
import { clampFloatingPosition } from "@/utils/viewportPosition";
import { isDesktopApp } from "@/lib/platform/runtime";
import { notificationMotion } from "@/lib/uiMotion";
import { FocusTimerPill } from './FocusTimerPill';
import { toast } from "@/lib/toast";
import { useSettings } from "@/context/SettingsContext";

function FloatingTimeText() {
  const seconds = useFocusTimerDisplay();
  return <>{seconds < 0 ? `+${formatDigitalTimer(Math.abs(seconds))}` : formatDigitalTimer(seconds)}</>;
}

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
  const { settings } = useSettings();
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);

  const { activeSession, startTimer, pauseTimer, resumeTimer, chill, stopChill } = timer;
  const desktop = isDesktopApp();

  const isOverlayWindow = new URLSearchParams(window.location.search).get("window") === "focus-overlay";
  const isFocusRoute = location.split("?")[0] === "/focus";
  const visible = !isOverlayWindow && !isFocusRoute && settings.showFloatingFocusStarter;

  const isRunning = Boolean(chill) || activeSession?.status === "running";
  const isPaused = activeSession?.status === "paused";
  const phase = activeSession?.phase;

  const handleOpenFocusPage = () => {
    setLocation(chill ? "/focus?tab=break" : "/focus");
  };

  const handlePinToDesktop = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      const status = await invoke<{ pinned: boolean; visibleOnAllWorkspaces: boolean }>("show_focus_overlay");
      if (!status.pinned) toast.error("The desktop focus pill opened, but this desktop session does not support always-on-top windows.");
      else if (!status.visibleOnAllWorkspaces) toast.warning("The pill is on top of other apps. Cross-workspace visibility depends on your desktop system and may be unavailable.");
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

  const motionProps = notificationMotion(reducedMotion);

  return (
    <>
      {visible && <div ref={boundsRef} className="fixed inset-0 z-50 pointer-events-none" aria-hidden="true" />}
      <AnimatePresence initial={false}>
        {visible && (
          <motion.div
            key="global-floating-timer"
            initial={motionProps.initial}
            animate={motionProps.animate}
            exit={motionProps.exit}
            transition={motionProps.transition}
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
              <div className="group flex items-center gap-2 rounded-full border border-primary/40 bg-card/90 px-2.5 py-1.5 shadow-2xl surface-tint transition-all hover:scale-105">
                <button
                  type="button"
                  onClick={() => setMinimizedAndPersist(false)}
                  onPointerDown={(event) => dragControls.start(event)}
                  className="flex items-center gap-2.5 py-1 text-left"
                  title="Drag to move · click to expand"
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${isRunning ? "bg-emerald-500" : "bg-amber-400"}`} />
                  <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                    {chill ? <><span className="mr-1">Break</span><ChillClock session={chill} /></> : activeSession ? <FloatingTimeText /> : "Focus"}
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
              <FocusTimerPill label={chill ? "Floating Break timer" : "Floating focus timer"} className="w-72" running={isRunning} phase={chill ? "Break" : activeSession ? phase === "focus" ? "Focus" : "Break" : "Ready"} task={chill ? undefined : activeSession?.taskTitle} time={chill ? <ChillClock session={chill} /> : <FloatingTimeText />} stopInstead={Boolean(chill)} toggleDisabled={!chill && Boolean(timer.remoteChill)} onToggle={() => { if (chill) stopChill(Date.now(), chill.id); else if (isRunning) pauseTimer(); else if (isPaused) resumeTimer(); else startTimer(); }} leading={<button type="button" onPointerDown={event => dragControls.start(event)} className="cursor-grab touch-none text-muted-foreground" aria-label="Drag focus timer"><GripVertical className="h-4 w-4" /></button>}>
                <button type="button" onClick={handleOpenFocusPage} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Open focus workspace"><Maximize2 className="h-4 w-4" /></button>
                {desktop && <button type="button" onClick={handlePinToDesktop} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Pin focus timer above other apps"><Pin className="h-4 w-4" /></button>}
                <button type="button" onClick={() => setMinimizedAndPersist(true)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Minimize focus timer"><X className="h-4 w-4" /></button>
              </FocusTimerPill>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
