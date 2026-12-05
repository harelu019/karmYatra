import { focusHabitTarget } from '@/utils/focusHabitWork';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useProgressiveRenderCount } from '@/hooks/useProgressiveRenderCount';
import { useTaskFocusProgress } from '@/hooks/useTaskFocusProgress';
import { formatDigitalTimer, formatDurationSeconds } from '@/utils/focusTime';
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, CheckCircle2, Clock, GripVertical, Layers, Plus, Search, SkipBack, SkipForward, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useTasks } from '@/hooks/useTasks';
import { useHabits } from '@/hooks/useHabits';
import { useGoals } from '@/hooks/useGoals';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, shortcutBinding, shortcutMatches, shortcutPermitted, useShortcutHints, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import { Kbd } from '@/components/ui/kbd';
import { useTaskReorderGesture } from '@/hooks/useTaskReorderGesture';
import { fireConfettiBurst } from '@/lib/confetti';
import { useSearch } from 'wouter';
import { compareTaskManualOrder } from '@/utils/taskLists';
import {
  appendFocusQueueRange, FOCUS_QUEUE_LIMIT, focusTaskTarget, mergeFocusQueueDraft, nextFocusTarget,
  normalizeFocusQueue, orderFocusQueue, previousFocusTarget, toggleSelectAllFocusTargets,
} from '@/utils/focusQueue';
import { useWallClock } from '@/hooks/useWallClock';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { CssPresence } from '@/components/ui/css-motion';
import type { SegmentTask } from '@/types/tasks';
import type { FocusTaskTarget } from '@/types/focus';

const BUCKETS = ['All', 'Overdue', 'Today', 'Upcoming', 'Unscheduled', 'Completed'] as const;

function TaskProgressText({ taskId, progress, live, target, compact = false }: {
  taskId: string; progress: ReturnType<typeof useTaskFocusProgress>; live: boolean; target?: number; compact?: boolean;
}) {
  const now = useWallClock(1000, live);
  const { runSeconds, totalSeconds } = progress(taskId, live ? now : undefined);
  return <>
    <p className={`font-mono text-[11px] ${compact ? 'mt-0.5 tabular-nums opacity-60' : 'text-muted-foreground font-medium'}`}>
      <span className="text-primary font-semibold">{formatDigitalTimer(runSeconds)}</span>{compact && target ? ` / ${formatDigitalTimer(target)} target` : ' this run'}
      {' '}<span aria-hidden="true" className="opacity-40">·</span> {formatDigitalTimer(totalSeconds)} total
    </p>
    {!compact && Boolean(target) && <span className="grow basis-full text-[11px] text-muted-foreground mt-0.5">
      {runSeconds >= target! ? 'Target reached. Keep going or switch whenever you choose.' : 'An alert will let you know when this run reaches the limit. The timer keeps going.'}
    </span>}
  </>;
}

export function FocusTaskPicker({ minimal = false, immersive = false }: { minimal?: boolean; immersive?: boolean }) {
  const timer = useFocusTimer();
  const { settings } = useSettings();
  const reduced = usePrefersReducedMotion() || settings.reduceMotion || settings.performanceMode;
  const motionAllowed = React.useRef(!reduced);
  motionAllowed.current = !reduced;
  const routeSearch = useSearch();
  const reorderHelpId = React.useId();
  const owner = React.useId();
  const base = React.useRef<FocusTaskTarget[]>([]);
  const pointerStart = React.useRef<string[]>([]);
  const [keyboardDrag, setKeyboardDrag] = React.useState<{ id: string; order: string[] }>();
  const [announcement, setAnnouncement] = React.useState('');
  const completedInFlight = React.useRef(false);
  const optionsTrigger = React.useRef<HTMLButtonElement>(null);
  const progress = useTaskFocusProgress();
  const { allTasks, getTaskById, setTaskStatus, addTask } = useTasks();
  const { savedHabits } = useHabits();
  const { goals } = useGoals();
  const { getFocusSecondsForTask } = useFocusSessions();
  const [open, setOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const deferredSearch = React.useDeferredValue(search);
  const [kind, setKind] = React.useState<'Tasks' | 'Habits' | 'Goals'>('Tasks');
  const [bucket, setBucket] = React.useState<typeof BUCKETS[number]>('Today');
  const [draft, setDraft] = React.useState<FocusTaskTarget[]>([]);
  const [savingDone, setSavingDone] = React.useState(false);
  const [savingQueue, setSavingQueue] = React.useState(false);
  const savingQueueRef = React.useRef(false);
  const session = timer.activeSession;
  const task = session?.taskId ? getTaskById(session.taskId) : undefined;
  const queue = session?.focusQueue ?? [];
  const eligible = (target: FocusTaskTarget) => target.taskId.startsWith('goal:') || getTaskById(target.taskId)?.status === 'pending';
  const next = session?.focusQueueAtEnd ? undefined : nextFocusTarget(queue, session?.taskId, eligible);
  const previous = previousFocusTarget(queue, session?.taskId, session?.focusQueueAtEnd, eligible);
  const { todayId: activityTodayId } = useActivityDay();
  const today = activityTodayId;
  const classify = React.useCallback(
    (item: SegmentTask) => item.status === 'finished' ? 'Completed' : item.isInbox || !item.dateId || item.dateId === 'inbox' ? 'Unscheduled' : item.dateId < today ? 'Overdue' : item.dateId === today ? 'Today' : 'Upcoming',
    [today],
  );
  const normalizedSearch = deferredSearch.trim().toLowerCase();
  const tasks = React.useMemo(() => {
    if (!open || kind !== 'Tasks') return [];
    return allTasks
      .filter((item) =>
        item.status !== 'dropped' &&
        (bucket === 'All' || classify(item) === bucket) &&
        (!normalizedSearch || `${item.title} ${item.segmentName}`.toLowerCase().includes(normalizedSearch)),
      )
      .sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b));
  }, [allTasks, bucket, classify, kind, normalizedSearch, open]);
  const visibleTaskLimit = useProgressiveRenderCount(tasks.length, `${open}:${bucket}:${normalizedSearch}`, 30, 35);
  const draftIds = React.useMemo(() => new Set(draft.map((target) => target.taskId)), [draft]);
  const matchingHabits = React.useMemo(() => {
    if (!open || kind !== 'Habits') return [];
    return savedHabits
      .filter((item) => !item.archivedAt && (!normalizedSearch || item.name.toLowerCase().includes(normalizedSearch)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [kind, normalizedSearch, open, savedHabits]);
  const otherTargets: FocusTaskTarget[] = React.useMemo(
    () => (open && kind === 'Goals' ? goals.filter(item => item.status === 'active').map(item => ({ taskId: `goal:${item.id}`, taskTitle: item.title })) : []),
    [goals, kind, open],
  );
  const matchingOtherTargets = React.useMemo(
    () => otherTargets
      .filter(item => !normalizedSearch || item.taskTitle.toLowerCase().includes(normalizedSearch))
      .sort((a, b) => a.taskTitle.localeCompare(b.taskTitle)),
    [normalizedSearch, otherTargets],
  );
  const lastClickedTaskIdRef = React.useRef<string | null>(null);

  const handleTaskClick = (item: SegmentTask, event: React.MouseEvent) => {
    const selected = draft.some(target => target.taskId === item.id);
    if (event.shiftKey && lastClickedTaskIdRef.current && lastClickedTaskIdRef.current !== item.id) {
      const lastIndex = tasks.findIndex(t => t.id === lastClickedTaskIdRef.current);
      const currentIndex = tasks.findIndex(t => t.id === item.id);
      if (lastIndex !== -1 && currentIndex !== -1) {
        const result = appendFocusQueueRange(draft, tasks, lastClickedTaskIdRef.current, item.id, FOCUS_QUEUE_LIMIT);
        setDraft(result.next);
        if (result.reachedLimit) toast.warning(`Reached queue limit (${FOCUS_QUEUE_LIMIT} items)`);
        lastClickedTaskIdRef.current = item.id;
        return;
      }
    }

    if (selected) {
      setDraft(items => items.filter(target => target.taskId !== item.id));
      lastClickedTaskIdRef.current = null;
    } else {
      if (draft.length >= FOCUS_QUEUE_LIMIT) {
        toast.warning(`Queue limit reached (${FOCUS_QUEUE_LIMIT} items)`);
        return;
      }
      setDraft(items => [...items, focusTaskTarget(item)]);
      lastClickedTaskIdRef.current = item.id;
    }
  };

  const handleSelectAllVisible = () => {
    const result = toggleSelectAllFocusTargets(draft, tasks, FOCUS_QUEUE_LIMIT);
    setDraft(result.next);
    if (result.reachedLimit) toast.warning(`Added tasks up to limit (${FOCUS_QUEUE_LIMIT})`);
  };

  const openPicker = async () => {
    if (!await timer.openFocusQueue(owner)) return;
    const current = timer.getActiveSession();
    const currentTask = current?.taskId ? getTaskById(current.taskId) : undefined;
    base.current = normalizeFocusQueue(current?.focusQueue);
    const existing = base.current.filter(target => getTaskById(target.taskId)?.status !== 'dropped');
    setKeyboardDrag(undefined);
    setAnnouncement('');
    lastClickedTaskIdRef.current = null;
    if (currentTask?.status === 'pending' && existing.length < FOCUS_QUEUE_LIMIT && !existing.some(target => target.taskId === currentTask.id)) existing.unshift(focusTaskTarget(currentTask));
    setKind(current?.focusHabit && !current.taskId ? 'Habits' : 'Tasks'); setBucket('Today'); setSearch(''); setDraft(existing); setOpen(true);
  };
  const closePicker = () => { setOpen(false); timer.closeFocusQueue(owner); };
  const openPickerRef = React.useRef(openPicker);
  openPickerRef.current = openPicker;
  React.useEffect(() => {
    const chooseTask = () => {
      const immersionOpen = Boolean(document.querySelector('[data-break-immersive-overlay][data-state="open"]'));
      if (immersive === immersionOpen) void openPickerRef.current();
    };
    window.addEventListener('karmyatra:choose-focus-task', chooseTask);
    return () => {
      window.removeEventListener('karmyatra:choose-focus-task', chooseTask);
      timer.closeFocusQueue(owner);
    };
  }, [immersive, owner, timer.closeFocusQueue]);
  React.useEffect(() => {
    if (session?.focusHabit !== undefined || !session?.taskId?.startsWith('habit:')) return;
    const habit = savedHabits.find(item => session.taskId === `habit:${item.id}` && !item.archivedAt);
    if (habit) timer.adoptLegacyFocusHabit(focusHabitTarget(habit));
  }, [session?.focusHabit, session?.taskId, savedHabits, timer.adoptLegacyFocusHabit]);
  React.useEffect(() => {
    if (immersive) return;
    const params = new URLSearchParams(routeSearch);
    if (!params.has('chooseTask')) return;
    params.delete('chooseTask');
    const query = params.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (query ? `?${query}` : ''));
    openPickerRef.current();
  }, [immersive, routeSearch]);

  const markDoneButton = React.useRef<HTMLButtonElement>(null);
  const hasKeyboard = useShortcutHints(settings);

  const markDone = async (element?: HTMLButtonElement | null) => {
    if (!task || task.status !== 'pending' || completedInFlight.current) return;
    completedInFlight.current = true;
    setSavingDone(true);
    const rect = element?.getBoundingClientRect();
    const scene = immersive && element ? element.closest('[data-break-immersive-overlay]') : null;
    try {
      await setTaskStatus(task.id, 'finished');
      toast.success('Task marked finished.');
      if (rect && scene?.isConnected && scene.getAttribute('data-state') === 'open' && motionAllowed.current) {
        fireConfettiBurst({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, 18);
      }
    } catch { toast.error('Could not finish the task. Please try again.'); }
    finally { completedInFlight.current = false; setSavingDone(false); }
  };
  const shortcutState = React.useRef({
    previous,
    next,
    task,
    savingDone,
    openPicker,
    markDone,
    selectTarget: timer.selectFocusQueueTarget,
  });
  shortcutState.current = {
    previous,
    next,
    task,
    savingDone,
    openPicker,
    markDone,
    selectTarget: timer.selectFocusQueueTarget,
  };
  React.useEffect(() => {
    if (!settings.enableShortcuts) return;
    const bindings = settings.keyboardBindings || {};
    const queueKey = shortcutBinding(bindings, 'focus:queue');
    const prevKey = shortcutBinding(bindings, 'focus:prevTask');
    const nextKey = shortcutBinding(bindings, 'focus:nextTask');
    const doneKey = shortcutBinding(bindings, 'focus:markDone');
    const onKeyDown = (event: KeyboardEvent) => {
      if (open || creating) return;
      if (!canHandleFocusShortcut(event, immersive)) return;
      const overlay = openKeyboardOverlay();
      if (overlay && (!immersive || !overlay.hasAttribute('data-break-immersive-overlay'))) return;
      const current = shortcutState.current;
      if (shortcutPermitted(queueKey, settings.enableCharacterShortcuts) && shortcutMatches(event, queueKey)) {
        event.preventDefault();
        void current.openPicker();
      } else if (shortcutPermitted(prevKey, settings.enableCharacterShortcuts) && shortcutMatches(event, prevKey) && current.previous) {
        event.preventDefault();
        current.selectTarget(current.previous.taskId);
      } else if (shortcutPermitted(nextKey, settings.enableCharacterShortcuts) && shortcutMatches(event, nextKey) && current.next) {
        event.preventDefault();
        current.selectTarget(current.next.taskId);
      } else if (shortcutPermitted(doneKey, settings.enableCharacterShortcuts) && shortcutMatches(event, doneKey) && current.task && current.task.status === 'pending' && !current.savingDone) {
        event.preventDefault();
        void current.markDone(markDoneButton.current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [creating, immersive, open, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings]);
  const persistedQueue = JSON.stringify(normalizeFocusQueue(queue));
  React.useEffect(() => {
    if (!open) return;
    const latest = JSON.parse(persistedQueue) as FocusTaskTarget[];
    const previous = base.current;
    if (JSON.stringify(previous) === persistedQueue) return;
    base.current = latest;
    setDraft(items => mergeFocusQueueDraft(previous, items, latest));
  }, [open, persistedQueue]);

  const ids = draft.map(target => target.taskId);
  const gesture = useTaskReorderGesture({
    ids, busy: Boolean(keyboardDrag) || savingQueue, scope: `focus-queue:${open}:${persistedQueue}`,
    scrollContainer: '[data-focus-queue-scroll]',
    onStart: () => { pointerStart.current = ids; setAnnouncement(''); },
    onReorder: order => setDraft(items => orderFocusQueue(items, order)),
    onCommit: () => { pointerStart.current = []; },
    onCancel: () => {
      const start = pointerStart.current;
      if (start.length) {
        setDraft(items => orderFocusQueue(items, start));
        setAnnouncement('Reorder cancelled.');
      }
      pointerStart.current = [];
    },
  });
  const keyboardReorder = (event: React.KeyboardEvent, target: FocusTaskTarget) => {
    if (event.target !== event.currentTarget || gesture.activeId) return;
    if (!keyboardDrag && settings.enableShortcuts) {
      const delBinding = shortcutBinding(settings.keyboardBindings, 'list:delete');
      if (shortcutPermitted(delBinding, settings.enableCharacterShortcuts) && shortcutMatches(event.nativeEvent, delBinding)) {
        event.preventDefault();
        event.stopPropagation();
        const index = ids.indexOf(target.taskId);
        const remainingIds = ids.filter(id => id !== target.taskId);
        const nextFocusId = remainingIds[Math.min(index, remainingIds.length - 1)];
        setDraft(items => items.filter(item => item.taskId !== target.taskId));
        setAnnouncement(`Removed ${target.taskTitle} from focus queue.`);
        requestAnimationFrame(() => {
          if (nextFocusId) {
            const nextEl = document.querySelector<HTMLElement>(`[data-focus-queue-scroll] [data-keyboard-item="${CSS.escape(nextFocusId)}"]`);
            nextEl?.focus({ preventScroll: true });
          } else {
            document.querySelector<HTMLInputElement>('[data-keyboard-primary-overlay] [data-keyboard-search]')?.focus({ preventScroll: true });
          }
        });
        return;
      }
    }
    if (draft.length < 2) return;
    const activate = event.key === ' ' || event.key === 'Enter';
    if (!keyboardDrag && activate) {
      event.preventDefault();
      setKeyboardDrag({ id: target.taskId, order: ids });
      setAnnouncement(`Picked up ${target.taskTitle}. Use the arrow keys to move, Enter to drop, or Escape to cancel.`);
      return;
    }
    if (keyboardDrag?.id !== target.taskId) return;
    const index = ids.indexOf(target.taskId);
    if (activate || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') setDraft(items => orderFocusQueue(items, keyboardDrag.order));
      setAnnouncement(event.key === 'Escape' ? 'Reorder cancelled.' : `Dropped ${target.taskTitle}, position ${index + 1} of ${ids.length}.`);
      setKeyboardDrag(undefined);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1
      : Math.max(0, Math.min(ids.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)));
    const order = ids.filter(id => id !== target.taskId);
    order.splice(nextIndex, 0, target.taskId);
    setDraft(items => orderFocusQueue(items, order));
    setAnnouncement(`${target.taskTitle}, position ${nextIndex + 1} of ${ids.length}.`);
    const handle = event.currentTarget;
    requestAnimationFrame(() => { if (handle instanceof HTMLElement) handle.scrollIntoView({ block: 'nearest' }); });
  };
  const saveDraft = async (chooseId?: string) => {
    if (savingQueueRef.current || keyboardDrag || gesture.activeId) return;
    savingQueueRef.current = true;
    setSavingQueue(true);
    try { if (await timer.saveFocusQueueDraft(owner, base.current, draft, chooseId)) closePicker(); }
    catch { toast.error('Could not save the Focus queue. Please try again.'); }
    finally { savingQueueRef.current = false; setSavingQueue(false); }
  };
  const live = session?.status === 'running' && session.phase === 'focus';
  const currentTarget = queue.find(target => target.taskId === session?.taskId)?.targetSeconds;
  const plain = 'rounded-md px-1.5 py-1 text-[10px] font-medium opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100 disabled:opacity-20';
  const showHints = !immersive && hasKeyboard && settings.enableShortcuts;
  const queueHint = shortcutBinding(settings.keyboardBindings, 'focus:queue');
  const prevHint = shortcutBinding(settings.keyboardBindings, 'focus:prevTask');
  const nextHint = shortcutBinding(settings.keyboardBindings, 'focus:nextTask');
  const doneHint = shortcutBinding(settings.keyboardBindings, 'focus:markDone');
  const hintKbdClass = 'ml-1 hidden h-4 min-w-4 px-1 text-[9px] leading-none sm:inline-flex';
  return <>
    <div data-focus-task-picker="true" className={`focus-task-reveal group relative z-20 mx-auto w-full max-w-lg ${minimal ? 'min-h-[44px]' : ''}`}>
      {minimal ? <p title={task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? 'No focus item linked'} className="min-h-5 truncate text-sm font-bold opacity-45">{task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? 'No focus item linked'}</p> : null}
      {session?.focusHabit && session.taskId && session.taskId !== `habit:${session.focusHabit.habitId}` && <p className="truncate text-[11px] font-medium opacity-80" title={session.focusHabit.name}>Tracking {session.focusHabit.name}</p>}
      {session?.taskId && <TaskProgressText taskId={session.taskId} progress={progress} live={live} target={currentTarget} compact />}
      <div className={`${minimal ? 'focus-task-options flex flex-wrap items-center justify-center transition-opacity' : 'flex flex-wrap items-center gap-2'}`}>
        <button ref={optionsTrigger} type="button" onClick={openPicker} className={`${plain} inline-flex items-center`}>
          {minimal ? session?.taskId ? 'Change focus item' : 'Choose an item to focus' : 'Choose focus items & order'}
        </button>
        {previous && <button type="button" title={`Previous: ${previous.taskTitle}`} onClick={() => timer.selectFocusQueueTarget(previous.taskId)} className={`${plain} inline-flex items-center gap-1`}><SkipBack className="h-3 w-3" />Previous item</button>}
        {next && <button type="button" title={`Next: ${next.taskTitle}`} onClick={() => timer.selectFocusQueueTarget(next.taskId)} className={`${plain} inline-flex items-center gap-1`}><SkipForward className="h-3 w-3" />Next item</button>}
        {task && <button ref={markDoneButton} type="button" disabled={savingDone || task.status !== 'pending'} onClick={event => void markDone(event.currentTarget)} className={`${plain} inline-flex items-center gap-1`}><CheckCircle2 className="h-3 w-3" />{savingDone ? 'Saving…' : task.status === 'finished' ? 'Done' : 'Mark done'}</button>}
        <button type="button" onClick={() => setCreating(true)} className={plain}>New task</button>
      </div>
    </div>
    <Dialog.Root open={open} onOpenChange={nextOpen => { if (!nextOpen) closePicker(); }}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10020] bg-black/75" />
      <Dialog.Content data-keyboard-primary-overlay onKeyDown={event => {
        if (!settings.enableShortcuts || event.defaultPrevented || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey ||
            !(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-keyboard-item')) return;
        const previous = shortcutMatches(event.nativeEvent, shortcutBinding(settings.keyboardBindings, 'list:previous'));
        if (!previous && !shortcutMatches(event.nativeEvent, shortcutBinding(settings.keyboardBindings, 'list:next'))) return;
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-keyboard-item]'));
        const next = items[items.indexOf(event.target) + (previous ? -1 : 1)];
        if (next) { event.preventDefault(); next.focus(); }
      }} onEscapeKeyDown={event => {
        if (!keyboardDrag) return;
        event.preventDefault();
        setDraft(items => orderFocusQueue(items, keyboardDrag.order));
        setKeyboardDrag(undefined);
        setAnnouncement('Reorder cancelled.');
      }} onCloseAutoFocus={event => { event.preventDefault(); optionsTrigger.current?.focus({ preventScroll: true }); }} className="fixed left-1/2 top-1/2 z-[10021] flex max-h-[90dvh] w-[min(96vw,1060px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto outline-none text-foreground lg:flex-row lg:items-start lg:justify-center lg:gap-5 lg:overflow-visible lg:pointer-events-none">
        {/* Main Picker Modal Card */}
        <div className="pointer-events-auto flex w-full flex-col overflow-hidden app-popup-surface rounded-[28px] border border-border/80 shadow-2xl lg:w-[min(640px,56vw)] lg:max-h-[88dvh]">
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary shadow-xs">
                <Layers className="h-5 w-5" />
              </div>
              <div>
                <Dialog.Title className="font-serif text-2xl font-semibold tracking-tight">Your focus queue</Dialog.Title>
                <Dialog.Description className="text-xs text-muted-foreground mt-0.5">Search and select tasks, habits, or goals to build your queue below.</Dialog.Description>
              </div>
            </div>
            <Dialog.Close aria-label="Close focus queue" className="rounded-xl p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground transition"><X className="h-5 w-5" /></Dialog.Close>
          </header>

          {/* Main Picker Body */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
            <p role="status" className="sr-only">{announcement || gesture.announcement}</p>
            
            {/* Search + New Task */}
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <WorkspaceSearchInput
                autoFocus
                value={search}
                onValueChange={setSearch}
                aria-label="Search focus items"
                placeholder="Search tasks, habits or goals…"
                variant="hero"
                containerClassName="min-w-0 flex-1 w-full"
              />
              <button
                type="button"
                onClick={() => { setCreating(true); }}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 h-11 shrink-0 rounded-2xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90 transition"
              >
                <Plus className="h-4 w-4" /> New task
              </button>
            </div>

            {/* Kind switchers & bucket filters */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-border/50 pb-3">
              <div className="flex gap-1.5 bg-muted/60 p-1 rounded-2xl shrink-0">
                {(['Tasks', 'Habits', 'Goals'] as const).map(value => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={kind === value}
                    onClick={() => setKind(value)}
                    className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                      kind === value
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {value}
                  </button>
                ))}
              </div>
              {kind === 'Tasks' && (
                <div className="flex flex-wrap gap-1 items-center">
                  {BUCKETS.map(value => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={bucket === value}
                      onClick={() => setBucket(value)}
                      className={`rounded-xl px-2.5 py-1.5 text-xs font-medium transition-all ${
                        bucket === value
                          ? 'bg-primary/15 text-primary font-semibold'
                          : 'text-muted-foreground hover:bg-muted'
                      }`}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quick multi-select bar for tasks */}
            {kind === 'Tasks' && (
              <div className="flex items-center justify-between gap-2 px-1 text-xs">
                <span className="text-muted-foreground font-medium hidden sm:inline">
                  Tip: Hold <span className="font-mono font-semibold bg-muted px-1.5 py-0.5 rounded border border-border/60">Shift</span> + click to pick a range
                </span>
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  className="text-xs font-semibold text-primary hover:underline ml-auto"
                >
                  {tasks.length > 0 && tasks.every(item => draftIds.has(item.id))
                    ? 'Deselect visible'
                    : 'Select all visible'}
                </button>
              </div>
            )}

            {/* Items list */}
            <div className="max-h-[340px] lg:max-h-[440px] overflow-y-auto pr-1 space-y-2">
              {kind === 'Tasks' ? (
                tasks.length ? tasks.slice(0, visibleTaskLimit).map(item => {
                  const selected = draftIds.has(item.id);
                  const focusedSeconds = getFocusSecondsForTask(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={!selected && draft.length >= FOCUS_QUEUE_LIMIT}
                      onClick={(event) => handleTaskClick(item, event)}
                      className={`flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all ${
                        selected
                          ? 'border-primary/40 bg-primary/10 shadow-xs'
                          : 'border-border/60 bg-card/60 hover:bg-muted/60 hover:border-border'
                      }`}
                    >
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-all ${
                        selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'
                      }`}>
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">{item.title}</span>
                        <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                          {classify(item)}{focusedSeconds > 0 ? ` · ${formatDurationSeconds(focusedSeconds)} focused` : ''}
                        </span>
                      </span>
                    </button>
                  );
                }) : <p className="py-8 text-center text-sm text-muted-foreground">No matching tasks found.</p>
              ) : kind === 'Habits' ? (
                <div className="space-y-2">
                  <p className="px-1 text-xs text-muted-foreground">Track one habit alongside your focus session. You can switch habits at any time.</p>
                  {matchingHabits.map(habit => {
                    const target = focusHabitTarget(habit);
                    const tracked = session?.focusHabit?.habitId === habit.id;
                    return (
                      <button key={habit.id} type="button" aria-pressed={tracked} onClick={() => timer.setFocusHabit(tracked ? null : target)} className={`flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all ${tracked ? 'border-primary/40 bg-primary/15 shadow-xs' : 'border-border/60 bg-card/60 hover:bg-muted/60 hover:border-border'}`}>
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all ${tracked ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>
                          {tracked && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{habit.name}</span>
                          <span className="block text-xs font-medium text-muted-foreground">
                            {[target.trackMinutes ? 'Logs focus time' : 'Habit', target.expectedSeconds ? `${target.expectedSeconds / 60} min expected` : ''].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {tracked && <span className="shrink-0 rounded-full bg-primary/20 px-2.5 py-1 text-xs font-bold text-primary">Tracking</span>}
                      </button>
                    );
                  })}
                  {!matchingHabits.length && <p className="py-8 text-center text-sm text-muted-foreground">No matching habits found.</p>}
                </div>
              ) : (
                <div className="space-y-2">
                  {matchingOtherTargets.length ? matchingOtherTargets.map(target => {
                    const selected = draft.some(item => item.taskId === target.taskId);
                    const seconds = progress(target.taskId).totalSeconds;
                    return (
                      <button key={target.taskId} type="button" aria-pressed={selected} disabled={!selected && draft.length >= FOCUS_QUEUE_LIMIT} onClick={() => setDraft(items => selected ? items.filter(item => item.taskId !== target.taskId) : [...items, target])} className={`flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all ${selected ? 'border-primary/40 bg-primary/10 shadow-xs' : 'border-border/60 bg-card/60 hover:bg-muted/60 hover:border-border'}`}>
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-all ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>
                          {selected && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{target.taskTitle}</span>
                          <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                            Goal{seconds > 0 ? ` · ${formatDurationSeconds(seconds)} focused` : ''}
                          </span>
                        </span>
                      </button>
                    );
                  }) : <p className="py-8 text-center text-sm text-muted-foreground">No matching goals found.</p>}
                </div>
              )}
            </div>
          </div>

          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-6 py-4">
            <span className="text-xs font-medium text-muted-foreground">
              {kind === 'Habits' ? session?.focusHabit ? `Tracking ${session.focusHabit.name}` : 'No habit selected' : `${draft.length} items in focus queue`}
            </span>
            <div className="flex items-center gap-2.5">
              <Dialog.Close className="rounded-xl border border-border px-4 py-2.5 text-xs font-semibold hover:bg-muted transition">Cancel</Dialog.Close>
              <button type="button" disabled={savingQueue || Boolean(keyboardDrag || gesture.activeId)} onClick={() => { if (kind === 'Habits') closePicker(); else void saveDraft(); }} className="rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90 transition disabled:cursor-not-allowed disabled:opacity-40">
                {kind === 'Habits' ? 'Done' : `Save queue · ${draft.length}`}
              </button>
            </div>
          </footer>
        </div>

        {/* Independent Floating Right-Hand Active Queue Side-Car (appears once >= 1 item is added) */}
        <CssPresence open={draft.length > 0}>
          {(presenceState) => (
            <aside
              data-state={presenceState}
              aria-label="Active focus queue"
              className="ui-presence-slide-right pointer-events-auto mt-3 flex w-full max-h-[42dvh] flex-col overflow-hidden app-popup-surface rounded-[26px] border border-border/80 shadow-2xl lg:mt-0 lg:w-[380px] lg:max-h-[88dvh] lg:shrink-0"
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-muted/20 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 text-xs font-bold text-primary font-mono tabular-nums">
                    {draft.length}
                  </span>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Active Queue
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                    / {FOCUS_QUEUE_LIMIT}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft([])}
                  className="text-[11px] font-medium text-muted-foreground hover:text-destructive transition-colors"
                >
                  Clear all
                </button>
              </div>

              <ul
                {...gesture.handlers}
                data-focus-queue-scroll
                data-keyboard-primary
                tabIndex={-1}
                aria-label="Focus order and targets"
                className="task-reorder-list min-h-0 flex-1 space-y-2 overflow-y-auto p-4 overscroll-contain"
                style={{ touchAction: 'pan-y pinch-zoom' }}
              >
                {draft.map((target, index) => {
                  const isDragging = gesture.activeId === target.taskId;
                  return (
                    <li
                      key={target.taskId}
                      id={target.taskId}
                      data-task-reorder-row={target.taskId}
                      data-reorder-label={target.taskTitle}
                      style={{ overflow: 'visible' }}
                    >
                      <div
                        data-task-reorder-content
                        className={`group app-panel-fill rounded-xl border p-3 transition-[background-color,border-color,box-shadow] duration-150 relative select-none ${
                          isDragging
                            ? 'border-primary/60 bg-card shadow-lg ring-1 ring-primary/40 z-10 cursor-grabbing'
                            : keyboardDrag?.id === target.taskId
                            ? 'ring-2 ring-primary bg-primary/5 border-primary/50'
                            : 'border-border/70 hover:border-primary/40 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            data-task-open
                            className="cursor-grab text-muted-foreground/60 hover:text-primary transition-colors active:cursor-grabbing p-0.5 touch-none"
                            aria-hidden="true"
                          >
                            <GripVertical className="h-3.5 w-3.5" />
                          </span>
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary/15 font-mono text-[10px] font-bold text-primary tabular-nums">
                            {index + 1}
                          </span>
                          <span
                            data-keyboard-item={target.taskId}
                            tabIndex={0}
                            role={draft.length > 1 ? 'button' : undefined}
                            aria-label={draft.length > 1 ? `Reorder ${target.taskTitle}, position ${index + 1} of ${draft.length}` : target.taskTitle}
                            aria-describedby={draft.length > 1 ? reorderHelpId : undefined}
                            aria-pressed={draft.length > 1 ? keyboardDrag?.id === target.taskId : undefined}
                            onKeyDown={event => keyboardReorder(event, target)}
                            onClick={event => {
                              if (event.detail !== 0 || draft.length < 2) return;
                              setKeyboardDrag(current => current?.id === target.taskId ? undefined : { id: target.taskId, order: ids });
                              setAnnouncement(`${target.taskTitle}, position ${index + 1} of ${ids.length}.`);
                            }}
                            className="min-w-0 flex-1 cursor-grab break-words rounded text-xs font-semibold text-foreground tracking-tight focus-visible:outline focus-visible:outline-primary active:cursor-grabbing"
                          >
                            {target.taskTitle}
                          </span>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={savingQueue || !eligible(target)}
                              onClick={() => void saveDraft(target.taskId)}
                              className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground shadow-xs hover:opacity-90 transition disabled:opacity-40"
                            >
                              Focus now
                            </button>
                            <button
                              type="button"
                              onClick={() => setDraft(items => items.filter(item => item.taskId !== target.taskId))}
                              aria-label={`Remove ${target.taskTitle} from queue`}
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 pl-7">
                          <TaskProgressText taskId={target.taskId} progress={progress} live={false} target={target.targetSeconds} compact />
                          <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground ml-auto bg-muted/40 px-2.5 py-1 rounded-lg border border-border/50">
                            <Clock className="h-3 w-3 text-primary" />
                            <span>Limit</span>
                            <input
                              type="number"
                              min="1"
                              step="1"
                              inputMode="numeric"
                              placeholder="None"
                              aria-label={`Focus time limit in minutes for ${target.taskTitle}`}
                              value={target.targetSeconds ? target.targetSeconds / 60 : ''}
                              onChange={event => {
                                const minutes = event.target.valueAsNumber;
                                if (event.target.value && (!Number.isFinite(minutes) || minutes < 1 || !Number.isSafeInteger(Math.round(minutes * 60)))) return;
                                setDraft(items => items.map(item => item.taskId === target.taskId ? { ...item, targetSeconds: event.target.value ? Math.round(minutes * 60) : undefined } : item));
                              }}
                              className="w-14 rounded border border-border/60 bg-background px-1.5 py-0.5 text-[11px] font-semibold text-foreground text-center focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                            <span>min</span>
                          </label>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </aside>
          )}
        </CssPresence>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>

    <Dialog.Root open={creating} onOpenChange={setCreating}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10030] bg-black/70" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-[10031] max-h-[90dvh] w-[min(94vw,680px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto app-popup-surface rounded-[28px] border border-border/80 p-6 text-foreground shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <Dialog.Title className="text-lg font-semibold tracking-tight">New focus task</Dialog.Title>
          <Dialog.Close aria-label="Close" className="rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition"><X className="h-4 w-4" /></Dialog.Close>
        </div>
        <Dialog.Description className="mb-4 text-xs text-muted-foreground">Create a task and add it directly to your focus queue.</Dialog.Description>
        <SmartCaptureInput captureScope="focus-task" autoFocus defaultDateId={today} onClose={() => setCreating(false)} onAddTask={async input => {
          const created = await addTask(input);
          if (created) {
            const target = focusTaskTarget(created);
            const saved = await timer.appendFocusQueueTask(target);
            if (saved === 'full') toast.warning('Task created. Remove an item from the full Focus queue to add it.');
            else if (saved !== 'queued') toast.warning('Task created. Reopen the Focus queue to add it.');
          }
          setCreating(false);
        }} />
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  </>;
}
