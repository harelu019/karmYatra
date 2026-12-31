import { CircleHelp } from 'lucide-react';
import { SidebarSelectionMarker } from './SidebarSelectionMarker';
import { useResizableSidebar } from '@/hooks/useResizableSidebar';
import { SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH } from '@/utils/sidebarGeometry';
import './sidebar-resize.css';
import { FEATURES } from "@/lib/features";
import { BrandIcon } from "@/components/BrandIcon";
import { FocusLabel } from "@/components/FocusLabel";
import * as React from 'react';
import { useState, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { CssCollapse, CssPresence } from '@/components/ui/css-motion';
import {
  Sun,
  CalendarDays,
  LayoutGrid,
  BookOpen,
  Timer,
  Activity,
  BarChart2,
  Target,
  ShieldCheck,
  Sparkles,
  Trophy,
  Archive,
  Search,
  Settings,
  LogOut,
  UserRound,
  ChevronDown,
  X,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useAuth } from '@/context/AuthContext';
import { NAV_SHORTCUTS, isTypingTarget, openKeyboardHelp, openKeyboardOverlay, shortcutBinding, shortcutMatches, shortcutPermitted, useShortcutHints } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SidebarConnectionStatus } from './SidebarConnectionStatus';

import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';

const STORAGE_WORK_OPEN_KEY = 'lumina_sidebar_work_open';
const STORAGE_PROGRESS_OPEN_KEY = 'lumina_sidebar_progress_open';
const STORAGE_GROWTH_OPEN_KEY = 'lumina_sidebar_growth_open';

function readSidebarGroupOpen(key: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) return saved === 'true';
    return true;
  } catch {
    return true;
  }
}

interface SidebarNavGroupProps {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  collapsed: boolean;
  hasActiveRoute: boolean;
  bordered?: boolean;
  children: React.ReactNode;
}

function SidebarNavGroup({
  id,
  label,
  open,
  onToggle,
  collapsed,
  hasActiveRoute,
  bordered = false,
  children,
}: SidebarNavGroupProps) {
  const panelId = `sidebar-group-${id}`;
  return (
    <div className={`space-y-1 ${bordered ? 'pt-2 border-t border-border/40' : ''}`}>
      {!collapsed ? (
        <div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={onToggle}
            className="sidebar-section-label sidebar-review-toggle w-full flex items-center justify-between text-[9px] font-extrabold uppercase tracking-[0.2em] px-2.5 py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <span className="inline-flex items-center gap-1.5">
              <span>{label}</span>
              {!open && hasActiveRoute && (
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />
              )}
            </span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
          </button>
          <div id={panelId}>
            <CssCollapse open={open} innerClassName="space-y-1 pt-1">
              {children}
            </CssCollapse>
          </div>
        </div>
      ) : (
        children
      )}
    </div>
  );
}


export const ROUTE_PRELOADS: Record<string, () => Promise<any>> = {
  '/': () => import('@/pages/home'),
  '/daily-blocks': () => import('@/pages/habits'),
  '/habit-templates': () => import('@/pages/habit-templates'),
  '/schedule': () => import('@/pages/schedule'),
  '/boards': () => import('@/pages/boards'),
  '/focus': () => import('@/pages/focus'),
  '/habit-tracker': () => import('@/pages/habit-tracker'),
  '/analysis': () => import('@/pages/analysis'),
  '/settings': () => import('@/pages/settings'),
  '/goal-calendar': () => import('@/pages/goal-calendar'),
  '/goals': () => import('@/pages/goals'),
  '/promises': () => import('@/pages/promises'),
  '/flashback': () => import('@/pages/flashback'),
  '/trophies': () => import('@/pages/trophies'),
  '/accomplishments': () => import('@/pages/accomplishments'),
  '/tasks': () => import('@/pages/tasks'),
  '/guide': () => import('@/pages/guide'),
};

export const preloadRoute = (href: string) => {
  if (href === '/boards' && !FEATURES.taskBoards) return;
  const loader = ROUTE_PRELOADS[href];
  if (loader) {
    loader().catch(() => {});
  }
};

interface AppSidebarProps {
  isMobileOpen: boolean;
  onMobileClose: () => void;
  onOpenQuickAdd?: () => void;
  onOpenSearch?: () => void;
}

export function AppSidebar({
  isMobileOpen,
  onMobileClose,
  onOpenQuickAdd: _onOpenQuickAdd,
  onOpenSearch,
}: AppSidebarProps) {
  const [location] = useLocation();
  const { user, signOut } = useAuth();
  const { todayTasks } = useTasks();

  const { settings } = useSettings();
  const showHints = useShortcutHints(settings);
  const helpTrigger = React.useRef<HTMLButtonElement>(null);
  const asideRef = React.useRef<HTMLElement>(null);
  const systemReducedMotion = usePrefersReducedMotion();
  const { isCollapsed, setIsCollapsed, expandedWidth, isResizing, width, handleProps } = useResizableSidebar();

  const syncFrameSidebarWidth = React.useCallback((nextWidth: number) => {
    const aside = asideRef.current;
    const frame = aside?.closest('.connected-navigation') as HTMLElement | null;
    if (!aside || !frame) return;
    const isDocked = window.getComputedStyle(aside).display !== 'none';
    frame.dataset.sidebarDocked = isDocked ? 'true' : 'false';
    frame.style.setProperty('--navigation-desktop-sidebar-width', `${isDocked ? nextWidth : 0}px`);
  }, []);

  React.useLayoutEffect(() => {
    syncFrameSidebarWidth(width);
    const onResize = () => syncFrameSidebarWidth(width);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [width, syncFrameSidebarWidth]);
  const [isWorkOpen, setIsWorkOpen] = useState<boolean>(() => readSidebarGroupOpen(STORAGE_WORK_OPEN_KEY));
  const [isProgressOpen, setIsProgressOpen] = useState<boolean>(() => readSidebarGroupOpen(STORAGE_PROGRESS_OPEN_KEY));
  const [isGrowthOpen, setIsGrowthOpen] = useState<boolean>(() => readSidebarGroupOpen(STORAGE_GROWTH_OPEN_KEY));

  const toggleGroup = (
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    storageKey: string,
  ) => {
    setter((prev) => {
      const next = !prev;
      try { localStorage.setItem(storageKey, String(next)); } catch {}
      return next;
    });
  };

  // Hotkeys '[' to collapse and ']' to expand
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!settings.enableShortcuts || e.defaultPrevented || isTypingTarget(e.target) || openKeyboardOverlay()) return;
      const match = (id: string) => {
        const binding = shortcutBinding(settings.keyboardBindings, id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(e, binding);
      };
      if (match('sidebar:collapse')) {
        e.preventDefault();
        setIsCollapsed(true);
      } else if (match('sidebar:expand')) {
        e.preventDefault();
        setIsCollapsed(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings, setIsCollapsed]);

  useEffect(() => {
    const handleExpand = () => {
      setIsCollapsed(false);
    };
    window.addEventListener('lumina_sidebar_expand', handleExpand);
    return () => window.removeEventListener('lumina_sidebar_expand', handleExpand);
  }, [setIsCollapsed]);

  const pendingTodayCount = todayTasks.filter((t) => t.status === 'pending').length;
  const matrixVisible = FEATURES.taskBoards && settings.showMatrixTab;
  const trophiesVisible = settings.showTrophiesTab;

  const PRIMARY_NAV: Array<{
    href: string;
    label: string;
    renderLabel?: () => React.ReactNode;
    icon: any;
    badge?: number;
    badgeColor?: string;
  }> = [
    { href: '/', label: 'Today', icon: Sun, badge: pendingTodayCount, badgeColor: 'bg-primary/20 text-primary' },
    { href: '/tasks', label: 'Tasks List', icon: BookOpen },
    { href: '/schedule', label: 'Schedule', icon: CalendarDays },
    ...(matrixVisible ? [{ href: '/boards', label: 'Matrix', icon: LayoutGrid }] : []),
    { href: '/focus', label: 'Focus', renderLabel: () => <FocusLabel />, icon: Timer },
  ];

  const SECONDARY_NAV = [
    { href: '/habit-tracker', label: 'Habits', icon: Activity },
    { href: '/goals', label: 'Goals', icon: Target },
    { href: '/promises', label: 'Promises', icon: ShieldCheck },
  ];

  const GROWTH_NAV = [
    { href: '/analysis', label: 'Analysis', icon: BarChart2 },
    { href: '/flashback', label: 'Flashback', icon: Sparkles },
    { href: '/accomplishments', label: 'Archive', icon: Archive },
    ...(trophiesVisible ? [{ href: '/trophies', label: 'Trophies', icon: Trophy }] : []),
  ];

  const renderNavLink = (item: { href: string; label: string; renderLabel?: () => React.ReactNode; icon: any; badge?: number; badgeColor?: string }, collapsed = isCollapsed) => {
    const isActive = location === item.href || (item.href !== '/' && location.startsWith(item.href));
    const Icon = item.icon;
    const navShortcut = NAV_SHORTCUTS.find(shortcut => shortcut.href === item.href);
    const configured = navShortcut ? shortcutBinding(settings.keyboardBindings, `nav:${navShortcut.key}`) : '';
    const binding = showHints && shortcutPermitted(configured, settings.enableCharacterShortcuts) ? configured : '';

    const content = (
      <Link
        href={item.href}
        aria-label={item.label}
        aria-current={isActive ? 'page' : undefined}
        title={binding ? `${item.label} · ${binding}` : undefined}
        onMouseEnter={() => preloadRoute(item.href)}
        onFocus={() => preloadRoute(item.href)}
        onClick={onMobileClose}
        className="sidebar-link group relative flex min-h-10 items-center gap-2.5 rounded-xl px-2 py-1 text-[13px] font-medium md:min-h-11 md:py-1.5"
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="sidebar-active-sheen absolute inset-0 z-0 rounded-xl"
          />
        )}
        <span className="sidebar-icon relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] md:h-8 md:w-8 md:rounded-[10px]">
          <Icon className="h-4 w-4 md:h-[18px] md:w-[18px]" strokeWidth={isActive ? 2.35 : 1.9} />
        </span>

        {!collapsed && (
          <span className="ui-enter-fade relative z-10 truncate flex-1 overflow-hidden whitespace-nowrap">
            {item.renderLabel ? item.renderLabel() : item.label}
          </span>
        )}

        {!collapsed && typeof item.badge === 'number' && item.badge > 0 && (
          <span className={`ui-enter-fade sidebar-badge relative z-10 px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0 ${item.badgeColor}`}>
            {item.badge}
          </span>
        )}

      </Link>
    );

    return (
        <Tooltip key={item.href} delayDuration={150}>
          <TooltipTrigger asChild>{content}</TooltipTrigger>
          <TooltipContent side="right" className="font-semibold text-xs flex items-center gap-2">
            {item.renderLabel ? item.renderLabel() : item.label}
            {binding && <kbd className="ml-2 text-[10px] font-mono font-normal text-muted-foreground">{binding}</kbd>}
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span className="px-1.5 py-0.2 rounded-md bg-primary/20 text-primary text-[10px] tabular-nums">
                {item.badge}
              </span>
            )}
          </TooltipContent>
        </Tooltip>
      );
  };

  const sidebarBody = (collapsed: boolean, isMobileDrawer = false) => (
    <div data-collapsed={collapsed} data-mobile-drawer={isMobileDrawer || undefined} className="sidebar-glass relative flex min-h-0 flex-col overflow-hidden text-sidebar-foreground select-none">
      {!isMobileDrawer && <SidebarSelectionMarker route={location} collapsed={collapsed} reduceMotion={settings.reduceMotion} />}
      {/* Brand Header */}
      <div className="sidebar-header relative z-10 box-border flex h-[var(--navigation-header-height)] shrink-0 items-center justify-between gap-1 border-b border-border/40 px-3.5">
        <Link href="/" onClick={onMobileClose} className="sidebar-brand flex min-w-0 items-center gap-2.5 overflow-hidden" aria-label="karmyatra. home">
          <div className="sidebar-brandmark flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-primary-foreground">
            <BrandIcon />
          </div>
          {!collapsed && (
            <div className="ui-enter-fade flex min-w-0 flex-col items-start gap-0.5 overflow-visible whitespace-nowrap">
              <span className="sidebar-wordmark font-serif text-[20px] font-black tracking-tight leading-none">karmyatra.</span>
              <span className="text-[9px] font-mono font-medium tracking-wide text-muted-foreground">v{__APP_VERSION__}</span>
            </div>
          )}
        </Link>

        {/* Mobile close */}
        <button
          type="button"
          onClick={onMobileClose}
          aria-label="Close navigation"
          className="touch-target-expand md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Scroll Area */}
      <div className="sidebar-navigation relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3 space-y-4">
        <SidebarNavGroup
          id="work"
          label="Work"
          open={isWorkOpen}
          onToggle={() => toggleGroup(setIsWorkOpen, STORAGE_WORK_OPEN_KEY)}
          collapsed={collapsed}
          hasActiveRoute={PRIMARY_NAV.some((item) => location === item.href || (item.href !== '/' && location.startsWith(item.href)))}
        >
          {PRIMARY_NAV.map(item => renderNavLink(item, collapsed))}
        </SidebarNavGroup>

        <SidebarNavGroup
          id="progress"
          label="Progress"
          open={isProgressOpen}
          onToggle={() => toggleGroup(setIsProgressOpen, STORAGE_PROGRESS_OPEN_KEY)}
          collapsed={collapsed}
          bordered
          hasActiveRoute={SECONDARY_NAV.some((item) => location === item.href || (item.href !== '/' && location.startsWith(item.href)))}
        >
          {SECONDARY_NAV.map(item => renderNavLink(item, collapsed))}
        </SidebarNavGroup>

        <SidebarNavGroup
          id="review"
          label="Review"
          open={isGrowthOpen}
          onToggle={() => toggleGroup(setIsGrowthOpen, STORAGE_GROWTH_OPEN_KEY)}
          collapsed={collapsed}
          bordered
          hasActiveRoute={GROWTH_NAV.some((item) => location === item.href || (item.href !== '/' && location.startsWith(item.href)))}
        >
          {GROWTH_NAV.map(item => renderNavLink(item, collapsed))}
        </SidebarNavGroup>
      </div>

      {/* Bottom Footer Actions */}
      <div className="sidebar-footer relative z-10 shrink-0 space-y-1 border-t border-border/40 px-2 py-3">
        {/* Search */}
        {collapsed ? (
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Search"
                className="sidebar-link group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="sidebar-icon relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"><Search className="h-[18px] w-[18px]" strokeWidth={1.9} /></span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Search{showHints && shortcutBinding(settings.keyboardBindings, 'commandPalette') ? ` (${shortcutBinding(settings.keyboardBindings, 'commandPalette')})` : ''}</TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={onOpenSearch}
            className="sidebar-link group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="sidebar-icon relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"><Search className="h-[18px] w-[18px]" strokeWidth={1.9} /></span>
            <span className="relative z-10 min-w-0 flex-1 truncate text-left">Search</span>
            {showHints && shortcutBinding(settings.keyboardBindings, 'commandPalette') && <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-muted/80 border border-border/60 shrink-0">
              {shortcutBinding(settings.keyboardBindings, 'commandPalette')}
            </kbd>}
          </button>
        )}


        {/* Settings */}
        {renderNavLink({ href: '/settings', label: 'Settings', icon: Settings }, collapsed)}

        {/* Sync & Offline Status */}
        <div className="flex min-w-0 items-center gap-1">
          <div className="min-w-0 flex-1"><SidebarConnectionStatus collapsed={collapsed} onNavigate={onMobileClose} /></div>
          {!collapsed && <DropdownMenu>
            <DropdownMenuTrigger asChild><button ref={helpTrigger} type="button" aria-label="Help" title={showHints ? `Help · ${shortcutBinding(settings.keyboardBindings, 'help')}` : 'Help'}
              className="touch-target-expand grid size-9 shrink-0 place-items-center rounded-xl border border-border/65 text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-primary">
              <CircleHelp className="size-4" aria-hidden="true" />
            </button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild><Link href="/guide" onClick={onMobileClose}>How to use karmyatra.</Link></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => requestAnimationFrame(() => openKeyboardHelp(helpTrigger.current ?? undefined))}>Keyboard shortcuts</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Open user profile" className={`flex w-full items-center gap-2 rounded-xl border-t border-border/40 py-2 text-left hover:bg-muted/60 ${collapsed ? 'justify-center' : 'px-2'}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-sm font-semibold text-primary">
                {user?.photoURL ? <img src={user.photoURL} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : user?.displayName?.charAt(0).toUpperCase() || <UserRound className="h-4 w-4" />}
              </span>
              {!collapsed && <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{user?.displayName || user?.email?.split('@')[0] || 'User'}</span><span className="block truncate text-[10px] text-muted-foreground">Profile & account</span></span>}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="max-w-[min(90vw,280px)]">
            <DropdownMenuLabel className="truncate">{user?.displayName || 'Your account'}{user?.email && <span className="block truncate text-xs font-normal text-muted-foreground">{user.email}</span>}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link href="/settings?category=accountData" onClick={onMobileClose}><UserRound className="mr-2 h-4 w-4" />Account settings</Link></DropdownMenuItem>
            <DropdownMenuItem onClick={() => void signOut()}><LogOut className="mr-2 h-4 w-4" />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <>
      {/* Resize follows the pointer; only snap and shortcut changes animate. */}
      <aside
        ref={asideRef}
        style={{
          width,
          transitionProperty: 'width',
          transitionDuration:
            settings.reduceMotion || systemReducedMotion || (isResizing && width !== SIDEBAR_COLLAPSED_WIDTH && width !== SIDEBAR_MIN_WIDTH)
              ? '0ms'
              : '200ms',
          transitionTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        }}
        aria-label="Main navigation"
        className="sidebar-shell relative hidden h-full shrink-0 flex-col overflow-visible select-none sticky top-0 z-30 md:flex"
      >
        {sidebarBody(isCollapsed)}
        <div
          {...handleProps}
          role="separator"
          aria-label="Resize navigation"
          aria-orientation="vertical"
          aria-valuemin={SIDEBAR_COLLAPSED_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuenow={Math.round(width)}
          aria-valuetext={isCollapsed ? 'Collapsed. Drag right or press Enter to expand.' : `${Math.round(expandedWidth)} pixels. Drag to resize; press Enter to collapse.`}
          tabIndex={0}
          data-resizing={isResizing}
          className="sidebar-resize-handle"
          title={isCollapsed ? 'Drag to expand · Click to restore width' : 'Drag to resize · Click to collapse'}
        >
          <span aria-hidden="true" className="sidebar-resize-arrow">
            <svg width="8.4" height="26.6" viewBox="0 0 12 38" fill="none">
              <path d={isCollapsed ? 'M3 5 L9 19 L3 33' : 'M9 5 L3 19 L9 33'} stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
      </aside>

      {/* Mobile Backdrop & Drawer */}
      <CssPresence open={isMobileOpen}>
        {(state) => (
          <div data-popup-frame="true" className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
            {/* Backdrop */}
            <div
              data-state={state}
              onClick={onMobileClose}
              className="ui-presence-fade fixed inset-0 bg-[var(--app-scrim-bg)]"
            />
            {/* Drawer */}
            <div
              data-state={state}
              data-mobile-nav-drawer
              className="ui-presence-slide-left sidebar-shell sidebar-mobile-drawer relative z-10 h-full w-[min(84vw,272px)] max-w-full text-sidebar-foreground"
            >
              {sidebarBody(false, true)}
            </div>
          </div>
        )}
      </CssPresence>
    </>
  );
}
