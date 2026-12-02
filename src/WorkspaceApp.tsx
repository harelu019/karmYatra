import { FocusSessionReview } from '@/components/focus/FocusSessionReview';
import { ChillSessionReview } from '@/components/chill/ChillSessionReview';
import { FEATURES } from "@/lib/features";
import { TaskRecoveryControls } from '@/components/TaskRecoveryControls';
import { DayClosureRecovery } from '@/components/day/DayClosureRecovery';
import { AppDataProviders } from "@/components/AppDataProviders";
import { UntrackedTimeReminder } from "@/components/today/UntrackedTimeReminder";
import { AlarmPanel } from '@/components/alerts/AlertCenter';
import { NotificationScheduler } from "@/components/NotificationScheduler";
import { preloadRoutes } from "@/lib/routePreload";
import { Suspense, lazy, useState, useEffect, useSyncExternalStore, type ComponentType } from "react";
import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { GlobalShortcuts } from "@/components/GlobalShortcuts";
import { FocusTimerProvider } from "@/hooks/useFocusTimer";
import { GlobalFloatingTimer } from "@/components/focus/GlobalFloatingTimer";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { CommandPalette } from "@/components/capture/CommandPalette";
import { MainLayout } from "@/components/layout/MainLayout";
import { DesktopBridge } from "@/components/desktop/DesktopBridge";
import { BreakImmersiveOverlay } from "@/components/focus/BreakImmersiveOverlay";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { BreakInspirationDialogHost } from '@/components/focus/BreakInspiration';
import { toast } from '@/lib/toast';
import { useWorkspaceConnectionNotice } from "@/hooks/useWorkspaceConnectionNotice";
import { getStartupProgress, subscribeStartupProgress, reportStartupStep } from "@/lib/loadingCoordinator";
import { startBackgroundActivity, type BackgroundActivityHandle } from "@/lib/backgroundActivities";

const GlobalQuickAddModal = lazy(() => import("@/components/capture/GlobalQuickAddModal").then((module) => ({ default: module.GlobalQuickAddModal })));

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
            activityRef.current?.complete(`${title} is ready.`);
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
const Planner         = trackedLazyPage("Planner", () => import("@/pages/planner"));
const Accomplishments = trackedLazyPage("Archive", () => import("@/pages/accomplishments"));
const Kaalchakra      = trackedLazyPage("Goal Calendar", () => import("@/pages/kaalchakra"));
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

function PageLoader() {
  const [location] = useLocation();
  const startupStatus = useSyncExternalStore(subscribeStartupProgress, () => getStartupProgress().status, () => getStartupProgress().status);
  if (startupStatus === 'loading') return null;
  const pageName = ({
    '/': 'Today', '/tasks': 'Tasks', '/boards': 'Matrix', '/schedule': 'Schedule',
    '/kaalchakra': 'Goal Calendar', '/planner': 'Planner', '/accomplishments': 'Archive', '/goals': 'Goals',
    '/promises': 'Promises', '/daily-blocks': 'Daily blocks', '/habit-tracker': 'Habit tracker',
    '/analysis': 'Analysis', '/flashback': 'Flashback', '/trophies': 'Trophies',
    '/focus': 'Focus', '/settings': 'Settings', '/guide': 'Guide',
  } as Record<string, string>)[location] ?? 'this page';
  return (
    <div role="status" aria-label={`Loading ${pageName}`} className="flex min-h-[min(40vh,20rem)] items-center justify-center gap-2.5 py-8 text-sm font-medium text-muted-foreground">
      <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
      <span>Loading {pageName}</span>
    </div>
  );
}

function Router() {
  const [location] = useLocation();
  const { settings } = useSettings();

  useEffect(() => {
    if (!settings.preloadCommonScreens) return;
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
      });
      return true;
    };
    if (!startIfReady()) stopListening = subscribeStartupProgress(() => { startIfReady(); });
    return () => {
      stopListening?.();
      stopPreloading?.();
      if (preloadActivityTimer !== undefined) window.clearTimeout(preloadActivityTimer);
      preloadActivity.current?.cancel();
    };
  }, [settings.preloadCommonScreens]);

  return (
    <div data-fit-viewport={location.startsWith("/focus")} className={`workspace-route-frame w-full min-w-0 ${location.startsWith("/focus") ? "h-full min-h-0" : ""}`}>
      <div key={location} className={`workspace-route-panel min-w-0 ${location.startsWith("/focus") ? "h-full min-h-0" : ""}`}>
          <Suspense fallback={<PageLoader />}>
            <ErrorBoundary key={location} fallbackTitle="This tab could not load" fallbackAction="reload" onError={() => {
              const current = getStartupProgress();
              reportStartupStep('route', 'fallback', 'This screen could not open.', current.runId);
              reportStartupStep('interactive', 'fallback', 'A recovery screen is available.', current.runId);
            }}>
              <Switch location={location}>
                <Route path="/"                component={Home} />
                <Route path="/inbox"><Redirect to="/tasks" /></Route>
                <Route path="/boards">{FEATURES.taskBoards && settings.showMatrixTab ? <Boards /> : <Redirect to="/tasks" />}</Route>
                <Route path="/schedule"        component={Schedule} />
                <Route path="/planner"         component={Planner} />
                <Route path="/accomplishments" component={Accomplishments} />
                <Route path="/kaalchakra"      component={Kaalchakra} />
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
      </div>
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
          <DayClosureRecovery />
          <TaskRecoveryControls />
          <BreakImmersiveOverlay />
          <BreakInspirationDialogHost />
          <FocusSessionReview />
          <ChillSessionReview />
          <NotificationScheduler />
          <AlarmPanel />
          <UntrackedTimeReminder />
          <DesktopBridge />
          <GlobalShortcuts />
          <GlobalFloatingTimer />
          <CommandPalette onOpenQuickAdd={handleOpenQuickAdd} />
          {quickAddOpen && (
            <Suspense fallback={null}>
              <GlobalQuickAddModal isOpen onClose={() => setQuickAddOpen(false)} initialText={quickAddInitialText} defaultDateId={quickAddDateId} />
            </Suspense>
          )}
          <MainLayout onOpenQuickAdd={handleOpenQuickAdd}><Router /></MainLayout>
        </FocusTimerProvider>
      </AppDataProviders>
    </ErrorBoundary>
  </WouterRouter>;
}
