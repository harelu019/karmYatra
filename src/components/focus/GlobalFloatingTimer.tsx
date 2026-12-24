import { ChillClock } from '@/components/chill/ChillClock';
import * as React from "react";
import { useLocation } from "wouter";
import {
  EyeOff,
  GripVertical,
  Maximize2,
  Menu,
  Minimize2,
  Pin,
  SkipForward,
  Timer,
  X,
} from "lucide-react";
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

const STORAGE_POSITION_KEY = "focus-floating-timer-position";
const FLOATING_CLAMP_OPTIONS = { anchorOffset: 20, edgePadding: 20 } as const;

export function GlobalFloatingTimer() {
  const [location, setLocation] = useLocation();
  const [minimized, setMinimized] = React.useState(() => minimizedAcrossMounts);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [popoverAlign, setPopoverAlign] = React.useState<{ vertical: 'top' | 'bottom'; horizontal: 'left' | 'right' }>({
    vertical: 'top',
    horizontal: 'right',
  });

  const setMinimizedAndPersist = (value: boolean) => {
    minimizedAcrossMounts = value;
    setMinimized(value);
    if (value) setMenuOpen(false);
    try { localStorage.setItem(MINIMIZED_STORAGE_KEY, String(value)); }
    catch { /* Ignore unavailable storage. */ }
  };

  const containerRef = React.useRef<HTMLDivElement>(null);
  const [savedPosition, setSavedPosition] = React.useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_POSITION_KEY);
      if (saved) {
        const position: unknown = JSON.parse(saved);
        if (
          position &&
          typeof position === 'object' &&
          Number.isFinite((position as { x?: unknown }).x) &&
          Number.isFinite((position as { y?: unknown }).y)
        ) {
          const { x, y } = position as { x: number; y: number };
          return clampFloatingPosition(
            { x, y },
            typeof window !== 'undefined' ? window.innerWidth : 1280,
            typeof window !== 'undefined' ? window.innerHeight : 720,
            minimizedAcrossMounts ? 132 : 272,
            minimizedAcrossMounts ? 40 : 52,
            FLOATING_CLAMP_OPTIONS,
          );
        }
      }
    } catch { /* Ignore malformed saved positions. */ }
    return { x: 0, y: 0 };
  });

  const dragStateRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    moved: boolean;
    captured: boolean;
  } | null>(null);
  const suppressClickRef = React.useRef(false);

  const timer = useFocusTimer();
  const immersiveActive = useImmersiveActive();
  const { settings, updateSetting } = useSettings();
  const { activeSession, startTimer, pauseTimer, resumeTimer, skipPhase, chill, stopChill } = timer;
  const desktop = isDesktopApp();

  const isFocusRoute = location.split("?")[0] === "/focus";
  const visible = !immersiveActive && !isFocusRoute && settings.showFloatingFocusStarter;

  const isRunning = Boolean(chill) || activeSession?.status === "running";
  const isPaused = activeSession?.status === "paused";
  const isFlow = activeSession?.mode === "flow";
  const phase = activeSession?.phase;

  const phaseTitle = chill
    ? "Break"
    : !activeSession
      ? "Ready"
      : phase === "focus"
        ? "Focus"
        : phase === "shortBreak"
          ? "Short Break"
          : phase === "longBreak"
            ? "Long Break"
            : "Recovery";

  const taskSummary = chill
    ? "Take a breath away from tasks"
    : activeSession?.taskTitle ??
      activeSession?.focusHabit?.name ??
      (activeSession?.phase === "focus" && settings.allowUnlinkedFocus
        ? "Unattached focus · Uncategorized"
        : null);

  const getMeasuredSize = React.useCallback(() => {
    const el = containerRef.current;
    const width = el?.offsetWidth || (minimized ? 132 : 272);
    const height = el?.offsetHeight || (minimized ? 40 : 52);
    return { width, height };
  }, [minimized]);

  const clampWithViewport = React.useCallback(
    (pos: { x: number; y: number }, size?: { width: number; height: number }) => {
      const { width, height } = size ?? getMeasuredSize();
      return clampFloatingPosition(
        pos,
        window.innerWidth,
        window.innerHeight,
        width,
        height,
        FLOATING_CLAMP_OPTIONS,
      );
    },
    [getMeasuredSize],
  );

  // Close the hamburger popover when hidden or leaving the route so it never lingers stale.
  React.useEffect(() => {
    if (!visible) setMenuOpen(false);
  }, [visible]);

  // Compute edge-aware popover anchor (up vs down, right vs left) so the menu never clips off-screen.
  const updatePopoverAnchor = React.useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || typeof window === 'undefined') return;
    setPopoverAlign({
      vertical: rect.top > 250 ? 'top' : 'bottom',
      horizontal: rect.left < 120 && window.innerWidth - rect.right > 160 ? 'left' : 'right',
    });
  }, []);

  React.useLayoutEffect(() => {
    if (!menuOpen) return;
    updatePopoverAnchor();
  }, [menuOpen, savedPosition, updatePopoverAnchor]);

  // Dismiss hamburger popover on outside pointer click or Escape key.
  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && containerRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Re-clamp when the viewport resizes or the pill expands/collapses so it never clips off-screen.
  React.useLayoutEffect(() => {
    if (!visible) return;
    const clampCurrent = () => {
      setSavedPosition((prev) => {
        const next = clampWithViewport(prev);
        if (next.x === prev.x && next.y === prev.y) return prev;
        try { localStorage.setItem(STORAGE_POSITION_KEY, JSON.stringify(next)); } catch { /* Optional */ }
        return next;
      });
    };
    clampCurrent();
    window.addEventListener('resize', clampCurrent);
    return () => window.removeEventListener('resize', clampCurrent);
  }, [visible, minimized, desktop, clampWithViewport]);

  const handleOpenFocusPage = () => {
    setMenuOpen(false);
    setLocation(chill ? "/focus?tab=break" : "/focus");
  };

  const handlePinToDesktop = async () => {
    setMenuOpen(false);
    try {
      const status = await invoke<{ pinned: boolean; visibleOnAllWorkspaces: boolean }>("show_focus_overlay");
      if (!status.pinned) toast.error("The desktop focus pill opened, but this desktop session does not support always-on-top windows.");
      else if (!status.visibleOnAllWorkspaces) toast.warning("The pill is on top of other apps. Cross-workspace visibility depends on your desktop system and may be unavailable.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The desktop focus pill could not be opened.");
    }
  };

  const handleSkipPhase = () => {
    setMenuOpen(false);
    skipPhase();
  };

  const handleHideFloatingTimer = () => {
    setMenuOpen(false);
    void updateSetting("showFloatingFocusStarter", false);
    toast.info("Floating focus capsule hidden. Re-enable anytime in Settings → Focus & Sound.");
  };

  const savedPositionRef = React.useRef(savedPosition);
  savedPositionRef.current = savedPosition;

  const startDrag = React.useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target) {
      if (target.closest('[data-floating-drag-ignore="true"]')) return;
      const interactive = target.closest('button, a, input, select, textarea, [role="button"]');
      if (interactive && !interactive.hasAttribute('data-floating-drag-handle')) return;
    }

    suppressClickRef.current = false;
    const { width, height } = getMeasuredSize();
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: savedPositionRef.current.x,
      originY: savedPositionRef.current.y,
      width,
      height,
      moved: false,
      captured: false,
    };
  }, [getMeasuredSize]);

  React.useEffect(() => {
    const releaseDragCapture = (pointerId: number) => {
      try {
        if (containerRef.current?.hasPointerCapture?.(pointerId)) {
          containerRef.current.releasePointerCapture(pointerId);
        }
      } catch { /* Ignore capture release failures. */ }
    };

    const onMove = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) >= 4) {
        drag.moved = true;
        setMenuOpen(false);
        // Capture only after exceeding click threshold so normal button taps keep native target events.
        try {
          containerRef.current?.setPointerCapture?.(event.pointerId);
          drag.captured = true;
        } catch { /* Fallback to window listeners below. */ }
      }
      if (!drag.moved) return;
      const clamped = clampFloatingPosition(
        { x: drag.originX + dx, y: drag.originY + dy },
        window.innerWidth,
        window.innerHeight,
        drag.width,
        drag.height,
        FLOATING_CLAMP_OPTIONS,
      );
      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${clamped.x}px, ${clamped.y}px, 0)`;
      }
    };

    const commitDrag = (clientX: number, clientY: number, pointerId?: number) => {
      const drag = dragStateRef.current;
      if (!drag || (pointerId !== undefined && drag.pointerId !== pointerId)) return;
      dragStateRef.current = null;
      if (drag.captured) releaseDragCapture(drag.pointerId);
      if (!drag.moved) return;
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      const next = clampFloatingPosition(
        {
          x: drag.originX + (clientX - drag.startX),
          y: drag.originY + (clientY - drag.startY),
        },
        window.innerWidth,
        window.innerHeight,
        drag.width,
        drag.height,
        FLOATING_CLAMP_OPTIONS,
      );
      setSavedPosition(next);
      try { localStorage.setItem(STORAGE_POSITION_KEY, JSON.stringify(next)); } catch { /* Position is optional. */ }
    };

    const onEnd = (event: PointerEvent) => commitDrag(event.clientX, event.clientY, event.pointerId);
    const onBlur = () => {
      const drag = dragStateRef.current;
      if (!drag) return;
      dragStateRef.current = null;
      if (drag.captured) releaseDragCapture(drag.pointerId);
      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${savedPositionRef.current.x}px, ${savedPositionRef.current.y}px, 0)`;
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const canSkip = Boolean(activeSession && !chill && !isFlow && !timer.remoteChill);

  const popoverPositionClasses = [
    popoverAlign.vertical === 'top' ? 'bottom-full mb-2.5 origin-bottom' : 'top-full mt-2.5 origin-top',
    popoverAlign.horizontal === 'left' ? 'left-0' : 'right-0',
  ].join(' ');

  return (
    <CssPresence open={visible}>
      {(state) => (
        <div
          ref={containerRef}
          data-state={state}
          data-floating-layer="true"
          onDragStart={(event) => event.preventDefault()}
          style={{ transform: `translate3d(${savedPosition.x}px, ${savedPosition.y}px, 0)` }}
          className="ui-presence-fade fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] right-3 z-50 select-none pointer-events-auto md:bottom-5 md:right-5"
        >
          {minimized ? (
            /* Ultra-Compact Minimized Badge */
            <button
              type="button"
              data-floating-drag-handle="true"
              onClick={() => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                setMinimizedAndPersist(false);
              }}
              onPointerDown={startDrag}
              className="group flex h-10 cursor-grab items-center gap-2 rounded-full border border-border/80 bg-card/95 px-3.5 text-left shadow-xl surface-tint touch-none transition-[transform,border-color] duration-150 hover:scale-[1.03] hover:border-primary/45 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Drag anywhere · Click to expand focus capsule"
              aria-label="Expand floating focus capsule"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${chill ? 'bg-sky-500' : isRunning ? 'bg-emerald-500' : 'bg-amber-400'}`}
                aria-hidden="true"
              />
              <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                {chill ? <><span className="mr-1 font-sans font-semibold text-muted-foreground">Break</span><ChillClock session={chill} /></> : activeSession ? <FloatingTimeText /> : "Focus"}
              </span>
              <Timer className="h-3.5 w-3.5 text-primary transition-transform duration-150 group-hover:rotate-12" aria-hidden="true" />
            </button>
          ) : (
            <div className="relative">
              {/* Anchored Hamburger Popover */}
              <CssPresence open={menuOpen}>
                {(menuState) => (
                  <div
                    data-state={menuState}
                    data-floating-drag-ignore="true"
                    role="menu"
                    aria-label="Focus capsule options"
                    className={`ui-presence-surface app-popup-surface absolute z-10 w-64 rounded-2xl border border-border/80 bg-popover/98 p-2 text-popover-foreground shadow-2xl ${popoverPositionClasses}`}
                  >
                    <div className="px-2.5 py-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted-foreground">
                        <span className="flex items-center gap-1.5 font-semibold text-foreground">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${chill ? 'bg-sky-500' : isRunning ? 'bg-emerald-500' : 'bg-amber-400'}`}
                            aria-hidden="true"
                          />
                          <span>{phaseTitle}</span>
                        </span>
                        <span>{chill ? 'Active break' : isRunning ? 'Running' : isPaused ? 'Paused' : 'Standby'}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">
                        {taskSummary || "No task linked yet · Ready to start"}
                      </p>
                    </div>

                    <div className="my-1.5 border-t border-border/50" />

                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleOpenFocusPage}
                        className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Maximize2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                        <span>Open Focus Workspace</span>
                      </button>

                      {activeSession && !chill && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!canSkip}
                          onClick={handleSkipPhase}
                          className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <SkipForward className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span>{isFlow ? 'Skip unavailable in Flow' : 'Skip current phase'}</span>
                        </button>
                      )}

                      {desktop && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handlePinToDesktop()}
                          className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Pin className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                          <span>Pin above other apps</span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => setMinimizedAndPersist(true)}
                        className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Minimize2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span>Collapse to compact badge</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleHideFloatingTimer}
                        className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Hide floating timer</span>
                      </button>
                    </div>
                  </div>
                )}
              </CssPresence>

              {/* Sleek Single-Row Capsule */}
              <FocusTimerPill
                label={chill ? "Floating Break timer" : "Floating focus timer"}
                className="w-[272px] cursor-grab touch-none active:cursor-grabbing"
                onPointerDown={startDrag}
                running={isRunning}
                phase={phaseTitle}
                task={chill ? undefined : activeSession?.taskTitle ?? activeSession?.focusHabit?.name ?? (activeSession?.phase === "focus" && settings.allowUnlinkedFocus ? "Unattached focus" : undefined)}
                time={chill ? <ChillClock session={chill} /> : <FloatingTimeText />}
                stopInstead={Boolean(chill)}
                toggleDisabled={!chill && Boolean(timer.remoteChill)}
                onToggle={() => {
                  if (chill) stopChill(Date.now(), chill.id);
                  else if (isRunning) pauseTimer();
                  else if (isPaused) resumeTimer();
                  else startTimer();
                }}
                leading={
                  <button
                    type="button"
                    data-floating-drag-handle="true"
                    onPointerDown={startDrag}
                    className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-muted-foreground/75 transition-colors hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Drag focus timer"
                    title="Drag anywhere"
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </button>
                }
              >
                <button
                  type="button"
                  data-floating-drag-ignore="true"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    if (!menuOpen) updatePopoverAnchor();
                    setMenuOpen((prev) => !prev);
                  }}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    menuOpen
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground hover:bg-muted/80 hover:text-foreground'
                  }`}
                  aria-label={menuOpen ? "Close focus timer menu" : "Open focus timer menu"}
                  title={menuOpen ? "Close menu" : "More options"}
                >
                  {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </button>
              </FocusTimerPill>
            </div>
          )}
        </div>
      )}
    </CssPresence>
  );
}
