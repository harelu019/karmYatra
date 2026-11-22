import { ImmersiveBreakLayout } from './BreakInspiration';
import { AmbientSoundPill } from './AmbientSoundPill';
import { FocusNotesPill } from './FocusNotesPill';
import * as React from 'react';
import { useLocation } from 'wouter';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { StandaloneBreakStage } from '@/components/chill/StandaloneBreakStage';
import { FocusAlertControls } from './FocusTimerView';
import { FocusStage, type ImmersionRequest } from './FocusStage';
import { immersivePhaseKey } from '@/utils/immersivePhase';
import { ImmersionDialog, type ImmersionMode } from './ImmersionDialog';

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
  const [requested, setRequested] = React.useState<ImmersionRequest | null>(null);
  const [foreground, setForeground] = React.useState(document.visibilityState === 'visible');
  const standalone = requested === 'standalone-break';
  const focusBlocked = Boolean(timer.chill || timer.remoteChill);
  const visible = !timer.pendingRatingSession && (standalone || (!focusBlocked && Boolean(requested || (breakPhase && dismissedKey !== phaseKey && foreground))));
  React.useEffect(() => {
    if (focusBlocked && requested === 'focus') setRequested(null);
  }, [focusBlocked, requested]);
  React.useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === DISMISSED_KEY) setDismissedKey(readDismissal()); };
    const visibility = () => setForeground(document.visibilityState === 'visible');
    const open = (event: Event) => {
      const mode = (event as CustomEvent<ImmersionRequest>).detail ?? 'focus';
      if (mode === 'focus' && timer.focusBlockedByChill()) return;
      setRequested(mode);
    };
    const end = () => { setRequested(null); navigate('/focus'); };
    window.addEventListener('storage', sync);
    window.addEventListener('karmyatra:open-immersion', open);
    window.addEventListener('karmyatra:focus-session-ended', end);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('karmyatra:open-immersion', open); window.removeEventListener('karmyatra:focus-session-ended', end); document.removeEventListener('visibilitychange', visibility); };
  }, [navigate, timer.focusBlockedByChill]);
  const leave = React.useCallback(() => {
    if (breakPhase && !standalone) {
      try { localStorage.setItem(DISMISSED_KEY, phaseKey); } catch { /* In-memory dismissal still works. */ }
      setDismissedKey(phaseKey);
    }
    setRequested(null);
  }, [breakPhase, phaseKey, standalone]);
  React.useEffect(() => {
    if (!visible) return;
    const keydown = (event: KeyboardEvent) => {
      if (!settings.enableShortcuts || !canHandleFocusShortcut(event, true)) return;
      const bindings = settings.keyboardBindings || {};
      if (shortcutMatches(event, bindings['focus:zen'] || 'Z')) { event.preventDefault(); leave(); }
      else if (shortcutMatches(event, bindings['focus:toggle'] || 'Space')) {
        event.preventDefault();
        if (standalone) {
          if (timer.chill) timer.stopChill(Date.now(), timer.chill.id);
          else timer.startChill(timer.chillPreferences);
        } else if (activeSession?.status === 'running') timer.pauseTimer();
        else if (activeSession && activeSession.status !== 'idle') timer.resumeTimer();
        else timer.startTimer();
      } else if (!standalone && shortcutMatches(event, bindings['focus:skip'] || 'S') && activeSession?.status !== 'idle' && activeSession && activeSession.mode !== 'flow') { event.preventDefault(); timer.skipPhase(); }
      else if (shortcutMatches(event, bindings['focus:end'] || 'E')) {
        if (standalone && timer.chill) { event.preventDefault(); timer.stopChill(Date.now(), timer.chill.id); }
        else if (!standalone && activeSession && activeSession.status !== 'idle') { event.preventDefault(); timer.endEarly(); }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [visible, leave, activeSession, standalone, timer, settings.enableShortcuts, settings.keyboardBindings]);
  const immersionMode: ImmersionMode = standalone ? 'standalone-break' : breakPhase ? 'cycle-break' : 'focus';
  const resting = immersionMode !== 'focus';
  return (
    <ImmersionDialog open={visible} onLeave={leave} mode={immersionMode}>
      <ImmersiveBreakLayout
        resting={resting}
        mode={immersionMode === 'standalone-break' ? 'standalone-break' : 'cycle-break'}
      >
        {standalone ? (
          <StandaloneBreakStage />
        ) : (
          <>
            <FocusStage timer={timer} immersive />
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 px-3 pb-1 pt-2">
              <AmbientSoundPill immersive />
              {!resting && <FocusNotesPill timer={timer} immersive />}
              {resting && <FocusAlertControls timer={timer} immersive resting />}
            </div>
          </>
        )}
      </ImmersiveBreakLayout>
    </ImmersionDialog>
  );
}
