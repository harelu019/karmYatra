import { motion, useReducedMotion } from 'framer-motion';
import { useSettings } from '@/context/SettingsContext';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { LateNightNotice } from './LateNightNotice';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useAuth } from "@/context/AuthContext";
import * as React from 'react';
import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import {
  Menu,
  ChevronRight,
  Timer,
  Plus,
  Wifi,
  WifiOff,
  Clock,
  Sparkles,
  Sun,
  ListChecks,
  CalendarClock,
  CalendarDays,
  LayoutGrid,
  Activity,
  BarChart2,
  Target,
  Orbit,
  ShieldCheck,
  Trophy,
  Archive,
  Settings,
} from 'lucide-react';
import { PWAInstallButton } from '../PWAInstallButton';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useGoals } from '@/hooks/useGoals';
import { useHabits } from '@/hooks/useHabits';
import { HabitIcon } from '@/components/habits/HabitIcon';
import type { HabitDefinition } from '@/types/habits';
import { getLocalTodayId } from '@/utils/localDate';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { isHabitTargetMet } from '@/utils/habitTargets';
import { toast } from '@/lib/toast';
import { TodayAgenda } from './TodayAgenda';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
  onOpenQuickAdd: () => void;
  onExpandSidebar: () => void;
  sidebarCollapsed?: boolean;
}

export function AppHeader({ onOpenMobileMenu, onOpenQuickAdd, onExpandSidebar, sidebarCollapsed = false }: AppHeaderProps) {
  const { todayId } = useActivityDay();
  const { settings } = useSettings();
  const reducedMotion = useReducedMotion() || settings.reduceMotion;
  const [location, setLocation] = useLocation();
  const { isLocalWorkspace } = useAuth();
  const { isOnline, justReconnected } = useOnlineStatus();
  const { goals } = useGoals();
  const {
    allDayHabits,
    segments,
    segmentTemplates,
    dayTemplates,
    historyLogs,
    updateHistoryState,
  } = useHabits();
  const headerHabits = useMemo(() => {
    const byId = new Map<string, HabitDefinition>();
    const byName = new Set<string>();
    const collect = (habit: HabitDefinition) => {
      if (!habit.showInHeader || habit.archivedAt) return;
      const id = habit.id.trim();
      const name = habit.name.trim().normalize('NFKC').toLocaleLowerCase();
      // A habit can be embedded in several schedules/templates. Prefer the
      // canonical id, while also collapsing legacy copies that were assigned
      // fresh ids during normalization.
      if ((id && byId.has(id)) || !name || byName.has(name)) return;
      if (id) byId.set(id, habit);
      byName.add(name);
    };
    allDayHabits.forEach(collect);
    segments.forEach((segment) => segment.habits.forEach(collect));
    segmentTemplates.forEach((template) => template.habits.forEach(collect));
    dayTemplates.forEach((template) => {
      template.allDayHabits?.forEach(collect);
      template.segments.forEach((segment) => segment.habits.forEach(collect));
    });
    return [...byId.values()];
  }, [allDayHabits, segments, segmentTemplates, dayTemplates]);
  const headerGoals = goals.filter((goal) => goal.status === 'active' && goal.showInHeader);

  const markHeaderHabit = async (habit: HabitDefinition) => {
    const today = todayId;
    if (!isScheduledOnDate(habit, new Date(`${today}T00:00:00`))) {
      toast.info(`${habit.name} is not scheduled today`);
      return;
    }
    if (habit.type !== 'checkmark') {
      const previous = historyLogs[habit.id]?.[today]?.value ?? 0;
      const unit = habit.type === 'time_based' ? 'minutes' : habit.unit || 'count';
      const entry = window.prompt(`Enter ${habit.name} (${unit})`, String(previous));
      if (entry === null) return;
      const value = Number(entry);
      if (!Number.isFinite(value) || value < 0) {
        toast.error('Enter a valid non-negative number');
        return;
      }
      await updateHistoryState(habit.id, today, {
        status: isHabitTargetMet(habit, value) ? 'finished' : 'pending',
        value,
      });
      if (isHabitTargetMet(habit, value)) toast.success(`${habit.name} target reached`);
      return;
    }
    const state = historyLogs[habit.id]?.[today] ?? { status: 'pending' as const };
    const next = state.status === 'pending' ? 'finished' : state.status === 'finished' ? 'skipped' : 'pending';
    await updateHistoryState(habit.id, today, { status: next });
    if (next === 'finished') toast.success(`${habit.name} completed`);
  };

  // Route title & icon mapping
  const getPageHeaderInfo = (loc: string) => {
    if (loc === '/') return { title: 'Today', icon: Sun, color: 'text-amber-500' };
    if (loc.startsWith('/tasks')) return { title: 'Tasks List', icon: ListChecks, color: 'text-primary' };
    if (loc.startsWith('/planner')) return { title: 'Planner', icon: CalendarClock, color: 'text-indigo-400' };
    if (loc.startsWith('/habit-templates')) return { title: 'Habits · Templates', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/daily-blocks')) return { title: 'Schedule · Daily Blocks', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/schedule')) return { title: 'Schedule', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/boards')) return { title: 'Matrix', icon: LayoutGrid, color: 'text-emerald-400' };
    if (loc.startsWith('/focus')) return { title: 'Focus', icon: Timer, color: 'text-rose-400' };
    if (loc.startsWith('/habit-tracker')) return { title: 'Habits · Tracker', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/analysis')) return { title: 'Analysis', icon: BarChart2, color: 'text-violet-400' };
    if (loc.startsWith('/kaalchakra')) return { title: 'Kaalchakra', icon: Orbit, color: 'text-amber-500 dark:text-amber-300' };
    if (loc.startsWith('/goals')) return { title: 'Goals', icon: Target, color: 'text-amber-400' };
    if (loc.startsWith('/promises')) return { title: 'Promises', icon: ShieldCheck, color: 'text-blue-400' };
    if (loc.startsWith('/flashback')) return { title: 'Flashback', icon: Sparkles, color: 'text-pink-400' };
    if (loc.startsWith('/trophies')) return { title: 'Trophies', icon: Trophy, color: 'text-yellow-400' };
    if (loc.startsWith('/accomplishments')) return { title: 'Archive', icon: Archive, color: 'text-purple-400' };
    if (loc.startsWith('/settings')) return { title: 'Settings', icon: Settings, color: 'text-muted-foreground' };
    return { title: 'Karmyatra', icon: Sparkles, color: 'text-primary' };
  };

  const headerInfo = getPageHeaderInfo(location);
  const HeaderIcon = headerInfo.icon;

  return (
    <>
      <header className="app-header sticky top-0 z-20 w-full border-b border-border/50 bg-background/80 surface-tint">
        <LateNightNotice />
        <div className="relative flex items-center justify-between h-14 px-3 sm:px-6">
          {/* Left: Mobile hamburger & Page Title */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="md:hidden p-2 rounded-xl text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
            {sidebarCollapsed && <button
              type="button"
              onClick={onExpandSidebar}
              title="Expand sidebar (Press ])"
              aria-label="Expand sidebar"
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/50 text-muted-foreground shadow-sm surface-tint transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:flex"
            >
              <ChevronRight className="h-4 w-4" />
            </button>}
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-foreground flex items-center gap-2">
              <span className={`p-1.5 rounded-xl bg-muted/60 ${headerInfo.color} flex items-center justify-center`}>
                <HeaderIcon className="w-5 h-5" />
              </span>
              <span>{headerInfo.title}</span>
            </h1>
          </div>

          {/* Center: Offline Status & Goals */}
          <div className="absolute left-1/2 flex max-w-[45%] -translate-x-1/2 items-center justify-center gap-2.5">
            {/* Offline Indicator */}
            {(isLocalWorkspace || !isOnline) && (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shadow-sm"
                title={isLocalWorkspace ? "Stored only on this device. Export backups to keep another copy." : "Working offline. Changes will sync when the connection is restored."}
              >
                <WifiOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isLocalWorkspace ? "On-device workspace" : "Offline Mode"}</span>
                <span className="sm:hidden">Offline</span>
              </div>
            )}

            {/* Just Reconnected badge */}
            {!isLocalWorkspace && isOnline && justReconnected && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-sm transition-opacity">
                <Wifi className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Connection restored</span>
                <span className="sm:hidden">Online</span>
              </div>
            )}

            {headerGoals.length > 0 && <div className="hidden max-w-[30vw] items-center gap-1.5 overflow-x-auto [scrollbar-width:none] lg:flex [&::-webkit-scrollbar]:hidden" aria-label="Selected goals">
              {headerGoals.map((goal) => <button key={goal.id} type="button" onClick={() => setLocation(`/goals?goalId=${encodeURIComponent(goal.id)}`)} title={goal.title} className="flex max-w-40 shrink-0 items-center gap-1.5 rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1.5 text-left text-[11px] font-medium text-foreground hover:border-violet-400/55 hover:bg-violet-500/15"><Target className="h-3.5 w-3.5 shrink-0 text-violet-300" /><span className="truncate">{goal.title}</span></button>)}
            </div>}


          </div>

          {/* Right Actions: Quick Add, Install */}
          <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5 pl-2 sm:pl-3">
              {headerHabits.length > 0 && (
                <div className="flex min-w-0 max-w-[18vw] items-center justify-end gap-1 overflow-x-auto py-1 [scrollbar-width:none] sm:max-w-[22vw] lg:max-w-[28vw] lg:gap-1.5 [&::-webkit-scrollbar]:hidden" aria-label="Habit shortcuts">
                  {headerHabits.map((habit) => {
                    const log = historyLogs[habit.id]?.[todayId];
                    const active = log?.status === 'finished' || (log?.status !== 'skipped' && habit.type !== 'checkmark' && (log?.value ?? 0) > 0);
                    return <Tooltip key={habit.id} delayDuration={100}><TooltipTrigger asChild><motion.button type="button" whileTap={reducedMotion ? undefined : { scale: .92 }} onClick={() => { void markHeaderHabit(habit).catch(() => toast.error(`Could not save ${habit.name}. Please try again.`)); }}
                      aria-label={`${habit.name}${active ? ', progress logged' : ', log progress'}`} aria-pressed={active}
                      className={`header-habit-shortcut group relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-[color,border-color,background-color] duration-[420ms] ease-out motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-9 ${active ? 'border-teal-400 bg-teal-400 text-teal-950 hover:bg-teal-300' : 'border-teal-400/25 bg-teal-950 text-teal-400 hover:border-teal-400/60'}`}>
                      <motion.span initial={false} animate={{ scale: active && !reducedMotion ? [1, 1.16, 1] : 1 }} transition={{ duration: reducedMotion ? 0 : .38 }}><HabitIcon name={habit.icon} className="h-4 w-4 shrink-0" /></motion.span>
                    </motion.button></TooltipTrigger><TooltipContent side="bottom" sideOffset={8} className="flex items-center gap-2 rounded-xl font-semibold">{habit.name}{active && <span className="text-[10px] font-medium opacity-75">Progress logged</span>}</TooltipContent></Tooltip>;
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold shadow-md shadow-primary/20 transition-all active:scale-95"
                title="Quick Add Task (@today ~45m #work !1)"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add Task</span>
              </button>

            <PWAInstallButton />
            <TodayAgenda />
          </div>
        </div>

        {headerGoals.length > 0 && <div className="flex justify-center border-t border-border/40 px-3 py-1.5 lg:hidden" aria-label="Selected goals">
          <div className="flex max-w-[90vw] gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {headerGoals.map((goal) => <button key={goal.id} type="button" onClick={() => setLocation(`/goals?goalId=${encodeURIComponent(goal.id)}`)} title={goal.title} className="max-w-36 shrink-0 truncate rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 text-[10px] font-medium text-foreground">{goal.title}</button>)}
          </div>
        </div>}

      </header>


    </>
  );
}
