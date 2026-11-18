import { oppositeTheme, themeFamily } from '@/lib/themes';
import { Coffee } from 'lucide-react';
import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "../ui/command";
import {
  Calendar,
  CheckSquare,
  Timer,
  Flame,
  Trophy,
  Target,
  Orbit,
  Sparkles,
  Settings,
  HelpCircle,
  Sun,
  Moon,
  Plus,
  Compass,
  ArrowRight,
  SunMedium,
  MoonStar,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useFocusTimer } from "../../hooks/useFocusTimer";
import { transitionTheme } from "@/utils/themeTransition";
import { useTasks } from "@/hooks/useTasks";
import { useGoals } from "@/hooks/useGoals";
import { useReflections } from "@/hooks/useReflections";
import { useSettings } from '@/context/SettingsContext';
import { shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { FocusLabel } from '@/components/FocusLabel';

interface CommandPaletteProps {
  onOpenQuickAdd: (initialText?: string) => void;
  onStartDay?: () => void;
  onEndDay?: () => void;
}

function EntitySearchResults({ query, onNavigate }: { query: string; onNavigate: (path: string) => void }) {
  const { allTasks, loading: tasksLoading } = useTasks();
  const { goals, loading: goalsLoading } = useGoals();
  const { reflections, isLoaded: reflectionsLoaded } = useReflections();
  const taskResults = allTasks.filter((task) => `${task.title} ${task.notes ?? ''} ${(task.tags ?? []).join(' ')}`.toLocaleLowerCase().includes(query)).slice(0, 5);
  const goalResults = goals.filter((goal) => `${goal.title} ${goal.description ?? ''}`.toLocaleLowerCase().includes(query)).slice(0, 4);
  const journalResults = reflections.filter((entry) => `${entry.good} ${entry.wrong} ${entry.improve}`.toLocaleLowerCase().includes(query)).slice(0, 4);

  if (!taskResults.length && !goalResults.length && !journalResults.length) {
    return tasksLoading || goalsLoading || !reflectionsLoaded
      ? <CommandGroup heading="Workspace search"><CommandItem disabled value="searching workspace" className="text-xs text-muted-foreground">Searching your workspace…</CommandItem></CommandGroup>
      : null;
  }
  return (
    <>
      {taskResults.length > 0 && <CommandGroup heading="Tasks">
        {taskResults.map((task) => <CommandItem key={`task-${task.id}`} value={`task ${task.id} ${task.title} ${task.notes ?? ''}`} onSelect={() => onNavigate(`/tasks?taskId=${encodeURIComponent(task.id)}`)} className="flex cursor-pointer items-center gap-2">
          <CheckSquare className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate">{task.title}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{task.status === 'finished' ? 'Completed' : task.dateId === 'inbox' || task.isInbox ? 'Today' : task.dateId}</span>
        </CommandItem>)}
      </CommandGroup>}
      {goalResults.length > 0 && <CommandGroup heading="Goals">
        {goalResults.map((goal) => <CommandItem key={`goal-${goal.id}`} value={`goal ${goal.title} ${goal.description ?? ''}`} onSelect={() => onNavigate(`/goals?goalId=${encodeURIComponent(goal.id)}`)} className="flex cursor-pointer items-center gap-2">
          <Target className="h-4 w-4 shrink-0 text-amber-400" />
          <span className="min-w-0 flex-1 truncate">{goal.title}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{goal.status}</span>
        </CommandItem>)}
      </CommandGroup>}
      {journalResults.length > 0 && <CommandGroup heading="Journal">
        {journalResults.map((entry) => <CommandItem key={`journal-${entry.date}`} value={`journal ${entry.date} ${entry.good} ${entry.wrong} ${entry.improve}`} onSelect={() => onNavigate(`/accomplishments?date=${entry.date}`)} className="flex cursor-pointer items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0 text-pink-400" />
          <span className="min-w-0 flex-1 truncate">{entry.good || entry.improve || entry.wrong || 'Journal entry'}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{entry.date}</span>
        </CommandItem>)}
      </CommandGroup>}
    </>
  );
}

export function CommandPalette({
  onOpenQuickAdd,
  onStartDay,
  onEndDay,
}: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const { settings, updateSetting } = useSettings();
  const [search, setSearch] = useState("");
  const [, setLocation] = useLocation();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { activeSession, startTimer, pauseTimer, resumeTimer, chill, startQuickChill, stopChill } = useFocusTimer();
  const query = search.trim().toLocaleLowerCase();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (settings.enableShortcuts && shortcutMatches(e, shortcutBinding(settings.keyboardBindings, 'commandPalette'))) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    const handleCustomOpen = () => setOpen(true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("lumina_open_command_palette", handleCustomOpen);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("lumina_open_command_palette", handleCustomOpen);
    };
  }, [settings.keyboardBindings, settings.enableShortcuts]);

  const runCommand = (command: () => void) => {
    setOpen(false);
    window.requestAnimationFrame(command);
  };

  const navigateToEntity = (path: string) => {
    runCommand(() => {
      setLocation(path);
      const url = new URL(path, window.location.origin);
      if (url.pathname === '/goals') window.dispatchEvent(new CustomEvent('lumina_goal_open', { detail: { goalId: url.searchParams.get('goalId') ?? '' } }));
      if (url.pathname === '/accomplishments') window.dispatchEvent(new CustomEvent('lumina_journal_open', { detail: { date: url.searchParams.get('date') ?? '' } }));
    });
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput
        placeholder="Search tasks, goals, journal entries, or commands…"
        value={search}
        onValueChange={setSearch}
      />
      <CommandList>
        <CommandEmpty>
          {search.trim().length > 0 ? (
            <div className="p-3 text-center">
              <p className="text-xs text-muted-foreground mb-2">
                No matching items or commands for &ldquo;{search}&rdquo;
              </p>
              <button
                type="button"
                onClick={() =>
                  runCommand(() => onOpenQuickAdd(search.trim()))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Capture as Task: &ldquo;{search.trim()}&rdquo;
              </button>
            </div>
          ) : (
            "No results found."
          )}
        </CommandEmpty>

        {search.trim().length > 0 && (
          <CommandGroup heading="Smart Quick Capture">
            <CommandItem
              onSelect={() =>
                runCommand(() => onOpenQuickAdd(search.trim()))
              }
              className="flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-primary" />
              <div className="flex-1">
                <span className="font-medium text-foreground">
                  Create task: &ldquo;{search.trim()}&rdquo;
                </span>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground">
                Enter
              </span>
            </CommandItem>
          </CommandGroup>
        )}

        {query.length >= 2 && (
          <>
            {open && <EntitySearchResults query={query} onNavigate={navigateToEntity} />}
            <CommandSeparator />
          </>
        )}

        <CommandGroup heading="Day Cycle & Actions">
          <CommandItem
            onSelect={() => runCommand(() => onOpenQuickAdd())}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-emerald-400" />
            <span>Quick Add Task or Habit</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              Ctrl+Shift+A
            </kbd>
          </CommandItem>

          {onStartDay && (
            <CommandItem
              onSelect={() => runCommand(onStartDay)}
              className="flex items-center gap-2 cursor-pointer"
            >
              <SunMedium className="w-4 h-4 text-amber-400" />
              <span>Start Day Morning Brief</span>
            </CommandItem>
          )}

          {onEndDay && (
            <CommandItem
              onSelect={() => runCommand(onEndDay)}
              className="flex items-center gap-2 cursor-pointer"
            >
              <MoonStar className="w-4 h-4 text-indigo-400" />
              <span>End Day Summary & Journal</span>
            </CommandItem>
          )}

          <CommandItem onSelect={() => runCommand(() => { if (chill) stopChill(); else startQuickChill(); })}>
            <Coffee className="h-4 w-4 text-teal-600 dark:text-teal-300" />
            <span>{chill ? 'Stop Break Timer' : 'Start Break Timer'}</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => setLocation('/focus?tab=break'))}>
            <Timer className="h-4 w-4 text-teal-600 dark:text-teal-300" /> Break Timer Settings
          </CommandItem>
          <CommandItem
            onSelect={() =>
              runCommand(() => {
                if (activeSession?.status === "running") {
                  pauseTimer();
                } else if (activeSession?.status === "paused") {
                  resumeTimer();
                } else {
                  startTimer();
                }
              })
            }
            className="flex items-center gap-2 cursor-pointer"
          >
            <Timer className="w-4 h-4 text-rose-400" />
            <span>
              {activeSession?.status === "running"
                ? "Pause Focus Timer"
                : "Start / Resume Focus Timer"}
            </span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              Shift+F
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() =>
              runCommand(() =>
                transitionTheme(() => {
                  const nextTheme = oppositeTheme(resolvedTheme || theme);
                  setTheme(nextTheme);
                  void updateSetting("theme", nextTheme);
                })
              )
            }
            className="flex items-center gap-2 cursor-pointer"
          >
            {themeFamily(resolvedTheme || theme) === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-400" />
            )}
            <span>Toggle Light/Dark Theme</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Navigation">
          <CommandItem value="Goal Calendar Kaalchakra lifetime life calendar goal countdown day closure" onSelect={() => runCommand(() => setLocation('/goals?tab=calendar'))} className="flex cursor-pointer items-center gap-2"><Orbit className="h-4 w-4 text-amber-500" /><span>Goals · Calendar</span></CommandItem>
          <CommandItem
            onSelect={() => runCommand(() => setLocation("/"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Calendar className="w-4 h-4 text-sky-400" />
            <span>Today Cockpit & Planner</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g h
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/tasks"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <CheckSquare className="w-4 h-4 text-primary" />
            <span>Tasks v2 & Smart Lists</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g t
            </kbd>
          </CommandItem>

          <CommandItem
            value="Focus Break Workspace"
            onSelect={() => runCommand(() => setLocation("/focus"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Timer className="w-4 h-4 text-rose-400" />
            <span><FocusLabel /> Workspace</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g f
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/habit-tracker"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Flame className="w-4 h-4 text-amber-400" />
            <span>Habits Ecosystem</span>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/goals"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Target className="w-4 h-4 text-emerald-400" />
            <span>Goals</span>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/trophies"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-yellow-400" />
            <span>Badges & Trophies</span>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/settings"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <Settings className="w-4 h-4 text-muted-foreground" />
            <span>Settings Hub</span>
            <kbd className="ml-auto text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
              g s
            </kbd>
          </CommandItem>

          <CommandItem
            onSelect={() => runCommand(() => setLocation("/guide"))}
            className="flex items-center gap-2 cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 text-cyan-400" />
            <span>User Guide & Docs</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
