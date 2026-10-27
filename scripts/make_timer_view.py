timer_view = """import * as React from "react";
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
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { formatDigitalTimer, formatDurationSeconds } from "@/utils/focusTime";
import { FocusMode, FocusPhase, FocusSubject } from "@/types/focus";
import { useSettings } from "@/context/SettingsContext";
import { DistractionParkingLot } from "./DistractionParkingLot";
import { FocusSoundController } from "./FocusSoundController";
import { FocusTaskPicker } from "./FocusTaskPicker";
import { isTypingTarget } from "@/hooks/useKeyboardShortcuts";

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

  const [confirmSwitchMode, setConfirmSwitchMode] = React.useState<FocusMode | null>(null);
  const [showNotes, setShowNotes] = React.useState(true);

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

  const progressPercent = Math.min(
    100,
    Math.max(0, ((totalTargetSec - remainingSeconds) / totalTargetSec) * 100)
  );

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
        const next = currentMode === "pomodoro" ? "ultradian" : "pomodoro";
        if (isRunning || isPaused) setConfirmSwitchMode(next);
        else switchMode(next);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isIdle, isRunning, isPaused, currentMode, startTimer, pauseTimer, resumeTimer, skipPhase, endEarly, switchMode]);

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
        {/* Mode switcher tabs */}
        <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-2xl border border-border/40">
          <button
            type="button"
            onClick={() => {
              if (currentMode !== "pomodoro") {
                if (isRunning || isPaused) setConfirmSwitchMode("pomodoro");
                else switchMode("pomodoro");
              }
            }}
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
            onClick={() => {
              if (currentMode !== "ultradian") {
                if (isRunning || isPaused) setConfirmSwitchMode("ultradian");
                else switchMode("ultradian");
              }
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
              currentMode === "ultradian"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            Ultradian (90m)
          </button>
        </div>

        {/* Preset duration pills */}
        <div className="flex items-center gap-1.5">
          {(currentMode === "pomodoro" ? POMODORO_PRESETS : ULTRADIAN_PRESETS).map((preset) => {
            const isMatch = Math.round(totalTargetSec / 60) === preset.focus;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  if (isIdle) startTimer(currentMode, preset.focus);
                  else if (isPaused) startTimer(currentMode, preset.focus);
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
          })}
        </div>
      </div>

      {/* Main Timer Display */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Center Timer Column */}
        <div className="lg:col-span-7 flex flex-col items-center justify-center p-8 rounded-3xl border border-border/60 bg-card/60 backdrop-blur-xl relative shadow-xl overflow-hidden min-h-[460px]">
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

          {/* Phase Badge */}
          <div className="mb-4 flex items-center gap-2">
            <span
              className={`px-3.5 py-1 rounded-full text-xs font-bold uppercase tracking-widest border transition-colors ${
                phase === "focus"
                  ? "bg-primary/15 text-primary border-primary/30"
                  : phase === "shortBreak"
                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                  : "bg-blue-500/15 text-blue-400 border-blue-500/30"
              }`}
            >
              {phase === "focus"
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

          {/* Subject tag selector */}
          <div className="flex items-center gap-1.5 mt-5">
            <span className="text-[11px] text-muted-foreground uppercase font-bold tracking-wider mr-1">
              Subject:
            </span>
            {SUBJECTS.map((subj) => {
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
            })}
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
          </div>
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

      {/* Switch Mode Confirmation Dialog */}
      {confirmSwitchMode && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-2xl flex flex-col gap-3">
            <h4 className="font-semibold text-sm text-foreground">Switch Mode?</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              You are currently focusing. Switching to {confirmSwitchMode} will safely log any completed focus time before starting the new mode.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSwitchMode(null)}
                className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  switchMode(confirmSwitchMode);
                  setConfirmSwitchMode(null);
                }}
                className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/95 transition"
              >
                Switch & Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
"""

with open("src/components/focus/FocusTimerView.tsx", "w") as f:
    f.write(timer_view)

print("Created FocusTimerView.tsx")
