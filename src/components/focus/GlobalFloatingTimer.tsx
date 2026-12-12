import { ChillClock } from '@/components/chill/ChillClock';
import * as React from "react";
import { useLocation } from "wouter";
import { Maximize2, X, Timer, GripVertical, Pin } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useFocusTimer, useFocusTimerDisplay } from "@/hooks/useFocusTimer";
import { formatDigitalTimer } from "@/utils/focusTime";
import { clampFloatingPosition } from "@/utils/viewportPosition";
import { isDesktopApp } from "@/lib/platform/runtime";
import { CssPresence } from "@/components/ui/css-motion";
import { FocusTimerPill } from './FocusTimerPill';
import { useImmersiveActive } from '@/hooks/useImmersiveActive';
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
  const [minimized, setMinimized] = React.useState(() => minimizedAcrossMounts);
  const setMinimizedAndPersist = (value: boolean) => {
    minimizedAcrossMounts = value;
    setMinimized(value);
    try { localStorage.setItem(MINIMIZED_STORAGE_KEY, String(value)); }
    catch { /* Ignore unavailable storage. */ }
  };

  const containerRef = React.useRef<HTMLDivElement>(null);
  const [savedPosition, setSavedPosition] = React.useState({ x: 0, y: 0 });
  const dragStateRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = React.useRef(false);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("focus-floating-timer-position");
      if (saved) {
        const position: unknown = JSON.parse(saved);
        if (position && typeof position === 'object' &&
            Number.isFinite((position as { x?: unknown }).x) && Number.isFinite((position as { y?: unknown }).y)) {
          const { x, y } = position as { x: number; y: number };
          setSavedPosition(clampFloatingPosition({ x, y }, window.innerWidth, window.innerHeight));
        }
      }
    } catch { /* Ignore malformed saved positions. */ }
  }, []);

  const timer = useFocusTimer();
  const immersiveActive = useImmersiveActive();
  const { settings } = useSettings();
  const { activeSession, startTimer, pauseTimer, resumeTimer, chill, stopChill } = timer;
  const desktop = isDesktopApp();

  const isFocusRoute = location.split("?")[0] === "/focus";
  const visible = !immersiveActive && !isFocusRoute && settings.showFloatingFocusStarter;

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

  const savedPositionRef = React.useRef(savedPosition);
  savedPositionRef.current = savedPosition;

  const startDrag = React.useCallback((event: React.PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressClickRef.current = false;
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: savedPositionRef.current.x,
      originY: savedPositionRef.current.y,
      moved: false,
    };
  }, []);

  React.useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) >= 4) {
        drag.moved = true;
      }
      if (!drag.moved) return;
      const clamped = clampFloatingPosition(
        { x: drag.originX + dx, y: drag.originY + dy },
        window.innerWidth,
        window.innerHeight
      );
      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${clamped.x}px, ${clamped.y}px, 0)`;
      }
    };

    const onEnd = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragStateRef.current = null;
      if (!drag.moved) return;
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      const next = clampFloatingPosition(
        {
          x: drag.originX + (event.clientX - drag.startX),
          y: drag.originY + (event.clientY - drag.startY),
        },
        window.innerWidth,
        window.innerHeight
      );
      setSavedPosition(next);
      try { localStorage.setItem("focus-floating-timer-position", JSON.stringify(next)); } catch { /* Position is optional. */ }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, []);

  return (
    <CssPresence open={visible}>
      {(state) => (
        <div
          ref={containerRef}
          data-state={state}
          style={{ transform: `translate3d(${savedPosition.x}px, ${savedPosition.y}px, 0)` }}
          className="ui-presence-fade fixed bottom-5 right-5 z-50 select-none pointer-events-auto"
        >
          {minimized ? (
            /* Minimized Badge Bubble */
            <div className="group flex items-center gap-2 rounded-full border border-primary/40 bg-card/90 px-2.5 py-1.5 shadow-2xl surface-tint transition-transform hover:scale-105">
              <button
                type="button"
                onClick={() => {
                  if (suppressClickRef.current) return;
                  setMinimizedAndPersist(false);
                }}
                onPointerDown={startDrag}
                className="flex items-center gap-2.5 py-1 text-left touch-none"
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
            <FocusTimerPill label={chill ? "Floating Break timer" : "Floating focus timer"} className="w-72" running={isRunning} phase={chill ? "Break" : activeSession ? phase === "focus" ? "Focus" : "Break" : "Ready"} task={chill ? undefined : activeSession?.taskTitle ?? activeSession?.focusHabit?.name ?? (activeSession?.phase === "focus" && settings.allowUnlinkedFocus ? "Unattached focus · Uncategorized" : undefined)} time={chill ? <ChillClock session={chill} /> : <FloatingTimeText />} stopInstead={Boolean(chill)} toggleDisabled={!chill && Boolean(timer.remoteChill)} onToggle={() => { if (chill) stopChill(Date.now(), chill.id); else if (isRunning) pauseTimer(); else if (isPaused) resumeTimer(); else startTimer(); }} leading={<button type="button" onPointerDown={startDrag} className="cursor-grab touch-none text-muted-foreground active:cursor-grabbing" aria-label="Drag focus timer"><GripVertical className="h-4 w-4" /></button>}>
              <button type="button" onClick={handleOpenFocusPage} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Open focus workspace"><Maximize2 className="h-4 w-4" /></button>
              {desktop && <button type="button" onClick={handlePinToDesktop} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Pin focus timer above other apps"><Pin className="h-4 w-4" /></button>}
              <button type="button" onClick={() => setMinimizedAndPersist(true)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Minimize focus timer"><X className="h-4 w-4" /></button>
            </FocusTimerPill>
          )}
        </div>
      )}
    </CssPresence>
  );
}
