// Owns workspace navigation, shared providers, and route retention. Shared timers and data stay above the screen cache.

import { Suspense, lazy, startTransition, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { FEATURES } from "@/lib/features";
import { preloadRoutes } from "@/lib/routePreload";
import { isDesktopApp } from "@/lib/platform/runtime";
import { AppDataProviders } from "@/components/AppDataProviders";
import { FocusTimerProvider, useFocusTimer } from "@/hooks/useFocusTimer";
import { DesktopUpdaterProvider, useDesktopUpdater } from "@/context/DesktopUpdaterContext";
import { useDayCycle } from "@/hooks/useDayCycle";
import { GlobalShortcuts } from "@/components/GlobalShortcuts";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { reportLegacyUsage } from "@/lib/diagnostics";
import { CommandPalette } from "@/components/capture/CommandPalette";
import { MainLayout } from "@/components/layout/MainLayout";
import { TaskRecoveryControls } from "@/components/TaskRecoveryControls";
import { BreakImmersiveHost } from "@/components/focus/BreakImmersiveHost";
import { BreakInspirationDialogHost } from "@/components/focus/BreakInspirationDialogHost";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { toast } from "@/lib/toast";
import { useWorkspaceConnectionNotice } from "@/hooks/useWorkspaceConnectionNotice";
import { getStartupProgress, subscribeStartupProgress, reportStartupStep } from "@/lib/loadingCoordinator";
import { startBackgroundActivity, type BackgroundActivityHandle } from "@/lib/backgroundActivities";
import { useImmersiveActive } from "@/hooks/useImmersiveActive";
import {
  activateWorkspaceRoute,
  isRetainableWorkspaceRoute, pruneInactiveWorkspaceRoutes, shouldPreloadWorkspaceRoutes,
  workspaceRouteKey, workspaceRouteRetentionMs, type RetainedWorkspaceRoute,
} from "@/lib/workspaceRouteCache";

const GlobalQuickAddModal = lazy(() => import("@/components/capture/GlobalQuickAddModal").then((module) => ({ default: module.GlobalQuickAddModal })));
const LazyDayClosureRecovery = lazy(() => import("@/components/day/DayClosureRecovery").then((module) => ({ default: module.DayClosureRecovery })));
const LazyFocusSessionReview = lazy(() => import("@/components/focus/FocusSessionReview").then((module) => ({ default: module.FocusSessionReview })));
const LazyChillSessionReview = lazy(() => import("@/components/chill/ChillSessionReview").then((module) => ({ default: module.ChillSessionReview })));
const LazyNotificationScheduler = lazy(() => import("@/components/NotificationScheduler").then((module) => ({ default: module.NotificationScheduler })));
const LazyAlarmPanel = lazy(() => import("@/components/alerts/AlarmPanel").then((module) => ({ default: module.AlarmPanel })));
const LazyUntrackedTimeReminder = lazy(() => import("@/components/today/UntrackedTimeReminder").then((module) => ({ default: module.UntrackedTimeReminder })));
const LazyDesktopBridge = lazy(() => import("@/components/desktop/DesktopBridge").then((module) => ({ default: module.DesktopBridge })));
const LazyDesktopUpdateModal = lazy(() => import("@/components/desktop/DesktopUpdateModal").then((module) => ({ default: module.DesktopUpdateModal })));
const LazyGlobalFloatingTimer = lazy(() => import("@/components/focus/GlobalFloatingTimer").then((module) => ({ default: module.GlobalFloatingTimer })));

function DayClosureRecoveryHost() {
  const { pendingReviews, reviewRecoveryError } = useDayCycle();
  const active = pendingReviews.length > 0 || Boolean(reviewRecoveryError);
  const [activated, setActivated] = useState(active);
  useEffect(() => {
    if (active) setActivated(true);
  }, [active]);
  if (!activated) return null;
  return (
    <Suspense fallback={null}>
      <LazyDayClosureRecovery />
    </Suspense>
  );
}

function SessionReviewsHost() {
  const timer = useFocusTimer();
  const hasFocusReview = Boolean(timer.pendingRatingSession);
  const hasChillReview = Boolean(timer.pendingRatingChill);
  const [focusWritePending, setFocusWritePending] = useState(false);
  const focusMounted = hasFocusReview || focusWritePending;
  const chillMounted = hasChillReview;

  return (
    <>
      {focusMounted && (
        <Suspense fallback={null}>
          <LazyFocusSessionReview onPendingWriteChange={setFocusWritePending} />
        </Suspense>
      )}
      {chillMounted && (
        <Suspense fallback={null}>
          <LazyChillSessionReview />
        </Suspense>
      )}
    </>
  );
}

function DesktopUpdateModalHost() {
  const updater = useDesktopUpdater();
  if (!updater.supported || (!updater.modalOpen && updater.phase === 'idle')) return null;
  return (
    <Suspense fallback={null}>
      <LazyDesktopUpdateModal />
    </Suspense>
  );
}

function WorkspaceBackgroundHosts() {
  const { settings } = useSettings();
  const [deferredReady, setDeferredReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setDeferredReady(true);
    };
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(enable, { timeout: 600 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(enable, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <>
      {deferredReady && (
        <>
          <Suspense fallback={null}>
            <LazyNotificationScheduler />
          </Suspense>
          <Suspense fallback={null}>
            <LazyAlarmPanel />
          </Suspense>
          <Suspense fallback={null}>
            <LazyUntrackedTimeReminder />
          </Suspense>
          {settings.showFloatingFocusStarter && (
            <Suspense fallback={null}>
              <LazyGlobalFloatingTimer />
            </Suspense>
          )}
          {isDesktopApp() && (
            <Suspense fallback={null}>
              <LazyDesktopBridge />
            </Suspense>
          )}
        </>
      )}
    </>
  );
}

function trackedLazyPage(
  title: string,
  importer: () => Promise<{ default: ComponentType<any> }>,
) {
  return lazy(async () => {
    const run = getStartupProgress();
    const isStartupRoute = run.status === 'loading' && run.steps.find((step) => step.id === 'route')?.state !== 'complete';
    const activityRef: { current: BackgroundActivityHandle | null } = { current: null };
    let activityTimer: number | undefined;
    if (isStartupRoute) {
      reportStartupStep('route', 'running', `Loading ${title}`, run.runId);
    } else {
      activityTimer = window.setTimeout(() => {
        activityRef.current = startBackgroundActivity({ title: `Opening ${title}`, detail: 'Loading this screen.', workspaceKey: run.workspaceKey });
      }, 300);
    }

    let importTimeout: number | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        importTimeout = window.setTimeout(() => reject(new Error(`${title} is taking too long to load. Check your connection and reload this workspace.`)), 20_000);
      });
      const module = await Promise.race([importer(), timeout]);
      if (importTimeout !== undefined) window.clearTimeout(importTimeout);
      if (activityTimer !== undefined) window.clearTimeout(activityTimer);
      const Page = module.default;
      function ReadyPage(props: any) {
        useEffect(() => {
          const frame = window.requestAnimationFrame(() => {
            const current = getStartupProgress();
            if (current.status === 'loading' && current.steps.find((step) => step.id === 'route')?.state !== 'complete') {
              reportStartupStep('route', 'complete', `${title} is ready`, current.runId);
              reportStartupStep('interactive', 'complete', `${title} is ready to use`, current.runId);
            }
            if (activityRef.current) {
              activityRef.current.complete(`${title} is ready.`);
              activityRef.current = null;
            }
          });
          return () => window.cancelAnimationFrame(frame);
        }, []);
        return <Page {...props} />;
      }
      ReadyPage.displayName = `Ready${title.replace(/\W/g, '')}Page`;
      return { default: ReadyPage };
    } catch (error) {
      if (importTimeout !== undefined) window.clearTimeout(importTimeout);
      if (activityTimer !== undefined) window.clearTimeout(activityTimer);
      const message = error instanceof Error ? error.message : 'This screen could not load.';
      if (isStartupRoute) {
        reportStartupStep('route', 'fallback', `${title} could not load.`, run.runId);
        reportStartupStep('interactive', 'fallback', 'A recovery screen is available.', run.runId);
      }
      else activityRef.current?.fail(message);
      throw error;
    }
  });
}

const Home            = trackedLazyPage("Today", () => import("@/pages/home"));
const Boards          = trackedLazyPage("Matrix", () => import("@/pages/boards"));
const Schedule        = trackedLazyPage("Schedule", () => import("@/pages/schedule"));
const Accomplishments = trackedLazyPage("Archive", () => import("@/pages/accomplishments"));
const GoalCalendar    = trackedLazyPage("Goal Calendar", () => import("@/pages/goal-calendar"));
const Goals           = trackedLazyPage("Goals", () => import("@/pages/goals"));
const Promises        = trackedLazyPage("Promises", () => import("@/pages/promises"));
const Habits          = trackedLazyPage("Daily blocks", () => import("@/pages/habits"));
const Tasks           = trackedLazyPage("Tasks", () => import("@/pages/tasks"));
const HabitTracker    = trackedLazyPage("Habit tracker", () => import("@/pages/habit-tracker"));
const Analysis        = trackedLazyPage("Analysis", () => import("@/pages/analysis"));
const Flashback       = trackedLazyPage("Flashback", () => import("@/pages/flashback"));
const Trophies        = trackedLazyPage("Trophies", () => import("@/pages/trophies"));
const Focus           = trackedLazyPage("Focus", () => import("@/pages/focus"));
const Settings        = trackedLazyPage("Settings", () => import("@/pages/settings"));
const Guide           = trackedLazyPage("Guide", () => import("@/pages/guide"));
const NotFound        = trackedLazyPage("This page", () => import("@/pages/not-found"));

function PageLoader({ route }: { route: string }) {
  const startupStatus = useSyncExternalStore(subscribeStartupProgress, () => getStartupProgress().status, () => getStartupProgress().status);
  if (startupStatus === 'loading') return null;
  const pageName = ({
    '/': 'Today', '/tasks': 'Tasks', '/boards': 'Matrix', '/schedule': 'Schedule',
    '/goal-calendar': 'Goal Calendar', '/accomplishments': 'Archive', '/goals': 'Goals',
    '/promises': 'Promises', '/daily-blocks': 'Daily blocks', '/habit-tracker': 'Habit tracker',
    '/analysis': 'Analysis', '/flashback': 'Flashback', '/trophies': 'Trophies',
    '/focus': 'Focus', '/settings': 'Settings', '/guide': 'Guide',
  } as Record<string, string>)[workspaceRouteKey(route)] ?? 'this page';
  return (
    <div role="status" aria-label={`Loading ${pageName}`} className="flex min-h-[min(40vh,20rem)] items-center justify-center gap-2.5 py-8 text-sm font-medium text-muted-foreground">
      <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
      <span>Loading {pageName}</span>
    </div>
  );
}

function LegacyRouteRedirect({ from, to }: { from: string; to: string }) {
  useEffect(() => {
    reportLegacyUsage(`route:${from}`);
  }, [from]);
  return <Redirect to={to} />;
}

function Router() {
  const [location] = useLocation();
  const { settings } = useSettings();
  const immersiveActive = useImmersiveActive();
  const previousLocation = useRef(location);
  const routeTimers = useRef(new Map<string, number>());
  const canRetainRoute = useCallback((candidate: string) => isRetainableWorkspaceRoute(candidate, {
    matrix: FEATURES.taskBoards && settings.showMatrixTab,
    trophies: settings.showTrophiesTab,
  }), [settings.showMatrixTab, settings.showTrophiesTab]);
  const retentionMs = workspaceRouteRetentionMs(settings.unloadInactiveTabs);
  const [retainedRoutes, setRetainedRoutes] = useState<RetainedWorkspaceRoute[]>([
    { location, inactiveSince: null },
  ]);

  useEffect(() => {
    const previous = previousLocation.current;
    const now = Date.now();
    const locationKey = workspaceRouteKey(location);
    const reactivatedTimer = routeTimers.current.get(locationKey);
    if (reactivatedTimer !== undefined) {
      window.clearTimeout(reactivatedTimer);
      routeTimers.current.delete(locationKey);
    }

    startTransition(() => {
      setRetainedRoutes(routes => activateWorkspaceRoute(
        pruneInactiveWorkspaceRoutes(routes, previous, now, canRetainRoute, retentionMs),
        previous,
        location,
        now,
        canRetainRoute,
      ));
    });
    previousLocation.current = location;
  }, [location, canRetainRoute, retentionMs]);

  useEffect(() => {
    // Normal mode keeps visited screens ready; low resource mode gives each a ten-second grace period.
    const timers = routeTimers.current;
    for (const timer of timers.values()) window.clearTimeout(timer);
    timers.clear();
    if (retentionMs === null) return;
    const now = Date.now();
    let hasExpired = false;
    for (const route of retainedRoutes) {
      const routeKey = workspaceRouteKey(route.location);
      if (routeKey === workspaceRouteKey(location) || route.inactiveSince === null) continue;
      const remainingMs = retentionMs - (now - route.inactiveSince);
      if (remainingMs <= 0) {
        hasExpired = true;
        continue;
      }
      timers.set(routeKey, window.setTimeout(() => {
        timers.delete(routeKey);
        setRetainedRoutes(routes => pruneInactiveWorkspaceRoutes(
          routes, previousLocation.current, Date.now(), canRetainRoute, retentionMs,
        ));
      }, remainingMs));
    }
    if (hasExpired) {
      setRetainedRoutes(routes => pruneInactiveWorkspaceRoutes(
        routes, previousLocation.current, Date.now(), canRetainRoute, retentionMs,
      ));
    }
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, [retainedRoutes, location, canRetainRoute, retentionMs]);

  useEffect(() => {
    const timers = routeTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    // Background browser and WebView timers may be delayed, so remove old screens when the app returns.
    const pruneExpiredScreens = () => setRetainedRoutes(routes =>
      pruneInactiveWorkspaceRoutes(routes, previousLocation.current, Date.now(), canRetainRoute, retentionMs));
    document.addEventListener('visibilitychange', pruneExpiredScreens);
    window.addEventListener('focus', pruneExpiredScreens);
    return () => {
      document.removeEventListener('visibilitychange', pruneExpiredScreens);
      window.removeEventListener('focus', pruneExpiredScreens);
    };
  }, [canRetainRoute, retentionMs]);

  useEffect(() => {
    if (!shouldPreloadWorkspaceRoutes(settings.preloadCommonScreens, settings.performanceMode)) return;
    const loaders = [
      () => import("@/pages/tasks"),
      () => import("@/pages/focus"),
      () => import("@/pages/schedule"),
    ];
    let stopPreloading: (() => void) | undefined;
    let stopListening: (() => void) | undefined;
    const preloadActivity: { current: BackgroundActivityHandle | null } = { current: null };
    let preloadActivityTimer: number | undefined;
    let preloadCompleted = 0;
    let preloadTotal = 0;
    const startIfReady = () => {
      if (getStartupProgress().status !== 'ready') return false;
      stopListening?.();
      stopListening = undefined;
      stopPreloading = preloadRoutes(loaders, (completed, total, phase) => {
        preloadCompleted = completed;
        preloadTotal = total;
        if (phase === 'started' && !preloadActivity.current && preloadActivityTimer === undefined) {
          preloadActivityTimer = window.setTimeout(() => {
            preloadActivity.current = startBackgroundActivity({
              title: 'Preparing common screens',
              detail: 'Loading frequently used screens for quicker navigation.',
              workspaceKey: getStartupProgress().workspaceKey,
              progress: { current: preloadCompleted, total: preloadTotal, unit: 'screens' },
            });
            preloadActivityTimer = undefined;
          }, 300);
        }
        if (phase === 'completed') {
          if (preloadActivityTimer !== undefined && !preloadActivity.current) {
            window.clearTimeout(preloadActivityTimer);
            preloadActivityTimer = undefined;
          }
          if (preloadActivity.current && completed >= total) {
            preloadActivity.current.complete('Common screens are ready.');
            preloadActivity.current = null;
          } else if (preloadActivity.current) {
            preloadActivity.current.update({ progress: { current: completed, total, unit: 'screens' } });
          }
        }
      }, { performanceMode: settings.performanceMode });
      return true;
    };
    if (!startIfReady()) stopListening = subscribeStartupProgress(() => { startIfReady(); });
    return () => {
      stopListening?.();
      stopPreloading?.();
      if (preloadActivityTimer !== undefined) window.clearTimeout(preloadActivityTimer);
      preloadActivity.current?.cancel();
    };
  }, [settings.preloadCommonScreens, settings.performanceMode]);

  const activeRouteKey = workspaceRouteKey(location);
  const routesByKey = new Map(retainedRoutes.map(route => [workspaceRouteKey(route.location), route.location]));
  routesByKey.set(activeRouteKey, location);
  const focusRoute = activeRouteKey.startsWith("/focus");

  return (
    <div data-fit-viewport={focusRoute} data-screen-suspended={immersiveActive || undefined}
      className={"workspace-route-frame w-full min-w-0 " + (focusRoute ? "h-full min-h-0" : "")}>
      {[...routesByKey].map(([routeKey, route]) => {
        const active = routeKey === activeRouteKey;
        const renderedLocation = active ? location : route;
        return <div key={routeKey} aria-hidden={!active} ref={node => {
          // Set inert on the real element so background screens cannot receive keyboard focus.
          if (node) (node as HTMLDivElement & { inert: boolean }).inert = !active;
        }} data-route-active={active || undefined}
          data-route-inactive={!active || undefined}
          className={"workspace-route-panel min-w-0 " + (routeKey.startsWith("/focus") ? "h-full min-h-0" : "")}>
          <Suspense fallback={<PageLoader route={routeKey} />}>
            <ErrorBoundary key={routeKey} fallbackTitle="This tab could not load" fallbackAction="reload" onError={() => {
              const current = getStartupProgress();
              reportStartupStep('route', 'fallback', 'This screen could not open.', current.runId);
              reportStartupStep('interactive', 'fallback', 'A recovery screen is available.', current.runId);
            }}>
              <Switch location={renderedLocation}>
                <Route path="/"                component={Home} />
                <Route path="/inbox"><Redirect to="/tasks" /></Route>
                <Route path="/boards">{FEATURES.taskBoards && settings.showMatrixTab ? <Boards /> : <Redirect to="/tasks" />}</Route>
                <Route path="/schedule"        component={Schedule} />
                <Route path="/planner"><Redirect to="/tasks?view=grid" /></Route>
                <Route path="/accomplishments" component={Accomplishments} />
                <Route path="/goal-calendar"  component={GoalCalendar} />
                <Route path="/kaalchakra"><LegacyRouteRedirect from="/kaalchakra" to="/goal-calendar" /></Route>
                <Route path="/goals"           component={Goals} />
                <Route path="/promises"        component={Promises} />
                <Route path="/habits"><Redirect to="/habit-tracker" /></Route>
                <Route path="/daily-blocks"    component={Habits} />
                <Route path="/habit-templates"><Redirect to="/schedule" /></Route>
                <Route path="/tasks"           component={Tasks} />
                <Route path="/habit-tracker"   component={HabitTracker} />
                <Route path="/analysis"        component={Analysis} />
                <Route path="/flashback"       component={Flashback} />
                <Route path="/trophies">{settings.showTrophiesTab ? <Trophies /> : <Redirect to="/accomplishments" />}</Route>
                <Route path="/focus"           component={Focus} />
                <Route path="/settings"        component={Settings} />
                <Route path="/guide"           component={Guide} />
                <Route                         component={NotFound} />
              </Switch>
            </ErrorBoundary>
          </Suspense>
        </div>;
      })}
    </div>
  );
}

export default function WorkspaceApp({ uid }: { uid: string }) {
  const { isLocalWorkspace, isOfflineSession } = useAuth();
  useWorkspaceConnectionNotice(isLocalWorkspace, { isOfflineSession });
  useEffect(() => {
    const warn = () => toast.error('Device storage could not save your latest change. Keep this window open and retry.', { id: 'device-state-save' });
    window.addEventListener('karmyatra:device-state-error', warn);
    return () => window.removeEventListener('karmyatra:device-state-error', warn);
  }, []);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialText, setQuickAddInitialText] = useState("");
  const [quickAddDateId, setQuickAddDateId] = useState<string | undefined>();

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ initialText?: string; defaultDateId?: string }>).detail;
      setQuickAddInitialText(detail?.initialText || "");
      setQuickAddDateId(detail?.defaultDateId);
      setQuickAddOpen(true);
    };
    window.addEventListener("lumina_open_quick_add", handleOpen);
    return () => window.removeEventListener("lumina_open_quick_add", handleOpen);
  }, []);

  const handleOpenQuickAdd = (initialText?: string) => {
    setQuickAddInitialText(initialText || "");
    setQuickAddDateId(undefined);
    setQuickAddOpen(true);
  };

  return <WouterRouter base={import.meta.env.BASE_URL === "./" ? "" : import.meta.env.BASE_URL.replace(/\/$/, "")}>
    <ErrorBoundary onError={() => {
      const run = getStartupProgress();
      reportStartupStep('route', 'fallback', 'The workspace could not open.', run.runId);
      reportStartupStep('interactive', 'fallback', 'A recovery screen is available.', run.runId);
    }}>
      <AppDataProviders key={uid}>
        <FocusTimerProvider>
          <DesktopUpdaterProvider>
            <DayClosureRecoveryHost />
            <TaskRecoveryControls />
            <BreakImmersiveHost />
            <BreakInspirationDialogHost />
            <SessionReviewsHost />
            <DesktopUpdateModalHost />
            <WorkspaceBackgroundHosts />
            <GlobalShortcuts />
            <CommandPalette onOpenQuickAdd={handleOpenQuickAdd} />
            {quickAddOpen && (
              <Suspense fallback={null}>
                <GlobalQuickAddModal isOpen onClose={() => setQuickAddOpen(false)} initialText={quickAddInitialText} defaultDateId={quickAddDateId} />
              </Suspense>
            )}
            <MainLayout onOpenQuickAdd={handleOpenQuickAdd}><Router /></MainLayout>
          </DesktopUpdaterProvider>
        </FocusTimerProvider>
      </AppDataProviders>
    </ErrorBoundary>
  </WouterRouter>;
}
