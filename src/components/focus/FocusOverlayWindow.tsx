import { ChillClock } from '@/components/chill/ChillClock';
import type { ActiveChill } from '@/types/chill';
import { readActiveChill } from '@/utils/chillTime';
import * as React from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pin, PinOff, SkipForward, X } from "lucide-react";
import { formatDigitalTimer } from "@/utils/focusTime";
import { getElapsedSeconds, readActiveSession } from "@/utils/activeFocusSession";
import type { ActiveFocusSession } from "@/types/focus";
import { FocusTimerPill } from './FocusTimerPill';
import { toast } from "@/lib/toast";

interface FocusSnapshot {
  activeSession: ActiveFocusSession | null;
  remainingSeconds: number;
  chill: ActiveChill | null;
}

export function FocusOverlayWindow({ uid }: { uid: string }) {
  const [snapshot, setSnapshot] = React.useState<FocusSnapshot>(() => {
    let raw: string | null = null;
    let chill: ActiveChill | null = null;
    try { raw = localStorage.getItem(`lumina:focusActiveSession:${uid}`); chill = readActiveChill(localStorage.getItem(`karmyatra:chill-active:${uid}`)); } catch { /* The main window will publish a fresh snapshot. */ }
    const activeSession = readActiveSession(raw);
    const elapsed = activeSession ? getElapsedSeconds(activeSession) : 0;
    return { activeSession, chill, remainingSeconds: activeSession && (activeSession.mode === "flow" || activeSession.phase === 'focus') ? Math.round(elapsed) : Math.max(0, Math.ceil((activeSession?.targetDurationSeconds ?? 1500) - elapsed)) };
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
  const { activeSession, remainingSeconds, chill } = snapshot;
  React.useEffect(() => {
    if (!activeSession || activeSession.status !== "running") return;
    const refreshClock = () => {
      const elapsed = getElapsedSeconds(activeSession);
      const nextRemaining = activeSession.mode === "flow" || activeSession.phase === 'focus'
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
      else if (!status.visibleOnAllWorkspaces) toast.warning("The pill is pinned above other apps. This system does not expose cross-workspace pinning to the app.");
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
    <FocusTimerPill label={chill ? "Pinned Break timer" : "Pinned focus timer"} className="focus-overlay-window h-screen w-screen" onPointerDown={event => { void startDragging(event); }} running={Boolean(chill) || isRunning} phase={chill ? "BREAK" : phase} task={chill ? undefined : activeSession?.taskTitle} time={chill ? <ChillClock session={chill} /> : time} stopInstead={Boolean(chill)} onToggle={() => sendAction("toggle")}>
      <button
        type="button"
        onClick={() => sendAction("skip")}
        disabled={Boolean(chill) || !activeSession || isFlow}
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
    </FocusTimerPill>
  );
}
