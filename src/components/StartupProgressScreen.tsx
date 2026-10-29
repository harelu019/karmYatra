import * as React from 'react';
import { motion } from 'framer-motion';
import { BrandIcon } from '@/components/BrandIcon';
import { useAuth } from '@/context/AuthContext';
import { getStartupProgress, subscribeStartupProgress } from '@/lib/loadingCoordinator';

function useStartupProgress() {
  return React.useSyncExternalStore(subscribeStartupProgress, getStartupProgress, getStartupProgress);
}

export function StartupProgressScreen({ reduceMotion }: { reduceMotion: boolean }) {
  const progress = useStartupProgress();
  const { isLocalWorkspace, loading, openDeviceWorkspace, switchToAccountWorkspace } = useAuth();
  const [now, setNow] = React.useState(() => Date.now());
  const [offlineError, setOfflineError] = React.useState('');
  const elapsed = now - progress.startedAt;
  const isTakingLonger = elapsed > 8_000;

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.995 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.985 }}
      transition={{ duration: reduceMotion ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-[100] flex min-h-screen flex-col items-center justify-center bg-background px-6 text-foreground"
    >
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <motion.div
            animate={reduceMotion ? undefined : { scale: [1, 1.045, 1] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
            className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25"
          >
            <BrandIcon className="h-5 w-5 text-white" />
          </motion.div>
          <p className="mt-4 text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">Karmyatra</p>
          <h1 className="mt-8 text-xl font-semibold tracking-tight">Getting your workspace ready</h1>
          <p className="mt-2 min-h-5 text-sm text-muted-foreground" aria-live="polite">{progress.currentLabel}</p>
        </div>

        <div className="mt-8 rounded-2xl border border-border/70 bg-card/65 p-4 shadow-sm backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-muted-foreground">Loading</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{progress.percent}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Workspace startup progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <motion.div
              className="h-full rounded-full bg-primary"
              initial={false}
              animate={{ width: `${progress.percent}%` }}
              transition={{ duration: reduceMotion ? 0 : 0.28, ease: 'easeOut' }}
            />
          </div>
          {progress.currentDetail && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{progress.currentDetail}</p>}
          {isTakingLonger && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {loading
              ? 'This is taking longer than usual. You can wait or open the on-device workspace.'
              : 'You can continue using the app while the remaining saved data refreshes.'}
          </p>}
          {loading && !isLocalWorkspace && <button
            type="button"
            className="mt-4 w-full rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => { void openDeviceWorkspace().catch((error) => setOfflineError(error instanceof Error ? error.message : 'Device storage is unavailable')); }}
          >Open on-device workspace</button>}
          {loading && isLocalWorkspace && isTakingLonger && <div className="mt-4 grid gap-2">
            <button
              type="button"
              className="w-full rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => { void openDeviceWorkspace().catch((error) => setOfflineError(error instanceof Error ? error.message : 'Device storage is unavailable')); }}
            >Retry on-device workspace</button>
            <button
              type="button"
              className="w-full rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => { void switchToAccountWorkspace(); }}
            >Use account sign-in instead</button>
          </div>}
          {offlineError && <p role="alert" className="mt-3 text-xs text-destructive">{offlineError}</p>}
        </div>

        <p className="mt-4 text-center text-[10px] leading-relaxed text-muted-foreground">The percentage measures time to a usable screen. Cloud refresh can continue after the workspace opens.</p>
      </div>
    </motion.div>
  );
}
