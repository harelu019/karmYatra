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
  const [location] = useLocation();
  const { goals, addGoal, updateGoal, archiveGoal } = useGoals();
  const { allTasks } = useTasks();
  const [spotlight, setSpotlight] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const [editing, setEditing] = useState<string>();
  const [goalsMenuOpen, setGoalsMenuOpen] = useState(false);
  const [habitsMenuOpen, setHabitsMenuOpen] = useState(false);
  const [habitEditor, setHabitEditor] = useState<{ id: string; value: string } | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const utilityRef = useRef<HTMLDivElement>(null);
  const goalsTriggerRef = useRef<HTMLButtonElement>(null);
  const previousLayoutRef = useRef<HeaderCollapseResult>({ showGoalsInline: false, showHabitsInline: true });
  const goalsPopoverId = useId();
  const habitsPopoverId = useId();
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

  return (
    <>
      <header ref={headerRef} className="app-header sticky top-0 z-20 box-border h-[56px] w-full shrink-0 overflow-x-clip border-b border-border/50 bg-background/80 surface-tint md:h-[64px]">
        <div className="flex h-full min-w-0 items-center justify-between gap-3 px-3 sm:gap-5 sm:px-6">
          {/* Left: Mobile hamburger & uncrushable Page Title */}
          <div ref={leftRef} className="flex min-w-0 shrink items-center gap-1.5 min-[400px]:shrink-0 sm:gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="touch-target-expand md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="flex min-w-0 items-center gap-2 whitespace-nowrap font-serif text-[clamp(1.0625rem,2.4vw,1.5rem)] font-semibold leading-none tracking-tight text-foreground lg:text-[26px]">
              <span data-page-accent-icon className={`flex shrink-0 items-center justify-center rounded-[10px] bg-muted/60 p-1.5 ${headerInfo.color}`}>
                <HeaderIcon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
              </span>
              <span className="truncate min-[400px]:overflow-visible min-[400px]:text-clip">{headerInfo.titleNode ?? headerInfo.title}</span>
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

          {/* Right: Goals overflow, Habits (inline or overflow modal), & Utility Controls */}
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:ml-0 lg:min-w-0 lg:shrink">
            {headerGoals.length > 0 && !showGoalsInline && (
              <Popover open={goalsMenuOpen} onOpenChange={setGoalsMenuOpen}>
                <PopoverTrigger asChild>
                  <button
                    ref={goalsTriggerRef}
                    type="button"
                    aria-label={`Pinned goals (${headerGoals.length})`}
                    aria-expanded={goalsMenuOpen}
                    aria-controls={goalsPopoverId}
                    title="Pinned goals"
                    className="touch-target-expand relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border/70 bg-muted/40 text-primary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-8 sm:w-8"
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
                  <div className="mt-1 max-h-72 space-y-1 overflow-y-auto">
                    {headerGoals.map((goal) => (
                      <button
                        key={goal.id}
                        type="button"
                        onClick={(event) => openGoal(goal.id, event, goalsTriggerRef.current)}
                        aria-haspopup="dialog"
                        className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                          <Target className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{goal.title}</span>
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            )}

            {headerHabits.length > 0 && !showHabitsInline && (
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
                    className="touch-target-expand relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-primary/25 bg-primary/10 text-primary transition-colors hover:border-primary/50 hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-8 sm:w-8"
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
                  <div className="mt-1 max-h-80 space-y-1 overflow-y-auto">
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
                          className="rounded-xl border border-border/50 bg-background/50 p-1.5 transition-colors hover:border-primary/30"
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
                            className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span
                              className={cn(
                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                                active
                                  ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/20'
                                  : 'border-primary/25 bg-primary/10 text-primary',
                              )}
                            >
                              <HabitIcon name={habit.icon} className={cn("h-4 w-4 shrink-0", active ? "text-primary-foreground" : "text-primary")} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-medium text-foreground">{habit.name}</span>
                              <span className="block truncate text-[10px] text-muted-foreground tabular-nums">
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
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground hover:bg-muted"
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
                                  className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-center font-mono text-sm tabular-nums text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                                />
                                <button
                                  type="button"
                                  aria-label={`Increase ${habit.name}`}
                                  onClick={() => setHabitEditor((prev) => prev ? { ...prev, value: String((Number(prev.value) || 0) + step) } : prev)}
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground hover:bg-muted"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setHabitEditor(null)}
                                  className="h-8 rounded-lg border border-border px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  className="h-8 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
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
                </PopoverContent>
              </Popover>
            )}

            {headerHabits.length > 0 && showHabitsInline && (
              <div
                className="flex items-center gap-1.5 py-1"
                aria-label="Habit shortcuts"
              >
                {headerHabits.map((habit) => {
                  const log = historyLogs[habit.id]?.[todayId];
                  const active = log?.status === 'finished' || (log?.status !== 'skipped' && habit.type !== 'checkmark' && (log?.value ?? 0) > 0);
                  const numeric = habit.type !== 'checkmark';
                  const step = habit.type === 'time_based' ? 5 : 1;
                  const unit = habit.type === 'time_based' ? 'minutes' : habit.unit || 'count';
                  const isEditingThis = habitEditor?.id === habit.id;

                  const habitButtonClass = `header-habit-shortcut touch-target-expand group relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border transition-[color,border-color,background-color,transform] duration-[var(--ui-motion-standard)] ease-[var(--ui-motion-ease)] hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-8 sm:w-8 ${active ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90' : 'border-primary/25 bg-primary/10 text-primary hover:border-primary/50 hover:bg-primary/20 dark:border-primary/30 dark:bg-primary/15 dark:text-primary'}`;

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

            <div ref={utilityRef} className="flex shrink-0 items-center gap-1.5">
              <AlertCenter />
              <LateNightNotice />
              <PWAInstallButton />
              <TodayAgenda />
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
