import * as React from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/context/AuthContext';
import { getStartupProgress, subscribeStartupProgress } from '@/lib/loadingCoordinator';
import { startupScreen } from '@/lib/startupScreen';

export function StartupProgressScreen() {
  const progress = React.useSyncExternalStore(subscribeStartupProgress, getStartupProgress, getStartupProgress);
  const { isLocalWorkspace, loading, openDeviceWorkspace, switchToAccountWorkspace } = useAuth();
  const [offlineError, setOfflineError] = React.useState('');
  const [isTakingLonger, setIsTakingLonger] = React.useState(false);

  React.useLayoutEffect(() => {
    startupScreen?.show();
    return () => startupScreen?.requestHide();
  }, []);
  React.useLayoutEffect(() => { startupScreen?.update(progress); }, [progress]);
  React.useEffect(() => {
    setIsTakingLonger(false);
    const timeout = window.setTimeout(() => setIsTakingLonger(true), Math.max(0, progress.startedAt + 8_000 - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [progress.runId, progress.startedAt]);

  const slot = typeof document === 'undefined' ? null : document.getElementById('startup-screen-recovery');
  if (!slot || !isTakingLonger || !loading) return null;
  return createPortal(<div className="mt-4 grid gap-2">
    <p className="text-xs leading-relaxed text-muted-foreground">This is taking longer than usual. You can wait or open the on-device workspace.</p>
    <button type="button" className="w-full rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => { void openDeviceWorkspace().catch((error) => setOfflineError(error instanceof Error ? error.message : 'Device storage is unavailable')); }}>
      {isLocalWorkspace ? 'Retry on-device workspace' : 'Open on-device workspace'}
    </button>
    {isLocalWorkspace && <button type="button" className="w-full rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => { void switchToAccountWorkspace().catch((error) => setOfflineError(error instanceof Error ? error.message : 'Account sign-in is unavailable')); }}>Use account sign-in instead</button>}
    {offlineError && <p role="alert" className="text-xs text-destructive">{offlineError}</p>}
  </div>, slot);
}
