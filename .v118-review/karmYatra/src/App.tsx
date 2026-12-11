import { THEME_IDS, THEME_CLASS_NAMES } from '@/lib/themes';
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SettingsProvider } from "@/context/SettingsContext";
import Login from "@/pages/login";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useSettings } from "@/context/SettingsContext";
import { StartupProgressScreen } from "@/components/StartupProgressScreen";
import { getStartupProgress, subscribeStartupProgress, reportStartupStep, completeStartupRun } from "@/lib/loadingCoordinator";
import { startBackgroundActivity, type BackgroundActivityHandle } from "@/lib/backgroundActivities";
import { startupScreen } from "@/lib/startupScreen";

const WorkspaceApp = lazy(() => import("@/WorkspaceApp"));

function AppShell() {
  const { user, loading } = useAuth();
  const { settings, refreshing: settingsRefreshing } = useSettings();
  const startupStatus = useSyncExternalStore(
    subscribeStartupProgress,
    () => getStartupProgress().status,
    () => getStartupProgress().status,
  );
  useLayoutEffect(() => {
    if (startupStatus === 'ready') {
      startupScreen?.update(getStartupProgress());
      startupScreen?.requestHide();
    }
  });
  const settingsRefreshActivity = useRef<{ handle: BackgroundActivityHandle; workspaceKey: string } | null>(null);

  useEffect(() => {
    const workspaceKey = getStartupProgress().workspaceKey;
    if (settingsRefreshActivity.current && settingsRefreshActivity.current.workspaceKey !== workspaceKey) {
      settingsRefreshActivity.current.handle.cancel();
      settingsRefreshActivity.current = null;
    }
    if (settingsRefreshing && !settingsRefreshActivity.current) {
      settingsRefreshActivity.current = {
        workspaceKey,
        handle: startBackgroundActivity({
        id: `settings-refresh:${user?.uid ?? 'workspace'}`,
        title: 'Refreshing workspace preferences',
        detail: 'Your saved settings are already available on this device.',
        workspaceKey,
      }),
      };
    } else if (!settingsRefreshing && settingsRefreshActivity.current) {
      settingsRefreshActivity.current.handle.complete('Workspace preferences are up to date.');
      settingsRefreshActivity.current = null;
    }
  }, [settingsRefreshing, user?.uid]);

  useEffect(() => () => settingsRefreshActivity.current?.handle.cancel(), []);

  useEffect(() => {
    const runId = getStartupProgress().runId;
    const frame = window.requestAnimationFrame(() => {
      if (loading) return;
      if (!user) completeStartupRun('Sign-in options are ready', runId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, user?.uid]);

  return (
    <>
      {startupStatus === 'loading' && <StartupProgressScreen />}
      {!loading && user && <ErrorBoundary onError={() => {
        const run = getStartupProgress();
        reportStartupStep('data', 'fallback', 'Workspace data can be retried after reloading.', run.runId);
        reportStartupStep('route', 'fallback', 'The workspace could not open.', run.runId);
        reportStartupStep('interactive', 'fallback', 'A recovery screen is available.', run.runId);
      }}><Suspense fallback={null}>
        <WorkspaceApp uid={user.uid} />
      </Suspense></ErrorBoundary>}
      {!loading && !user ? <Login /> : null}
    </>
  );
}

function App() {
  return (
    <ThemeProvider
      attribute="class"
      themes={THEME_IDS}
      value={THEME_CLASS_NAMES}
      defaultTheme="system"
      enableColorScheme={false}
      enableSystem
    >
      <TooltipProvider>
        <AuthProvider>
          <SettingsProvider>
            <AppShell />
            <Toaster position="top-center" />
          </SettingsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}

export default App;
