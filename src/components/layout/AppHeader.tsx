import { LateNightNotice } from './LateNightNotice';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useAuth } from "@/context/AuthContext";
import * as React from 'react';
import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import {
  Menu,
  ChevronRight,
  Play,
  Pause,
  Timer,
  Plus,
  Wifi,
  WifiOff,
  Clock,
  Sparkles,
  Search,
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
import { DayProgressBar } from '../DayProgressBar';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useUntrackedTime } from '@/hooks/useUntrackedTime';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useGoals } from '@/hooks/useGoals';
import { formatDigitalTimer } from '@/utils/focusTime';
import { AssignUntrackedModal } from '../today/AssignUntrackedModal';
import { useHabits } from '@/hooks/useHabits';
import { HabitIcon } from '@/components/habits/HabitIcon';
import type { HabitDefinition } from '@/types/habits';
import { getLocalTodayId } from '@/utils/localDate';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { isHabitTargetMet } from '@/utils/habitTargets';
import { toast } from 'sonner';
import { BackgroundActivityCenter } from '@/components/BackgroundActivityCenter';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
  onOpenQuickAdd: () => void;
  onExpandSidebar: () => void;
  sidebarCollapsed?: boolean;
}

export function AppHeader({ onOpenMobileMenu, onOpenQuickAdd, onExpandSidebar, sidebarCollapsed = false }: AppHeaderProps) {
  const { todayId } = useActivityDay();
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

  // Focus Timer integration
  const timer = useFocusTimer();
  const { activeSession, remainingSeconds, startTimer, pauseTimer, resumeTimer } = timer;
  const isFocusRunning = activeSession?.status === 'running' || activeSession?.status === 'paused';
  const isFocusPaused = activeSession?.status === 'paused';

  // Untracked idle study time
  const {
    untrackedSeconds,
    formattedTime,
    shouldShowAlert,
    dismiss,
    assignToTask,
  } = useUntrackedTime(isFocusRunning);

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);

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

  const handleTimerClick = () => {
    setLocation('/focus');
  };

  const handleTimerToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isFocusRunning) {
      pauseTimer();
    } else if (isFocusPaused) {
      resumeTimer();
    } else {
      startTimer();
    }
  };

  const headerInfo = getPageHeaderInfo(location);
  const HeaderIcon = headerInfo.icon;

  return (
    <>
      <header className="sticky top-0 z-20 w-full border-b border-border/50 bg-background/80 surface-tint">
        <DayProgressBar />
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

          {/* Center: Offline Status & Active Timer Bar */}
          <div className="absolute left-1/2 flex max-w-[45%] -translate-x-1/2 items-center justify-center gap-2.5">
            <BackgroundActivityCenter />
            {/* Offline Indicator */}
            {(isLocalWorkspace || !isOnline) && (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 animate-pulse shadow-sm"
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

            {/* Global Focus Timer Chip (Super Productivity Style) */}
            {activeSession && activeSession.status !== 'idle' && location !== '/focus' && (
              <div
                onClick={handleTimerClick}
                className={`cursor-pointer flex items-center gap-2 px-3 py-1.5 rounded-full border transition-all ${
                  isFocusRunning
                    ? 'bg-primary/10 border-primary/40 text-primary shadow-sm shadow-primary/10'
                    : 'bg-muted/70 border-border/70 text-muted-foreground'
                }`}
                title="Click to view full Focus screen"
              >
                <button
                  type="button"
                  onClick={handleTimerToggle}
                  className="w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center hover:scale-105 transition-transform"
                >
                  {isFocusRunning ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 fill-current ml-0.5" />}
                </button>
                <span className="font-mono text-xs font-bold tabular-nums">
                  {formatDigitalTimer(remainingSeconds)}
                </span>
                {activeSession.taskTitle && (
                  <span className="hidden md:inline text-xs truncate max-w-[140px] text-foreground font-medium">
                    {activeSession.taskTitle}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right Actions: Quick Add, Install */}
          <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5 pl-2 sm:pl-3">
              {headerHabits.length > 0 && (
                <div className="flex min-w-0 max-w-[18vw] items-center justify-end gap-1 overflow-x-auto py-1 [scrollbar-width:none] sm:max-w-[22vw] lg:max-w-[28vw] lg:gap-1.5 [&::-webkit-scrollbar]:hidden" aria-label="Habit shortcuts">
                  {headerHabits.map((habit) => (
                    <button key={habit.id} type="button" onClick={() => { void markHeaderHabit(habit); }} title={habit.name} aria-label={`Mark ${habit.name}`} className={`group flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-[transform,border-color,background-color] duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-9 ${historyLogs[habit.id]?.[todayId]?.status === 'finished' || (habit.type !== 'checkmark' && (historyLogs[habit.id]?.[todayId]?.value ?? 0) > 0) ? 'border-emerald-400/70 bg-emerald-500/30 text-emerald-300 shadow-sm shadow-emerald-500/20' : 'border-teal-400/20 bg-teal-500/5 hover:border-teal-400/45 hover:bg-teal-500/10'}`}>
                      <HabitIcon name={habit.icon} className="h-4 w-4 shrink-0 text-teal-400 transition-transform group-hover:scale-110" />
                    </button>
                  ))}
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
          </div>
        </div>

        {headerGoals.length > 0 && <div className="flex justify-center border-t border-border/40 px-3 py-1.5 lg:hidden" aria-label="Selected goals">
          <div className="flex max-w-[90vw] gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {headerGoals.map((goal) => <button key={goal.id} type="button" onClick={() => setLocation(`/goals?goalId=${encodeURIComponent(goal.id)}`)} title={goal.title} className="max-w-36 shrink-0 truncate rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 text-[10px] font-medium text-foreground">{goal.title}</button>)}
          </div>
        </div>}

        {/* Untracked Time Alert Ribbon (Super Productivity screenshot replica) */}
        {shouldShowAlert && (
          <div className="w-full bg-amber-500/10 dark:bg-amber-950/40 border-t border-b border-amber-500/20 px-3 sm:px-6 py-2 flex items-center justify-between text-xs transition-all">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-medium">
              <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 animate-pulse" />
              <span>
                <strong className="font-mono font-bold">{formattedTime}</strong> – You have not been tracking time
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-amber-600 dark:bg-amber-500 text-white font-bold hover:bg-amber-700 transition-colors shadow-sm"
              >
                Add to Task
              </button>
              <button
                type="button"
                onClick={dismiss}
                className="px-2.5 py-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Untracked Time Assignment Modal */}
      <AssignUntrackedModal
        isOpen={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        untrackedSeconds={untrackedSeconds}
        onAssign={assignToTask}
      />

    </>
  );
}
