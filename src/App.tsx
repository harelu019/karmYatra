import { AppDataProviders } from "@/components/AppDataProviders";
import { NotificationScheduler } from "@/components/NotificationScheduler";
import { BrandIcon } from "@/components/BrandIcon";
import { preloadRoutes } from "@/lib/routePreload";
import { Suspense, lazy, useState, useEffect } from "react";
import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { localCache } from "@/lib/localCache";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import Login from "@/pages/login";
import { GlobalShortcuts } from "@/components/GlobalShortcuts";
import { FocusTimerProvider } from "@/hooks/useFocusTimer";
import { GlobalFloatingTimer } from "@/components/focus/GlobalFloatingTimer";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { CommandPalette } from "@/components/capture/CommandPalette";
import { GlobalQuickAddModal } from "@/components/capture/GlobalQuickAddModal";
import { MainLayout } from "@/components/layout/MainLayout";
import { DesktopBridge } from "@/components/desktop/DesktopBridge";
import { useSettings } from "@/context/SettingsContext";

const queryClient = new QueryClient();

const Home            = lazy(() => import("@/pages/home"));
const Boards          = lazy(() => import("@/pages/boards"));
const Schedule        = lazy(() => import("@/pages/schedule"));
const Planner         = lazy(() => import("@/pages/planner"));
const Accomplishments = lazy(() => import("@/pages/accomplishments"));
const Goals           = lazy(() => import("@/pages/goals"));
const Promises        = lazy(() => import("@/pages/promises"));
const Habits          = lazy(() => import("@/pages/habits"));
const Tasks           = lazy(() => import("@/pages/tasks"));
const HabitTracker    = lazy(() => import("@/pages/habit-tracker"));
const Analysis        = lazy(() => import("@/pages/analysis"));
const Flashback       = lazy(() => import("@/pages/flashback"));
const Trophies        = lazy(() => import("@/pages/trophies"));
const Focus           = lazy(() => import("@/pages/focus"));
const Settings        = lazy(() => import("@/pages/settings"));
const Guide           = lazy(() => import("@/pages/guide"));
const NotFound        = lazy(() => import("@/pages/not-found"));

import { useLocation } from "wouter";

function PageLoader() {
  return (
    <div role="status" aria-label="Loading page" className="flex min-h-[min(40vh,20rem)] items-center justify-center gap-2.5 py-8 text-sm font-medium text-muted-foreground">
      <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
      <span>Loading</span>
    </div>
  );
}

function Router() {
  const [location] = useLocation();
  const { settings } = useSettings();

  useEffect(() => preloadRoutes([
    () => import("@/pages/tasks"),
    () => import("@/pages/focus"),
    () => import("@/pages/schedule"),
  ]), []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location]);

  return (
    <div className="grid min-h-full w-full min-w-0">
      <AnimatePresence mode="sync" initial={false}>
        <motion.div
          key={location}
          initial={settings.reduceMotion ? false : { opacity: 0, y: 7 }}
          animate={{ opacity: 1, y: 0 }}
          exit={settings.reduceMotion ? undefined : { opacity: 0, y: -3, pointerEvents: "none" }}
          transition={{ duration: settings.reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="col-start-1 row-start-1 w-full min-w-0 self-start"
        >
          <Suspense fallback={<PageLoader />}>
            <ErrorBoundary key={location} fallbackTitle="This tab could not load" fallbackAction="reload">
              <Switch location={location}>
                <Route path="/"                component={Home} />
                <Route path="/inbox"><Redirect to="/tasks" /></Route>
                <Route path="/boards"          component={Boards} />
                <Route path="/schedule"        component={Schedule} />
                <Route path="/planner"         component={Planner} />
                <Route path="/accomplishments" component={Accomplishments} />
                <Route path="/goals"           component={Goals} />
                <Route path="/promises"        component={Promises} />
                <Route path="/habits"><Redirect to="/habit-tracker" /></Route>
                <Route path="/daily-blocks"    component={Habits} />
                <Route path="/habit-templates"><Redirect to="/schedule" /></Route>
                <Route path="/tasks"           component={Tasks} />
                <Route path="/habit-tracker"   component={HabitTracker} />
                <Route path="/analysis"        component={Analysis} />
                <Route path="/flashback"       component={Flashback} />
                <Route path="/trophies"        component={Trophies} />
                <Route path="/focus"           component={Focus} />
                <Route path="/settings"        component={Settings} />
                <Route path="/guide"           component={Guide} />
                <Route                         component={NotFound} />
              </Switch>
            </ErrorBoundary>
          </Suspense>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

// Shown only on the very first-ever open (no cached uid) or when
// Firebase is taking unexpectedly long to resolve the session.
function KarmyatraSplash() {
  const { openDeviceWorkspace, isLocalWorkspace } = useAuth();
  const [offlineError, setOfflineError] = useState('');
  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="fixed inset-0 z-50 min-h-screen flex flex-col items-center justify-center gap-4 bg-background"
    >
      <motion.div
        animate={{ scale: [1, 1.05, 1] }}
        transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
        className="w-10 h-10 rounded-[13px] bg-primary flex items-center justify-center shadow-lg shadow-primary/30"
      >
        <BrandIcon className="h-[18px] w-[18px] text-white" />
      </motion.div>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        Karmyatra
      </p>

      {/* Loading spinner below */}
      <div className="mt-6 flex flex-col items-center gap-2">
        <div className="relative w-8 h-8">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
            className="w-full h-full border-2 border-primary/30 border-t-primary rounded-full"
          />
        </div>
        <p className="text-xs text-muted-foreground animate-pulse">{isLocalWorkspace ? "Opening your offline workspace..." : "Checking authentication..."}</p>
        {!isLocalWorkspace && <button type="button" className="mt-3 rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted" onClick={() => {
          void openDeviceWorkspace().catch(error => setOfflineError(error instanceof Error ? error.message : 'Device storage is unavailable'));
        }}>Open on-device workspace</button>}
        {offlineError && <p role="alert" className="max-w-sm px-4 text-sm text-destructive">{offlineError}</p>}
      </div>
    </motion.div>
  );
}

function AppShell() {
  const { user, loading } = useAuth();
  const { settings } = useSettings();
  const hasCachedSession = !!localCache.getCachedUid();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddInitialText, setQuickAddInitialText] = useState("");
  const [quickAddDateId, setQuickAddDateId] = useState<string | undefined>();

  useEffect(() => {
    const handleOpen = (e: Event) => {
      const customEvent = e as CustomEvent<{ initialText?: string; defaultDateId?: string }>;
      setQuickAddInitialText(customEvent.detail?.initialText || "");
      setQuickAddDateId(customEvent.detail?.defaultDateId);
      setQuickAddOpen(true);
    };
    window.addEventListener("lumina_open_quick_add", handleOpen);
    return () => window.removeEventListener("lumina_open_quick_add", handleOpen);
  }, []);

  const handleOpenQuickAdd = (initialText?: string) => {
    setQuickAddInitialText(initialText || "");
    setQuickAddOpen(true);
  };

  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'} transition={settings.reduceMotion ? { duration: 0, delay: 0 } : undefined}>
      <AnimatePresence>
        {loading && <KarmyatraSplash key="splash" />}
      </AnimatePresence>
      {(user || hasCachedSession) && (
        <WouterRouter base={import.meta.env.BASE_URL === "./" ? "" : import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <ErrorBoundary>
            <AppDataProviders key={user?.uid ?? "signed-out"}>
            <FocusTimerProvider>
              <NotificationScheduler />
              <DesktopBridge />
              <GlobalShortcuts />
              <GlobalFloatingTimer />
              <CommandPalette onOpenQuickAdd={handleOpenQuickAdd} />
              <GlobalQuickAddModal
                isOpen={quickAddOpen}
                onClose={() => setQuickAddOpen(false)}
                initialText={quickAddInitialText}
                defaultDateId={quickAddDateId}
              />
              <MainLayout onOpenQuickAdd={handleOpenQuickAdd}>
                <Router />
              </MainLayout>
            </FocusTimerProvider>
            </AppDataProviders>
          </ErrorBoundary>
        </WouterRouter>
      )}
      {!loading && !user && !hasCachedSession && <Login />}
    </MotionConfig>
  );
}

function App() {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <SettingsProvider>
              <AppShell />
              <Toaster position="top-right" richColors />
            </SettingsProvider>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
