import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LateNightNotice } from './LateNightNotice';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { FocusLabel } from '@/components/FocusLabel';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation } from 'wouter';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';
import { cn } from '@/lib/utils';
import { resolveHeaderCollapseLayout, type HeaderCollapseResult } from '@/utils/headerLayoutPolicy';
import {
  Menu,
  Timer,
  Sparkles,
  Sun,
  ListChecks,
  CalendarClock,
  CalendarDays,
  LayoutGrid,
  Activity,
  BarChart2,
  Target,
  ShieldCheck,
  Trophy,
  Archive,
  Settings,
  Minus,
  Plus,
  MoreHorizontal,
  ChevronRight,
} from 'lucide-react';
import { PWAInstallButton } from '../PWAInstallButton';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import React from 'react';
const GoalSpotlight = React.lazy(() => import('@/components/goals/GoalSpotlight').then(m => ({ default: m.GoalSpotlight })));
const GoalEditModal = React.lazy(() => import('@/components/GoalEditModal').then(m => ({ default: m.GoalEditModal })));
import { useTasks } from '@/hooks/useTasks';
import { useGoals } from '@/hooks/useGoals';
import { useHabits } from '@/hooks/useHabits';
import { HabitIcon } from '@/components/habits/HabitIcon';
import type { HabitDefinition } from '@/types/habits';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { isHabitTargetMet } from '@/utils/habitTargets';
import { toast } from '@/lib/toast';
import { AlertCenter } from '@/components/alerts/AlertCenter';
import { TodayAgenda } from './TodayAgenda';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
}

export function AppHeader({ onOpenMobileMenu }: AppHeaderProps) {
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const [location, setLocation] = useLocation();
  const { goals, addGoal, updateGoal, archiveGoal } = useGoals();
  const { allTasks } = useTasks();
  const [spotlight, setSpotlight] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const [editing, setEditing] = useState<string>();
  const [goalsMenuOpen, setGoalsMenuOpen] = useState(false);
  const [habitsMenuOpen, setHabitsMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [habitEditor, setHabitEditor] = useState<{ id: string; value: string } | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const utilityRef = useRef<HTMLDivElement>(null);
  const goalsTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const previousLayoutRef = useRef<HeaderCollapseResult>({ showGoalsInline: false, showHabitsInline: true });
  const goalsPopoverId = useId();
  const habitsPopoverId = useId();
  const mobilePopoverId = useId();
  const [layoutMetrics, setLayoutMetrics] = useState<{ headerWidth: number; leftWidth: number; utilityWidth: number }>({
    headerWidth: 1280,
    leftWidth: 200,
    utilityWidth: 160,
  });
  const renderedSpotlight = useExitRetainedValue(spotlight);
  const activeGoal = goals.find(goal => goal.id === renderedSpotlight?.id);
  const editingGoal = goals.find(goal => goal.id === editing);
  const openGoal = (id: string, event: MouseEvent<HTMLButtonElement>, fallbackAnchor?: HTMLButtonElement | null) => {
    setGoalsMenuOpen(false);
    setMobileMenuOpen(false);
    setSpotlight({ id, anchor: fallbackAnchor ?? event.currentTarget });
  };
  const {
    savedHabits,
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
    savedHabits.forEach(collect);
    return [...byId.values()];
  }, [savedHabits]);
  const headerGoals = goals.filter((goal) => goal.status === 'active' && goal.showInHeader);

  // Mirror AppSidebar's ResizeObserver sync so --navigation-header-height tracks exact
  // rendered header height under browser zoom, DPI scaling, or minimum-font overrides.
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const frame = header.closest('.connected-navigation') as HTMLElement | null;
    const measure = () => {
      if (frame) {
        const renderedHeight = Math.round(header.offsetHeight);
        if (renderedHeight > 0) {
          const nextValue = `${renderedHeight}px`;
          if (frame.style.getPropertyValue('--navigation-header-height') !== nextValue) {
            frame.style.setProperty('--navigation-header-height', nextValue);
          }
        }
      }
      setLayoutMetrics((prev) => {
        const next = {
          headerWidth: header.clientWidth,
          leftWidth: leftRef.current?.scrollWidth ?? 200,
          utilityWidth: utilityRef.current?.offsetWidth ?? 160,
        };
        if (
          prev.headerWidth === next.headerWidth
          && prev.leftWidth === next.leftWidth
          && prev.utilityWidth === next.utilityWidth
        ) {
          return prev;
        }
        return next;
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    if (leftRef.current) observer.observe(leftRef.current);
    if (utilityRef.current) observer.observe(utilityRef.current);
    return () => observer.disconnect();
  }, [location, headerGoals.length, headerHabits.length]);

  // Decide inline vs compact popover deterministically with hysteresis to prevent edge flicker.
  const { showGoalsInline, showHabitsInline } = useMemo(() => {
    const next = resolveHeaderCollapseLayout({
      headerWidth: layoutMetrics.headerWidth,
      unshrunkTitleWidth: layoutMetrics.leftWidth,
      utilityWidth: layoutMetrics.utilityWidth,
      habitCount: headerHabits.length,
      goalTitles: headerGoals.map((goal) => goal.title),
      previous: previousLayoutRef.current,
    });
    previousLayoutRef.current = next;
    return next;
  }, [headerGoals, headerHabits.length, layoutMetrics]);

  // Close compact popovers if layout expands back to inline chips/icons.
  useEffect(() => {
    if (showGoalsInline && goalsMenuOpen) setGoalsMenuOpen(false);
  }, [goalsMenuOpen, showGoalsInline]);
  useEffect(() => {
    if (showHabitsInline && habitsMenuOpen) setHabitsMenuOpen(false);
  }, [habitsMenuOpen, showHabitsInline]);

  const saveNumericHeaderHabit = async (habit: HabitDefinition, rawValue: string, triggerElement?: Element | null) => {
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value < 0) {
      toast.error('Enter a valid non-negative number');
      return;
    }
    try {
      const met = isHabitTargetMet(habit, value);
      if (met) {
        if (triggerElement) fireConfettiAtElement(triggerElement);
        playCompletionChime();
      }
      await updateHistoryState(habit.id, todayId, {
        status: met ? 'finished' : 'pending',
        value,
      });
      setHabitEditor(null);
      if (met) toast.success(`${habit.name} target reached`);
    } catch {
      toast.error(`Could not save ${habit.name}. Please try again.`);
    }
  };

  const markCheckmarkHabit = async (habit: HabitDefinition, triggerElement?: Element | null) => {
    const today = todayId;
    if (!isScheduledOnDate(habit, new Date(`${today}T00:00:00`))) {
      toast.info(`${habit.name} is not scheduled today`);
      return;
    }
    const state = historyLogs[habit.id]?.[today] ?? { status: 'pending' as const };
    const next = state.status === 'pending' ? 'finished' : state.status === 'finished' ? 'skipped' : 'pending';
    if (next === 'finished') {
      if (triggerElement) fireConfettiAtElement(triggerElement);
      playCompletionChime();
    }
    await updateHistoryState(habit.id, today, { status: next });
    if (next === 'finished') toast.success(`${habit.name} completed`);
  };

  // Route title & icon mapping
  const getPageHeaderInfo = (loc: string): { title: string; titleNode?: React.ReactNode; icon: any; color: string } => {
    if (loc === '/') return { title: 'Today', icon: Sun, color: 'text-amber-600 dark:text-amber-400' };
    if (loc.startsWith('/tasks')) return { title: 'Tasks List', icon: ListChecks, color: 'text-primary' };
    if (loc.startsWith('/planner')) return { title: 'Planner', icon: CalendarClock, color: 'text-indigo-400' };
    if (loc.startsWith('/habit-templates')) return { title: 'Habits · Templates', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/daily-blocks')) return { title: 'Schedule · Daily Blocks', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/schedule')) return { title: 'Schedule', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/boards')) return { title: 'Matrix', icon: LayoutGrid, color: 'text-emerald-400' };
    if (loc.startsWith('/focus')) return { title: 'Focus', titleNode: <FocusLabel />, icon: Timer, color: 'text-rose-400' };
    if (loc.startsWith('/habit-tracker')) return { title: 'Habits · Tracker', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/analysis')) return { title: 'Analysis', icon: BarChart2, color: 'text-violet-400' };
    if (loc.startsWith('/goal-calendar')) return { title: 'Goal Calendar', icon: Target, color: 'text-amber-600 dark:text-amber-400' };
    if (loc.startsWith('/goals')) return { title: 'Goals', icon: Target, color: 'text-amber-600 dark:text-amber-400' };
    if (loc.startsWith('/promises')) return { title: 'Promises', icon: ShieldCheck, color: 'text-blue-400' };
    if (loc.startsWith('/flashback')) return { title: 'Flashback', icon: Sparkles, color: 'text-pink-400' };
    if (loc.startsWith('/trophies')) return { title: 'Trophies', icon: Trophy, color: 'text-amber-600 dark:text-amber-400' };
    if (loc.startsWith('/accomplishments')) return { title: 'Archive', icon: Archive, color: 'text-purple-400' };
    if (loc.startsWith('/settings')) return { title: 'Settings', icon: Settings, color: 'text-sky-500 dark:text-sky-300' };
    return { title: 'karmyatra.', icon: Sparkles, color: 'text-primary' };
  };

  const headerInfo = getPageHeaderInfo(location);
  const HeaderIcon = headerInfo.icon;
  const mobilePinnedCount = headerGoals.length + headerHabits.length;

  // Shared list bodies reused by both desktop overflow popovers and the compact mobile menu.
  const renderGoalMenuItems = (fallbackAnchor: HTMLButtonElement | null) => (
    <div className="mt-0.5 max-h-52 space-y-0.5 overflow-y-auto sm:mt-1 sm:max-h-60 sm:space-y-1">
      {headerGoals.map((goal) => (
        <button
          key={goal.id}
          type="button"
          onClick={(event) => openGoal(goal.id, event, fallbackAnchor)}
          aria-haspopup="dialog"
          className="flex min-h-8 w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[11.5px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-9 sm:gap-2.5 sm:px-2 sm:py-1.5 sm:text-xs"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/10 text-primary sm:h-6 sm:w-6 sm:rounded-lg">
            <Target className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate">{goal.title}</span>
        </button>
      ))}
    </div>
  );

  const renderHabitMenuItems = () => (
    <div className="mt-0.5 max-h-56 space-y-0.5 overflow-y-auto sm:mt-1 sm:max-h-64 sm:space-y-1">
      {headerHabits.map((habit) => {
        const log = historyLogs[habit.id]?.[todayId];
        const active = log?.status === 'finished' || (log?.status !== 'skipped' && habit.type !== 'checkmark' && (log?.value ?? 0) > 0);
        const numeric = habit.type !== 'checkmark';
        const step = habit.type === 'time_based' ? 5 : 1;
        const unit = habit.type === 'time_based' ? 'minutes' : habit.unit || 'count';
        const isEditingThis = habitEditor?.id === habit.id;

        return (
          <div
            key={habit.id}
            className="rounded-lg border border-border/50 bg-background/50 p-1 transition-colors hover:border-primary/30 sm:rounded-xl sm:p-1.5"
          >
            <button
              type="button"
              data-habit-shortcut-id={habit.id}
              aria-pressed={active}
              onClick={(event) => {
                if (numeric) {
                  if (isEditingThis) {
                    setHabitEditor(null);
                    return;
                  }
                  if (!isScheduledOnDate(habit, new Date(`${todayId}T00:00:00`))) {
                    toast.info(`${habit.name} is not scheduled today`);
                    return;
                  }
                  setHabitEditor({ id: habit.id, value: String(log?.value ?? 0) });
                  return;
                }
                void markCheckmarkHabit(habit, event.currentTarget).catch(() =>
                  toast.error(`Could not save ${habit.name}. Please try again.`),
                );
              }}
              className="flex min-h-8 w-full items-center gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-9 sm:rounded-lg sm:px-1.5 sm:py-1"
            >
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors sm:h-7 sm:w-7 sm:rounded-lg',
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/20'
                    : 'border-primary/25 bg-primary/10 text-primary',
                )}
              >
                <HabitIcon name={habit.icon} className={cn("h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5", active ? "text-primary-foreground" : "text-primary")} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] font-medium leading-tight text-foreground sm:text-xs">{habit.name}</span>
                <span className="block truncate text-[9.5px] leading-tight text-muted-foreground tabular-nums sm:text-[10px]">
                  {numeric
                    ? active
                      ? `${log?.value ?? 0} ${unit} logged`
                      : `Tap to log ${unit}`
                    : log?.status === 'finished'
                      ? 'Completed'
                      : log?.status === 'skipped'
                        ? 'Skipped'
                        : 'Tap to complete'}
                </span>
              </span>
            </button>

            {numeric && isEditingThis && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (habitEditor) {
                    const triggerBtn = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                      `button[data-habit-shortcut-id="${habit.id}"]`,
                    );
                    void saveNumericHeaderHabit(habit, habitEditor.value, triggerBtn);
                  }
                }}
                className="mt-2 space-y-2 border-t border-border/50 px-1.5 pt-2"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Decrease ${habit.name}`}
                    onClick={() => setHabitEditor((prev) => prev ? { ...prev, value: String(Math.max(0, (Number(prev.value) || 0) - step)) } : prev)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground hover:bg-muted"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    autoFocus
                    value={habitEditor?.value ?? '0'}
                    onChange={(event) => setHabitEditor((prev) => prev ? { ...prev, value: event.target.value } : prev)}
                    aria-label={`${habit.name} (${unit})`}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-center font-mono text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  <button
                    type="button"
                    aria-label={`Increase ${habit.name}`}
                    onClick={() => setHabitEditor((prev) => prev ? { ...prev, value: String((Number(prev.value) || 0) + step) } : prev)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground hover:bg-muted"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHabitEditor(null)}
                    className="h-7 rounded-lg border border-border px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-7 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      <header ref={headerRef} className="app-header sticky top-0 z-20 box-border h-[56px] w-full shrink-0 overflow-x-clip border-b border-border/50 bg-background/80 surface-tint md:h-[64px]">
        <div className="flex h-full min-w-0 items-center justify-between gap-2 px-2.5 sm:gap-5 sm:px-6">
          {/* Left: Mobile hamburger & uncrushable Page Title */}
          <div ref={leftRef} className="flex min-w-0 shrink items-center gap-1.5 sm:shrink-0 sm:gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="touch-target-expand md:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Menu className="h-[18px] w-[18px]" />
            </button>
            <h1 className="flex min-w-0 items-center gap-1.5 whitespace-nowrap font-serif text-[1.0625rem] font-semibold leading-none tracking-tight text-foreground sm:gap-2 sm:text-[clamp(1.25rem,2.4vw,1.5rem)] lg:text-[26px]">
              <span data-page-accent-icon className={`flex shrink-0 items-center justify-center rounded-[9px] bg-muted/60 p-1 sm:rounded-[10px] sm:p-1.5 ${headerInfo.color}`}>
                <HeaderIcon className="h-3.5 w-3.5 sm:h-[18px] sm:w-[18px]" />
              </span>
              <span className="truncate">{headerInfo.titleNode ?? headerInfo.title}</span>
            </h1>
          </div>

          {/* Center: Goals share available space when room allows without crowding */}
          <div className="hidden min-w-0 flex-auto items-center justify-center px-2 lg:flex">
            {headerGoals.length > 0 && showGoalsInline && (
              <div
                className="flex max-w-full items-center gap-1.5 py-1"
                aria-label="Selected goals"
              >
                {headerGoals.map((goal) => (
                  <button
                    key={goal.id}
                    type="button"
                    onClick={(event) => openGoal(goal.id, event)}
                    aria-haspopup="dialog"
                    title={goal.title}
                    className="flex h-8 max-w-44 shrink-0 items-center gap-1.5 rounded-lg border border-border/70 bg-card/65 px-2.5 text-left text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-primary/10"
                  >
                    <Target className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="truncate">{goal.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Desktop goals/habits/utility cluster; compact mobile cluster with overflow popover */}
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:ml-0 lg:min-w-0 lg:shrink">
            {headerGoals.length > 0 && !showGoalsInline && (
              <div className="hidden sm:block">
                <Popover open={goalsMenuOpen} onOpenChange={setGoalsMenuOpen}>
                  <PopoverTrigger asChild>
                    <button
                      ref={goalsTriggerRef}
                      type="button"
                      aria-label={`Pinned goals (${headerGoals.length})`}
                      aria-expanded={goalsMenuOpen}
                      aria-controls={goalsPopoverId}
                      title="Pinned goals"
                      className="touch-target-expand relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border/70 bg-muted/40 text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <Target className="h-4 w-4" />
                      {headerGoals.length > 1 && (
                        <span className="absolute right-0.5 top-0.5 min-w-3.5 rounded-md bg-primary px-1 text-center text-[9px] font-bold leading-3.5 tabular-nums text-primary-foreground shadow-sm">
                          {headerGoals.length}
                        </span>
                      )}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent id={goalsPopoverId} align="end" className="w-72 max-w-[calc(100vw-1.5rem)] p-2">
                    <div className="flex items-center justify-between px-2 py-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Pinned goals
                      </p>
                      <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                        {headerGoals.length}
                      </span>
                    </div>
                    {renderGoalMenuItems(goalsTriggerRef.current)}
                  </PopoverContent>
                </Popover>
              </div>
            )}

            {headerHabits.length > 0 && !showHabitsInline && (
              <div className="hidden sm:block">
                <Popover
                  open={habitsMenuOpen}
                  onOpenChange={(open) => {
                    setHabitsMenuOpen(open);
                    if (!open) setHabitEditor(null);
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Pinned habits (${headerHabits.length})`}
                      aria-expanded={habitsMenuOpen}
                      aria-controls={habitsPopoverId}
                      title="Pinned habits"
                      className="touch-target-expand relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-primary/25 bg-primary/10 text-primary transition-colors hover:border-primary/50 hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <Activity className="h-4 w-4" />
                      {headerHabits.length > 1 && (
                        <span className="absolute right-0.5 top-0.5 min-w-3.5 rounded-md bg-primary px-1 text-center text-[9px] font-bold leading-3.5 tabular-nums text-primary-foreground shadow-sm">
                          {headerHabits.length}
                        </span>
                      )}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    id={habitsPopoverId}
                    align="end"
                    onEscapeKeyDown={(event) => {
                      // Close the nested numeric editor before dismissing the entire habits popover.
                      if (habitEditor) {
                        event.preventDefault();
                        event.stopPropagation();
                        setHabitEditor(null);
                      }
                    }}
                    className="w-80 max-w-[calc(100vw-1.5rem)] p-2"
                  >
                    <div className="flex items-center justify-between px-2 py-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Pinned habits
                      </p>
                      <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                        {headerHabits.length}
                      </span>
                    </div>
                    {renderHabitMenuItems()}
                  </PopoverContent>
                </Popover>
              </div>
            )}

            {headerHabits.length > 0 && showHabitsInline && (
              <div
                className="hidden items-center gap-1.5 py-1 sm:flex"
                aria-label="Habit shortcuts"
              >
                {headerHabits.map((habit) => {
                  const log = historyLogs[habit.id]?.[todayId];
                  const active = log?.status === 'finished' || (log?.status !== 'skipped' && habit.type !== 'checkmark' && (log?.value ?? 0) > 0);
                  const numeric = habit.type !== 'checkmark';
                  const step = habit.type === 'time_based' ? 5 : 1;
                  const unit = habit.type === 'time_based' ? 'minutes' : habit.unit || 'count';
                  const isEditingThis = habitEditor?.id === habit.id;

                  const habitButtonClass = `header-habit-shortcut touch-target-expand group relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border transition-[color,border-color,background-color,transform] duration-[var(--ui-motion-standard)] ease-[var(--ui-motion-ease)] hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${active ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90' : 'border-primary/25 bg-primary/10 text-primary hover:border-primary/50 hover:bg-primary/20 dark:border-primary/30 dark:bg-primary/15 dark:text-primary'}`;

                  if (numeric) {
                    return (
                      <Popover
                        key={habit.id}
                        open={isEditingThis}
                        onOpenChange={(open) => {
                          if (!open) {
                            setHabitEditor(null);
                            return;
                          }
                          if (!isScheduledOnDate(habit, new Date(`${todayId}T00:00:00`))) {
                            toast.info(`${habit.name} is not scheduled today`);
                            return;
                          }
                          setHabitEditor({ id: habit.id, value: String(log?.value ?? 0) });
                        }}
                      >
                        <Tooltip delayDuration={100}>
                          <TooltipTrigger asChild>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                data-habit-shortcut-id={habit.id}
                                aria-label={`${habit.name}${active ? ', progress logged' : ', log progress'}`}
                                aria-pressed={active}
                                className={habitButtonClass}
                              >
                                <HabitIcon name={habit.icon} className={cn("h-4 w-4 shrink-0", active && "text-primary-foreground")} />
                              </button>
                            </PopoverTrigger>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" sideOffset={8} className="max-w-64 rounded-xl">
                            <span className="font-semibold">{habit.name}</span>
                            {active && <span className="ml-2 text-[10px] opacity-75 tabular-nums">{log?.value ?? 0} {unit}</span>}
                            {habit.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed">{habit.notes}</p>}
                          </TooltipContent>
                        </Tooltip>
                        <PopoverContent align="end" className="w-64 p-3.5">
                          <form
                            onSubmit={(event) => {
                              event.preventDefault();
                              if (habitEditor) {
                                const triggerBtn = document.querySelector<HTMLButtonElement>(`button[data-habit-shortcut-id="${habit.id}"]`);
                                void saveNumericHeaderHabit(habit, habitEditor.value, triggerBtn);
                              }
                            }}
                            className="space-y-3"
                          >
                            <div>
                              <p className="text-sm font-semibold text-foreground">{habit.name}</p>
                              <p className="text-xs text-muted-foreground">Log today&apos;s {unit}</p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`Decrease ${habit.name}`}
                                onClick={() => setHabitEditor((prev) => prev ? { ...prev, value: String(Math.max(0, (Number(prev.value) || 0) - step)) } : prev)}
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground hover:bg-muted"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                autoFocus
                                value={habitEditor?.value ?? '0'}
                                onChange={(event) => setHabitEditor((prev) => prev ? { ...prev, value: event.target.value } : prev)}
                                aria-label={`${habit.name} (${unit})`}
                                className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-center font-mono text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                              />
                              <button
                                type="button"
                                aria-label={`Increase ${habit.name}`}
                                onClick={() => setHabitEditor((prev) => prev ? { ...prev, value: String((Number(prev.value) || 0) + step) } : prev)}
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground hover:bg-muted"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setHabitEditor(null)}
                                className="h-9 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-95"
                              >
                                Save
                              </button>
                            </div>
                          </form>
                        </PopoverContent>
                      </Popover>
                    );
                  }

                  return (
                    <Tooltip key={habit.id} delayDuration={100}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          data-habit-shortcut-id={habit.id}
                          onClick={(event) => { void markCheckmarkHabit(habit, event.currentTarget).catch(() => toast.error(`Could not save ${habit.name}. Please try again.`)); }}
                          aria-label={`${habit.name}${active ? ', progress logged' : ', log progress'}`}
                          aria-pressed={active}
                          className={habitButtonClass}
                        >
                          <HabitIcon name={habit.icon} className={cn("h-4 w-4 shrink-0", active && "text-primary-foreground")} />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" sideOffset={8} className="max-w-64 rounded-xl">
                        <span className="font-semibold">{habit.name}</span>
                        {active && <span className="ml-2 text-[10px] opacity-75">Progress logged</span>}
                        {habit.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed">{habit.notes}</p>}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            )}

            {(headerHabits.length > 0 || (headerGoals.length > 0 && !showGoalsInline)) && (
              <span aria-hidden="true" className="mx-1 hidden h-5 w-px shrink-0 bg-border/60 sm:block" />
            )}

            <div ref={utilityRef} className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <AlertCenter />
              <div className="hidden sm:flex sm:items-center sm:gap-1.5">
                <LateNightNotice />
                <PWAInstallButton />
                <TodayAgenda />
              </div>
              {/* Compact mobile overflow menu keeps every pinned goal/habit & utility control accessible without crowding page titles */}
              <div className="sm:hidden">
                <Popover
                  open={mobileMenuOpen}
                  onOpenChange={(open) => {
                    setMobileMenuOpen(open);
                    if (!open) setHabitEditor(null);
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      ref={mobileMenuTriggerRef}
                      type="button"
                      aria-label={mobilePinnedCount > 0 ? `Header tools and ${mobilePinnedCount} pinned items` : 'More header tools'}
                      aria-expanded={mobileMenuOpen}
                      aria-controls={mobilePopoverId}
                      data-mobile-header-menu
                      className="touch-target-expand relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-border/70 bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                      {mobilePinnedCount > 0 && (
                        <span className="absolute -right-0.5 -top-0.5 min-w-3.5 rounded-md bg-primary px-1 text-center text-[8.5px] font-bold leading-3.5 tabular-nums text-primary-foreground shadow-sm">
                          {mobilePinnedCount}
                        </span>
                      )}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    id={mobilePopoverId}
                    align="end"
                    onEscapeKeyDown={(event) => {
                      if (habitEditor) {
                        event.preventDefault();
                        event.stopPropagation();
                        setHabitEditor(null);
                      }
                    }}
                    className="w-[min(calc(100vw-1rem),18rem)] space-y-2 p-2"
                  >
                    {headerGoals.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between px-1 pb-0.5">
                          <p className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">Pinned goals</p>
                          <span className="text-[9.5px] tabular-nums text-muted-foreground">{headerGoals.length}</span>
                        </div>
                        {renderGoalMenuItems(mobileMenuTriggerRef.current)}
                      </div>
                    )}
                    {headerHabits.length > 0 && (
                      <div className={headerGoals.length > 0 ? 'border-t border-border/50 pt-1.5' : undefined}>
                        <div className="flex items-center justify-between px-1 pb-0.5">
                          <p className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">Pinned habits</p>
                          <span className="text-[9.5px] tabular-nums text-muted-foreground">{headerHabits.length}</span>
                        </div>
                        {renderHabitMenuItems()}
                      </div>
                    )}
                    <div className={(headerGoals.length > 0 || headerHabits.length > 0) ? 'space-y-1 border-t border-border/50 pt-1.5' : 'space-y-1'}>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          setLocation('/schedule');
                        }}
                        className="flex min-h-8 w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[11.5px] font-medium text-foreground hover:bg-muted"
                      >
                        <CalendarDays className="h-3.5 w-3.5 text-sky-400" />
                        <span className="flex-1">Today’s agenda</span>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 px-1 pt-0.5 empty:hidden">
                        <LateNightNotice />
                        <PWAInstallButton />
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>
        </div>
      </header>
      {renderedSpotlight && activeGoal && (
        <React.Suspense fallback={null}>
          <GoalSpotlight key={activeGoal.id} goal={activeGoal} goals={goals} tasks={allTasks} anchor={renderedSpotlight.anchor} open={Boolean(spotlight)}
            onClose={() => setSpotlight(undefined)} onEdit={goal => setEditing(goal.id)} onStatus={(goal, status) => updateGoal(goal.id, { status })} />
        </React.Suspense>
      )}
      {Boolean(editingGoal) && (
        <React.Suspense fallback={null}>
          <GoalEditModal isOpen={Boolean(editingGoal)} goal={editingGoal} allGoals={goals} onSave={async goal => { await addGoal(goal); }}
            onUpdate={updateGoal} onArchive={archiveGoal} onClose={() => setEditing(undefined)} />
        </React.Suspense>
      )}
    </>
  );
}
