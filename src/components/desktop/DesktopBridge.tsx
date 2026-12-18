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

/** Connects the native tray and global shortcut to app actions. */
export function DesktopBridge() {
  const { user } = useAuth();
  const { settings, resolvedTheme, loading } = useSettings();
  const timer = useFocusTimer();
  const [, setLocation] = useLocation();
  const actionRef = React.useRef({ timer, setLocation, uid: user?.uid, resolvedTheme });
  const lastDesktopError = React.useRef<string | null>(null);
  const workspaceUid = user?.uid ?? '';
  React.useEffect(() => {
    if (isDesktopApp() && !settings.showFloatingFocusStarter) {
      void invoke('hide_focus_overlay').catch(() => {});
    }
  }, [settings.showFloatingFocusStarter]);
  actionRef.current = { timer, setLocation, uid: workspaceUid, resolvedTheme };

  React.useEffect(() => {
    if (!isDesktopApp() || loading) return;
    let cancelled = false;
    invoke('update_desktop_options', {
      showTray: settings.showSystemTray || settings.closeToTray,
      closeToTray: settings.closeToTray,
      globalQuickCapture: settings.globalQuickCaptureShortcut,
      launchAtStartup: settings.launchAtStartup,
      startMinimized: settings.startMinimized,
    }).then(() => {
      if (cancelled) return;
      lastDesktopError.current = null;
      const current = actionRef.current.timer;
      const status = current.chill ? 'chill' : current.activeSession?.status === 'running'
        ? 'running'
        : current.activeSession?.status === 'paused' ? 'paused' : 'idle';
      return invoke('update_tray_focus_state', { status, countdown: null }).catch(() => {});
    }).catch((error: unknown) => {
      if (cancelled) return;
      const message = error instanceof Error ? error.message : String(error);
      if (lastDesktopError.current !== message) {
        lastDesktopError.current = message;
        toast.error(`${message || 'Desktop options could not be enabled'} Your preference is saved and will be retried next launch.`);
      }
    });
    return () => { cancelled = true; };
  }, [loading, settings.showSystemTray, settings.closeToTray, settings.globalQuickCaptureShortcut, settings.launchAtStartup, settings.startMinimized]);

  React.useEffect(() => {
    if (!isDesktopApp() || loading) return;
    const computeCountdown = () => {
      const status = timer.chill ? 'chill' : timer.activeSession?.status === 'running'
        ? 'running'
        : timer.activeSession?.status === 'paused'
          ? 'paused'
          : 'idle';

      let countdown: string | null = null;
      if (timer.chill) {
        const remaining = timer.chill.mode === 'countdown' && timer.chill.durationSeconds
          ? Math.max(0, Math.ceil((timer.chill.startedAt + timer.chill.durationSeconds * 1000 - Date.now()) / 1000))
          : Math.floor((Date.now() - timer.chill.startedAt) / 1000);
        const mins = Math.floor(remaining / 60);
        const secs = remaining % 60;
        countdown = `Break ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      } else if (timer.activeSession) {
        const session = timer.activeSession;
        const elapsed = (Date.now() - session.startedAt) / 1000;
        const seconds = session.phase === 'focus'
          ? Math.round(elapsed)
          : Math.max(0, Math.ceil(session.targetDurationSeconds - elapsed));
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        const prefix = session.phase === 'focus' ? 'Focus' : 'Break';
        countdown = `${prefix} ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      }
      void invoke('update_tray_focus_state', { status, countdown }).catch(() => {});
    };

    computeCountdown();
    const isActiveTick = Boolean(timer.chill) || timer.activeSession?.status === 'running';
    if (!isActiveTick) return;
    const interval = window.setInterval(computeCountdown, 15_000);
    return () => window.clearInterval(interval);
  }, [loading, settings.showSystemTray, settings.closeToTray, timer.activeSession?.status, timer.activeSession?.phase, timer.activeSession !== null, Boolean(timer.chill)]);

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
          else if (current.activeSession.status === 'idle') current.startTimer();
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
        listen<{ uid: string; id: string }>('desktop:focus-overlay-end-break', ({ payload }) => {
          const { uid, timer } = actionRef.current;
          if (payload.uid === uid) timer.stopChill(Date.now(), payload.id);
        }),
        listen('desktop:focus-overlay-request-snapshot', () => {
          const { timer: current, uid, resolvedTheme: currentTheme } = actionRef.current;
          void emitTo('focus-overlay', 'desktop:focus-snapshot', {
            uid,
            theme: currentTheme,
            focusBlocked: Boolean(current.remoteChill),
            activeSession: current.activeSession,
            chill: current.chill,
          }).catch(() => {});
        }),
      ]);
      if (cancelled) subscriptions.forEach((stop) => stop());
      else {
        unlisten.push(...subscriptions);
        invoke<boolean>('consume_pending_quick_capture')
          .then((pending) => {
            if (pending && !cancelled) {
              window.dispatchEvent(new CustomEvent('lumina_open_quick_add', { detail: { initialText: '' } }));
            }
          })
          .catch(() => {});
      }
    };
    void register().catch((error) => console.error('[Desktop] Could not listen for tray actions', error));
    return () => { cancelled = true; unlisten.forEach((stop) => stop()); };
  }, []);

  React.useEffect(() => {
    if (!isDesktopApp()) return;
    void emitTo('focus-overlay', 'desktop:focus-snapshot', {
      uid: workspaceUid,
      theme: resolvedTheme,
      focusBlocked: Boolean(timer.remoteChill),
      activeSession: timer.activeSession,
      chill: timer.chill,
    }).catch(() => { /* The compact window is optional and may be closed. */ });
  }, [workspaceUid, timer.activeSession, timer.chill, timer.remoteChill, resolvedTheme]);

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
