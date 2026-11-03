import { AmbientSoundPill } from './AmbientSoundPill';
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Minimize2 } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { isDesktopApp } from '@/lib/platform/runtime';
import { isTypingTarget, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { FocusStage } from './FocusStage';
import { immersivePhaseKey } from '@/utils/immersivePhase';

const DISMISSED_KEY = 'karmyatra:break-immersion-dismissed:v1';
const readDismissal = () => { try { return localStorage.getItem(DISMISSED_KEY) ?? ''; } catch { return ''; } };

/** The only immersive timer dialog. Automatic breaks and manual focus use it. */
export function BreakImmersiveOverlay() {
  const timer = useFocusTimer();
  const { settings } = useSettings();
  const { activeSession } = timer;
  const breakPhase = Boolean(activeSession && activeSession.phase !== 'focus');
  const phaseKey = immersivePhaseKey(activeSession);
  const [dismissedKey, setDismissedKey] = React.useState(readDismissal);
  const [requested, setRequested] = React.useState(false);
  const [foreground, setForeground] = React.useState(document.visibilityState === 'visible');
  const visible = !timer.pendingRatingSession && (requested || (breakPhase && dismissedKey !== phaseKey && foreground));
  const isDesktop = isDesktopApp();
  React.useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === DISMISSED_KEY) setDismissedKey(readDismissal()); };
    const visibility = () => setForeground(document.visibilityState === 'visible');
    const open = () => setRequested(true);
    window.addEventListener('storage', sync);
    window.addEventListener('karmyatra:open-immersion', open);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('karmyatra:open-immersion', open); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  const leave = React.useCallback(() => {
    if (breakPhase) {
      try { localStorage.setItem(DISMISSED_KEY, phaseKey); } catch { /* In-memory dismissal still works. */ }
      setDismissedKey(phaseKey);
    }
    setRequested(false);
    if (isDesktop) void invoke('restore_main_window_after_break').catch(() => {});
  }, [breakPhase, phaseKey, isDesktop]);
  React.useEffect(() => {
    if (isDesktop && !breakPhase) void invoke('restore_main_window_after_break').catch(() => {});
  }, [isDesktop, breakPhase]);
  React.useEffect(() => {
    if (!visible) return;
    document.documentElement.dataset.focusImmersive = 'true';
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target) || !settings.enableShortcuts) return;
      const owner = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (owner && !owner.hasAttribute('data-break-immersive-overlay')) return;
      if (event.code === 'Space' && event.target instanceof Element && event.target.closest('button, a, select')) return;
      const bindings = settings.keyboardBindings || {};
      if (shortcutMatches(event, bindings['focus:zen'] || 'Z')) { event.preventDefault(); leave(); }
      else if (shortcutMatches(event, bindings['focus:toggle'] || 'Space')) {
        event.preventDefault();
        if (activeSession?.status === 'running') timer.pauseTimer();
        else if (activeSession && activeSession.status !== 'idle') timer.resumeTimer();
        else timer.startTimer();
      } else if (shortcutMatches(event, bindings['focus:skip'] || 'S') && activeSession?.status !== 'idle' && activeSession && activeSession.mode !== 'flow') { event.preventDefault(); timer.skipPhase(); }
      else if (shortcutMatches(event, bindings['focus:end'] || 'E') && activeSession && activeSession.status !== 'idle') { event.preventDefault(); timer.endEarly(); }
    };
    window.addEventListener('keydown', keydown);
    return () => { delete document.documentElement.dataset.focusImmersive; window.removeEventListener('keydown', keydown); };
  }, [visible, leave, activeSession, timer, settings.enableShortcuts, settings.keyboardBindings]);
  return <Dialog.Root open={visible} onOpenChange={open => { if (!open) leave(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10000] bg-[#090b10]" />
      <Dialog.Content data-break-immersive-overlay="true" aria-describedby="immersion-hint" className="focus-immersion fixed inset-0 z-[10001] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-[#090b10] text-white outline-none">
        <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-white/5 px-4 py-3 sm:px-8 sm:py-5">
          <Dialog.Title className="text-[10px] font-bold uppercase tracking-[.22em] text-white/45">{breakPhase ? 'Rest' : 'Focus'}</Dialog.Title>
          <span className="text-[9px] font-semibold uppercase tracking-[.25em] text-white/25">Karmyatra</span>
          <button type="button" onClick={leave} className="inline-flex items-center justify-self-end gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs text-white/65 hover:bg-white/5"><Minimize2 className="h-3.5 w-3.5" />Leave immersion</button>
        </header>
        <FocusStage timer={timer} immersive />
        <div className="shrink-0 pb-1 pt-2"><AmbientSoundPill immersive /></div>
        <p id="immersion-hint" className="shrink-0 px-4 py-3 text-center text-[10px] text-white/35">Esc leaves this screen. Your timer keeps its saved time.</p>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
