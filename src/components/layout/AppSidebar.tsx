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
  ShieldCheck,
  Sparkles,
  Trophy,
  Archive,
  Search,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronDown,
  X,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useAuth } from '@/context/AuthContext';
import { isTypingTarget, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const STORAGE_COLLAPSED_KEY = 'lumina_sidebar_collapsed';
const STORAGE_GROWTH_OPEN_KEY = 'lumina_sidebar_growth_open';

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
  '/goals': () => import('@/pages/goals'),
  '/promises': () => import('@/pages/promises'),
  '/flashback': () => import('@/pages/flashback'),
  '/trophies': () => import('@/pages/trophies'),
  '/accomplishments': () => import('@/pages/accomplishments'),
  '/tasks': () => import('@/pages/tasks'),
  '/guide': () => import('@/pages/guide'),
};

export const preloadRoute = (href: string) => {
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
    { href: '/boards', label: 'Matrix', icon: LayoutGrid },
    { href: '/focus', label: 'Focus', icon: Timer },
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
    { href: '/trophies', label: 'Trophies', icon: Trophy },
  ];

  const renderNavLink = (item: { href: string; label: string; icon: any; badge?: number; badgeColor?: string }) => {
    const isActive = location === item.href || (item.href !== '/' && location.startsWith(item.href));
    const Icon = item.icon;

    const content = (
      <Link
        href={item.href}
        aria-current={isActive ? 'page' : undefined}
        onMouseEnter={() => preloadRoute(item.href)}
        onFocus={() => preloadRoute(item.href)}
        onClick={onMobileClose}
        className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 text-base font-semibold transition-[color,background-color,box-shadow] duration-200 ${
          isActive
            ? 'text-primary font-bold shadow-xs shadow-primary/5'
            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
        } ${isCollapsed ? `justify-center px-2 ${isActive ? 'bg-primary/15' : ''}` : ''}`}
      >
        {isActive && !isCollapsed && (
          <motion.span
            layoutId="lumina-sidebar-active"
            aria-hidden="true"
            className="absolute inset-0 z-0 rounded-xl bg-primary/15"
            transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }}
          />
        )}
        <Icon className={`relative z-10 h-[19px] w-[19px] shrink-0 transition-transform group-hover:scale-110 ${isActive ? 'text-primary' : ''}`} />

        <AnimatePresence initial={false}>
          {!isCollapsed && (
            <motion.span
              initial={{ opacity: 0, width: 0 }}
              animate={{ opacity: 1, width: 'auto' }}
              exit={{ opacity: 0, width: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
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
              className={`relative z-10 px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${item.badgeColor}`}
            >
              {item.badge}
            </motion.span>
          )}
        </AnimatePresence>

        {/* Active Pill Indicator for collapsed state */}
        {isCollapsed && isActive && (
          <span className="absolute left-0 w-1 h-5 rounded-r-full bg-primary" />
        )}
      </Link>
    );

    if (isCollapsed) {
      return (
        <Tooltip key={item.href} delayDuration={150}>
          <TooltipTrigger asChild>{content}</TooltipTrigger>
          <TooltipContent side="right" className="font-semibold text-xs flex items-center gap-2">
            {item.label}
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-primary/20 text-primary text-[10px]">
                {item.badge}
              </span>
            )}
          </TooltipContent>
        </Tooltip>
      );
    }

    return <div key={item.href}>{content}</div>;
  };

  const sidebarBody = (
      <div className="flex h-full flex-col overflow-hidden bg-sidebar/25 text-sidebar-foreground select-none backdrop-blur-3xl backdrop-saturate-150 transition-[background-color,backdrop-filter] duration-500 ease-out">
      {/* Brand Header */}
      <div className="flex min-h-14 items-center justify-between p-3.5 border-b border-border/50 shrink-0">
        <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
          <div className="w-8 h-8 rounded-xl bg-primary flex items-center justify-center text-primary-foreground shadow-md shadow-primary/25 shrink-0 hover:scale-105 transition-transform">
            <svg width="18" height="18" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M11 1.5 L12.8 8 L19.5 6.5 L14.8 11.2 L17.8 18 L11.5 14.8 L8 20 L7.7 13 L1 12.8 L6.2 8.8 L3.8 2.5 L9.8 6.2 Z"
                fill="currentColor"
              />
            </svg>
          </div>
          <AnimatePresence initial={false}>
            {!isCollapsed && (
              <motion.div
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: 'auto' }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="flex min-w-0 items-center overflow-visible whitespace-nowrap"
              >
                <span className="bg-gradient-to-br from-amber-200 via-orange-300 to-rose-400 bg-clip-text font-serif text-[20px] font-black tracking-[0.015em] leading-none text-transparent [text-shadow:0_1px_0_rgba(255,255,255,0.12),0_2px_8px_rgba(249,115,22,0.3)] dark:from-amber-100 dark:via-orange-300 dark:to-rose-400">Karmyatra</span>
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
          className="md:hidden p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/70"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Scroll Area */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {/* Work */}
        <div className="space-y-1">
          <AnimatePresence initial={false}>
            {!isCollapsed && (
              <motion.span
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80 px-2 py-1 block overflow-hidden"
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
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80 px-2 py-1 block overflow-hidden"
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
                className="w-full flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80 px-2 py-1 hover:text-foreground transition-colors"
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
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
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
      <div className="shrink-0 space-y-1 border-t border-sidebar-border px-3 py-3">
        {/* Search */}
        {isCollapsed ? (
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenSearch}
                className="w-full flex items-center justify-center p-2 rounded-xl text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Search (Ctrl+K)</TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex min-h-11 w-full items-center justify-between rounded-xl px-2.5 py-2 text-sm font-medium text-muted-foreground transition-[color,background-color] duration-200 hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center gap-3 overflow-hidden">
              <Search className="h-[19px] w-[19px] shrink-0" />
              <span className="truncate">Search</span>
            </div>
            <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-muted/80 border border-border/60 shrink-0">
              Ctrl K
            </kbd>
          </button>
        )}

        {/* Settings */}
        {renderNavLink({ href: '/settings', label: 'Settings', icon: Settings })}

        {/* User Info & Logout */}
        <div className={`pt-2 border-t border-border/40 flex items-center ${isCollapsed ? 'justify-center' : 'justify-between px-2'} py-1`}>
          {!isCollapsed && (
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                {user?.displayName ? user.displayName.charAt(0).toUpperCase() : 'U'}
              </div>
              <span className="text-xs font-medium text-foreground truncate max-w-[110px]">
                {user?.displayName || user?.email?.split('@')[0] || 'User'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => signOut()}
            title="Sign out"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar with Continuous Curtain Collapse/Expand Motion */}
      <motion.aside
        initial={false}
        animate={{ width: isCollapsed ? 64 : 232 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="relative hidden h-full shrink-0 flex-col overflow-visible border-r-2 border-sidebar-border/80 bg-sidebar/25 backdrop-blur-3xl backdrop-saturate-150 select-none sticky top-0 z-30 transition-[background-color,backdrop-filter,border-color] duration-500 ease-out md:flex"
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
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            {/* Drawer */}
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 350, damping: 35 }}
              className="relative z-10 h-full w-72 border-r-2 border-sidebar-border bg-sidebar text-sidebar-foreground shadow-2xl"
            >
              {sidebarBody}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
