import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LateNightNotice } from './LateNightNotice';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { FocusLabel } from '@/components/FocusLabel';
import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation } from 'wouter';
import { fireConfettiAtElement, playCompletionChime } from '@/lib/confetti';
import { cn } from '@/lib/utils';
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
  const [habitEditor, setHabitEditor] = useState<{ id: string; value: string } | null>(null);
  const renderedSpotlight = useExitRetainedValue(spotlight);
  const activeGoal = goals.find(goal => goal.id === renderedSpotlight?.id);
  const editingGoal = goals.find(goal => goal.id === editing);
  const openGoal = (id: string, event: MouseEvent<HTMLButtonElement>) => {
    setGoalsMenuOpen(false);
    setSpotlight({ id, anchor: event.currentTarget });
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
      <header className="app-header sticky top-0 z-20 w-full overflow-x-clip border-b border-border/50 bg-background/80 surface-tint">
        <div className="flex h-14 min-w-0 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
          {/* Left: Mobile hamburger & Page Title */}
          <div className="flex min-w-0 shrink items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="md:hidden flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="flex min-w-0 items-center gap-2 whitespace-nowrap font-serif text-xl font-semibold tracking-tight text-foreground sm:text-2xl lg:text-[28px]">
              <span data-page-accent-icon className={`flex shrink-0 items-center justify-center rounded-xl bg-muted/60 p-1.5 ${headerInfo.color}`}>
                <HeaderIcon className="w-4 h-4 sm:w-5 sm:h-5" />
              </span>
              <span className="truncate">{headerInfo.titleNode ?? headerInfo.title}</span>
            </h1>
          </div>

          {/* Center: Goals share available space on desktop without inflating mobile header */}
          <div className="hidden min-w-0 flex-auto items-center justify-center px-2 lg:flex">
            {headerGoals.length > 0 && (
              <div
                className="flex max-w-full items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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

          {/* Right: Habits & Utility Controls */}
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:ml-0 lg:min-w-0 lg:shrink">
            {headerGoals.length > 0 && (
              <div className="lg:hidden">
                <Popover open={goalsMenuOpen} onOpenChange={setGoalsMenuOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Pinned goals (${headerGoals.length})`}
                      title="Pinned goals"
                      className="touch-target-expand relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-primary transition-colors hover:bg-muted"
                    >
                      <Target className="h-4 w-4" />
                      {headerGoals.length > 1 && (
                        <span className="absolute -right-1 -top-1 min-w-4 rounded-md bg-primary px-1 text-center text-[9px] font-bold leading-4 tabular-nums text-primary-foreground">
                          {headerGoals.length}
                        </span>
                      )}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-64 p-2">
                    <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Active goals
                    </p>
                    <div className="mt-1 space-y-1">
                      {headerGoals.map((goal) => (
                        <button
                          key={goal.id}
                          type="button"
                          onClick={(event) => openGoal(goal.id, event)}
                          className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
                        >
                          <Target className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span className="truncate">{goal.title}</span>
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            )}

            {headerHabits.length > 0 && (
              <div
                className="flex min-w-0 max-w-[30vw] items-center gap-1 overflow-x-auto py-1 [scrollbar-width:none] sm:max-w-[36vw] lg:max-w-none lg:gap-1.5 [&::-webkit-scrollbar]:hidden"
                aria-label="Habit shortcuts"
              >
                {headerHabits.map((habit) => {
                  const log = historyLogs[habit.id]?.[todayId];
                  const active = log?.status === 'finished' || (log?.status !== 'skipped' && habit.type !== 'checkmark' && (log?.value ?? 0) > 0);
                  const numeric = habit.type !== 'checkmark';
                  const step = habit.type === 'time_based' ? 5 : 1;
                  const unit = habit.type === 'time_based' ? 'minutes' : habit.unit || 'count';
                  const isEditingThis = habitEditor?.id === habit.id;

                  const habitButtonClass = `header-habit-shortcut touch-target-expand group relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-[color,border-color,background-color,transform] duration-[var(--ui-motion-standard)] ease-[var(--ui-motion-ease)] hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-9 ${active ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90' : 'border-primary/25 bg-primary/10 text-primary hover:border-primary/50 hover:bg-primary/20 dark:border-primary/30 dark:bg-primary/15 dark:text-primary'}`;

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

            <div className="flex shrink-0 items-center gap-1.5">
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
