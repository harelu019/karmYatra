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
} from "lucide-react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { formatDigitalTimer, formatDurationSeconds } from "@/utils/focusTime";
import { FocusMode, FocusPhase, FocusSubject } from "@/types/focus";
import { useSettings } from "@/context/SettingsContext";
import { DistractionParkingLot } from "./DistractionParkingLot";
import { FocusSoundController } from "./FocusSoundController";
import { FocusTaskPicker } from "./FocusTaskPicker";
import { CycleConfigModal } from "./CycleConfigModal";
import { isTypingTarget } from "@/hooks/useKeyboardShortcuts";
import { useCategories } from "@/hooks/useCategories";

interface FocusTimerViewProps {
  timer: any;
  getTaskFocusSeconds: (taskId: string) => number;
}

const POMODORO_PRESETS = [
  { label: "25 / 5", focus: 25 },
  { label: "50 / 10", focus: 50 },
  { label: "45 / 15", focus: 45 },
];

const ULTRADIAN_PRESETS = [
  { label: "90 / 20", focus: 90 },
  { label: "60 / 15", focus: 60 },
  { label: "75 / 15", focus: 75 },
];

const SUBJECTS: { id: FocusSubject; label: string; color: string }[] = [
  { id: "physics", label: "Physics", color: "bg-blue-500/10 text-blue-500 border-blue-500/30" },
  { id: "chemistry", label: "Chemistry", color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30" },
  { id: "maths", label: "Maths", color: "bg-amber-500/10 text-amber-500 border-amber-500/30" },
  { id: "other", label: "Other", color: "bg-violet-500/10 text-violet-500 border-violet-500/30" },
];

export function FocusTimerView({ timer, getTaskFocusSeconds }: FocusTimerViewProps) {
  const { settings } = useSettings();
  const { categories } = useCategories();
  const activeCategories = React.useMemo(() => categories.filter((c) => !c.archivedAt), [categories]);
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
    setSubject,
    updateNotes,
    addDistraction,
    removeDistraction,
    resolveConflictOverride,
    resolveConflictAdoptRemote,
  } = timer;

  const { updateSetting } = useSettings();
  const [showNotes, setShowNotes] = React.useState(true);
  const [isZenMode, setIsZenMode] = React.useState(false);
  const [isScreenFree, setIsScreenFree] = React.useState(false);
  const [isCycleModalOpen, setIsCycleModalOpen] = React.useState(false);

  const currentMode: FocusMode = activeSession?.mode || "pomodoro";
  const isRunning = activeSession?.status === "running";
  const isPaused = activeSession?.status === "paused";
  const isIdle = !activeSession || activeSession.status === "idle";
  const phase: FocusPhase = activeSession?.phase || "focus";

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
    function onKeyDown(e: KeyboardEvent) {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (isIdle) startTimer();
        else if (isRunning) pauseTimer();
        else if (isPaused) resumeTimer();
      } else if (e.key === "s" || e.key === "S") {
        if (!isIdle) {
          e.preventDefault();
          skipPhase();
        }
      } else if (e.key === "e" || e.key === "E") {
        if (!isIdle) {
          e.preventDefault();
          endEarly();
        }
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        const modes: FocusMode[] = ["pomodoro", "ultradian", "flow"];
        const nextIdx = (modes.indexOf(currentMode) + 1) % modes.length;
        switchMode(modes[nextIdx]);
      } else if (e.key === "z" || e.key === "Z") {
        e.preventDefault();
        setIsZenMode((prev) => !prev);
      } else if (e.key === "Escape" && isZenMode) {
        setIsZenMode(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isIdle, isRunning, isPaused, isZenMode, currentMode, startTimer, pauseTimer, resumeTimer, skipPhase, endEarly, switchMode]);

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto">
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
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        {/* Mode switcher tabs (Direct switching without modal prompt) */}
        <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-2xl border border-border/40">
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
        <div className="flex items-center gap-1.5">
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
                    setTargetDuration(preset.focus);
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
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Center Timer Column */}
        <div className="lg:col-span-7 flex flex-col items-center justify-center p-6 sm:p-8 rounded-3xl border border-border/60 bg-card/60 backdrop-blur-xl relative shadow-xl overflow-hidden min-h-[460px]">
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

              {currentMode !== "flow" && (
                <button
                  type="button"
                  onClick={() => setIsCycleModalOpen(true)}
                  className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                >
                  <Sliders className="w-3 h-3" />
                  <span>Configure Cycles & Breaks</span>
                </button>
              )}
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
              disabled={isIdle}
              className="p-3 rounded-2xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition disabled:opacity-30"
              title="Skip Phase (S)"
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

          {/* Category / Subject selector */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 mt-5 max-w-md">
            <span className="text-[11px] text-muted-foreground uppercase font-bold tracking-wider mr-1">
              Category:
            </span>
            {activeCategories.length > 0 ? (
              activeCategories.map((cat) => {
                const active = activeSession?.categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      timer.setCategory?.(cat.id);
                      const lower = cat.name.toLowerCase();
                      if (["physics", "chemistry", "maths"].includes(lower)) {
                        setSubject(lower as FocusSubject);
                      } else {
                        setSubject("other");
                      }
                    }}
                    className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition flex items-center gap-1 ${
                      active
                        ? "border-primary bg-primary/10 text-primary shadow-sm"
                        : "bg-muted/30 text-muted-foreground border-transparent hover:border-border/60"
                    }`}
                  >
                    <span>{cat.icon || "📁"}</span>
                    <span>{cat.name}</span>
                  </button>
                );
              })
            ) : (
              SUBJECTS.map((subj) => {
                const active = (activeSession?.subject || settings.defaultSubject) === subj.id;
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => setSubject(subj.id)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition ${
                      active
                        ? subj.color
                        : "bg-muted/30 text-muted-foreground border-transparent hover:border-border/60"
                    }`}
                  >
                    {subj.label}
                  </button>
                );
              })
            )}
          </div>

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
        </div>

        {/* Right Side Column: Linked Task, Notes, Sound, Parking Lot */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Linked Task Card */}
          <FocusTaskPicker
            linkedTaskId={activeSession?.taskId}
            onSelectTask={setLinkedTask}
            getTaskFocusSeconds={getTaskFocusSeconds}
          />

          {/* Background Audio */}
          <FocusSoundController
            currentSound={currentSound}
            isPlaying={soundPlaying}
            onSelectSound={setCurrentSound}
            onTogglePlay={setSoundPlaying}
          />

          {/* In-Focus Notes */}
          <div className="rounded-2xl border border-border/60 bg-card/70 backdrop-blur-md p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center">
                  <FileText className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  Session Notes
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowNotes(!showNotes)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                {showNotes ? "Hide" : "Show"}
              </button>
            </div>

            {showNotes && (
              <textarea
                rows={4}
                value={activeSession?.notes || ""}
                onChange={(e) => updateNotes(e.target.value)}
                placeholder="Log insights, formulas solved, or references while focusing..."
                className="w-full px-3 py-2 rounded-xl border border-border/60 bg-muted/20 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/60 resize-none"
              />
            )}
          </div>

          {/* Distraction Parking Lot */}
          <DistractionParkingLot
            distractions={activeSession?.distractions || []}
            onAdd={addDistraction}
            onRemove={removeDistraction}
          />
        </div>
      </div>
      {/* Immersive Zen Mode Overlay */}
      <AnimatePresence>
        {isZenMode && (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="fixed inset-0 z-50 bg-background/95 backdrop-blur-2xl flex flex-col justify-between p-6 sm:p-10 select-none overflow-hidden"
          >
            {/* Zen Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-xs font-mono font-bold uppercase tracking-widest text-muted-foreground">
                  Zen Flow Mode
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsZenMode(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-card border border-border/60 text-xs font-semibold text-foreground hover:bg-muted transition"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Zen (Esc / Z)</span>
              </button>
            </div>

            {/* Zen Center Timer Ring */}
            <div className="flex flex-col items-center justify-center my-auto gap-4">
              {activeSession?.taskTitle && (
                <div className="px-4 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-semibold">
                  Task: {activeSession.taskTitle}
                </div>
              )}

              <div className="relative w-72 h-72 sm:w-96 sm:h-96 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-primary/10 blur-3xl animate-pulse" />
                <span className="font-mono text-7xl sm:text-8xl font-bold tracking-tight text-foreground relative z-10">
                  {formatDigitalTimer(remainingSeconds)}
                </span>
              </div>

              <p className="text-xs font-mono text-muted-foreground">
                {isRunning ? "Deep Concentration in Progress" : isPaused ? "Paused" : "Ready"}
              </p>

              {/* Zen Controls */}
              <div className="flex items-center gap-4 mt-2">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={pauseTimer}
                    className="p-4 rounded-2xl bg-primary text-primary-foreground font-bold shadow-xl hover:scale-105 transition"
                  >
                    <Pause className="w-6 h-6 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => (isPaused ? resumeTimer() : startTimer())}
                    className="p-4 rounded-2xl bg-primary text-primary-foreground font-bold shadow-xl hover:scale-105 transition"
                  >
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={skipPhase}
                  disabled={isIdle}
                  className="p-4 rounded-2xl bg-card border border-border text-foreground hover:bg-muted transition disabled:opacity-30"
                >
                  <SkipForward className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Zen Footer Hint */}
            <div className="text-center text-[11px] font-mono text-muted-foreground/60">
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
