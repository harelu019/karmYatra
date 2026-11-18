import { cyclePanelGeometry } from "@/utils/cyclePanelGeometry";
import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { DurationDialModal } from "@/components/modals/DurationDialModal";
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
import { cycleBreakShare, singleSessionBreakShare } from "@/utils/cycleBreakShare";

interface CycleConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: FocusMode;
  timer: any;
  anchorRef?: React.RefObject<HTMLElement | null>;
}

function computeAnchorGeometry(anchor?: HTMLElement | null) {
  const viewport = typeof window !== "undefined" ? window.visualViewport : null;
  return cyclePanelGeometry(anchor?.isConnected ? anchor.getBoundingClientRect() : null, {
    left: viewport?.offsetLeft ?? 0,
    top: viewport?.offsetTop ?? 0,
    width: viewport?.width ?? (typeof window !== "undefined" ? window.innerWidth : 800),
    height: viewport?.height ?? (typeof window !== "undefined" ? window.innerHeight : 700),
  });
}

export function CycleConfigModal({
  isOpen,
  onClose,
  mode,
  timer,
  anchorRef,
}: CycleConfigModalProps) {
  const [dialOpen, setDialOpen] = React.useState(false);
  const { settings, updateSettings, resetCategory } = useSettings();
  const [geometry, setGeometry] = React.useState<ReturnType<typeof cyclePanelGeometry>>(() =>
    computeAnchorGeometry(anchorRef?.current),
  );

  const [focusMins, setFocusMins] = React.useState<number>(
    mode === "ultradian" ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration,
  );
  const [shortBreakMins, setShortBreakMins] = React.useState<number>(
    settings.pomodoroShortBreakDuration,
  );
  const [longBreakMins, setLongBreakMins] = React.useState<number>(
    mode === "ultradian" ? settings.ultradianBreakDuration : settings.pomodoroLongBreakDuration,
  );
  const [roundsCount, setRoundsCount] = React.useState<number>(
    settings.pomodoroRoundsBeforeLongBreak,
  );
  const [autoAdvance, setAutoAdvance] = React.useState<boolean>(
    settings.autoAdvanceTimer,
  );

  React.useEffect(() => {
    setFocusMins(
      mode === "ultradian" ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration,
    );
    setShortBreakMins(settings.pomodoroShortBreakDuration);
    setLongBreakMins(
      mode === "ultradian" ? settings.ultradianBreakDuration : settings.pomodoroLongBreakDuration,
    );
    setRoundsCount(settings.pomodoroRoundsBeforeLongBreak);
    setAutoAdvance(settings.autoAdvanceTimer);
  }, [settings, mode, isOpen]);

  React.useLayoutEffect(() => {
    if (!isOpen) return;
    let frame = 0;
    const syncPosition = () => {
      frame = 0;
      const next = computeAnchorGeometry(anchorRef?.current);
      setGeometry(previous => previous.left === next.left && previous.top === next.top &&
        previous.width === next.width && previous.maxHeight === next.maxHeight &&
        previous.originX === next.originX && previous.anchored === next.anchored ? previous : next);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(syncPosition);
    };
    syncPosition();
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [isOpen, anchorRef]);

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

      if (timer?.setTargetDuration) {
        timer.setTargetDuration(
          focusMins,
          mode === "pomodoro" ? shortBreakMins : longBreakMins,
        );
      }

      toast.success(
        mode === "pomodoro"
          ? `Pomodoro updated: ${focusMins}m focus • ${shortBreakMins}m break • ${longBreakMins}m long break every ${roundsCount} cycles`
          : `Ultradian updated: ${focusMins}m sprint • ${longBreakMins}m recovery`,
      );
      onClose();
    } catch {
      toast.error("Failed to save cycle settings");
    }
  };

  const handleReset = async () => {
    try {
      await resetCategory("focus");
      toast.success("Cycle defaults restored");
    } catch {
      toast.error("Could not restore defaults");
    }
  };

  const { totalMinutes: totalLoopMins } = cycleBreakShare(
    mode === "pomodoro" ? "pomodoro" : "ultradian",
    focusMins,
    shortBreakMins,
    longBreakMins,
    roundsCount,
  );
  const { percentage: singleBreakPercentage } = singleSessionBreakShare(
    focusMins,
    mode === "pomodoro" ? shortBreakMins : longBreakMins,
  );
  const formattedSingleBreakPct = singleBreakPercentage.toFixed(1).replace(/\.0$/, "");

  const modalPositionStyle = {
    left: `${geometry.left}px`,
    top: `${geometry.top}px`,
    width: `${geometry.width}px`,
    maxHeight: `${geometry.maxHeight}px`,
    "--cycle-origin-x": `${geometry.originX}px`,
  } as React.CSSProperties;

  return (
    <>
      <Dialog.Root
        open={isOpen}
        onOpenChange={(next) => {
          if (!next && !dialOpen) onClose();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="cycle-spotlight-backdrop fixed inset-0 z-[9980]" />
          <Dialog.Content
            style={modalPositionStyle}
            onCloseAutoFocus={event => {
              if (anchorRef?.current?.isConnected) {
                event.preventDefault();
                anchorRef.current.focus({ preventScroll: true });
              }
            }}
            onPointerDownOutside={(event) => {
              if (dialOpen) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (dialOpen) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              if (dialOpen) event.preventDefault();
            }}
            className="cycle-hanging-modal fixed z-[9981] flex flex-col overflow-hidden rounded-b-3xl rounded-t-2xl outline-none"
          >
            {/* Hanging stem indicator aligned to trigger */}
            {geometry.anchored && <div className="cycle-hanging-notch" aria-hidden="true" />}

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
              {/* Close button */}
              <Dialog.Close
                type="button"
                aria-label="Close cycle configurator"
                className="focus-preset-neu absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" />
              </Dialog.Close>

              {/* Modal Header */}
              <div className="flex items-center gap-3 pr-10">
                <div className="cycle-neu-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-primary">
                  <Sliders className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <Dialog.Title className="font-serif text-lg font-bold leading-tight text-foreground sm:text-xl">
                    Cycle &amp; Break Configurator
                  </Dialog.Title>
                  <Dialog.Description className="text-xs text-muted-foreground">
                    Configure focus block lengths, break frequencies, and recovery durations for{" "}
                    {mode === "pomodoro" ? "Pomodoro" : "Ultradian"} mode.
                  </Dialog.Description>
                </div>
              </div>

              {/* Live Cycle Summary Flow Bar */}
              <div className="cycle-neu-summary flex flex-col gap-2.5 rounded-2xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-primary">
                    {mode === "pomodoro" ? (
                      <Flame className="h-4 w-4 text-rose-500" />
                    ) : (
                      <Zap className="h-4 w-4 text-amber-500" />
                    )}
                    {mode === "pomodoro"
                      ? `${roundsCount} Cycles Block Summary`
                      : "Ultradian Sprint Flow"}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-bold tabular-nums text-muted-foreground">
                      {formattedSingleBreakPct}% break in a single session
                    </span>
                    <span className="font-mono text-muted-foreground">
                      Total: {Math.floor(totalLoopMins / 60)}h {totalLoopMins % 60}m
                    </span>
                  </div>
                </div>

                <div className="scrollbar-none flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] font-mono">
                  {mode === "pomodoro" ? (
                    Array.from({ length: roundsCount }).map((_, idx) => {
                      const isLast = idx === roundsCount - 1;
                      return (
                        <React.Fragment key={idx}>
                          <div className="cycle-neu-pill shrink-0 rounded-xl px-2.5 py-1 font-sans font-semibold text-primary">
                            #{idx + 1} ({focusMins}m)
                          </div>
                          {isLast ? (
                            <div className="cycle-neu-pill flex shrink-0 items-center gap-1 rounded-xl px-2 py-1 font-sans font-semibold text-blue-600 dark:text-blue-400">
                              <Coffee className="h-3 w-3" />
                              Long ({longBreakMins}m)
                            </div>
                          ) : (
                            <div className="cycle-neu-pill flex shrink-0 items-center gap-1 rounded-xl px-2 py-1 font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                              <Coffee className="h-3 w-3" />
                              Short ({shortBreakMins}m)
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <>
                      <div className="cycle-neu-pill shrink-0 rounded-xl px-3 py-1 font-sans font-semibold text-amber-600 dark:text-amber-400">
                        Sprint ({focusMins}m)
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <div className="cycle-neu-pill flex shrink-0 items-center gap-1 rounded-xl px-3 py-1 font-sans font-semibold text-blue-600 dark:text-blue-400">
                        <Coffee className="h-3 w-3" />
                        Recovery ({longBreakMins}m)
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Multi-column Inputs Grid */}
              <div className="grid grid-cols-1 gap-3.5 text-xs md:grid-cols-2">
                {/* Focus Block Duration */}
                <div className="cycle-neu-card flex flex-col gap-2.5 rounded-2xl p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="cycle-focus-range" className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Clock className="h-4 w-4 shrink-0 text-primary" />
                      Focus Block Duration
                    </label>
                    <button
                      type="button"
                      onClick={() => setDialOpen(true)}
                      className="focus-preset-neu shrink-0 rounded-xl px-2.5 py-1 font-mono text-xs font-bold text-primary sm:text-sm"
                      title="Drag or scroll the focus duration dial"
                    >
                      {focusMins} mins · Dial
                    </button>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      id="cycle-focus-range"
                      type="range"
                      min={mode === "ultradian" ? 45 : 5}
                      max={mode === "ultradian" ? 150 : 120}
                      step={5}
                      value={focusMins}
                      onChange={(e) => setFocusMins(Number(e.target.value))}
                      className="cycle-neu-range w-full cursor-pointer"
                      style={{ "--range-accent": "hsl(var(--primary))" } as React.CSSProperties}
                    />
                    <input
                      type="number"
                      aria-label="Focus block minutes"
                      min={5}
                      max={150}
                      value={focusMins}
                      onChange={(e) =>
                        setFocusMins(Math.max(1, Math.min(150, Number(e.target.value) || 1)))
                      }
                      className="cycle-neu-input w-16 rounded-xl px-2.5 py-1.5 text-center font-mono text-xs text-foreground focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {(mode === "pomodoro" ? [15, 25, 45, 50, 60] : [60, 75, 90, 120]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={focusMins === m}
                        onClick={() => setFocusMins(m)}
                        className="focus-preset-neu rounded-xl px-2.5 py-1 text-[11px] font-semibold tabular-nums"
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>

                {/* Short Break Duration (Pomodoro only) */}
                {mode === "pomodoro" && (
                  <div className="cycle-neu-card flex flex-col gap-2.5 rounded-2xl p-3.5 sm:p-4">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="cycle-short-break-range" className="flex items-center gap-1.5 font-semibold text-foreground">
                        <Coffee className="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
                        Short Break Duration
                      </label>
                      <span className="shrink-0 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 sm:text-sm">
                        {shortBreakMins} mins
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        id="cycle-short-break-range"
                        type="range"
                        min={1}
                        max={30}
                        step={1}
                        value={shortBreakMins}
                        onChange={(e) => setShortBreakMins(Number(e.target.value))}
                        className="cycle-neu-range w-full cursor-pointer"
                        style={{ "--range-accent": "hsl(var(--chart-2))" } as React.CSSProperties}
                      />
                      <input
                        type="number"
                        aria-label="Short break minutes"
                        min={1}
                        max={30}
                        value={shortBreakMins}
                        onChange={(e) =>
                          setShortBreakMins(Math.max(1, Math.min(30, Number(e.target.value) || 1)))
                        }
                        className="cycle-neu-input w-16 rounded-xl px-2.5 py-1.5 text-center font-mono text-xs text-foreground focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {[3, 5, 8, 10, 15].map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={shortBreakMins === m}
                          onClick={() => setShortBreakMins(m)}
                          className="focus-preset-neu focus-preset-neu--emerald rounded-xl px-2.5 py-1 text-[11px] font-semibold tabular-nums"
                        >
                          {m}m
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Long Break / Recovery Duration */}
                <div className="cycle-neu-card flex flex-col gap-2.5 rounded-2xl p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="cycle-long-break-range" className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Coffee className="h-4 w-4 shrink-0 text-blue-500 dark:text-blue-400" />
                      {mode === "pomodoro" ? "Long Break Duration" : "Ultradian Recovery Duration"}
                    </label>
                    <span className="shrink-0 font-mono text-xs font-bold text-blue-600 dark:text-blue-400 sm:text-sm">
                      {longBreakMins} mins
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      id="cycle-long-break-range"
                      type="range"
                      min={5}
                      max={60}
                      step={5}
                      value={longBreakMins}
                      onChange={(e) => setLongBreakMins(Number(e.target.value))}
                      className="cycle-neu-range w-full cursor-pointer"
                      style={{ "--range-accent": "hsl(var(--chart-5))" } as React.CSSProperties}
                    />
                    <input
                      type="number"
                      aria-label="Long break minutes"
                      min={5}
                      max={60}
                      value={longBreakMins}
                      onChange={(e) =>
                        setLongBreakMins(Math.max(1, Math.min(60, Number(e.target.value) || 1)))
                      }
                      className="cycle-neu-input w-16 rounded-xl px-2.5 py-1.5 text-center font-mono text-xs text-foreground focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {[15, 20, 25, 30, 45].map((m) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={longBreakMins === m}
                        onClick={() => setLongBreakMins(m)}
                        className="focus-preset-neu focus-preset-neu--blue rounded-xl px-2.5 py-1 text-[11px] font-semibold tabular-nums"
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>

                {/* Long Break Frequency (Pomodoro only) */}
                {mode === "pomodoro" && (
                  <div className="cycle-neu-card flex flex-col justify-between gap-2.5 rounded-2xl p-3.5 sm:p-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Sparkles className="h-4 w-4 shrink-0 text-blue-500 dark:text-blue-400" />
                          Long Break Frequency
                        </span>
                        <span className="shrink-0 font-mono text-xs font-bold text-blue-600 dark:text-blue-400 sm:text-sm">
                          Every {roundsCount} cycles
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Completed focus blocks before triggering an extended long break.
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                      {[2, 3, 4, 5, 6, 8].map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={roundsCount === c}
                          onClick={() => setRoundsCount(c)}
                          className="focus-preset-neu focus-preset-neu--blue whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-semibold"
                        >
                          {c} {c === 1 ? "Cycle" : "Cycles"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Auto-advance Toggle spanning both columns */}
                <div className="cycle-neu-card flex items-center justify-between gap-4 rounded-2xl p-3.5 md:col-span-2">
                  <div className="min-w-0 space-y-0.5">
                    <span className="font-semibold text-foreground">Auto-advance Phases</span>
                    <p className="text-[11px] text-muted-foreground">
                      Automatically launch breaks &amp; next focus cycles when countdown ends.
                    </p>
                  </div>
                  <label className="cycle-neu-switch relative inline-flex shrink-0 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={autoAdvance}
                      onChange={(e) => setAutoAdvance(e.target.checked)}
                      className="peer sr-only"
                    />
                    <span className="cycle-neu-switch-track h-7 w-12 rounded-full transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring" />
                    <span className="cycle-neu-switch-thumb pointer-events-none absolute left-1 h-5 w-5 rounded-full transition-transform peer-checked:translate-x-5" />
                  </label>
                </div>
              </div>

              {/* Modal Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-3">
                <button
                  type="button"
                  onClick={handleReset}
                  className="focus-preset-neu flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </button>

                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="focus-preset-neu rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    className="flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-[transform,background-color] duration-150 hover:bg-primary/90 active:scale-[0.98]"
                  >
                    <Check className="h-4 w-4" />
                    Apply Cycle Rules
                  </button>
                </div>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <DurationDialModal
        isOpen={dialOpen}
        initialMinutes={focusMins}
        maxMinutes={150}
        title="Focus block duration"
        onClose={() => setDialOpen(false)}
        onSave={setFocusMins}
      />
    </>
  );
}

