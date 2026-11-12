import { DurationDialModal } from '@/components/modals/DurationDialModal';
import * as React from "react";
import { useSettings } from "@/context/SettingsContext";
import { FocusMode } from "@/types/focus";
import {
  X,
  Clock,
  Coffee,
  Sparkles,
  RotateCcw,
  Sliders,
  Check,
  Zap,
  Flame,
  ArrowRight,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { cycleBreakShare } from "@/utils/cycleBreakShare";

interface CycleConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: FocusMode;
  timer: any;
}

export function CycleConfigModal({
  isOpen,
  onClose,
  mode,
  timer,
}: CycleConfigModalProps) {
  const [dialOpen, setDialOpen] = React.useState(false);
  const { settings, updateSettings, resetCategory } = useSettings();

  const [focusMins, setFocusMins] = React.useState<number>(
    mode === "ultradian" ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration
  );
  const [shortBreakMins, setShortBreakMins] = React.useState<number>(
    settings.pomodoroShortBreakDuration
  );
  const [longBreakMins, setLongBreakMins] = React.useState<number>(
    mode === "ultradian" ? settings.ultradianBreakDuration : settings.pomodoroLongBreakDuration
  );
  const [roundsCount, setRoundsCount] = React.useState<number>(
    settings.pomodoroRoundsBeforeLongBreak
  );
  const [autoAdvance, setAutoAdvance] = React.useState<boolean>(
    settings.autoAdvanceTimer
  );

  // Sync modal state when settings or mode change
  React.useEffect(() => {
    setFocusMins(
      mode === "ultradian" ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration
    );
    setShortBreakMins(settings.pomodoroShortBreakDuration);
    setLongBreakMins(
      mode === "ultradian" ? settings.ultradianBreakDuration : settings.pomodoroLongBreakDuration
    );
    setRoundsCount(settings.pomodoroRoundsBeforeLongBreak);
    setAutoAdvance(settings.autoAdvanceTimer);
  }, [settings, mode, isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    try {
      if (mode === "pomodoro") {
        await updateSettings({
          pomodoroFocusDuration: focusMins,
          pomodoroShortBreakDuration: shortBreakMins,
          pomodoroLongBreakDuration: longBreakMins,
          pomodoroRoundsBeforeLongBreak: roundsCount,
          autoAdvanceTimer: autoAdvance,
        });
      } else {
        await updateSettings({
          ultradianFocusDuration: focusMins,
          ultradianBreakDuration: longBreakMins,
          autoAdvanceTimer: autoAdvance,
        });
      }

      // If active session is idle or paused with no elapsed progress, update its target duration live
      if (timer?.setTargetDuration) {
        timer.setTargetDuration(focusMins);
      }

      toast.success(
        mode === "pomodoro"
          ? `Pomodoro updated: ${focusMins}m focus • ${shortBreakMins}m break • ${longBreakMins}m long break every ${roundsCount} cycles`
          : `Ultradian updated: ${focusMins}m sprint • ${longBreakMins}m recovery`
      );
      onClose();
    } catch {
      toast.error("Failed to save cycle settings");
    }
  };

  const { totalMinutes: totalLoopMins, breakMinutes, percentage: breakPercentage } =
    cycleBreakShare(mode === "pomodoro" ? "pomodoro" : "ultradian", focusMins, shortBreakMins, longBreakMins, roundsCount);
  // Green at the example; red at 20 percentage points away or further.
  const comparisonHue = 120 * (1 - Math.min(Math.abs(breakPercentage - 20) / 20, 1));

  return (
    <div className="fixed inset-0 z-50 bg-black/70 surface-tint flex items-center justify-center p-4 overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-label="Configure focus cycles" className="app-popup-surface w-full max-w-lg rounded-3xl border border-border/80 bg-card p-6 shadow-2xl flex flex-col gap-6 relative animate-in fade-in zoom-in-95 duration-200">
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-5 top-5 p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-primary/15 text-primary flex items-center justify-center font-bold border border-primary/20">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-serif text-xl font-bold text-foreground">
              Cycle & Break Configurator
            </h3>
            <p className="text-xs text-muted-foreground">
              Configure focus block lengths, break frequencies, and recovery durations for {mode === "pomodoro" ? "Pomodoro" : "Ultradian"} mode.
            </p>
          </div>
        </div>

        {/* Live Cycle Summary Flow Bar */}
        <div className="p-4 rounded-2xl border border-primary/25 bg-primary/5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 text-primary">
              {mode === "pomodoro" ? (
                <Flame className="w-4 h-4 text-rose-500" />
              ) : (
                <Zap className="w-4 h-4 text-amber-500" />
              )}
              {mode === "pomodoro"
                ? `${roundsCount} Cycles Block Summary`
                : "Ultradian Sprint Flow"}
            </span>
            <span className="font-mono text-muted-foreground">
              Total: {Math.floor(totalLoopMins / 60)}h {totalLoopMins % 60}m
            </span>
          </div>

          <div className="rounded-xl border border-border/60 bg-card/70 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-foreground">Break time in this loop</span>
              <span className="inline-flex items-center gap-2 font-mono font-bold text-foreground">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: `hsl(${comparisonHue} 70% 45%)` }} />{breakPercentage.toFixed(1)}%
              </span>
            </div>
            <p className="text-muted-foreground">{breakMinutes} min of {totalLoopMins} min total, including {mode === "pomodoro" ? "the long break" : "recovery"}.</p>
            <div className="h-2 rounded-full" aria-hidden="true" style={{ background: 'linear-gradient(to right, hsl(0 70% 40%), hsl(120 70% 40%))' }} />
            <p className="text-muted-foreground">Red: 20 or more percentage points from 20% · Green: at 20%.</p>
            <p className="text-muted-foreground">A <a className="underline text-primary" href="https://pubmed.ncbi.nlm.nih.gov/36859717/" target="_blank" rel="noreferrer">student study</a> used 24 minutes of work and 6 minutes of break (20%). Comparison only; no universal ideal. Adjust to your needs.</p>
          </div>

          {/* Visual Step Pills Preview */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none text-[11px] font-mono">
            {mode === "pomodoro" ? (
              Array.from({ length: roundsCount }).map((_, idx) => {
                const isLast = idx === roundsCount - 1;
                return (
                  <React.Fragment key={idx}>
                    <div className="px-2.5 py-1 rounded-xl bg-primary/20 text-primary border border-primary/30 shrink-0 font-sans font-semibold">
                      #{idx + 1} ({focusMins}m)
                    </div>
                    {isLast ? (
                      <div className="px-2 py-1 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 shrink-0 font-sans font-semibold flex items-center gap-1">
                        <Coffee className="w-3 h-3" />
                        Long ({longBreakMins}m)
                      </div>
                    ) : (
                      <div className="px-2 py-1 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0 font-sans font-semibold flex items-center gap-1">
                        <Coffee className="w-3 h-3" />
                        Short ({shortBreakMins}m)
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            ) : (
              <>
                <div className="px-3 py-1 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0 font-sans font-semibold">
                  Sprint ({focusMins}m)
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <div className="px-3 py-1 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 shrink-0 font-sans font-semibold flex items-center gap-1">
                  <Coffee className="w-3 h-3" />
                  Recovery ({longBreakMins}m)
                </div>
              </>
            )}
          </div>
        </div>

        {/* Inputs Form Grid */}
        <div className="space-y-4 text-xs">
          {/* Focus Block Duration */}
          <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-foreground flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-primary" />
                Focus Block Duration
              </label>
              <button type="button" onClick={() => setDialOpen(true)} className="rounded-lg bg-primary/10 px-3 py-1.5 font-mono font-bold text-primary text-sm" title="Drag or scroll the focus duration dial">{focusMins} mins · Dial</button>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={mode === "ultradian" ? 45 : 5}
                max={mode === "ultradian" ? 150 : 120}
                step={5}
                value={focusMins}
                onChange={(e) => setFocusMins(Number(e.target.value))}
                className="w-full accent-primary h-2 rounded-lg bg-muted cursor-pointer"
              />
              <input
                type="number"
                min={5}
                max={150}
                value={focusMins}
                onChange={(e) => setFocusMins(Math.max(1, Math.min(150, Number(e.target.value))))}
                className="w-16 px-2.5 py-1.5 rounded-xl border border-border/60 bg-card font-mono text-center text-xs text-foreground focus:outline-none"
              />
            </div>
            {/* Presets */}
            <div className="flex items-center gap-1.5 pt-1">
              {(mode === "pomodoro" ? [15, 25, 45, 50, 60] : [60, 75, 90, 120]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFocusMins(m)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition ${
                    focusMins === m
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>

          {/* Pomodoro Short Break & Frequency Controls */}
          {mode === "pomodoro" && (
            <>
              {/* Short Break Duration */}
              <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-foreground flex items-center gap-1.5">
                    <Coffee className="w-4 h-4 text-emerald-400" />
                    Short Break Duration
                  </label>
                  <span className="font-mono font-bold text-emerald-400 text-sm">
                    {shortBreakMins} mins
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={1}
                    max={30}
                    step={1}
                    value={shortBreakMins}
                    onChange={(e) => setShortBreakMins(Number(e.target.value))}
                    className="w-full accent-emerald-500 h-2 rounded-lg bg-muted cursor-pointer"
                  />
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={shortBreakMins}
                    onChange={(e) => setShortBreakMins(Math.max(1, Number(e.target.value)))}
                    className="w-16 px-2.5 py-1.5 rounded-xl border border-border/60 bg-card font-mono text-center text-xs text-foreground focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  {[3, 5, 8, 10, 15].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setShortBreakMins(m)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition ${
                        shortBreakMins === m
                          ? "bg-emerald-500 text-white"
                          : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>

              {/* Long Break Frequency (Number of Cycles) */}
              <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-blue-400" />
                    Long Break Frequency (Cycles Count)
                  </label>
                  <span className="font-mono font-bold text-blue-400 text-sm">
                    Every {roundsCount} cycles
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Number of completed focus blocks before triggering an extended long break.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  {[2, 3, 4, 5, 6, 8].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setRoundsCount(c)}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-semibold transition border ${
                        roundsCount === c
                          ? "bg-blue-500 text-white border-blue-500"
                          : "bg-card text-muted-foreground border-border/50 hover:text-foreground"
                      }`}
                    >
                      {c} {c === 1 ? "Cycle" : "Cycles"}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Long Break / Recovery Duration */}
          <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-foreground flex items-center gap-1.5">
                <Coffee className="w-4 h-4 text-blue-400" />
                {mode === "pomodoro" ? "Long Break Duration" : "Ultradian Recovery Duration"}
              </label>
              <span className="font-mono font-bold text-blue-400 text-sm">
                {longBreakMins} mins
              </span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={5}
                max={60}
                step={5}
                value={longBreakMins}
                onChange={(e) => setLongBreakMins(Number(e.target.value))}
                className="w-full accent-blue-500 h-2 rounded-lg bg-muted cursor-pointer"
              />
              <input
                type="number"
                min={5}
                max={60}
                value={longBreakMins}
                onChange={(e) => setLongBreakMins(Math.max(1, Number(e.target.value)))}
                className="w-16 px-2.5 py-1.5 rounded-xl border border-border/60 bg-card font-mono text-center text-xs text-foreground focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 pt-1">
              {[15, 20, 25, 30, 45].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLongBreakMins(m)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition ${
                    longBreakMins === m
                      ? "bg-blue-500 text-white"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>

          {/* Auto-advance Toggle */}
          <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="font-semibold text-foreground">Auto-advance Phases</span>
              <p className="text-[11px] text-muted-foreground">
                Automatically launch breaks & next focus cycles when countdown ends.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary" />
            </label>
          </div>
        </div>

        {/* Modal Action Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-border/40">
          <button
            type="button"
            onClick={() => resetCategory("focus")}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground py-1.5 px-3 rounded-xl hover:bg-muted transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-lg shadow-primary/25 hover:bg-primary/90 transition"
            >
              <Check className="w-4 h-4" />
              Apply Cycle Rules
            </button>
          </div>
        </div>
      </div>
      <DurationDialModal isOpen={dialOpen} initialMinutes={focusMins} maxMinutes={150} title="Focus block duration" onClose={() => setDialOpen(false)} onSave={setFocusMins} />
    </div>
  );
}
