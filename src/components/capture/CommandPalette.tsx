import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, CheckSquare, Coffee, Flame, Moon, Plus, Search, Settings, Target, Timer, Trophy } from 'lucide-react';
import { useLocation } from 'wouter';
import { useTheme } from 'next-themes';
import { CommandDialog, CommandInput, CommandList, CommandGroup, CommandItem } from '@/components/ui/command';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { useGoals } from '@/hooks/useGoals';
import { useReflections } from '@/hooks/useReflections';
import { useSettings } from '@/context/SettingsContext';
import { shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { oppositeTheme } from '@/lib/themes';
import { transitionTheme } from '@/utils/themeTransition';
import { FOCUS_QUEUE_LIMIT, focusTaskTarget } from '@/utils/focusQueue';
import { hasStartedFocus } from '@/utils/focusTimerRules';
import { activityDaySearchTasks, matchesWorkspaceSearch, workspaceSearchTerms } from '@/utils/workspaceSearch';
import type { SegmentTask } from '@/types/tasks';

interface CommandPaletteProps {
  onOpenQuickAdd: (initialText?: string) => void;
  onStartDay?: () => void;
  onEndDay?: () => void;
}

const RESULT_PAGE_SIZE = 6;

export function CommandPalette({ onOpenQuickAdd, onStartDay, onEndDay }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const inFlight = useRef(new Set<string>());
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openRef = useRef(false);
  const keepFocus = useRef(true);
  const { settings, updateSetting } = useSettings();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [, navigate] = useLocation();
  const { todayId } = useActivityDay();
  const timer = useFocusTimer();
  const tasks = useTasks();
  const { goals, loading: goalsLoading } = useGoals();
  const { reflections, isLoaded: reflectionsLoaded } = useReflections();

  const setPaletteOpen = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
  };
  useEffect(() => {
    const show = (explicit?: HTMLElement) => {
      if (openRef.current) return;
      opener.current = explicit ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      keepFocus.current = true;
      setSearch('');
      setNotice('');
      setLimits({});
      setPaletteOpen(true);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !settings.enableShortcuts ||
          !shortcutMatches(event, shortcutBinding(settings.keyboardBindings, 'commandPalette'))) return;
      event.preventDefault();
      if (event.repeat) return;
      if (openRef.current) setPaletteOpen(false);
      else show();
    };
    const onOpen = (event: Event) => show((event as CustomEvent<HTMLElement>).detail);
    window.addEventListener('keydown', onKey);
    window.addEventListener('lumina_open_command_palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('lumina_open_command_palette', onOpen);
    };
  }, [settings.enableShortcuts, settings.keyboardBindings]);

  const run = (action: () => void) => {
    keepFocus.current = false;
    setPaletteOpen(false);
    requestAnimationFrame(() => {
      action();
      const main = document.getElementById('workspace-main');
      if (!document.querySelector('[role="dialog"][data-state="open"]')) main?.focus({ preventScroll: true });
    });
  };
  const openResult = (path: string) => run(() => {
    const target = new URL(path, window.location.origin);
    const samePage = window.location.pathname === target.pathname;
    const goalId = target.searchParams.get('goalId');
    const date = target.searchParams.get('date');
    const goalWall = new URLSearchParams(window.location.search).get('tab') !== 'calendar';
    if (samePage && goalId && goalWall) {
      window.dispatchEvent(new CustomEvent('lumina_goal_open', { detail: { goalId } }));
    } else if (samePage && target.pathname === '/accomplishments' && date) {
      window.dispatchEvent(new CustomEvent('lumina_journal_open', { detail: { date } }));
    } else navigate(path);
  });

  const queue = timer.activeSession?.focusQueue ?? [];
  const queuedIds = new Set(queue.map(target => target.taskId));
  if (timer.activeSession?.taskId) queuedIds.add(timer.activeSession.taskId);
  const full = queue.length >= FOCUS_QUEUE_LIMIT;
  const enqueue = async (task: SegmentTask) => {
    if (queuedIds.has(task.id) || inFlight.current.has(task.id)) return;
    if (full) { setNotice('The Focus queue is full. Remove a task before adding another.'); return; }
    inFlight.current.add(task.id);
    setSaving([...inFlight.current]);
    setNotice(`Adding ${task.title}…`);
    try {
      const prepared = await tasks.prepareTaskForFocus(task.id);
      const outcome = await timer.appendFocusQueueTask(focusTaskTarget(prepared));
      if (outcome === 'full') setNotice('The Focus queue is full. Remove a task before adding another.');
      else if (outcome !== 'queued') setNotice(`Could not save ${task.title} to the Focus queue. Try again.`);
      else setNotice(`${task.title} is queued.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Could not add this task to the Focus queue.');
    } finally {
      inFlight.current.delete(task.id);
      setSaving([...inFlight.current]);
    }
  };

  const terms = workspaceSearchTerms(search);
  const searching = terms.length > 0;
  const todayTasks = useMemo(() => open ? activityDaySearchTasks(tasks.todayTasks, tasks.getTasksForDate(todayId)) : [],
    [open, tasks.todayTasks, tasks.getTasksForDate, todayId]);
  const searchableTasks = useMemo(() => open && searching
    ? [...new Map([...tasks.allTasks, ...todayTasks].map(task => [task.id, task])).values()] : [],
    [open, searching, tasks.allTasks, todayTasks]);
  const goalTitles = useMemo(() => new Map(goals.map(goal => [goal.id, goal.title])), [goals]);
  const taskResults = open && searching ? searchableTasks.filter(task =>
    !task.deletedAt && matchesWorkspaceSearch(terms, task.title, task.notes, ...(task.tags ?? []), task.segmentName,
      task.dateId, task.status, task.priority ? ['high', 'medium', 'low'][task.priority - 1] : undefined,
      task.goalId ? goalTitles.get(task.goalId) : undefined, ...(task.subtasks ?? []).map(subtask => subtask.title))) : todayTasks;
  const goalResults = open && searching ? goals.filter(goal => matchesWorkspaceSearch(terms, goal.title, goal.description,
    goal.term, goal.horizon, goal.type, goal.status, goal.deadline, goal.parentGoalId ? goalTitles.get(goal.parentGoalId) : undefined)) : [];
  const journalResults = open && searching ? reflections.filter(entry => matchesWorkspaceSearch(terms,
    'journal reflection', entry.date, entry.good, entry.wrong, entry.improve, entry.favorite ? 'favorite' : null)) : [];

  const focus = timer.activeSession;
  const cycleBreak = Boolean(focus && focus.phase !== 'focus');
  const running = focus?.status === 'running';
  const startFromQueue = !focus?.focusQueueAtEnd && queue.some(target => target.taskId.startsWith('goal:') || tasks.getTaskById(target.taskId)?.status === 'pending');
  const needsChoice = !cycleBreak && !focus?.taskId && !focus?.focusHabit && (hasStartedFocus(focus) || !startFromQueue);
  const focusBlocked = Boolean(timer.chill || timer.remoteChill || (!running && timer.remoteConflict));
  const focusLabel = running ? (cycleBreak ? 'Pause cycle break' : 'Pause Focus')
    : needsChoice ? 'Choose a task to start Focus'
    : cycleBreak ? 'Resume cycle break' : hasStartedFocus(focus) ? 'Resume Focus' : 'Start Focus';
  const commands = [
    { label: 'Quick add task or habit', keywords: 'capture create new', icon: Plus, action: () => onOpenQuickAdd() },
    { label: timer.chill ? 'End Break' : 'Start standalone Break', keywords: 'timer pause rest', icon: Coffee, disabled: !timer.chill && Boolean(timer.breakStartBlockedReason),
      hint: timer.chill ? undefined : timer.breakStartBlockedReason,
      action: () => { const active = timer.getChill(); if (active) void timer.stopChill(Date.now(), active.id); else timer.startQuickChill(); } },
    { label: focusLabel, keywords: 'timer focus start pause resume pomodoro flow', icon: Timer, disabled: focusBlocked,
      hint: timer.chill || timer.remoteChill ? 'End Break first' : focusBlocked ? 'Focus is owned by another device' : undefined,
      action: () => {
        if (running) timer.pauseTimer();
        else if (needsChoice) navigate('/focus?chooseTask=1');
        else if (focus?.status === 'paused') timer.resumeTimer();
        else timer.startTimer();
      } },
    { label: 'Toggle light or dark theme', keywords: 'appearance color theme', icon: Moon, action: () => {
      transitionTheme(() => { const next = oppositeTheme(resolvedTheme || theme); setTheme(next); void updateSetting('theme', next); });
    } },
    ...(onStartDay ? [{ label: 'Start day morning brief', icon: Calendar, action: onStartDay }] : []),
    ...(onEndDay ? [{ label: 'End day summary and journal', icon: Calendar, action: onEndDay }] : []),
  ].filter(item => matchesWorkspaceSearch(terms, item.label, 'keywords' in item ? item.keywords : ''));
  const navigation = [
    { label: 'Today', path: '/', keywords: 'home cockpit planner', icon: Calendar },
    { label: 'Tasks', path: '/tasks', keywords: 'task lists', icon: CheckSquare },
    { label: 'Focus workspace', path: '/focus', keywords: 'focus timer pomodoro', icon: Timer },
    { label: 'Break timer', path: '/focus?tab=break', keywords: 'rest timer settings', icon: Coffee },
    { label: 'Schedule', path: '/schedule', keywords: 'calendar events', icon: Calendar },
    { label: 'Goals', path: '/goals', keywords: 'goal wall', icon: Target },
    { label: 'Goals calendar', path: '/goals?tab=calendar', keywords: 'Kaalchakra lifetime countdown', icon: Target },
    { label: 'Journal', path: '/accomplishments', keywords: 'reflections accomplishments', icon: Calendar },
    { label: 'Habits', path: '/habit-tracker', keywords: 'habit tracker', icon: Flame },
    { label: 'Badges and trophies', path: '/trophies', keywords: 'awards', icon: Trophy },
    { label: 'Settings', path: '/settings', keywords: 'preferences audio', icon: Settings },
    { label: 'User guide', path: '/guide', keywords: 'help docs', icon: Search },
  ].filter(item => matchesWorkspaceSearch(terms, item.label, item.keywords));
  const loading = tasks.loading || (searching && (goalsLoading || !reflectionsLoaded));
  const more = (group: string, count: number) => {
    const limit = limits[group] ?? RESULT_PAGE_SIZE;
    if (count <= limit) return null;
    return <CommandItem value={`more:${group}:${limit}`} onSelect={() => setLimits(current => ({
      ...current, [group]: limit + RESULT_PAGE_SIZE,
    }))}>Show {Math.min(RESULT_PAGE_SIZE, count - limit)} more {group.toLocaleLowerCase()} · {count - limit} remaining</CommandItem>;
  };
  const page = <T,>(group: string, items: T[]) => items.slice(0, limits[group] ?? RESULT_PAGE_SIZE);

  const modHint = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K';

  return <CommandDialog open={open} onOpenChange={setPaletteOpen} title="Workspace search and commands" shouldFilter={false}
    onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}
    onCloseAutoFocus={event => {
      event.preventDefault();
      if (!keepFocus.current) return;
      const target = opener.current;
      if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
      else document.getElementById('workspace-main')?.focus({ preventScroll: true });
    }}>
    <CommandInput ref={input} aria-label="Search workspace" placeholder="Search tasks, goals, journal, or commands…"
      value={search} onValueChange={value => { setSearch(value); setLimits({}); setNotice(''); }} />
    <p role="status" className={notice ? 'border-b border-border/50 bg-primary/8 px-4 py-2 text-xs font-medium text-foreground' : 'sr-only'}>{notice}</p>
    <CommandList className="max-h-[min(60dvh,30rem)]">
      {loading && <p role="status" className="px-4 py-2 text-xs text-muted-foreground">Searching workspace…</p>}
      {!searching && !tasks.loading && !taskResults.length && <p className="px-4 py-3 text-xs text-muted-foreground">No unfinished tasks for this activity day.</p>}
      {tasks.error && <p className="px-4 py-2 text-xs text-muted-foreground">{tasks.error}</p>}
      {taskResults.length > 0 && <CommandGroup heading={searching ? 'Tasks' : 'Today’s unfinished tasks'}>
        {page('Tasks', taskResults).map(task => {
          const queued = queuedIds.has(task.id);
          const pending = saving.includes(task.id);
          return <div key={task.id} className="flex items-center gap-1" role="presentation">
            <CommandItem value={`task:open:${task.id}`} aria-label={`Open task: ${task.title}`}
              onSelect={() => openResult(`/tasks?taskId=${encodeURIComponent(task.id)}`)} className="min-w-0 flex-1">
              <CheckSquare className="text-primary" /><span className="min-w-0 flex-1 truncate">{task.title}</span>
              <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground sm:inline">
                {[task.status === 'finished' ? 'Done' : task.dateId === 'inbox' ? 'Inbox' : task.dateId, task.estimatedMinutes ? `${task.estimatedMinutes}m` : ''].filter(Boolean).join(' · ')}
              </span>
            </CommandItem>
            {task.status === 'pending' && <CommandItem value={`task:queue:${task.id}`} disabled={queued || pending || full || tasks.loading}
              aria-label={`${queued ? 'Queued' : 'Add to Focus queue'}: ${task.title}`}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground" onSelect={() => void enqueue(task)}>
              {queued ? <><Check className="text-primary" /> Queued</> : pending ? 'Adding…' : full ? 'Queue full' : <><Plus /> <span>Queue<span className="sr-only"> task for Focus</span></span></>}
            </CommandItem>}
          </div>;
        })}
        {more('Tasks', taskResults.length)}
      </CommandGroup>}
      {goalResults.length > 0 && <CommandGroup heading="Goals">
        {page('Goals', goalResults).map(goal => <CommandItem key={goal.id} value={`goal:${goal.id}`}
          onSelect={() => openResult(`/goals?goalId=${encodeURIComponent(goal.id)}`)}><Target className="text-primary" />
          <span className="min-w-0 flex-1 truncate">{goal.title}</span><span className="text-[11px] capitalize text-muted-foreground">{goal.status}</span>
        </CommandItem>)}
        {more('Goals', goalResults.length)}
      </CommandGroup>}
      {journalResults.length > 0 && <CommandGroup heading="Journal">
        {page('Journal entries', journalResults).map(entry => <CommandItem key={entry.date} value={`journal:${entry.date}`}
          onSelect={() => openResult(`/accomplishments?date=${encodeURIComponent(entry.date)}`)}>
          <Calendar className="text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{entry.good || entry.improve || entry.wrong || 'Journal entry'}</span>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{entry.date}</span>
        </CommandItem>)}
        {more('Journal entries', journalResults.length)}
      </CommandGroup>}
      {commands.length > 0 && <CommandGroup heading="Commands">
        {commands.map(({ label, icon: Icon, action, ...item }) => <CommandItem key={label} value={`command:${label}`}
          disabled={'disabled' in item && item.disabled} onSelect={() => run(action)}><Icon className="text-muted-foreground" /><span>{label}</span>
          {'hint' in item && item.hint && <span className="ml-auto text-[11px] text-muted-foreground">{item.hint}</span>}
        </CommandItem>)}
      </CommandGroup>}
      {navigation.length > 0 && <CommandGroup heading="Navigation">
        {page('Navigation results', navigation).map(({ label, path, icon: Icon }) =>
          <CommandItem key={path} value={`navigate:${path}`} onSelect={() => openResult(path)}><Icon className="text-muted-foreground" /><span>{label}</span></CommandItem>)}
        {more('Navigation results', navigation.length)}
      </CommandGroup>}
      {searching && !loading && !taskResults.length && !goalResults.length && !journalResults.length && !commands.length && !navigation.length &&
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">No matching tasks, goals, or commands.</p>}
      {searching && <CommandGroup heading="Capture">
        <CommandItem value="capture-query" onSelect={() => run(() => onOpenQuickAdd(search.trim()))}><Plus className="text-primary" />
          <span className="truncate">Create task “{search.trim()}”</span></CommandItem>
      </CommandGroup>}
    </CommandList>
    <footer className="hidden items-center justify-between gap-3 border-t border-border/50 bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground sm:flex">
      <div className="flex items-center gap-3">
        <span><kbd className="rounded border border-border/70 bg-background/80 px-1 py-0.5 font-mono text-[10px]">↑↓</kbd> Navigate</span>
        <span><kbd className="rounded border border-border/70 bg-background/80 px-1 py-0.5 font-mono text-[10px]">↵</kbd> Open</span>
      </div>
      <span><kbd className="rounded border border-border/70 bg-background/80 px-1 py-0.5 font-mono text-[10px]">{modHint}</kbd> Search anywhere</span>
    </footer>
  </CommandDialog>;
}
