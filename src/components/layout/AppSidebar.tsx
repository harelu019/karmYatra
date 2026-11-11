import { SidebarSelectionMarker } from './SidebarSelectionMarker';
import { FEATURES } from "@/lib/features";
import { BrandIcon } from "@/components/BrandIcon";
import * as React from 'react';
import { useState, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sun,
  CalendarClock,
  CalendarDays,
  LayoutGrid,
  BookOpen,
  Timer,
  Activity,
  BarChart2,
  Target,
  Orbit,
  ShieldCheck,
  Sparkles,
  Trophy,
  Archive,
  Search,
  Settings,
  LogOut,
  UserRound,
  ChevronLeft,
  ChevronDown,
  X,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useAuth } from '@/context/AuthContext';
import { NAV_SHORTCUTS, isTypingTarget, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';

const STORAGE_COLLAPSED_KEY = 'lumina_sidebar_collapsed';
const STORAGE_GROWTH_OPEN_KEY = 'lumina_sidebar_growth_open';
const SIDEBAR_EASE = [0.22, 1, 0.36, 1] as const;
const SIDEBAR_SPRING = { type: 'spring' as const, stiffness: 340, damping: 35, mass: 0.85 };

export const ROUTE_PRELOADS: Record<string, () => Promise<any>> = {
  '/': () => import('@/pages/home'),
  '/daily-blocks': () => import('@/pages/habits'),
  '/habit-templates': () => import('@/pages/habit-templates'),
  '/schedule': () => import('@/pages/schedule'),
  '/planner': () => import('@/pages/planner'),
  '/boards': () => import('@/pages/boards'),
  '/focus': () => import('@/pages/focus'),
  '/habit-tracker': () => import('@/pages/habit-tracker'),
  '/analysis': () => import('@/pages/analysis'),
  '/settings': () => import('@/pages/settings'),
  '/kaalchakra': () => import('@/pages/kaalchakra'),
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
  onOpenQuickAdd,
  onOpenSearch,
}: AppSidebarProps) {
  const [location] = useLocation();
  const { user, signOut } = useAuth();
  const { todayTasks } = useTasks();

  const { settings } = useSettings();
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(STORAGE_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Life & Mind dropdown open by default per user request
  const [isGrowthOpen, setIsGrowthOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = localStorage.getItem(STORAGE_GROWTH_OPEN_KEY);
      if (saved !== null) return saved === 'true';
      return true; // Dropped by default
    } catch {
      return true;
    }
  });

  // Hotkeys '[' to collapse and ']' to expand
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!settings.enableShortcuts || e.defaultPrevented || isTypingTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      if (shortcutMatches(e, shortcutBinding(settings.keyboardBindings, 'sidebar:collapse'))) {
        e.preventDefault();
        setIsCollapsed(true);
        try { localStorage.setItem(STORAGE_COLLAPSED_KEY, 'true'); } catch {}
        window.dispatchEvent(new CustomEvent('lumina_sidebar_collapse', { detail: true }));
      } else if (shortcutMatches(e, shortcutBinding(settings.keyboardBindings, 'sidebar:expand'))) {
        e.preventDefault();
        setIsCollapsed(false);
        try { localStorage.setItem(STORAGE_COLLAPSED_KEY, 'false'); } catch {}
        window.dispatchEvent(new CustomEvent('lumina_sidebar_collapse', { detail: false }));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settings.enableShortcuts, settings.keyboardBindings]);

  useEffect(() => {
    const handleExpand = () => {
      setIsCollapsed(false);
      try { localStorage.setItem(STORAGE_COLLAPSED_KEY, 'false'); } catch {}
      window.dispatchEvent(new CustomEvent('lumina_sidebar_collapse', { detail: false }));
    };
    window.addEventListener('lumina_sidebar_expand', handleExpand);
    return () => window.removeEventListener('lumina_sidebar_expand', handleExpand);
  }, []);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem(STORAGE_COLLAPSED_KEY, String(next)); } catch {}
      window.dispatchEvent(new CustomEvent('lumina_sidebar_collapse', { detail: next }));
      return next;
    });
  };

  const pendingTodayCount = todayTasks.filter((t) => t.status === 'pending').length;

  const PRIMARY_NAV = [
    { href: '/', label: 'Today', icon: Sun, badge: pendingTodayCount, badgeColor: 'bg-primary/20 text-primary' },
    { href: '/tasks', label: 'Tasks List', icon: BookOpen },
    { href: '/planner', label: 'Planner', icon: CalendarClock },
    { href: '/schedule', label: 'Schedule', icon: CalendarDays },
    ...(FEATURES.taskBoards ? [{ href: '/boards', label: 'Matrix', icon: LayoutGrid }] : []),
    { href: '/focus', label: 'Focus', icon: Timer },
  ];

  const SECONDARY_NAV = [
    { href: '/habit-tracker', label: 'Habits', icon: Activity },
    { href: '/goals', label: 'Goals', icon: Target },
    { href: '/kaalchakra', label: 'Goal Calendar', icon: Orbit },
    { href: '/promises', label: 'Promises', icon: ShieldCheck },
  ];

  const GROWTH_NAV = [
    { href: '/analysis', label: 'Analysis', icon: BarChart2 },
    { href: '/flashback', label: 'Flashback', icon: Sparkles },
    { href: '/accomplishments', label: 'Archive', icon: Archive },
    { href: '/trophies', label: 'Trophies', icon: Trophy },
  ];

  const renderNavLink = (item: { href: string; label: string; icon: any; badge?: number; badgeColor?: string }) => {
    const isActive = location === item.href || (item.href !== '/' && location.startsWith(item.href));
    const Icon = item.icon;
    const navShortcut = NAV_SHORTCUTS.find(shortcut => shortcut.href === item.href);
    const binding = settings.enableShortcuts && navShortcut ? shortcutBinding(settings.keyboardBindings, `nav:${navShortcut.key}`) : '';

    const content = (
      <Link
        href={item.href}
        aria-current={isActive ? 'page' : undefined}
        onMouseEnter={() => preloadRoute(item.href)}
        onFocus={() => preloadRoute(item.href)}
        onClick={onMobileClose}
        className="sidebar-link group relative flex min-h-11 items-center gap-2.5 rounded-xl px-2 py-1.5 text-[13px] font-medium"
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="sidebar-active-sheen absolute inset-0 z-0 rounded-xl"
          />
        )}
        <span className="sidebar-icon relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]">
          <Icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2.35 : 1.9} />
        </span>

        <AnimatePresence initial={false}>
          {!isCollapsed && (
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.17, ease: SIDEBAR_EASE }}
              className="relative z-10 truncate flex-1 overflow-hidden whitespace-nowrap"
            >
              {item.label}
            </motion.span>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {!isCollapsed && typeof item.badge === 'number' && item.badge > 0 && (
            <motion.span
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.18 }}
              className={`sidebar-badge relative z-10 px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${item.badgeColor}`}
            >
              {item.badge}
            </motion.span>
          )}
        </AnimatePresence>

      </Link>
    );

    return (
        <Tooltip key={item.href} delayDuration={150}>
          <TooltipTrigger asChild>{content}</TooltipTrigger>
          <TooltipContent side="right" className="font-semibold text-xs flex items-center gap-2">
            {item.label}
            {binding && <kbd className="ml-2 text-[10px] font-mono font-normal text-muted-foreground">{binding}</kbd>}
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-primary/20 text-primary text-[10px]">
                {item.badge}
              </span>
            )}
          </TooltipContent>
        </Tooltip>
      );
  };

  const sidebarBody = (
    <div data-collapsed={isCollapsed} className="sidebar-glass relative flex min-h-0 flex-col overflow-hidden text-sidebar-foreground select-none">
      <SidebarSelectionMarker route={location} collapsed={isCollapsed} reduceMotion={settings.reduceMotion} />
      {/* Brand Header */}
      <div className="sidebar-header relative z-10 flex min-h-[72px] items-center justify-between gap-1 border-b border-border/40 p-3.5 shrink-0">
        <Link href="/" onClick={onMobileClose} className="sidebar-brand flex min-w-0 items-center gap-2.5 overflow-hidden" aria-label="Karmyatra home">
          <div className="sidebar-brandmark flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-primary-foreground">
            <BrandIcon />
          </div>
          <AnimatePresence initial={false}>
            {!isCollapsed && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3, ease: SIDEBAR_EASE }}
                className="flex min-w-0 flex-col items-start gap-1 overflow-visible whitespace-nowrap"
              >
                <span className="sidebar-wordmark font-serif text-[20px] font-black tracking-tight leading-none">Karmyatra</span>
                <span className="text-[9px] font-mono font-medium tracking-wide text-muted-foreground">v{__APP_VERSION__}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </Link>

        {/* Desktop Collapse Button */}
        {!isCollapsed && <button
          type="button"
          onClick={toggleCollapse}
          title="Collapse sidebar (Press [ )"
          aria-label="Collapse sidebar"
          className="hidden md:flex p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>}

        {/* Mobile close */}
        <button
          type="button"
          onClick={onMobileClose}
          aria-label="Close navigation"
          className="md:hidden p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Scroll Area */}
      <div className="sidebar-navigation relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3 space-y-4">
        {/* Work */}
        <div className="space-y-1">
          <AnimatePresence initial={false}>
            {!isCollapsed && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="sidebar-section-label text-[9px] font-extrabold uppercase tracking-[0.2em] px-2.5 py-1 block overflow-hidden"
              >
                Work
              </motion.span>
            )}
          </AnimatePresence>
          {PRIMARY_NAV.map(renderNavLink)}
        </div>

        {/* Progress */}
        <div className="space-y-1 pt-2 border-t border-border/40">
          <AnimatePresence initial={false}>
            {!isCollapsed && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="sidebar-section-label text-[9px] font-extrabold uppercase tracking-[0.2em] px-2.5 py-1 block overflow-hidden"
              >
                Progress
              </motion.span>
            )}
          </AnimatePresence>
          {SECONDARY_NAV.map(renderNavLink)}
        </div>

        {/* Review (Collapsible, open by default) */}
        <div className="space-y-1 pt-2 border-t border-border/40">
          {!isCollapsed ? (
            <div>
              <button
                type="button"
                onClick={() => {
                  setIsGrowthOpen((prev) => {
                    const next = !prev;
                    try { localStorage.setItem(STORAGE_GROWTH_OPEN_KEY, String(next)); } catch {}
                    return next;
                  });
                }}
                className="sidebar-section-label sidebar-review-toggle w-full flex items-center justify-between text-[9px] font-extrabold uppercase tracking-[0.2em] px-2.5 py-1 hover:text-foreground"
              >
                <span>Review</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isGrowthOpen ? 'rotate-180' : ''}`} />
              </button>
              <AnimatePresence initial={false}>
                {isGrowthOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.32, ease: SIDEBAR_EASE, opacity: { duration: 0.2 } }}
                    className="overflow-hidden space-y-1 pt-1"
                  >
                    {GROWTH_NAV.map(renderNavLink)}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            GROWTH_NAV.map(renderNavLink)
          )}
        </div>
      </div>

      {/* Bottom Footer Actions */}
      <div className="sidebar-footer relative z-10 shrink-0 space-y-1 border-t border-border/40 px-2 py-3">
        {/* Search */}
        {isCollapsed ? (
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
            <TooltipContent side="right">Search ({shortcutBinding(settings.keyboardBindings, 'commandPalette')})</TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={onOpenSearch}
            className="sidebar-link group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="sidebar-icon relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"><Search className="h-[18px] w-[18px]" strokeWidth={1.9} /></span>
            <span className="relative z-10 min-w-0 flex-1 truncate text-left">Search</span>
            <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-muted/80 border border-border/60 shrink-0">
              {shortcutBinding(settings.keyboardBindings, 'commandPalette')}
            </kbd>
          </button>
        )}


        {/* Settings */}
        {renderNavLink({ href: '/settings', label: 'Settings', icon: Settings })}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Open user profile" className={`flex w-full items-center gap-2 rounded-xl border-t border-border/40 py-2 text-left hover:bg-muted/60 ${isCollapsed ? 'justify-center' : 'px-2'}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-sm font-semibold text-primary">
                {user?.photoURL ? <img src={user.photoURL} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : user?.displayName?.charAt(0).toUpperCase() || <UserRound className="h-4 w-4" />}
              </span>
              {!isCollapsed && <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{user?.displayName || user?.email?.split('@')[0] || 'User'}</span><span className="block truncate text-[10px] text-muted-foreground">Profile & account</span></span>}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="max-w-[min(90vw,280px)]">
            <DropdownMenuLabel className="truncate">{user?.displayName || 'Your account'}{user?.email && <span className="block truncate text-xs font-normal text-muted-foreground">{user.email}</span>}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link href="/settings?category=accountSecurity" onClick={onMobileClose}><UserRound className="mr-2 h-4 w-4" />Account settings</Link></DropdownMenuItem>
            <DropdownMenuItem onClick={() => void signOut()}><LogOut className="mr-2 h-4 w-4" />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar with Continuous Curtain Collapse/Expand Motion */}
      <motion.aside
        initial={false}
        animate={{ width: isCollapsed ? 80 : 232 }}
        transition={{ duration: 0.38, ease: SIDEBAR_EASE }}
        aria-label="Main navigation"
        className="sidebar-shell relative hidden h-full shrink-0 flex-col overflow-visible select-none sticky top-0 z-30 md:flex"
      >
        {sidebarBody}
      </motion.aside>

      {/* Mobile Backdrop & Drawer */}
      <AnimatePresence>
        {isMobileOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onMobileClose}
              className="fixed inset-0 bg-black/60 surface-tint"
            />
            {/* Drawer */}
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={SIDEBAR_SPRING}
              className="sidebar-shell relative z-10 h-full w-72 text-sidebar-foreground"
            >
              {sidebarBody}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
