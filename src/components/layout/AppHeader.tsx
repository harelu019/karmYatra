import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { LateNightNotice } from './LateNightNotice';
import { useActivityDay } from '@/hooks/useActivityDay';
import { FocusLabel } from '@/components/FocusLabel';
import { useMemo, useState, type MouseEvent } from 'react';
import { useLocation } from 'wouter';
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
} from 'lucide-react';
import { PWAInstallButton } from '../PWAInstallButton';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { GoalSpotlight } from '@/components/goals/GoalSpotlight';
import { GoalEditModal } from '@/components/GoalEditModal';
import { useTasks } from '@/hooks/useTasks';
import { useGoals } from '@/hooks/useGoals';
import { useHabits } from '@/hooks/useHabits';
import { HabitIcon } from '@/components/habits/HabitIcon';
import type { HabitDefinition } from '@/types/habits';
import { getLocalTodayId } from '@/utils/localDate';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { isHabitTargetMet } from '@/utils/habitTargets';
import { toast } from '@/lib/toast';
import { AlertCenter } from '@/components/alerts/AlertCenter';
import { TodayAgenda } from './TodayAgenda';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
}

export function AppHeader({ onOpenMobileMenu }: AppHeaderProps) {
  const { todayId } = useActivityDay();
  const [location, setLocation] = useLocation();
  const { goals, addGoal, updateGoal, archiveGoal } = useGoals();
  const { allTasks } = useTasks();
  const [spotlight, setSpotlight] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const [editing, setEditing] = useState<string>();
  const renderedSpotlight = useExitRetainedValue(spotlight);
  const activeGoal = goals.find(goal => goal.id === renderedSpotlight?.id);
  const editingGoal = goals.find(goal => goal.id === editing);
  const openGoal = (id: string, event: MouseEvent<HTMLButtonElement>) => {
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
  const getPageHeaderInfo = (loc: string): { title: string; titleNode?: React.ReactNode; icon: any; color: string } => {
    if (loc === '/') return { title: 'Today', icon: Sun, color: 'text-amber-500' };
    if (loc.startsWith('/tasks')) return { title: 'Tasks List', icon: ListChecks, color: 'text-primary' };
    if (loc.startsWith('/planner')) return { title: 'Planner', icon: CalendarClock, color: 'text-indigo-400' };
    if (loc.startsWith('/habit-templates')) return { title: 'Habits · Templates', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/daily-blocks')) return { title: 'Schedule · Daily Blocks', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/schedule')) return { title: 'Schedule', icon: CalendarDays, color: 'text-sky-400' };
    if (loc.startsWith('/boards')) return { title: 'Matrix', icon: LayoutGrid, color: 'text-emerald-400' };
    if (loc.startsWith('/focus')) return { title: 'Focus', titleNode: <FocusLabel />, icon: Timer, color: 'text-rose-400' };
    if (loc.startsWith('/habit-tracker')) return { title: 'Habits · Tracker', icon: Activity, color: 'text-teal-400' };
    if (loc.startsWith('/analysis')) return { title: 'Analysis', icon: BarChart2, color: 'text-violet-400' };
    if (loc.startsWith('/kaalchakra')) return { title: 'Goals', icon: Target, color: 'text-amber-400' };
    if (loc.startsWith('/goals')) return { title: 'Goals', icon: Target, color: 'text-amber-400' };
    if (loc.startsWith('/promises')) return { title: 'Promises', icon: ShieldCheck, color: 'text-blue-400' };
    if (loc.startsWith('/flashback')) return { title: 'Flashback', icon: Sparkles, color: 'text-pink-400' };
    if (loc.startsWith('/trophies')) return { title: 'Trophies', icon: Trophy, color: 'text-yellow-400' };
    if (loc.startsWith('/accomplishments')) return { title: 'Archive', icon: Archive, color: 'text-purple-400' };
    if (loc.startsWith('/settings')) return { title: 'Settings', icon: Settings, color: 'text-muted-foreground' };
    return { title: 'karmyatra.', icon: Sparkles, color: 'text-primary' };
  };

  const headerInfo = getPageHeaderInfo(location);
  const HeaderIcon = headerInfo.icon;

  return (
    <>
      <header className="app-header sticky top-0 z-20 w-full border-b border-border/50 bg-background/80 surface-tint">
        <div className="flex h-14 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
          {/* Left: Mobile hamburger & Page Title */}
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="md:hidden rounded-xl p-2 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="flex items-center gap-2 whitespace-nowrap font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              <span className={`flex shrink-0 items-center justify-center rounded-xl bg-muted/60 p-1.5 ${headerInfo.color}`}>
                <HeaderIcon className="w-5 h-5" />
              </span>
              <span>{headerInfo.titleNode ?? headerInfo.title}</span>
            </h1>
          </div>

          {/* Center: Goals share available space with the habit shortcuts */}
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
                    className="flex max-w-40 shrink-0 items-center gap-1.5 rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1.5 text-left text-[11px] font-medium text-foreground transition-colors hover:border-violet-400/55 hover:bg-violet-500/15"
                  >
                    <Target className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                    <span className="truncate">{goal.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Habits expand to their content width, scrolling only when the header is full */}
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:ml-0 lg:min-w-0 lg:shrink">
              {headerHabits.length > 0 && (
                <div
                  className={`flex min-w-0 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:none] lg:gap-1.5 lg:max-w-none [&::-webkit-scrollbar]:hidden ${
                    headerGoals.length > 0
                      ? 'max-w-[26vw] sm:max-w-[28vw]'
                      : 'max-w-[34vw] sm:max-w-[38vw]'
                  }`}
                  aria-label="Habit shortcuts"
                >
                  {headerHabits.map((habit) => {
                    const log = historyLogs[habit.id]?.[todayId];
                    const active = log?.status === 'finished' || (log?.status !== 'skipped' && habit.type !== 'checkmark' && (log?.value ?? 0) > 0);
                    return <Tooltip key={habit.id} delayDuration={100}><TooltipTrigger asChild><button type="button" onClick={() => { void markHeaderHabit(habit).catch(() => toast.error(`Could not save ${habit.name}. Please try again.`)); }}
                      aria-label={`${habit.name}${active ? ', progress logged' : ', log progress'}`} aria-pressed={active}
                      className={`header-habit-shortcut group relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-[color,border-color,background-color] duration-[var(--ui-motion-standard)] ease-[var(--ui-motion-ease)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-9 ${active ? 'border-teal-600 bg-teal-600 text-white hover:bg-teal-700 dark:border-teal-400 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300' : 'border-teal-300 bg-teal-50 text-teal-700 hover:border-teal-400 hover:bg-teal-100 dark:border-teal-400/25 dark:bg-teal-950 dark:text-teal-400 dark:hover:border-teal-400/60'}`}>
                      <HabitIcon name={habit.icon} className="h-4 w-4 shrink-0" />
                    </button></TooltipTrigger><TooltipContent side="bottom" sideOffset={8} className="max-w-64 rounded-xl"><span className="font-semibold">{habit.name}</span>{active && <span className="ml-2 text-[10px] opacity-75">Progress logged</span>}{habit.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed">{habit.notes}</p>}</TooltipContent></Tooltip>;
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

        {headerGoals.length > 0 && <div className="flex justify-center border-t border-border/40 px-3 py-1.5 lg:hidden" aria-label="Selected goals">
          <div className="flex max-w-[90vw] gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {headerGoals.map((goal) => <button key={goal.id} type="button" onClick={(event) => openGoal(goal.id, event)} aria-haspopup="dialog" title={goal.title} className="max-w-36 shrink-0 truncate rounded-full border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 text-[10px] font-medium text-foreground">{goal.title}</button>)}
          </div>
        </div>}

      </header>
      {renderedSpotlight && activeGoal && <GoalSpotlight key={activeGoal.id} goal={activeGoal} goals={goals} tasks={allTasks} anchor={renderedSpotlight.anchor} open={Boolean(spotlight)}
        onClose={() => setSpotlight(undefined)} onEdit={goal => setEditing(goal.id)} onStatus={(goal, status) => updateGoal(goal.id, { status })} />}
      <GoalEditModal isOpen={Boolean(editingGoal)} goal={editingGoal} allGoals={goals} onSave={async goal => { await addGoal(goal); }}
        onUpdate={updateGoal} onArchive={archiveGoal} onClose={() => setEditing(undefined)} />



    </>
  );
}
