import * as React from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pause, Play, Pin, PinOff, SkipForward, X } from "lucide-react";
import { formatDigitalTimer } from "@/utils/focusTime";
import { getElapsedSeconds, readActiveSession } from "@/utils/activeFocusSession";
import type { ActiveFocusSession } from "@/types/focus";
import { toast } from "sonner";

interface FocusSnapshot {
  activeSession: ActiveFocusSession | null;
  remainingSeconds: number;
}

export function FocusOverlayWindow({ uid }: { uid: string }) {
  const [snapshot, setSnapshot] = React.useState<FocusSnapshot>(() => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(`lumina:focusActiveSession:${uid}`); } catch { /* The main window will publish a fresh snapshot. */ }
    const activeSession = readActiveSession(raw);
    const elapsed = activeSession ? getElapsedSeconds(activeSession) : 0;
    return { activeSession, remainingSeconds: activeSession?.mode === "flow" ? Math.round(elapsed) : Math.max(0, Math.ceil((activeSession?.targetDurationSeconds ?? 1500) - elapsed)) };
  });
  const [pinned, setPinned] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<FocusSnapshot>("desktop:focus-snapshot", (event) => {
      if (!cancelled) setSnapshot(event.payload);
    }).then((stop) => {
      if (cancelled) stop();
      else {
        unlisten = stop;
        void emitTo("main", "desktop:focus-overlay-request-snapshot").catch(() => {});
      }
    });
    void invoke<{ pinned: boolean; visibleOnAllWorkspaces: boolean }>("get_focus_overlay_status")
      .then((status) => { if (!cancelled) setPinned(status.pinned); })
      .catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, []);
  const { activeSession, remainingSeconds } = snapshot;
  React.useEffect(() => {
    if (!activeSession || activeSession.status !== "running") return;
    const refreshClock = () => {
      const elapsed = getElapsedSeconds(activeSession);
      const nextRemaining = activeSession.mode === "flow"
        ? Math.round(elapsed)
        : Math.max(0, Math.ceil(activeSession.targetDurationSeconds - elapsed));
      setSnapshot((current) => current.activeSession?.sessionId === activeSession.sessionId && current.remainingSeconds !== nextRemaining
        ? { ...current, remainingSeconds: nextRemaining }
        : current);
    };
    refreshClock();
    const interval = window.setInterval(refreshClock, 1000);
    return () => window.clearInterval(interval);
  }, [activeSession]);
  const isRunning = activeSession?.status === "running";
  const isFlow = activeSession?.mode === "flow";
  const time = activeSession ? formatDigitalTimer(remainingSeconds) : "25:00";
  const phase = activeSession?.phase === "focus" ? "FOCUS"
    : activeSession?.phase === "shortBreak" ? "SHORT BREAK"
      : activeSession?.phase === "longBreak" ? "LONG BREAK"
        : activeSession?.phase === "recovery" ? "RECOVERY" : "READY";

  const close = async () => {
    try { await invoke("hide_focus_overlay"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "The focus pill could not be hidden."); }
  };

  const togglePinned = async () => {
    try {
      const status = await invoke<{ pinned: boolean; visibleOnAllWorkspaces: boolean }>("set_focus_overlay_pinned", { pinned: !pinned });
      setPinned(status.pinned);
      if (!status.pinned) toast.error("This desktop session does not support always-on-top windows. The pill remains available as a normal window.");
      else if (!status.visibleOnAllWorkspaces) toast.info("The pill is pinned above other apps. This system does not expose cross-workspace pinning to the app.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Always-on-top is unavailable on this desktop session.");
    }
  };

  const startDragging = async (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    try { await getCurrentWindow().startDragging(); }
    catch { /* Dragging is optional; controls remain usable. */ }
  };

  const sendAction = (action: "toggle" | "skip") => {
    void emitTo("main", "desktop:focus-overlay-action", action).catch(() => {
      toast.error("Karmyatra is not available to control the focus timer right now.");
    });
  };

  return (
    <main
      onPointerDown={(event) => { void startDragging(event); }}
      className="focus-overlay-window flex h-screen w-screen select-none items-center gap-3 rounded-2xl border border-primary/35 bg-card/95 px-3 py-2.5 text-foreground shadow-2xl backdrop-blur-xl"
      aria-label="Pinned focus timer"
    >
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${isRunning ? "animate-pulse bg-emerald-500" : "bg-amber-400"}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-[0.15em] text-muted-foreground">{phase}</span>
          {activeSession?.taskTitle && <span className="truncate text-[10px] text-muted-foreground">{activeSession.taskTitle}</span>}
        </div>
        <div className="font-mono text-xl font-bold leading-tight tabular-nums">{time}</div>
      </div>
      <button
        type="button"
        onClick={() => sendAction("toggle")}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow transition hover:brightness-110 active:scale-95"
        title={isRunning ? "Pause focus" : "Start or resume focus"}
        aria-label={isRunning ? "Pause focus timer" : "Start or resume focus timer"}
      >{isRunning ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}</button>
      <button
        type="button"
        onClick={() => sendAction("skip")}
        disabled={!activeSession || isFlow}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/80 text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        title={isFlow ? "Flow sessions do not have phases to skip" : "Skip phase"}
        aria-label="Skip focus phase"
      ><SkipForward className="h-4 w-4" /></button>
      <button
        type="button"
        onClick={() => { void togglePinned(); }}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${pinned ? "text-primary hover:bg-primary/10" : "text-muted-foreground hover:bg-muted"}`}
        title={pinned ? "Unpin from above other windows" : "Keep above other windows"}
        aria-label={pinned ? "Unpin focus pill" : "Pin focus pill above other windows"}
      >{pinned ? <Pin className="h-4 w-4" /> : <PinOff className="h-4 w-4" />}</button>
      <button
        type="button"
        onClick={() => { void close(); }}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
        title="Hide focus pill"
        aria-label="Hide focus pill"
      ><X className="h-3.5 w-3.5" /></button>
    </main>
  );
}
