import * as React from 'react';
import { DayProgressBar } from '@/components/DayProgressBar';
import { PageGlow } from './PageGlow';
import { useSettings } from '@/context/SettingsContext';
import { useState } from 'react';
import { AppSidebar } from './AppSidebar';
import { AppHeader } from './AppHeader';
import { Link, useLocation } from 'wouter';
import { Sun, ListChecks, Timer, CalendarDays, MoreHorizontal } from 'lucide-react';

interface MainLayoutProps {
  children: React.ReactNode;
  onOpenQuickAdd?: (initialText?: string) => void;
  onOpenSearch?: () => void;
}

export function MainLayout({ children, onOpenQuickAdd, onOpenSearch }: MainLayoutProps) {
  const { settings, resolvedTheme } = useSettings();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [location] = useLocation();
  const mainScrollRef = React.useRef<HTMLElement | null>(null);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const [pageTint, setPageTint] = React.useState<string | null>(null);

  React.useLayoutEffect(() => {
    const icon = frameRef.current?.querySelector<HTMLElement>('[data-page-accent-icon]');
    if (icon) setPageTint(window.getComputedStyle(icon).color);
  }, [location, resolvedTheme]);

  React.useLayoutEffect(() => {
    const main = mainScrollRef.current;
    if (main) {
      main.scrollTop = 0;
      main.scrollLeft = 0;
    }
  }, [location]);

  const mobileItems = [
    { href: '/', label: 'Today', icon: Sun },
    { href: '/tasks', label: 'Tasks', icon: ListChecks },
    { href: '/schedule', label: 'Schedule', icon: CalendarDays },
    { href: '/focus', label: 'Focus', icon: Timer },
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
    <div ref={frameRef} data-transparent-surfaces={settings.transparentSurfaces ? "true" : undefined} data-bg-mode={settings.performanceMode ? "off" : settings.colorfulBackgroundMode} className="lumina-app-frame connected-navigation fixed inset-0 isolate flex bg-background text-foreground overflow-hidden lumina-mesh-bg lumina-ecosystem">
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
        <main id="workspace-main" tabIndex={-1} ref={mainScrollRef} className={`flex-1 min-h-0 overscroll-contain focus:outline-none ${location.startsWith('/focus') ? 'overflow-y-auto pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:[@media(min-height:560px)]:overflow-hidden md:pb-0' : 'overflow-y-auto pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
          {children}
        </main>
      </div>
      <nav aria-label="Primary navigation" data-workspace-bottom-nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card px-1 pb-[env(safe-area-inset-bottom)] pt-0.5 shadow-[0_-6px_20px_-10px_rgb(0_0_0/.45)] md:hidden">
        {mobileItems.map(({ href, label, icon: Icon }) => {
          const active = location === href || (href !== '/' && location.startsWith(href));
          return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors sm:min-h-12 ${active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}><Icon className="h-4 w-4" /><span>{label}</span></Link>;
        })}
        <button type="button" onClick={() => setIsMobileOpen(true)} aria-label="More navigation" className="flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground sm:min-h-12"><MoreHorizontal className="h-4 w-4" /><span>More</span></button>
      </nav>
    </div>
  );
}
