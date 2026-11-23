import { THEME_IDS, THEME_CLASS_NAMES } from '@/lib/themes';
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { MotionConfig } from "framer-motion";
import { UI_TRANSITION } from '@/lib/uiMotion';
import Login from "@/pages/login";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useSettings } from "@/context/SettingsContext";
import { StartupProgressScreen } from "@/components/StartupProgressScreen";
import { getStartupProgress, subscribeStartupProgress, reportStartupStep, completeStartupRun } from "@/lib/loadingCoordinator";
import { startBackgroundActivity, type BackgroundActivityHandle } from "@/lib/backgroundActivities";
import { invoke } from "@tauri-apps/api/core";
import { startupScreen } from "@/lib/startupScreen";

const queryClient = new QueryClient();
const WorkspaceApp = lazy(() => import("@/WorkspaceApp"));
const FocusOverlayWindow = lazy(() => import("@/components/focus/FocusOverlayWindow").then((module) => ({ default: module.FocusOverlayWindow })));
const IS_FOCUS_OVERLAY_WINDOW = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("window") === "focus-overlay";
if (IS_FOCUS_OVERLAY_WINDOW && typeof document !== "undefined") {
  document.documentElement.dataset.focusOverlay = "true";
  startupScreen?.hideImmediately();
}

function AppShell() {
  const { user, loading } = useAuth();
  const { settings, refreshing: settingsRefreshing } = useSettings();
  const startupStatus = useSyncExternalStore(
    subscribeStartupProgress,
    () => getStartupProgress().status,
    () => getStartupProgress().status,
  );
  useLayoutEffect(() => {
    if (!IS_FOCUS_OVERLAY_WINDOW && startupStatus === 'ready') {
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
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'} transition={settings.reduceMotion ? { duration: 0, delay: 0 } : UI_TRANSITION}>
      {!IS_FOCUS_OVERLAY_WINDOW && startupStatus === 'loading' && <StartupProgressScreen />}
      {!loading && user && <ErrorBoundary onError={() => {
        const run = getStartupProgress();
        reportStartupStep('data', 'fallback', 'Workspace data can be retried after reloading.', run.runId);
        reportStartupStep('route', 'fallback', 'The workspace could not open.', run.runId);
        reportStartupStep('interactive', 'fallback', 'A recovery screen is available.', run.runId);
      }}><Suspense fallback={null}>
        {IS_FOCUS_OVERLAY_WINDOW ? <FocusOverlayWindow key={user.uid} uid={user.uid} /> : <WorkspaceApp uid={user.uid} />}
      </Suspense></ErrorBoundary>}
      {IS_FOCUS_OVERLAY_WINDOW && !user ? <div className="focus-overlay-window flex h-screen items-center gap-3 rounded-2xl border border-border bg-card px-4 text-xs text-muted-foreground">{loading ? "Connecting to your workspace…" : <>Open karmyatra. and sign in to use the focus pill.<button type="button" className="ml-auto rounded p-1 hover:bg-muted" onClick={() => { void invoke("hide_focus_overlay").catch(() => {}); }}>Close</button></>}</div> : !loading && !user ? <Login /> : null}
    </MotionConfig>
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
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <SettingsProvider>
              <AppShell />
              <Toaster position="top-center" />
            </SettingsProvider>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
