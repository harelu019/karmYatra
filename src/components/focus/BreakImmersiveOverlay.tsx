import { TOGGLE_IMMERSIVE_INSPIRATION_EVENT } from '@/utils/breakInspiration';
import { ImmersiveBreakLayout } from './BreakInspiration';
import { AmbientSoundPill } from './AmbientSoundPill';
import { FocusNotesPill } from './FocusNotesPill';
import * as React from 'react';
import { useLocation } from 'wouter';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, shortcutMatches, shortcutPermitted, shortcutBinding, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import { StandaloneBreakStage } from '@/components/chill/StandaloneBreakStage';
import { FocusStage, type ImmersionRequest } from './FocusStage';
import { immersivePhaseKey } from '@/utils/immersivePhase';
import { ImmersionDialog, type ImmersionMode } from './ImmersionDialog';

const DISMISSED_KEY = 'karmyatra:break-immersion-dismissed:v1';
const readDismissal = () => { try { return localStorage.getItem(DISMISSED_KEY) ?? ''; } catch { return ''; } };

/** The only immersive timer dialog. Automatic breaks and manual focus use it. */
export function BreakImmersiveOverlay({ initialRequest = null }: { initialRequest?: ImmersionRequest | null } = {}) {
  const [, navigate] = useLocation();
  const timer = useFocusTimer();
  const { settings } = useSettings();
  const { activeSession } = timer;
  const breakPhase = Boolean(activeSession && activeSession.phase !== 'focus');
  const phaseKey = immersivePhaseKey(activeSession);
  const [dismissedKey, setDismissedKey] = React.useState(readDismissal);
  const [requested, setRequested] = React.useState<ImmersionRequest | null>(() =>
    initialRequest === 'focus' && timer.focusBlockedByChill() ? null : initialRequest,
  );
  const [foreground, setForeground] = React.useState(document.visibilityState === 'visible');
  const standalone = requested === 'standalone-break';
  const focusBlocked = Boolean(timer.chill || timer.remoteChill);
  const visible = !timer.pendingRatingSession && (standalone || (!focusBlocked && Boolean(requested || (breakPhase && dismissedKey !== phaseKey && foreground))));
  React.useEffect(() => {
    if (focusBlocked && requested === 'focus') setRequested(null);
  }, [focusBlocked, requested]);
  const { focusBlockedByChill } = timer;
  React.useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === DISMISSED_KEY) setDismissedKey(readDismissal()); };
    const visibility = () => setForeground(document.visibilityState === 'visible');
    const open = (event: Event) => {
      const mode = (event as CustomEvent<ImmersionRequest>).detail ?? 'focus';
      if (mode === 'focus' && focusBlockedByChill()) return;
      setRequested(mode);
    };
    const end = () => { setRequested(null); navigate('/focus'); };
    window.addEventListener('storage', sync);
    window.addEventListener('karmyatra:open-immersion', open);
    window.addEventListener('karmyatra:focus-session-ended', end);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('karmyatra:open-immersion', open); window.removeEventListener('karmyatra:focus-session-ended', end); document.removeEventListener('visibilitychange', visibility); };
  }, [navigate, focusBlockedByChill]);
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
      const owner = openKeyboardOverlay();
      if (owner && !owner.hasAttribute('data-break-immersive-overlay')) return;
      const matches = (id: string) => {
        const binding = shortcutBinding(settings.keyboardBindings, id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
      };
      if (matches('inspiration')) { event.preventDefault(); window.dispatchEvent(new Event(TOGGLE_IMMERSIVE_INSPIRATION_EVENT)); }
      else if (matches('focus:zen')) { event.preventDefault(); leave(); }
      else if (matches('focus:toggle')) {
        event.preventDefault();
        if (standalone) {
          if (timer.chill) timer.stopChill(Date.now(), timer.chill.id);
          else timer.startChill(timer.chillPreferences);
        } else if (activeSession?.status === 'running') timer.pauseTimer();
        else if (activeSession && activeSession.status !== 'idle') timer.resumeTimer();
        else timer.startTimer();
      } else if (!standalone && matches('focus:skip') && activeSession?.status !== 'idle' && activeSession && activeSession.mode !== 'flow') { event.preventDefault(); timer.skipPhase(); }
      else if (matches('focus:end')) {
        if (standalone && timer.chill) { event.preventDefault(); timer.stopChill(Date.now(), timer.chill.id); }
        else if (!standalone && activeSession && activeSession.status !== 'idle') { event.preventDefault(); timer.endEarly(); }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [visible, leave, activeSession, standalone, timer, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings]);
  const immersionMode: ImmersionMode = standalone ? 'standalone-break' : breakPhase ? 'cycle-break' : 'focus';
  const resting = immersionMode !== 'focus';
  const breakKey = standalone ? `standalone:${timer.chill?.id ?? 'idle'}` : phaseKey;
  return (
    <ImmersionDialog open={visible} onLeave={leave} mode={immersionMode}>
      <ImmersiveBreakLayout
        resting={resting}
        open={visible}
        breakKey={breakKey}
        mode={immersionMode === 'standalone-break' ? 'standalone-break' : 'cycle-break'}
      >
        {standalone ? (
          <StandaloneBreakStage />
        ) : (
          <>
            <FocusStage timer={timer} immersive />
            <div className="focus-utility-row flex shrink-0 flex-wrap items-center justify-center gap-2 px-3 pb-1 pt-2">
              <AmbientSoundPill immersive />
              <FocusNotesPill timer={timer} immersive />
            </div>
          </>
        )}
      </ImmersiveBreakLayout>
    </ImmersionDialog>
  );
}
