import * as React from "react";
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Plus,
  StopCircle,
  FileText,
  AlertTriangle,
  Zap,
  Flame,
  CheckCircle,
  Maximize2,
  Minimize2,
  Eye,
  Sparkles,
  Settings,
  Sliders,
  Coffee,
  Headphones,
} from "lucide-react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { formatDigitalTimer, formatDurationSeconds } from "@/utils/focusTime";
import { FocusMode, FocusPhase } from "@/types/focus";
import { useSettings } from "@/context/SettingsContext";
import { DistractionParkingLot } from "./DistractionParkingLot";
import { FocusSoundController } from "./FocusSoundController";
import { FocusTaskPicker } from "./FocusTaskPicker";
import { CycleConfigModal } from "./CycleConfigModal";
import { isTypingTarget, shortcutMatches } from "@/hooks/useKeyboardShortcuts";
import { useWallClock } from "@/hooks/useWallClock";

interface FocusTimerViewProps {
  timer: any;
  getTaskFocusSeconds: (taskId: string) => number;
  viewSwitcher: React.ReactNode;
}

const POMODORO_PRESETS = [
  { label: "25 / 5", focus: 25, break: 5 },
  { label: "50 / 10", focus: 50, break: 10 },
  { label: "45 / 15", focus: 45, break: 15 },
];

const ULTRADIAN_PRESETS = [
  { label: "90 / 20", focus: 90, break: 20 },
  { label: "60 / 15", focus: 60, break: 15 },
  { label: "75 / 15", focus: 75, break: 15 },
];

function hasVisibleBlockingDialog() {
  return Array.from(document.querySelectorAll<HTMLElement>(
    '[role="dialog"]:not([data-focus-zen-overlay])'
  )).some((dialog) => dialog.getClientRects().length > 0 && getComputedStyle(dialog).visibility !== "hidden");
}

export function FocusTimerView({ timer, getTaskFocusSeconds, viewSwitcher }: FocusTimerViewProps) {
  const { settings } = useSettings();
  const {
    activeSession,
    remainingSeconds,
    currentSound,
    soundPlaying,
    remoteConflict,
    setCurrentSound,
    setSoundPlaying,
    startTimer,
    pauseTimer,
    resumeTimer,
    setTargetDuration,
    restartPhase,
    addFiveMinutes,
    skipPhase,
    endEarly,
    switchMode,
    setLinkedTask,
    updateNotes,
    addDistraction,
    removeDistraction,
    resolveConflictOverride,
    resolveConflictAdoptRemote,
  } = timer;

  const { updateSetting } = useSettings();
  const [isZenMode, setIsZenMode] = React.useState(false);
  const [isZenSoundOpen, setIsZenSoundOpen] = React.useState(false);
  const zenBackgroundRef = React.useRef<HTMLDivElement>(null);
  const zenClockNow = useWallClock(60_000, isZenMode);
  const zenClockLabel = React.useMemo(() => new Intl.DateTimeFormat(undefined, {
    hour: settings.timeFormat === "24h" ? "2-digit" : "numeric",
    minute: "2-digit",
    hourCycle: settings.timeFormat === "12h" ? "h12" : "h23",
  }).format(zenClockNow), [zenClockNow, settings.timeFormat]);
  const [isScreenFree, setIsScreenFree] = React.useState(false);
  const [isCycleModalOpen, setIsCycleModalOpen] = React.useState(false);

  const currentMode: FocusMode = activeSession?.mode || "pomodoro";
  const isRunning = activeSession?.status === "running";
  const isPaused = activeSession?.status === "paused";
  const isIdle = !activeSession || activeSession.status === "idle";
  const phase: FocusPhase = activeSession?.phase || "focus";
  const isBreakPhase = Boolean(activeSession && phase !== "focus");
  const completedFocusCycles = activeSession?.completedFocusCycles ?? (
    currentMode === "pomodoro" && activeSession
      ? phase === "longBreak" ? settings.pomodoroRoundsBeforeLongBreak : Math.max(0, activeSession.round - 1)
      : 0
  );
  const completedBreakCycles = activeSession?.completedBreakCycles ?? (
    currentMode === "pomodoro" && activeSession
      ? phase === "longBreak"
        ? Math.max(0, settings.pomodoroRoundsBeforeLongBreak - 1)
        : phase === "shortBreak" ? Math.max(0, activeSession.round - 2) : Math.max(0, activeSession.round - 1)
      : 0
  );
  const zenCycleSlots = currentMode === "pomodoro"
    ? Math.max(1, settings.pomodoroRoundsBeforeLongBreak)
    : 8;

  React.useEffect(() => {
    const background = zenBackgroundRef.current;
    if (isZenMode) {
      document.documentElement.dataset.focusZenMode = "true";
      background?.setAttribute("inert", "");
    } else {
      delete document.documentElement.dataset.focusZenMode;
      background?.removeAttribute("inert");
    }
    return () => {
      delete document.documentElement.dataset.focusZenMode;
      background?.removeAttribute("inert");
    };
  }, [isZenMode]);

  React.useEffect(() => {
    if (!isZenMode) return;
    const overlay = document.querySelector<HTMLElement>("[data-focus-zen-overlay]");
    if (!overlay) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusableElements = () => Array.from(overlay.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ));
    const initialFocus = getFocusableElements()[0];
    initialFocus?.focus({ preventScroll: true });

    const trapTabFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      if (hasVisibleBlockingDialog()) return;
      const focusable = getFocusableElements();
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trapTabFocus);
    return () => {
      document.removeEventListener("keydown", trapTabFocus);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [isZenMode]);

  const totalTargetSec = activeSession
    ? activeSession.targetDurationSeconds
    : (currentMode === "ultradian"
        ? settings.ultradianFocusDuration
        : settings.pomodoroFocusDuration) * 60;

  const progressPercent = currentMode === "flow"
    ? 100
    : Math.min(100, Math.max(0, ((totalTargetSec - remainingSeconds) / totalTargetSec) * 100));

  // In-focus keyboard shortcuts
  React.useEffect(() => {
    const onShortcutMode = (event: Event) => {
      const mode = (event as CustomEvent<string>).detail;
      if (mode === 'pomodoro' || mode === 'flow') { sessionStorage.removeItem('lumina:pending-focus-mode'); switchMode(mode); }
    };
    const pendingMode = sessionStorage.getItem('lumina:pending-focus-mode');
    if (pendingMode === 'pomodoro' || pendingMode === 'flow') onShortcutMode(new CustomEvent('lumina:focus-mode', { detail: pendingMode }));
    window.addEventListener('lumina:focus-mode', onShortcutMode);
    return () => window.removeEventListener('lumina:focus-mode', onShortcutMode);
  }, [switchMode]);

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!settings.enableShortcuts || isTypingTarget(e.target) || e.defaultPrevented || hasVisibleBlockingDialog()) return;
      const b = settings.keyboardBindings || {};
      if (shortcutMatches(e, b['focus:toggle'] || 'Space')) {
        e.preventDefault();
        if (isIdle) startTimer();
        else if (isRunning) pauseTimer();
        else if (isPaused) resumeTimer();
      } else if (shortcutMatches(e, b['focus:skip'] || 'S')) {
        if (!isIdle) {
          e.preventDefault();
          skipPhase();
        }
      } else if (shortcutMatches(e, b['focus:end'] || 'E')) {
        if (!isIdle) {
          e.preventDefault();
          endEarly();
        }
      } else if (shortcutMatches(e, b['focus:mode'] || 'M')) {
        e.preventDefault();
        const modes: FocusMode[] = ["pomodoro", "ultradian", "flow"];
        const nextIdx = (modes.indexOf(currentMode) + 1) % modes.length;
        switchMode(modes[nextIdx]);
      } else if (shortcutMatches(e, b['focus:zen'] || 'Z')) {
        e.preventDefault();
        setIsZenMode((prev) => !prev);
      } else if (e.key === "Escape" && isZenMode) {
        setIsZenMode(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isIdle, isRunning, isPaused, isZenMode, currentMode, startTimer, pauseTimer, resumeTimer, skipPhase, endEarly, switchMode, settings.keyboardBindings, settings.enableShortcuts]);

  return (
    <div className="relative flex min-h-[calc(100dvh-10rem)] flex-col justify-start gap-6 mx-auto w-full max-w-7xl">
      <div
        ref={zenBackgroundRef}
        data-focus-zen-background="true"
        aria-hidden={isZenMode}
        className="contents"
      >
      {/* Remote conflict banner */}
      {remoteConflict && (
        <div className="flex items-center justify-between p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="text-xs font-semibold">Active Session on another device</p>
              <p className="text-[11px] text-amber-300/80">
                A {remoteConflict.mode} session is running on {remoteConflict.deviceLabel || "another browser"}.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={resolveConflictAdoptRemote}
              className="px-3 py-1.5 rounded-xl bg-amber-500/20 text-amber-300 text-xs font-medium hover:bg-amber-500/30 transition"
            >
              Resume that
            </button>
            <button
              type="button"
              onClick={resolveConflictOverride}
              className="px-3 py-1.5 rounded-xl bg-amber-500 text-black text-xs font-semibold hover:bg-amber-400 transition"
            >
              Take over here
            </button>
          </div>
        </div>
      )}

      {/* Top Header: Mode switch & Presets */}
      <div className="grid grid-cols-1 items-center gap-3 xl:grid-cols-[auto_auto_minmax(0,1fr)]">
        {viewSwitcher}
        {/* Mode switcher tabs (Direct switching without modal prompt) */}
        <div className="flex w-fit items-center gap-1 bg-muted/60 p-1 rounded-2xl border border-border/40">
          <button
            type="button"
            onClick={() => switchMode("pomodoro")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
              currentMode === "pomodoro"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-rose-500" />
            Pomodoro
          </button>

          <button
            type="button"
            onClick={() => switchMode("ultradian")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
              currentMode === "ultradian"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            Ultradian (90m)
          </button>

          <button
            type="button"
            onClick={() => switchMode("flow")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
              currentMode === "flow"
                ? "bg-card text-foreground shadow-sm text-sky-400 font-bold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400 animate-pulse" />
            Flow State (∞)
          </button>
        </div>

        {/* Preset duration or Flow milestone pills */}
        <div className="flex flex-wrap items-center gap-1.5 xl:justify-end">
          {currentMode === "flow" ? (
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span className="hidden sm:inline">Milestone Chime:</span>
              {[0, 30, 45, 60, 90].map((mins) => {
                const active = (settings.flowAlertIntervalMinutes ?? 45) === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => updateSetting("flowAlertIntervalMinutes", mins)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition ${
                      active
                        ? "bg-sky-500/20 text-sky-400 border border-sky-500/40"
                        : "bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground border border-transparent"
                    }`}
                  >
                    {mins === 0 ? "Off" : `${mins}m`}
                  </button>
                );
              })}
            </div>
          ) : (
            (currentMode === "pomodoro" ? POMODORO_PRESETS : ULTRADIAN_PRESETS).map((preset) => {
              const isMatch = Math.round(totalTargetSec / 60) === preset.focus;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setTargetDuration(preset.focus, preset.break);
                  }}
                  disabled={isRunning}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                    isMatch
                      ? "bg-primary/15 text-primary border border-primary/30 font-semibold"
                      : "bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground border border-transparent"
                  } disabled:opacity-50`}
                >
                  {preset.label}
                </button>
              );
            })
          )}

          {currentMode !== "flow" && (
            <button
              type="button"
              onClick={() => setIsCycleModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground bg-muted/40 hover:bg-muted/70 transition border border-transparent hover:border-border/50"
              title="Configure custom block lengths, break durations & cycle counts"
            >
              <Sliders className="w-3.5 h-3.5 text-primary" />
              <span className="hidden sm:inline">Custom / Cycles</span>
              <span className="sm:hidden">Custom</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Timer Display */}
      <div className="grid grid-cols-1 gap-6 items-start">
        {/* Center Timer Column */}
        <motion.div key={currentMode} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="flex flex-col items-center justify-center p-6 sm:p-8 rounded-3xl border border-border/60 bg-card/45 backdrop-blur-xl relative shadow-xl overflow-hidden min-h-[460px]">
          {/* Subtle glowing background orb */}
          <div
            className={`absolute w-72 h-72 rounded-full blur-3xl opacity-20 pointer-events-none transition-all duration-700 ${
              phase === "focus"
                ? "bg-primary"
                : phase === "shortBreak"
                ? "bg-emerald-500"
                : "bg-blue-500"
            }`}
          />

          {/* Interactive Cycle Flow & Break Frequency HUD */}
          <div className="w-full mb-4 p-3 rounded-2xl border border-border/50 bg-muted/20 backdrop-blur-md flex flex-col gap-2 relative z-10">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <Coffee className="w-3.5 h-3.5 text-primary" />
                <span>
                  {currentMode === "flow"
                    ? "Flow State — Open-Ended Deep Focus"
                    : currentMode === "pomodoro"
                    ? `Cycle ${activeSession?.round || 1} of ${settings.pomodoroRoundsBeforeLongBreak}`
                    : "Ultradian Sprint & Recovery Cycle"}
                </span>
              </div>

            </div>

            {/* Step Pills Chain */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-[11px] font-mono">
              {currentMode === "flow" ? (
                <div className="flex items-center gap-2 text-xs font-sans font-semibold">
                  <span className="px-3 py-1 rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30">
                    🌊 Endless Flow (Counting UP)
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="px-3 py-1 rounded-xl bg-muted/40 text-muted-foreground border border-border/40">
                    🔔 Chime Alert: {settings.flowAlertIntervalMinutes ? `Every ${settings.flowAlertIntervalMinutes}m` : "Off"}
                  </span>
                </div>
              ) : currentMode === "pomodoro" ? (
                Array.from({ length: settings.pomodoroRoundsBeforeLongBreak }).map((_, idx) => {
                  const roundNum = idx + 1;
                  const currentRound = activeSession?.round || 1;
                  const isCurrent = roundNum === currentRound && phase === "focus";
                  const isDone = roundNum < currentRound;
                  const isLastRound = roundNum === settings.pomodoroRoundsBeforeLongBreak;

                  return (
                    <React.Fragment key={idx}>
                      <button
                        type="button"
                        onClick={() => setIsCycleModalOpen(true)}
                        className={`px-2.5 py-1 rounded-xl text-xs font-sans font-semibold border transition shrink-0 ${
                          isCurrent
                            ? "bg-primary text-primary-foreground border-primary shadow-sm animate-pulse"
                            : isDone
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : "bg-card text-muted-foreground border-border/50 hover:text-foreground"
                        }`}
                      >
                        {isDone ? "✓ Cycle " + roundNum : `Cycle ${roundNum} (${Math.round(totalTargetSec / 60)}m)`}
                      </button>

                      {isLastRound ? (
                        <span
                          className={`px-2 py-1 rounded-xl text-xs font-sans font-semibold border shrink-0 flex items-center gap-1 ${
                            phase === "longBreak"
                              ? "bg-blue-500 text-white border-blue-500 animate-pulse"
                              : "bg-blue-500/10 text-blue-400 border-blue-500/20"
                          }`}
                          title={`Long Break (${settings.pomodoroLongBreakDuration}m)`}
                        >
                          ☕ Long ({settings.pomodoroLongBreakDuration}m)
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-1 rounded-xl text-xs font-sans font-semibold border shrink-0 flex items-center gap-1 ${
                            phase === "shortBreak" && currentRound === roundNum
                              ? "bg-emerald-500 text-white border-emerald-500 animate-pulse"
                              : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                          }`}
                          title={`Short Break (${settings.pomodoroShortBreakDuration}m)`}
                        >
                          ☕ Short ({settings.pomodoroShortBreakDuration}m)
                        </span>
                      )}
                    </React.Fragment>
                  );
                })
              ) : (
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 text-xs font-sans font-semibold">
                    Sprint ({settings.ultradianFocusDuration}m)
                  </span>
                  <span className="text-muted-foreground">➔</span>
                  <span className="px-3 py-1 rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/30 text-xs font-sans font-semibold">
                    Recovery ({settings.ultradianBreakDuration}m)
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="relative z-20 mb-3 flex w-full justify-center">
            <FocusTaskPicker
              compact
              linkedTaskId={activeSession?.taskId}
              onSelectTask={setLinkedTask}
              getTaskFocusSeconds={getTaskFocusSeconds}
            />
          </div>

          {/* Phase Badge */}
          <div className="mb-4 flex items-center gap-2">
            <span
              className={`px-3.5 py-1 rounded-full text-xs font-bold uppercase tracking-widest border transition-colors ${
                currentMode === "flow"
                  ? "bg-sky-500/15 text-sky-400 border-sky-500/30"
                  : phase === "focus"
                  ? "bg-primary/15 text-primary border-primary/30"
                  : phase === "shortBreak"
                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                  : "bg-blue-500/15 text-blue-400 border-blue-500/30"
              }`}
            >
              {currentMode === "flow"
                ? "Flow State"
                : phase === "focus"
                ? currentMode === "ultradian"
                  ? "Ultradian Sprint"
                  : "Deep Focus"
                : phase === "shortBreak"
                ? "Short Break"
                : phase === "recovery"
                ? "Recovery Window"
                : "Long Break"}
            </span>
            {currentMode === "pomodoro" && activeSession && (
              <span className="text-xs text-muted-foreground font-mono">
                Round {activeSession.round} of {settings.pomodoroRoundsBeforeLongBreak}
              </span>
            )}
          </div>

          {/* Circular Countdown Gauge */}
          <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center my-2">
            <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 280 280">
              {/* Background ring */}
              <circle
                cx="140"
                cy="140"
                r="120"
                stroke="currentColor"
                strokeWidth="10"
                fill="none"
                className="text-muted/30"
              />
              {/* Animated Progress ring */}
              <circle
                cx="140"
                cy="140"
                r="120"
                stroke="currentColor"
                strokeWidth="10"
                fill="none"
                strokeDasharray={2 * Math.PI * 120}
                strokeDashoffset={2 * Math.PI * 120 * (1 - progressPercent / 100)}
                strokeLinecap="round"
                className={`transition-all duration-500 ${
                  phase === "focus"
                    ? "text-primary"
                    : phase === "shortBreak"
                    ? "text-emerald-500"
                    : "text-blue-500"
                }`}
              />
            </svg>

            {/* Inside the ring: Digital time & status */}
            <div className="absolute flex flex-col items-center justify-center">
              <span className="font-mono text-5xl sm:text-6xl font-bold tracking-tight text-foreground">
                {formatDigitalTimer(remainingSeconds)}
              </span>
              <span className="text-xs font-medium text-muted-foreground mt-2">
                {isRunning
                  ? "Flow active..."
                  : isPaused
                  ? "Paused"
                  : "Ready to focus"}
              </span>
            </div>
          </div>

          {/* Primary Controls */}
          <div className="flex items-center gap-3 mt-6">
            <button
              type="button"
              onClick={restartPhase}
              disabled={isIdle}
              className="p-3 rounded-2xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition disabled:opacity-30"
              title="Restart Phase"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {isRunning ? (
              <button
                type="button"
                onClick={pauseTimer}
                className="flex items-center gap-2 px-7 py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg shadow-primary/30 hover:bg-primary/90 transition-all hover:scale-105 active:scale-95"
              >
                <Pause className="w-4 h-4 fill-current" />
                Pause
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (isPaused) resumeTimer();
                  else startTimer();
                }}
                className="flex items-center gap-2 px-8 py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg shadow-primary/30 hover:bg-primary/90 transition-all hover:scale-105 active:scale-95"
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
                {isPaused ? "Resume" : "Start Focus"}
              </button>
            )}

            <button
              type="button"
              onClick={skipPhase}
              disabled={isIdle || currentMode === "flow"}
              className="p-3 rounded-2xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition disabled:opacity-30"
              title={currentMode === "flow" ? "Flow mode has no scheduled phases" : "Skip to next phase (S)"}
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Secondary Action bar: +5m, End Early */}
          {!isIdle && (
            <div className="flex items-center gap-3 mt-4 text-xs">
              <button
                type="button"
                onClick={addFiveMinutes}
                className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition py-1 px-2.5 rounded-xl hover:bg-muted/40"
              >
                <Plus className="w-3.5 h-3.5" />
                +5 Mins
              </button>

              <button
                type="button"
                onClick={endEarly}
                className="flex items-center gap-1 text-destructive/80 hover:text-destructive transition py-1 px-2.5 rounded-xl hover:bg-destructive/10"
              >
                <StopCircle className="w-3.5 h-3.5" />
                End Early
              </button>
            </div>
          )}

          {/* Shortcuts hint bar */}
          <div className="mt-6 flex flex-wrap justify-center items-center gap-3 text-[10px] text-muted-foreground/70 font-mono">
            <span>[Space] Start / Pause</span>
            <span>·</span>
            <span>[S] Skip</span>
            <span>·</span>
            <span>[E] End Early</span>
            <span>·</span>
            <span>[M] Switch Mode</span>
            <span>·</span>
            <span>[Z] Zen View</span>
          </div>

          {/* Break Guidance & Screen-Free Rest Mode */}
          {phase !== "focus" && (
            <div className="w-full mt-5 p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 backdrop-blur-md flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-400 uppercase tracking-wider">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  Mindful Break Guidance
                </span>
                <button
                  type="button"
                  onClick={() => setIsScreenFree(!isScreenFree)}
                  className="text-xs px-2.5 py-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 font-semibold hover:bg-emerald-500/20 transition"
                >
                  {isScreenFree ? "Exit Screen-Free" : "Screen-Free Rest"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-card/60 border border-border/40 flex flex-col gap-0.5">
                  <span className="font-bold text-foreground">💧 Hydrate</span>
                  <span className="text-[11px] text-muted-foreground">Drink 250ml water to optimize flow.</span>
                </div>
                <div className="p-2.5 rounded-xl bg-card/60 border border-border/40 flex flex-col gap-0.5">
                  <span className="font-bold text-foreground">👀 20-20-20 Rule</span>
                  <span className="text-[11px] text-muted-foreground">Look 20ft away for 20s to rest eyes.</span>
                </div>
                <div className="p-2.5 rounded-xl bg-card/60 border border-border/40 flex flex-col gap-0.5">
                  <span className="font-bold text-foreground">🚶 Posture Reset</span>
                  <span className="text-[11px] text-muted-foreground">Stand up & decompress your spine.</span>
                </div>
                <div className="p-2.5 rounded-xl bg-card/60 border border-border/40 flex flex-col gap-0.5">
                  <span className="font-bold text-foreground">🌬️ Box Breathing</span>
                  <span className="text-[11px] text-muted-foreground">Inhale 4s • Hold 4s • Exhale 4s.</span>
                </div>
              </div>
            </div>
          )}
        </motion.div>

      </div>

      <section aria-label="Focus tools" className="grid w-full gap-4 xl:grid-cols-2">
        <FocusSoundController
          currentSound={currentSound}
          isPlaying={soundPlaying}
          onSelectSound={setCurrentSound}
          onTogglePlay={setSoundPlaying}
        />

        <div className="rounded-2xl border border-border/60 bg-card/70 p-4 backdrop-blur-md">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500">
              <FileText className="h-3.5 w-3.5" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-wider text-foreground">Session Notes</span>
          </div>
          <textarea
            rows={4}
            value={activeSession?.notes || ""}
            onChange={(event) => updateNotes(event.target.value)}
            placeholder="Log insights, formulas solved, or references while focusing..."
            className="w-full resize-none rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60"
          />
        </div>

        <div className="xl:col-span-2">
          <DistractionParkingLot
            distractions={activeSession?.distractions || []}
            onAdd={addDistraction}
            onRemove={removeDistraction}
          />
        </div>
      </section>
      </div>

      {/* Immersive Zen Mode Overlay */}
      <AnimatePresence>
        {isZenMode && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Zen focus timer"
            data-focus-zen-overlay="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: "easeOut" }}
            className="fixed inset-0 z-50 flex flex-col justify-between overflow-x-hidden overflow-y-auto bg-black p-6 text-white selection:bg-white/20 sm:p-10"
          >
            {/* Zen Header */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.22)]" />
                <span className="text-xs font-mono font-bold uppercase tracking-widest text-white/45">
                  {isBreakPhase ? "Immersive Rest" : "Zen Focus"}
                </span>
              </div>

              <time
                dateTime={new Date(zenClockNow).toISOString()}
                aria-label={`Current time ${zenClockLabel}`}
                className="justify-self-center whitespace-nowrap font-mono text-xl font-semibold tabular-nums tracking-[0.14em] text-white/40 [text-shadow:0_2px_20px_rgba(255,255,255,0.12)] sm:text-2xl"
              >
                {zenClockLabel}
              </time>

              <button
                type="button"
                onClick={() => setIsZenMode(false)}
                aria-label="Exit Zen mode"
                className="flex items-center justify-self-end gap-1.5 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-1.5 text-xs font-semibold text-white/70 transition duration-200 ease-out hover:bg-white/[0.08] hover:text-white"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Exit Zen (Esc / Z)</span>
                <span className="sm:hidden">Exit</span>
              </button>
            </div>

            {/* Zen Center Timer Ring */}
            <div className="flex flex-col items-center justify-center my-auto gap-4">
              {activeSession?.taskTitle && (
                <div className="max-w-[min(90vw,32rem)] truncate rounded-full border border-white/10 bg-white/[0.035] px-4 py-1.5 text-xs font-semibold text-white/65">
                  Ongoing task · {activeSession.taskTitle}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <FocusTaskPicker
                  compact
                  linkedTaskId={activeSession?.taskId}
                  onSelectTask={setLinkedTask}
                  getTaskFocusSeconds={getTaskFocusSeconds}
                />
                <button
                  type="button"
                  aria-expanded={isZenSoundOpen}
                  aria-controls="zen-sound-controls"
                  onClick={() => setIsZenSoundOpen((open) => !open)}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/[0.08] hover:text-white"
                >
                  <Headphones className="h-4 w-4" />
                  {soundPlaying ? `Sound · ${currentSound.replaceAll("_", " ")}` : "Ambient sound"}
                </button>
              </div>
              <AnimatePresence>
                {isZenSoundOpen && (
                  <motion.div
                    id="zen-sound-controls"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    className="w-full max-w-xl rounded-2xl border border-white/10 bg-[#11131a]/95 p-2 shadow-2xl"
                  >
                    <FocusSoundController
                      currentSound={currentSound}
                      isPlaying={soundPlaying}
                      onSelectSound={setCurrentSound}
                      onTogglePlay={setSoundPlaying}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="relative flex h-[72vw] w-[72vw] max-h-72 max-w-72 items-center justify-center rounded-full border border-white/[0.075] bg-white/[0.012] shadow-[0_0_80px_rgba(255,255,255,0.025)] sm:h-96 sm:w-96 sm:max-h-96 sm:max-w-96">
                <span className="relative z-10 font-mono text-7xl font-medium tabular-nums tracking-tight text-white/90 sm:text-8xl">
                  {formatDigitalTimer(remainingSeconds)}
                </span>
              </div>

              <p className="text-xs font-mono text-white/40">
                {isBreakPhase ? (isRunning ? "Resting · let your attention recover" : isPaused ? "Rest paused" : "Rest ready") : isRunning ? "Deep Concentration in Progress" : isPaused ? "Paused" : "Ready"}
              </p>

              {currentMode === "flow" ? (
                <p className="rounded-xl border border-sky-300/15 bg-sky-300/[0.04] px-4 py-2 text-xs text-sky-100/65">
                  Open-ended Flow has no scheduled focus or break cycles.
                </p>
              ) : (
                <div className="w-full max-w-md space-y-3 rounded-2xl border border-white/[0.075] bg-white/[0.025] p-4">
                  {[
                    { label: "Focus blocks", count: completedFocusCycles, tone: "bg-white/75" },
                    { label: "Breaks", count: completedBreakCycles, tone: "bg-emerald-300/75" },
                  ].map(({ label, count, tone }) => (
                    <div key={label}>
                      <div className="mb-1.5 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-white/65">{label} completed</span>
                        <span className="font-mono text-white/40">{count}{currentMode === "pomodoro" ? ` / ${zenCycleSlots}` : " total"}</span>
                      </div>
                      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${zenCycleSlots}, minmax(0, 1fr))` }} aria-label={`${label}: ${count} completed`}>
                        {Array.from({ length: zenCycleSlots }, (_, index) => (
                          <span key={index} className={`h-1.5 rounded-full ${index < Math.min(count, zenCycleSlots) ? tone : "bg-white/[0.08]"}`} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Zen Controls */}
              <div className="flex items-center gap-4 mt-2">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={pauseTimer}
                    className="rounded-2xl bg-white px-4 py-4 font-bold text-black shadow-[0_8px_30px_rgba(255,255,255,0.08)] transition duration-200 ease-out hover:bg-white/90 active:scale-[0.98]"
                  >
                    <Pause className="w-6 h-6 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => (isPaused ? resumeTimer() : startTimer())}
                    className="rounded-2xl bg-white px-4 py-4 font-bold text-black shadow-[0_8px_30px_rgba(255,255,255,0.08)] transition duration-200 ease-out hover:bg-white/90 active:scale-[0.98]"
                  >
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </button>
                )}

                {currentMode !== "flow" && <button
                  type="button"
                  onClick={skipPhase}
                  disabled={isIdle}
                  title="End this phase and continue to the next one"
                  className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-4 py-3 text-sm font-semibold text-white/65 transition duration-200 ease-out hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
                >
                  <SkipForward className="h-5 w-5" />
                  <span>Next phase</span>
                </button>}
              </div>
            </div>

            {/* Zen Footer Hint */}
            <div className="text-center text-[11px] font-mono text-white/25">
              Press [Space] to pause/resume • [Z] or [Esc] to exit Zen view
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Screen-Free Rest Mode Overlay */}
      <AnimatePresence>
        {isScreenFree && phase !== "focus" && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center gap-6 text-center p-6 text-emerald-400 select-none"
          >
            <div className="w-32 h-32 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center animate-pulse">
              <Eye className="w-12 h-12 text-emerald-400" />
            </div>

            <div>
              <h3 className="text-2xl font-bold font-serif text-emerald-300">Eyes & Brain Rest Window</h3>
              <p className="text-xs text-emerald-500/80 mt-1 max-w-xs mx-auto">
                Look away from all screens. Chime will sound when rest period ends.
              </p>
            </div>

            <div className="font-mono text-5xl font-bold tracking-tight text-emerald-400">
              {formatDigitalTimer(remainingSeconds)}
            </div>

            <button
              type="button"
              onClick={() => setIsScreenFree(false)}
              className="px-5 py-2.5 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition"
            >
              Wake Display Screen
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cycle & Break Configurator Modal */}
      <CycleConfigModal
        isOpen={isCycleModalOpen}
        onClose={() => setIsCycleModalOpen(false)}
        mode={currentMode}
        timer={timer}
      />
    </div>
  );
}
