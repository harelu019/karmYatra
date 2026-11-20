import * as React from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { useLocation } from 'wouter';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { isDesktopApp } from '@/lib/platform/runtime';
import {
  clearScheduledDesktopSnapshot,
  saveDesktopWorkspaceSnapshot,
  scheduleDesktopWorkspaceSnapshot,
} from '@/lib/platform/desktopSnapshots';
import { toast } from '@/lib/toast';
import { getElapsedSeconds } from '@/utils/activeFocusSession';
import type { ActiveFocusSession } from '@/types/focus';

function displaySeconds(session: ActiveFocusSession | null, fallback: number) {
  if (!session) return fallback;
  const elapsed = getElapsedSeconds(session);
  return session.mode === 'flow' || session.phase === 'focus' ? Math.round(elapsed) : Math.max(0, Math.ceil(session.targetDurationSeconds - elapsed));
}

/** Connects the native tray and global shortcut to app actions. */
export function DesktopBridge() {
  const { user } = useAuth();
  const { settings, loading } = useSettings();
  const timer = useFocusTimer();
  const [, setLocation] = useLocation();
  const actionRef = React.useRef({ timer, setLocation });
  const lastDesktopError = React.useRef<string | null>(null);
  const workspaceUid = user?.uid ?? '';
  React.useEffect(() => {
    if (isDesktopApp() && !settings.showFloatingFocusStarter) {
      void invoke('hide_focus_overlay').catch(() => {});
    }
  }, [settings.showFloatingFocusStarter]);
  actionRef.current = { timer, setLocation };

  React.useEffect(() => {
    if (!isDesktopApp() || loading) return;
    let cancelled = false;
    invoke('update_desktop_options', {
      showTray: settings.showSystemTray || settings.closeToTray,
      closeToTray: settings.closeToTray,
      globalQuickCapture: settings.globalQuickCaptureShortcut,
    }).then(() => {
      if (cancelled) return;
      lastDesktopError.current = null;
      const current = actionRef.current.timer;
      const status = current.chill ? 'chill' : current.activeSession?.status === 'running'
        ? 'running'
        : current.activeSession?.status === 'paused' ? 'paused' : 'idle';
      return invoke('update_tray_focus_state', { status }).catch(() => {});
    }).catch((error: unknown) => {
      if (cancelled) return;
      const message = error instanceof Error ? error.message : String(error);
      if (lastDesktopError.current !== message) {
        lastDesktopError.current = message;
        toast.error(`${message || 'Desktop options could not be enabled'} Your preference is saved and will be retried next launch.`);
      }
    });
    return () => { cancelled = true; };
  }, [loading, settings.showSystemTray, settings.closeToTray, settings.globalQuickCaptureShortcut]);

  React.useEffect(() => {
    if (!isDesktopApp() || loading) return;
    const status = timer.chill ? 'chill' : timer.activeSession?.status === 'running'
      ? 'running'
      : timer.activeSession?.status === 'paused'
        ? 'paused'
        : 'idle';
    void invoke('update_tray_focus_state', { status }).catch(() => {});
  }, [loading, settings.showSystemTray, settings.closeToTray, timer.activeSession?.status, timer.activeSession !== null, Boolean(timer.chill)]);

  React.useEffect(() => {
    if (!isDesktopApp()) return;
    let cancelled = false;
    const unlisten: Array<() => void> = [];
    const register = async () => {
      const subscriptions = await Promise.all([
        listen<string>('desktop:navigate', ({ payload }) => actionRef.current.setLocation(payload)),
        listen('desktop:quick-capture', () => window.dispatchEvent(new CustomEvent('lumina_open_quick_add', { detail: { initialText: '' } }))),
        listen('desktop:focus-toggle', () => {
          const current = actionRef.current.timer;
          if (current.getChill()) current.stopChill();
          else if (!current.activeSession) current.startTimer();
          else if (current.activeSession.status === 'running') current.pauseTimer();
          else current.resumeTimer();
        }),
        listen('desktop:focus-end', () => {
          actionRef.current.timer.endEarly();
          actionRef.current.setLocation('/focus');
        }),
        listen<'toggle' | 'skip'>('desktop:focus-overlay-action', ({ payload }) => {
          const current = actionRef.current.timer;
          if (current.getChill()) {
            if (payload === 'toggle') current.stopChill();
          } else if (payload === 'skip') {
            current.skipPhase();
          } else if (!current.activeSession || current.activeSession.status === 'idle') {
            current.startTimer();
          } else if (current.activeSession.status === 'running') {
            current.pauseTimer();
          } else {
            current.resumeTimer();
          }
        }),
        listen('desktop:focus-overlay-request-snapshot', () => {
          const current = actionRef.current.timer;
          void emitTo('focus-overlay', 'desktop:focus-snapshot', {
            activeSession: current.activeSession,
            chill: current.chill,
            remainingSeconds: displaySeconds(current.activeSession, current.getRemainingSeconds()),
          }).catch(() => {});
        }),
      ]);
      if (cancelled) subscriptions.forEach((stop) => stop());
      else unlisten.push(...subscriptions);
    };
    void register().catch((error) => console.error('[Desktop] Could not listen for tray actions', error));
    return () => { cancelled = true; unlisten.forEach((stop) => stop()); };
  }, []);

  React.useEffect(() => {
    if (!isDesktopApp()) return;
    void emitTo('focus-overlay', 'desktop:focus-snapshot', {
      activeSession: timer.activeSession,
      chill: timer.chill,
      remainingSeconds: displaySeconds(timer.activeSession, timer.getRemainingSeconds()),
    }).catch(() => { /* The compact window is optional and may be closed. */ });
  }, [timer.activeSession, timer.chill, timer.getRemainingSeconds]);

  React.useEffect(() => {
    if (!isDesktopApp() || !workspaceUid) return;
    const onMutation = () => {
      scheduleDesktopWorkspaceSnapshot(workspaceUid, 8_000);
    };
    const flushNow = () => {
      clearScheduledDesktopSnapshot();
      void saveDesktopWorkspaceSnapshot(workspaceUid);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('karmyatra:workspace-mutated', onMutation);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushNow);
    return () => {
      clearScheduledDesktopSnapshot();
      window.removeEventListener('karmyatra:workspace-mutated', onMutation);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushNow);
    };
  }, [workspaceUid]);

  return null;
}
