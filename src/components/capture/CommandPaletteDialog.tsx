import { focusPrimaryWorkspace, openWorkspaceAction } from '@/utils/workspaceKeyboardFocus';
import { FEATURES } from '@/lib/features';
import { journalFields } from '@/utils/journalMethods';
import { useHabits } from '@/hooks/useHabits';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { parseLocalDateId } from '@/utils/localDate';
import { SETTINGS_REGISTRY, CATEGORY_METADATA } from '@/lib/settingsRegistry';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, CheckSquare, Coffee, Flame, Moon, Plus, Search, Settings, Target, Timer } from 'lucide-react';
import { useLocation } from 'wouter';
import { CommandDialog, CommandInput, CommandList, CommandGroup, CommandItem } from '@/components/ui/command';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { useGoals } from '@/hooks/useGoals';
import { useReflections } from '@/hooks/useReflections';
import { useSettings } from '@/context/SettingsContext';
import { NAV_SHORTCUTS, openKeyboardHelp, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import { oppositeTheme } from '@/lib/themes';
import { transitionTheme } from '@/utils/themeTransition';
import { FOCUS_QUEUE_LIMIT, focusTaskTarget } from '@/utils/focusQueue';
import { hasStartedFocus } from '@/utils/focusTimerRules';
import { activityDaySearchTasks, matchesWorkspaceSearch, workspaceSearchTerms } from '@/utils/workspaceSearch';
import { buildActiveChildrenMap, computeEffectiveEstimateMinutes } from '@/utils/taskHierarchy';
import type { SegmentTask } from '@/types/tasks';

export interface CommandPaletteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  opener: React.MutableRefObject<HTMLElement | null>;
  onOpenQuickAdd: (initialText?: string) => void;
  onStartDay?: () => void;
  onEndDay?: () => void;
}

const RESULT_PAGE_SIZE = 6;

export function CommandPaletteDialog({
  open,
  onOpenChange,
  opener,
  onOpenQuickAdd,
  onStartDay,
  onEndDay,
}: CommandPaletteDialogProps) {
  const [search, setSearch] = useState('');
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const inFlight = useRef(new Set<string>());
  const input = useRef<HTMLInputElement>(null);
  const keepFocus = useRef(true);
  const { settings, resolvedTheme, systemTheme, updateSetting } = useSettings();
  const [, navigate] = useLocation();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const timer = useFocusTimer();
  const tasks = useTasks();
  const { goals, loading: goalsLoading, updateGoal } = useGoals();
  const { savedHabits, historyLogs, updateHistoryState } = useHabits();
  const { reflections, isLoaded: reflectionsLoaded, acquireFullHistory: acquireReflectionsHistory } = useReflections();
  const { acquireFullHistory: acquireTasksHistory } = tasks;
  useEffect(() => {
    if (!open) return;
    const leases = [acquireTasksHistory(), acquireReflectionsHistory()];
    void Promise.all(leases.map((lease) => lease.promise));
    return () => leases.forEach((lease) => lease.release());
  }, [open, acquireTasksHistory, acquireReflectionsHistory]);

  const run = (action: () => void) => {
    keepFocus.current = false;
    onOpenChange(false);
    requestAnimationFrame(() => {
      const main = document.getElementById('workspace-main');
      if (!openKeyboardOverlay()) main?.focus({ preventScroll: true });
      action();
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

  const deferredSearch = useDeferredValue(search);
  const terms = useMemo(() => workspaceSearchTerms(deferredSearch), [deferredSearch]);
  const searching = terms.length > 0;
  const { todayTasks: rawTodayTasks, getTasksForDate } = tasks;
  const todayTasks = useMemo(() => open ? activityDaySearchTasks(rawTodayTasks, getTasksForDate(todayId)) : [],
    [open, rawTodayTasks, getTasksForDate, todayId]);
  const searchableTasks = useMemo(() => open && searching
    ? [...new Map([...tasks.allTasks, ...todayTasks].map(task => [task.id, task])).values()] : [],
    [open, searching, tasks.allTasks, todayTasks]);
  const goalTitles = useMemo(() => new Map(goals.map(goal => [goal.id, goal.title])), [goals]);
  const taskById = useMemo(() => {
    const map = new Map<string, SegmentTask>();
    for (const task of tasks.storedTasks) map.set(task.id, task);
    for (const task of tasks.allTasks) map.set(task.id, task);
    for (const task of todayTasks) map.set(task.id, task);
    return map;
  }, [tasks.allTasks, tasks.storedTasks, todayTasks]);
  const activeChildrenByParent = useMemo(
    () => buildActiveChildrenMap(searchableTasks.length ? searchableTasks : todayTasks),
    [searchableTasks, todayTasks],
  );
  const taskResults = useMemo(() => (open && searching ? searchableTasks.filter(task => {
    const parent = task.parentTaskId ? taskById.get(task.parentTaskId) : undefined;
    const effectivePriority = task.parentTaskId && parent ? parent.priority : task.priority;
    const linkedChildTitles = (activeChildrenByParent.get(task.id) ?? []).map(child => child.title);
    return task.status === 'pending' && !task.deletedAt && matchesWorkspaceSearch(
      terms,
      task.title,
      parent?.title,
      task.notes,
      ...(task.tags ?? []),
      task.segmentName,
      task.dateId,
      task.status,
      effectivePriority ? ['high', 'medium', 'low'][effectivePriority - 1] : undefined,
      task.goalId ? goalTitles.get(task.goalId) : undefined,
      ...(task.subtasks ?? []).map(subtask => subtask.title),
      ...linkedChildTitles,
    );
  }) : todayTasks),
    [activeChildrenByParent, goalTitles, open, searchableTasks, searching, taskById, terms, todayTasks]);
  const sortedTasks = useMemo(() => {
    const dayRank = (date: string) => date === todayId ? 0 : date < todayId && date !== 'inbox' ? 1 : date === 'inbox' ? 3 : 2;
    const effectiveP = (task: SegmentTask) => {
      const parent = task.parentTaskId ? taskById.get(task.parentTaskId) : undefined;
      return (task.parentTaskId && parent ? parent.priority : task.priority) ?? 4;
    };
    return [...taskResults].sort((a, b) => dayRank(a.dateId) - dayRank(b.dateId)
      || (dayRank(a.dateId) === 1 ? b.dateId.localeCompare(a.dateId) : a.dateId.localeCompare(b.dateId))
      || effectiveP(a) - effectiveP(b) || a.title.localeCompare(b.title));
  }, [taskById, taskResults, todayId]);
  const habitResults = open && searching ? savedHabits.filter(habit => !habit.archivedAt &&
    matchesWorkspaceSearch(terms, habit.name, 'habit')) : [];
  const settingResults = open && searching ? SETTINGS_REGISTRY.filter(setting => matchesWorkspaceSearch(terms,
    setting.label, setting.description, CATEGORY_METADATA[setting.category].label, 'settings')) : [];
  const activityDate = parseLocalDateId(todayId);
  const changeResult = async (key: string, action: () => Promise<unknown>) => {
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setSaving([...inFlight.current]);
    try { await action(); setNotice('Saved.'); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save. Try again.'); }
    finally { inFlight.current.delete(key); setSaving([...inFlight.current]); }
  };
  const goalResults = open && searching ? goals.filter(goal => matchesWorkspaceSearch(terms, goal.title, goal.description,
    goal.term, goal.horizon, goal.type, goal.status, goal.deadline, goal.parentGoalId ? goalTitles.get(goal.parentGoalId) : undefined)) : [];
  const journalResults = open && searching ? reflections.filter(entry => matchesWorkspaceSearch(terms,
    'journal reflection', entry.date, ...journalFields(entry).flatMap(field => [field.heading, field.text]), entry.favorite ? 'favorite' : null)) : [];

  const focus = timer.activeSession;
  const cycleBreak = Boolean(focus && focus.phase !== 'focus');
  const running = focus?.status === 'running';
  const startFromQueue = !focus?.focusQueueAtEnd && queue.some(target => target.taskId.startsWith('goal:') || tasks.getTaskById(target.taskId)?.status === 'pending');
  const needsChoice = !cycleBreak && !focus?.taskId && !focus?.focusHabit && (hasStartedFocus(focus) || !startFromQueue);
  const focusBlocked = Boolean(timer.chill || timer.remoteChill || (!running && timer.remoteConflict));
  const startTask = (task: SegmentTask) => changeResult(task.id, async () => {
    const prepared = await tasks.prepareTaskForFocus(task.id);
    if (!(await timer.startFocusTask(focusTaskTarget(prepared)))) throw new Error('Focus could not be started.');
    openResult('/focus');
  });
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
      transitionTheme(() => { const next = oppositeTheme(resolvedTheme, systemTheme); void updateSetting('theme', next); });
    } },
    { label: 'Start Day', icon: Calendar, action: onStartDay ?? (() => openWorkspaceAction(navigate, 'start-day')) },
    { label: 'Day Closure', icon: Calendar, action: onEndDay ?? (() => openWorkspaceAction(navigate, 'close-day')) },
    { label: 'Keyboard shortcuts guide', keywords: 'help hotkeys keys shortcuts', icon: Search, action: () => openKeyboardHelp() },
    { label: 'Focus workspace', keywords: 'jump main content keyboard', icon: Target, action: () => focusPrimaryWorkspace() },
  ];
  const navigation = [
    ...NAV_SHORTCUTS.filter(item =>
      (item.key !== 'trophies' || settings.showTrophiesTab) &&
      (item.key !== 'matrix' || (FEATURES.taskBoards && settings.showMatrixTab))
    )
      .map(item => ({ label: item.label, path: item.href, keywords: item.key, icon: Calendar })),
    { label: 'Break timer', path: '/focus?tab=break', keywords: 'rest timer', icon: Coffee },
    { label: 'How to use karmyatra.', path: '/guide', keywords: 'guide help docs', icon: Search },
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

  return <CommandDialog open={open} onOpenChange={onOpenChange} title="Workspace search and commands" shouldFilter={false}
    onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}
    onCloseAutoFocus={event => {
      event.preventDefault();
      if (!keepFocus.current) return;
      const target = opener.current;
      if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
      else document.getElementById('workspace-main')?.focus({ preventScroll: true });
    }}>
    <CommandInput ref={input} aria-label="Search workspace" placeholder="Search tasks, habits, goals, journal, or settings…"
      value={search} onValueChange={value => { setSearch(value); setLimits({}); setNotice(''); }} />
    <p role="status" className={notice ? 'border-b border-border/50 bg-primary/8 px-4 py-2 text-xs font-medium text-foreground' : 'sr-only'}>{notice}</p>
    <CommandList className="max-h-[min(60dvh,30rem)]">
      {loading && <p role="status" className="px-4 py-2 text-xs text-muted-foreground">Searching workspace…</p>}
      {!searching && !tasks.loading && !taskResults.length && <p className="px-4 py-3 text-xs text-muted-foreground">No unfinished tasks for this activity day.</p>}
      {tasks.error && <p className="px-4 py-2 text-xs text-muted-foreground">{tasks.error}</p>}
      {taskResults.length > 0 && <CommandGroup heading={searching ? 'Tasks' : 'Today’s unfinished tasks'}>
        {page('Tasks', sortedTasks).map(task => {
          const queued = queuedIds.has(task.id);
          const pending = saving.includes(task.id);
          const parent = task.parentTaskId ? taskById.get(task.parentTaskId) : undefined;
          const effMinutes = computeEffectiveEstimateMinutes(task, activeChildrenByParent.get(task.id) ?? []).effectiveEstimatedMinutes;
          return <div key={task.id} className="flex items-center gap-1" role="presentation">
            <CommandItem value={`task:open:${task.id}`} aria-label={`Open task: ${task.title}`}
              onSelect={() => openResult(`/tasks?taskId=${encodeURIComponent(task.id)}`)} className="min-w-0 flex-1">
              <CheckSquare className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                <span>{task.title}</span>
                {parent && !parent.deletedAt && <span className="ml-1.5 text-[11px] text-muted-foreground">· Subtask of “{parent.title}”</span>}
              </span>
              <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground sm:inline">
                {[task.status === 'finished' ? 'Done' : task.dateId === 'inbox' ? 'Inbox' : task.dateId, effMinutes > 0 ? `${effMinutes}m` : ''].filter(Boolean).join(' · ')}
              </span>
            </CommandItem>
            {task.status === 'pending' && <CommandItem value={`task:queue:${task.id}`} disabled={queued || pending || full || tasks.loading}
              aria-label={`${queued ? 'Queued' : 'Add to Focus queue'}: ${task.title}`}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground" onSelect={() => void enqueue(task)}>
              {queued ? <><Check className="text-primary" /> Queued</> : pending ? 'Adding…' : full ? 'Queue full' : <><Plus /> <span>Queue<span className="sr-only"> task for Focus</span></span></>}
            </CommandItem>}
            <CommandItem value={`task:start:${task.id}`} disabled={pending || focusBlocked || running || cycleBreak} aria-label={`Start Focus for ${task.title}`} onSelect={() => void startTask(task)} className="shrink-0 text-xs">
              <Timer /><span className="hidden sm:inline">Focus</span>
            </CommandItem>
            <CommandItem value={`task:done:${task.id}`} disabled={pending} aria-label={`Complete ${task.title}`} onSelect={() => void changeResult(task.id, () => tasks.bulkSetStatus([task.id], 'finished'))} className="shrink-0 text-xs">
              <Check /><span className="hidden sm:inline">Done</span>
            </CommandItem>
          </div>;
        })}
        {more('Tasks', taskResults.length)}
      </CommandGroup>}
      {goalResults.length > 0 && <CommandGroup heading="Goals">
        {page('Goals', goalResults).map(goal => <div key={goal.id} className="flex items-center gap-1">
          <CommandItem value={`goal:${goal.id}`} className="min-w-0 flex-1" onSelect={() => openResult(`/goals?goalId=${encodeURIComponent(goal.id)}`)}>
            <Target className="text-primary" /><span className="min-w-0 flex-1 truncate">{goal.title}</span><span className="text-xs capitalize">{goal.status}</span>
          </CommandItem>
          {(goal.status === 'active' || goal.status === 'completed') && <CommandItem value={`goal:status:${goal.id}`} disabled={saving.includes(`goal:${goal.id}`)} aria-label={`${goal.status === 'completed' ? 'Reopen' : 'Complete'} goal ${goal.title}`}
            onSelect={() => void changeResult(`goal:${goal.id}`, () => updateGoal(goal.id, { status: goal.status === 'completed' ? 'active' : 'completed' }))}>
            <Check /><span>{goal.status === 'completed' ? 'Reopen' : 'Done'}</span>
          </CommandItem>}
        </div>)}
        {more('Goals', goalResults.length)}
      </CommandGroup>}
      {habitResults.length > 0 && <CommandGroup heading="Habits">
        {page('Habits', habitResults).map(habit => {
          const state = historyLogs[habit.id]?.[todayId];
          const completed = state?.status === 'finished';
          return <div key={habit.id} className="flex items-center gap-1">
            <CommandItem value={`habit:${habit.id}`} className="min-w-0 flex-1" onSelect={() => openResult(`/habit-tracker?habitId=${encodeURIComponent(habit.id)}`)}>
              <Flame className="text-primary" /><span className="truncate">{habit.name}</span>
            </CommandItem>
            {activityDate && isScheduledOnDate(habit, activityDate) && habit.type === "checkmark" && <CommandItem value={`habit:status:${habit.id}`} disabled={saving.includes(`habit:${habit.id}`)} aria-label={`${completed ? 'Reset' : 'Complete'} habit ${habit.name}`}
              onSelect={() => void changeResult(`habit:${habit.id}`, () => updateHistoryState(habit.id, todayId, { status: completed ? 'pending' : 'finished' }))}>
              <Check /><span>{completed ? 'Reset' : 'Done'}</span>
            </CommandItem>}
          </div>;
        })}
        {more('Habits', habitResults.length)}
      </CommandGroup>}
      {settingResults.length > 0 && <CommandGroup heading="Settings">
        {page('Settings', settingResults).map(setting => <CommandItem key={setting.id} value={`setting:${setting.id}`}
          onSelect={() => openResult(`/settings?category=${setting.category}&setting=${setting.id}`)}>
          <Settings /><span className="flex-1">{setting.label}</span><span className="text-xs text-muted-foreground">{CATEGORY_METADATA[setting.category].label}</span>
        </CommandItem>)}
        {more('Settings', settingResults.length)}
      </CommandGroup>}
      {journalResults.length > 0 && <CommandGroup heading="Journal">
        {page('Journal entries', journalResults).map(entry => <CommandItem key={entry.date} value={`journal:${entry.date}`}
          onSelect={() => openResult(`/accomplishments?date=${encodeURIComponent(entry.date)}`)}>
          <Calendar className="text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{journalFields(entry).find(field => field.text.trim())?.text || 'Journal entry'}</span>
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
      {searching && !loading && !taskResults.length && !goalResults.length && !journalResults.length && !habitResults.length && !settingResults.length && !commands.length && !navigation.length &&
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
