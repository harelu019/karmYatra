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
  React.useLayoutEffect(() => {
    const root = frameRef.current;
    if (!root) return;
    const header = root.querySelector<HTMLElement>('.app-header');
    const sidebar = root.querySelector<HTMLElement>(':scope > .sidebar-shell');
    const sheet = root.querySelector<HTMLElement>('.navigation-frame');
    const measure = () => {
      const { width, height } = root.getBoundingClientRect();
      const top = header?.getBoundingClientRect().height ?? 60;
      const left = sidebar?.getBoundingClientRect().width ?? 0;
      root.style.setProperty('--navigation-header-height', `${top}px`);
      root.style.setProperty('--navigation-sidebar-width', `${left}px`);
      if (sheet) {
        // Round the inner junction on the one sheet; no overlapping tinted
        // corner patches or opaque masks are needed.
        const path = left > 0
          ? `M 0 0 H ${width} V ${top} H ${left + 20} Q ${left} ${top} ${left} ${top + 20} V ${height} H 0 Z`
          : `M 0 0 H ${width} V ${top} H 0 Z`;
        sheet.style.clipPath = `path('${path}')`;
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (header) observer.observe(header);
    if (sidebar) observer.observe(sidebar);
    return () => observer.disconnect();
  }, []);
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
      {!settings.performanceMode && <PageGlow tint={pageTint} staticPalette={settings.colorfulBackgroundMode === 'static'} reduceMotion={settings.reduceMotion} />}
      <div className="navigation-frame" aria-hidden="true" />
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
        <main id="workspace-main" tabIndex={-1} ref={mainScrollRef} className={`flex-1 min-h-0 overscroll-contain focus:outline-none ${location.startsWith('/focus') ? 'overflow-hidden pb-16 md:pb-0' : 'overflow-y-auto pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
          {children}
        </main>
      </div>
      <nav aria-label="Primary navigation" data-workspace-bottom-nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border/70 bg-card/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1 surface-tint md:hidden">
        {mobileItems.map(({ href, label, icon: Icon }) => {
          const active = location === href || (href !== '/' && location.startsWith(href));
          return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold transition-colors ${active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}><Icon className="h-4 w-4" /><span>{label}</span></Link>;
        })}
        <button type="button" onClick={() => setIsMobileOpen(true)} aria-label="More navigation" className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground"><MoreHorizontal className="h-4 w-4" /><span>More</span></button>
      </nav>
    </div>
  );
}
