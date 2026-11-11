import { ImmersiveBreakLayout } from './BreakInspiration';
import { AmbientSoundPill } from './AmbientSoundPill';
import { FocusNotesPill } from './FocusNotesPill';
import * as React from 'react';
import { useLocation } from 'wouter';
import { invoke } from '@tauri-apps/api/core';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { isDesktopApp } from '@/lib/platform/runtime';
import { isTypingTarget, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { FocusStage } from './FocusStage';
import { immersivePhaseKey } from '@/utils/immersivePhase';
import { ImmersionDialog } from './ImmersionDialog';

const DISMISSED_KEY = 'karmyatra:break-immersion-dismissed:v1';
const readDismissal = () => { try { return localStorage.getItem(DISMISSED_KEY) ?? ''; } catch { return ''; } };

/** The only immersive timer dialog. Automatic breaks and manual focus use it. */
export function BreakImmersiveOverlay() {
  const [, navigate] = useLocation();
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
    const end = () => { setRequested(false); navigate('/focus'); };
    window.addEventListener('storage', sync);
    window.addEventListener('karmyatra:open-immersion', open);
    window.addEventListener('karmyatra:focus-session-ended', end);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('karmyatra:open-immersion', open); window.removeEventListener('karmyatra:focus-session-ended', end); document.removeEventListener('visibilitychange', visibility); };
  }, [navigate]);
  const leave = React.useCallback(() => {
    if (breakPhase) {
      try { localStorage.setItem(DISMISSED_KEY, phaseKey); } catch { /* In-memory dismissal still works. */ }
      setDismissedKey(phaseKey);
    }
    setRequested(false);
  }, [breakPhase, phaseKey]);
  const restoreWindow = React.useCallback(() => {
    if (isDesktop) void invoke('restore_main_window_after_break').catch(() => {});
  }, [isDesktop]);
  React.useEffect(() => {
    // A mounted scene owns restoration until Radix completes its exit animation.
    if (!breakPhase && !visible && !document.documentElement.dataset.focusImmersive) restoreWindow();
  }, [breakPhase, visible, restoreWindow]);
  React.useEffect(() => {
    if (!visible) return;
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
    return () => window.removeEventListener('keydown', keydown);
  }, [visible, leave, activeSession, timer, settings.enableShortcuts, settings.keyboardBindings]);
  return <ImmersionDialog open={visible} onLeave={leave} resting={breakPhase} onExitComplete={restoreWindow}>
        <ImmersiveBreakLayout resting={breakPhase}><FocusStage timer={timer} immersive />
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 pb-1 pt-2"><AmbientSoundPill immersive /><FocusNotesPill timer={timer} immersive /></div>
        </ImmersiveBreakLayout>
  </ImmersionDialog>;
}
