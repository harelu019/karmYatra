import { Suspense, lazy } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import Login from "@/pages/login";

const queryClient = new QueryClient();

// Lazy-load every page so each route is its own JS chunk.
// The browser only downloads a page's code the first time it's visited.
const Home          = lazy(() => import("@/pages/home"));
const Accomplishments = lazy(() => import("@/pages/accomplishments"));
const Goals         = lazy(() => import("@/pages/goals"));
const Analysis      = lazy(() => import("@/pages/analysis"));
const Flashback     = lazy(() => import("@/pages/flashback"));
const Trophies      = lazy(() => import("@/pages/trophies"));
const NotFound      = lazy(() => import("@/pages/not-found"));

// Minimal full-screen spinner shown while a lazy chunk loads.
// Keeps the Lumina aesthetic without importing any heavy UI library.
function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-5 h-5 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
    </div>
  );
}

function Router() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/"                component={Home} />
        <Route path="/accomplishments" component={Accomplishments} />
        <Route path="/goals"           component={Goals} />
        <Route path="/analysis"        component={Analysis} />
        <Route path="/flashback"       component={Flashback} />
        <Route path="/trophies"        component={Trophies} />
        <Route                         component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function LuminaLoadingSpinner() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background">
      <div className="w-10 h-10 rounded-[13px] bg-primary flex items-center justify-center shadow-lg shadow-primary/30 animate-pulse">
        <svg
          width="18"
          height="18"
          viewBox="0 0 22 22"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M11 1.5 L12.8 8 L19.5 6.5 L14.8 11.2 L17.8 18 L11.5 14.8 L8 20 L7.7 13 L1 12.8 L6.2 8.8 L3.8 2.5 L9.8 6.2 Z"
            fill="white"
            fillOpacity="0.95"
          />
        </svg>
      </div>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        Lumina
      </p>
    </div>
  );
}

function AppShell() {
  const { user, loading } = useAuth();

  if (loading) return <LuminaLoadingSpinner />;
  if (!user)   return <Login />;

  return (
    <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <Router />
    </WouterRouter>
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
            <AppShell />
            <Toaster position="top-center" richColors />
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
