import * as React from 'react';
import { DayProgressBar } from '@/components/DayProgressBar';
import { PageGlow } from './PageGlow';
import { useSettings } from '@/context/SettingsContext';
import { useState } from 'react';
import { AppSidebar } from './AppSidebar';
import { AppHeader } from './AppHeader';
import { Link, useLocation } from 'wouter';
import { Sun, ListChecks, CalendarClock, CalendarDays, MoreHorizontal } from 'lucide-react';

interface MainLayoutProps {
  children: React.ReactNode;
  onOpenQuickAdd?: (initialText?: string) => void;
  onOpenSearch?: () => void;
}

export function MainLayout({ children, onOpenQuickAdd, onOpenSearch }: MainLayoutProps) {
  const { settings } = useSettings();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [location] = useLocation();
  const mainScrollRef = React.useRef<HTMLElement | null>(null);
  const frameRef = React.useRef<HTMLDivElement>(null);

  const pageTint = location === '/' ? 'hsl(var(--chart-3) / .40)'
    : location.startsWith('/planner') ? 'hsl(var(--chart-4) / .40)'
    : location.startsWith('/schedule') || location.startsWith('/daily-blocks') ? 'hsl(var(--chart-2) / .38)'
    : location.startsWith('/boards') ? 'hsl(var(--chart-1) / .40)'
    : location.startsWith('/tasks') ? 'hsl(var(--primary) / .40)'
    : location.startsWith('/focus') ? 'hsl(var(--chart-5) / .38)'
    : location.startsWith('/habit-templates') || location.startsWith('/habit-tracker') ? 'hsl(var(--chart-1) / .38)'
    : location.startsWith('/analysis') ? 'hsl(var(--primary) / .38)'
    : location.startsWith('/kaalchakra') ? 'hsl(var(--chart-3) / .35)'
    : location.startsWith('/goals') ? 'hsl(var(--chart-3) / .38)'
    : location.startsWith('/promises') ? 'hsl(var(--chart-2) / .38)'
    : location.startsWith('/flashback') ? 'hsl(var(--chart-5) / .40)'
    : location.startsWith('/trophies') ? 'hsl(var(--chart-3) / .38)'
    : location.startsWith('/accomplishments') ? 'hsl(var(--chart-4) / .38)'
    : 'hsl(var(--primary) / .36)';

  React.useLayoutEffect(() => {
    if (!location.startsWith('/planner')) {
      const main = mainScrollRef.current;
      if (main) {
        main.scrollTop = 0;
        main.scrollLeft = 0;
      }
    }
  }, [location]);

  const mobileItems = [
    { href: '/', label: 'Today', icon: Sun },
    { href: '/tasks', label: 'Tasks', icon: ListChecks },
    { href: '/planner', label: 'Planner', icon: CalendarClock },
    { href: '/schedule', label: 'Schedule', icon: CalendarDays },
  ];

  const handleQuickAdd = () => {
    if (onOpenQuickAdd) {
      onOpenQuickAdd();
    } else {
      window.dispatchEvent(new CustomEvent('lumina_open_quick_add', { detail: { initialText: '' } }));
    }
  };

  const handleSearch = (event?: React.MouseEvent<HTMLElement>) => {
    if (onOpenSearch) {
      onOpenSearch();
    } else {
      window.dispatchEvent(new CustomEvent('lumina_open_command_palette', { detail: event?.currentTarget }));
    }
  };

  return (
    <div ref={frameRef} data-transparent-surfaces={settings.transparentSurfaces ? "true" : undefined} className="lumina-app-frame connected-navigation fixed inset-0 isolate flex bg-background text-foreground overflow-hidden lumina-mesh-bg lumina-ecosystem">
      <a href="#workspace-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-foreground"
        onClick={event => { event.preventDefault(); mainScrollRef.current?.focus({ preventScroll: true }); }}>Skip to main content</a>
      {!settings.performanceMode && <PageGlow tint={pageTint} staticPalette={settings.colorfulBackgroundMode === 'static'} reduceMotion={settings.reduceMotion} />}
      <div className="navigation-frame" aria-hidden="true">
        <div className="navigation-frame-header" />
        <div className="navigation-frame-sidebar" />
        <div className="navigation-frame-right" />
        <div className="navigation-frame-bottom" />
        <div className="navigation-frame-corner navigation-frame-corner-tl" />
        <div className="navigation-frame-corner navigation-frame-corner-tr" />
        <div className="navigation-frame-corner navigation-frame-corner-bl" />
        <div className="navigation-frame-corner navigation-frame-corner-br" />
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[60]"><DayProgressBar /></div>
      {/* Collapsible Sidebar */}
      <AppSidebar
        isMobileOpen={isMobileOpen}
        onMobileClose={() => setIsMobileOpen(false)}
        onOpenQuickAdd={handleQuickAdd}
        onOpenSearch={handleSearch}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <AppHeader
          onOpenMobileMenu={() => setIsMobileOpen(true)}
        />
        <main id="workspace-main" tabIndex={-1} ref={mainScrollRef} className={`flex-1 min-h-0 overscroll-contain focus:outline-none ${location.startsWith('/focus') ? 'overflow-hidden pb-14 md:pb-0' : 'overflow-y-auto pb-[calc(3.25rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
          {children}
        </main>
      </div>
      <nav aria-label="Primary navigation" data-workspace-bottom-nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border/70 bg-card/95 px-1 pb-[env(safe-area-inset-bottom)] pt-0.5 surface-tint md:hidden">
        {mobileItems.map(({ href, label, icon: Icon }) => {
          const active = location === href || (href !== '/' && location.startsWith(href));
          return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}><Icon className="h-4 w-4" /><span>{label}</span></Link>;
        })}
        <button type="button" onClick={() => setIsMobileOpen(true)} aria-label="More navigation" className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground"><MoreHorizontal className="h-4 w-4" /><span>More</span></button>
      </nav>
    </div>
  );
}
