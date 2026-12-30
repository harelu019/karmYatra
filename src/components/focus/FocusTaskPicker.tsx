import { focusHabitTarget } from '@/utils/focusHabitWork';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useProgressiveRenderCount } from '@/hooks/useProgressiveRenderCount';
import { useTaskFocusProgress } from '@/hooks/useTaskFocusProgress';
import { formatDigitalTimer, formatDurationSeconds } from '@/utils/focusTime';
import * as React from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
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
import { orderPriorityTasksWithSubtasks } from '@/utils/startDayPriorities';
import { buildActiveChildrenMap, formatCompactMinutes, resolveEffectiveTaskMetadata } from '@/utils/taskHierarchy';
import type { SegmentTask } from '@/types/tasks';
import type { FocusTaskTarget } from '@/types/focus';

const BUCKETS = ['All', 'Overdue', 'Today', 'Upcoming', 'Unscheduled', 'Completed'] as const;

function TaskProgressText({ taskId, progress, live, target, compact = false, keepRunningDuringImmersion = false }: {
  taskId: string; progress: ReturnType<typeof useTaskFocusProgress>; live: boolean; target?: number; compact?: boolean; keepRunningDuringImmersion?: boolean;
}) {
  const now = useWallClock(1000, live, 0, keepRunningDuringImmersion);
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
  const returnFocusElement = React.useRef<HTMLElement | null>(null);
  const createTaskTrigger = React.useRef<HTMLElement | null>(null);
  const progress = useTaskFocusProgress();
  const { allTasks, getTaskById, setTaskStatus, addTask, addTaskWithSubtasks } = useTasks();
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
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const today = dayCycle?.activeDayId ?? clockTodayId;
  const classify = React.useCallback(
    (item: SegmentTask) => item.status === 'finished' ? 'Completed' : item.isInbox || !item.dateId || item.dateId === 'inbox' ? 'Unscheduled' : item.dateId < today ? 'Overdue' : item.dateId === today ? 'Today' : 'Upcoming',
    [today],
  );
  const normalizedSearch = deferredSearch.trim().toLowerCase();
  const allTasksById = React.useMemo(() => new Map(allTasks.map((item) => [item.id, item])), [allTasks]);
  const childrenByParentId = React.useMemo(() => buildActiveChildrenMap(allTasks), [allTasks]);
  const rawTasks = React.useMemo(() => {
    if (!open || kind !== 'Tasks') return [];
    const bucketTasks = allTasks.filter(
      (item) => item.status !== 'dropped' && (bucket === 'All' || classify(item) === bucket),
    );
    if (!normalizedSearch) {
      return [...bucketTasks].sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b));
    }
    const matchesSearch = (item: SegmentTask) => {
      const parent = item.parentTaskId ? allTasksById.get(item.parentTaskId) : undefined;
      return `${item.title} ${item.segmentName} ${parent?.title ?? ''}`.toLowerCase().includes(normalizedSearch);
    };
    const includedIds = new Set<string>();
    for (const item of bucketTasks) {
      if (!matchesSearch(item)) continue;
      includedIds.add(item.id);
      if (item.parentTaskId) includedIds.add(item.parentTaskId);
      for (const child of childrenByParentId.get(item.id) ?? []) {
        includedIds.add(child.id);
      }
    }
    return bucketTasks
      .filter((item) => includedIds.has(item.id))
      .sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b));
  }, [allTasks, allTasksById, bucket, childrenByParentId, classify, kind, normalizedSearch, open]);
  const orderedTaskRows = React.useMemo(() => orderPriorityTasksWithSubtasks(rawTasks), [rawTasks]);
  const tasks = React.useMemo(() => orderedTaskRows.map((row) => row.task), [orderedTaskRows]);
  const selectableTasks = React.useMemo(
    () => (bucket === 'Completed' ? tasks : tasks.filter((item) => item.status !== 'finished')),
    [bucket, tasks],
  );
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
  const keyboardRangeRef = React.useRef<{ anchorId: string; base: FocusTaskTarget[] } | null>(null);

  React.useEffect(() => {
    lastClickedTaskIdRef.current = null;
    keyboardRangeRef.current = null;
  }, [bucket, kind, normalizedSearch, open]);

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
        keyboardRangeRef.current = null;
        return;
      }
    }

    if (selected) {
      setDraft(items => items.filter(target => target.taskId !== item.id));
      lastClickedTaskIdRef.current = null;
      keyboardRangeRef.current = null;
    } else {
      if (draft.length >= FOCUS_QUEUE_LIMIT) {
        toast.warning(`Queue limit reached (${FOCUS_QUEUE_LIMIT} items)`);
        return;
      }
      setDraft(items => [...items, focusTaskTarget(item)]);
      lastClickedTaskIdRef.current = item.id;
      keyboardRangeRef.current = null;
    }
  };

  const handleQueueFamily = (parent: SegmentTask, pendingChildren: readonly SegmentTask[]) => {
    const existingIds = new Set(draft.map((target) => target.taskId));
    const candidates = [parent, ...pendingChildren].filter((item) => item.status !== 'dropped');
    const next = [...draft];
    let added = 0;
    let reachedLimit = false;
    for (const item of candidates) {
      if (existingIds.has(item.id)) continue;
      if (next.length >= FOCUS_QUEUE_LIMIT) {
        reachedLimit = true;
        break;
      }
      existingIds.add(item.id);
      next.push(focusTaskTarget(item));
      added += 1;
    }
    if (added > 0) setDraft(next);
    if (reachedLimit) toast.warning(`Reached queue limit (${FOCUS_QUEUE_LIMIT} items)`);
  };

  const handleSelectAllVisible = () => {
    const result = toggleSelectAllFocusTargets(draft, selectableTasks, FOCUS_QUEUE_LIMIT);
    setDraft(result.next);
    if (result.reachedLimit) toast.warning(`Added tasks up to limit (${FOCUS_QUEUE_LIMIT})`);
  };

  const openPicker = async () => {
    const activeElement = document.activeElement;
    if (!await timer.openFocusQueue(owner)) return;
    returnFocusElement.current = activeElement instanceof HTMLElement && activeElement !== document.body ? activeElement : null;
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
  const openCreateTask = (trigger: HTMLElement) => {
    createTaskTrigger.current = trigger;
    setCreating(true);
  };
  const closePicker = () => { setOpen(false); timer.closeFocusQueue(owner); };
  const openPickerRef = React.useRef(openPicker);
  openPickerRef.current = openPicker;
  React.useEffect(() => {
    const chooseTask = () => {
      if (optionsTrigger.current?.closest('[inert], [data-route-inactive]')) return;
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
      if (optionsTrigger.current?.closest('[inert], [data-route-inactive]')) return;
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
  const saveQueueHint = shortcutBinding(settings.keyboardBindings, 'focus:saveQueue');
  const prevHint = shortcutBinding(settings.keyboardBindings, 'focus:prevTask');
  const nextHint = shortcutBinding(settings.keyboardBindings, 'focus:nextTask');
  const doneHint = shortcutBinding(settings.keyboardBindings, 'focus:markDone');
  const hintKbdClass = 'ml-1 hidden h-4 min-w-4 px-1 text-[9px] leading-none sm:inline-flex';
  const detachCurrentItem = () => {
    if (session?.focusHabit) timer.setFocusHabit(null);
    if (session?.taskId) timer.setLinkedTask(null, null, null, null, null);
  };
  const unattachedLabel = settings.allowUnlinkedFocus ? 'Unattached focus · Uncategorized' : 'No focus item linked';
  const activeFocusLabel = task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? unattachedLabel;
  return <>
    <div data-focus-task-picker="true" className={`focus-task-reveal group relative z-20 mx-auto w-full max-w-lg ${minimal ? 'min-h-[44px]' : ''}`}>
      {minimal ? <p title={activeFocusLabel} className="min-h-5 truncate text-sm font-bold opacity-45">{activeFocusLabel}</p> : null}
      {session?.focusHabit && session.taskId && session.taskId !== `habit:${session.focusHabit.habitId}` && <p className="truncate text-[11px] font-medium opacity-80" title={session.focusHabit.name}>Tracking {session.focusHabit.name}</p>}
      {session?.taskId && <TaskProgressText taskId={session.taskId} progress={progress} live={live} target={currentTarget} compact keepRunningDuringImmersion={immersive} />}
      <div className={`${minimal ? 'focus-task-options flex flex-wrap items-center justify-center transition-opacity' : 'flex flex-wrap items-center gap-2'}`}>
        <button ref={optionsTrigger} type="button" onClick={openPicker} className={`${plain} inline-flex items-center`}>
          {minimal ? session?.taskId ? 'Change focus item' : settings.allowUnlinkedFocus ? 'Link an item' : 'Choose an item to focus' : 'Choose focus items & order'}
        </button>
        {previous && <button type="button" title={`Previous: ${previous.taskTitle}`} onClick={() => timer.selectFocusQueueTarget(previous.taskId)} className={`${plain} inline-flex items-center gap-1`}><SkipBack className="h-3 w-3" />Previous item</button>}
        {next && <button type="button" title={`Next: ${next.taskTitle}`} onClick={() => timer.selectFocusQueueTarget(next.taskId)} className={`${plain} inline-flex items-center gap-1`}><SkipForward className="h-3 w-3" />Next item</button>}
        {task && <button ref={markDoneButton} type="button" disabled={savingDone || task.status !== 'pending'} onClick={event => void markDone(event.currentTarget)} className={`${plain} inline-flex items-center gap-1`}><CheckCircle2 className="h-3 w-3" />{savingDone ? 'Saving…' : task.status === 'finished' ? 'Done' : 'Mark done'}</button>}
        {settings.allowUnlinkedFocus && (session?.taskId || session?.focusHabit) && (
          <button type="button" onClick={detachCurrentItem} className={plain}>Detach item</button>
        )}
        <button type="button" onClick={event => openCreateTask(event.currentTarget)} className={plain}>New task</button>
      </div>
    </div>
    <Dialog.Root open={open} onOpenChange={nextOpen => { if (!nextOpen) closePicker(); }}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10022] bg-black/75" />
      <Dialog.Content
        popupLayout="stage"
        data-popup-frame="true"
        data-keyboard-primary-overlay
        onKeyDown={event => {
          if (event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
          if (
            settings.enableShortcuts &&
            !event.repeat &&
            !event.nativeEvent.isComposing &&
            !event.getModifierState('AltGraph') &&
            shortcutPermitted(saveQueueHint, settings.enableCharacterShortcuts) &&
            shortcutMatches(event.nativeEvent, saveQueueHint)
          ) {
            event.preventDefault();
            event.stopPropagation();
            if (keyboardDrag || gesture.activeId) {
              setAnnouncement('Drop the item you are reordering before saving the queue.');
              return;
            }
            if (savingQueue) return;
            if (kind === 'Habits') closePicker();
            else void saveDraft();
            return;
          }
          const target = event.target;
          const isInput = target.matches('input, textarea, select, [contenteditable="true"]');
          const isSearch = target.matches('[data-keyboard-search]');
          const kindTab = target.closest<HTMLElement>('[data-focus-kind-tab]');
          const row = target.closest<HTMLElement>('[data-focus-picker-item]');
          if ((kindTab || row) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
            event.preventDefault();
            const order = ['Tasks', 'Habits', 'Goals'] as const;
            const index = order.indexOf(kind);
            const next = order[(index + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
            setKind(next);
            const dialog = event.currentTarget;
            requestAnimationFrame(() => dialog.querySelector<HTMLElement>(`[data-focus-kind-tab="${next}"]`)?.focus({ preventScroll: true }));
            return;
          }
          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && (row || isSearch)) {
            const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[data-focus-picker-item="${kind}"]`));
            if (!rows.length) return;
            event.preventDefault();
            const currentIndex = row ? rows.indexOf(row) : event.key === 'ArrowDown' ? -1 : rows.length;
            const nextIndex = Math.max(0, Math.min(rows.length - 1, currentIndex + (event.key === 'ArrowDown' ? 1 : -1)));
            const nextRow = rows[nextIndex];
            if (event.shiftKey && kind === 'Tasks') {
              const targetId = nextRow.dataset.focusPickerId;
              if (!targetId) return;
              const anchorId = keyboardRangeRef.current?.anchorId ?? lastClickedTaskIdRef.current ?? row?.dataset.focusPickerId ?? targetId;
              if (!keyboardRangeRef.current) keyboardRangeRef.current = { anchorId, base: draft };
              const range = keyboardRangeRef.current;
              const result = appendFocusQueueRange(range.base, tasks, range.anchorId, targetId, FOCUS_QUEUE_LIMIT);
              setDraft(result.next);
              if (result.reachedLimit) toast.warning(`Reached queue limit (${FOCUS_QUEUE_LIMIT} items)`);
            } else if (!event.shiftKey) keyboardRangeRef.current = null;
            nextRow.focus({ preventScroll: true });
            nextRow.scrollIntoView({ block: 'nearest' });
            return;
          }
          if (row && event.shiftKey && event.key === 'Enter' && kind === 'Tasks') {
            event.preventDefault();
            const anchorId = keyboardRangeRef.current?.anchorId ?? lastClickedTaskIdRef.current ?? row.dataset.focusPickerId;
            const anchorIndex = tasks.findIndex(item => item.id === anchorId);
            const rowIndex = tasks.findIndex(item => item.id === row.dataset.focusPickerId);
            if (anchorIndex >= 0 && rowIndex >= 0) {
              const idsInRange = new Set(tasks.slice(Math.min(anchorIndex, rowIndex), Math.max(anchorIndex, rowIndex) + 1).map(item => item.id));
              setDraft(items => items.filter(item => !idsInRange.has(item.taskId)));
              lastClickedTaskIdRef.current = null;
              keyboardRangeRef.current = null;
            }
            return;
          }
          if (settings.enableShortcuts && !isInput && !event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey && target.hasAttribute('data-keyboard-item')) {
            const previous = shortcutMatches(event.nativeEvent, shortcutBinding(settings.keyboardBindings, 'list:previous'));
            if (!previous && !shortcutMatches(event.nativeEvent, shortcutBinding(settings.keyboardBindings, 'list:next'))) return;
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-keyboard-item]'));
            const next = items[items.indexOf(target) + (previous ? -1 : 1)];
            if (next) { event.preventDefault(); next.focus(); }
          }
        }}
        onEscapeKeyDown={event => {
          if (!keyboardDrag) return;
          event.preventDefault();
          setDraft(items => orderFocusQueue(items, keyboardDrag.order));
          setKeyboardDrag(undefined);
          setAnnouncement('Reorder cancelled.');
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const element = returnFocusElement.current;
          returnFocusElement.current = null;
          // Preserve the keyboard workflow that opened the picker; the queue trigger is not a focus destination by itself.
          if (element?.isConnected && !element.closest('[inert], [data-route-inactive]')) element.focus({ preventScroll: true });
        }}
        // A stage is already the full-viewport centering wrapper (responsive-popup.css). Do not add left/top/translate
        // here: Tailwind v4 `translate` is not reset by the stage rule and pushed the picker off-screen.
        className="pointer-events-none fixed inset-0 z-[10023] flex items-center justify-center overflow-y-auto overscroll-contain bg-transparent p-3 text-foreground shadow-none border-0 outline-none sm:p-5"
      >
        {/* Bounded visual panel: owns the size and the picker + queue side-car layout. */}
        <div className="pointer-events-none my-auto flex max-h-[min(92dvh,800px)] w-[min(95vw,1080px)] flex-col items-stretch gap-3 lg:flex-row lg:items-start lg:justify-center lg:gap-4">
        {/* Main Picker Modal Card */}
        <div className="pointer-events-auto flex min-h-[240px] w-full flex-1 flex-col overflow-hidden app-popup-surface rounded-[24px] sm:rounded-[28px] border border-border/80 shadow-2xl lg:flex-none lg:w-[min(680px,58vw)] lg:max-h-[min(86dvh,760px)]">
          <Dialog.Header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-primary/15 text-primary shadow-xs">
                <Layers className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="font-serif text-xl sm:text-2xl font-semibold tracking-tight truncate">Your focus queue</Dialog.Title>
                <Dialog.Description className="text-xs text-muted-foreground mt-0.5 line-clamp-2 sm:line-clamp-1">Search and select tasks, habits, or goals to build your queue below.</Dialog.Description>
              </div>
            </div>
            <Dialog.Close aria-label="Close focus queue" className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-5 w-5" /></Dialog.Close>
          </Dialog.Header>

          {/* Main Picker Body (fixed controls + single scroll list) */}
          <Dialog.Body scrollable={false} className="flex min-h-0 flex-1 flex-col gap-3.5 px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
            <p role="status" className="sr-only">{announcement || gesture.announcement}</p>

            {/* Search + New Task */}
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <WorkspaceSearchInput
                autoFocus
                value={search}
                onValueChange={setSearch}
                aria-label="Search focus items"
                placeholder="Search tasks, habits or goals…"
                variant="hero"
                containerClassName="min-w-0 flex-1"
              />
              <button
                type="button"
                onClick={event => openCreateTask(event.currentTarget)}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-primary px-3.5 sm:px-4 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>New task</span>
              </button>
            </div>

            {/* Kind switchers & single-line bucket filters */}
            <div className="flex shrink-0 flex-col gap-2.5 border-b border-border/50 pb-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div role="tablist" aria-label="Focus item type" className="inline-flex w-fit shrink-0 gap-1 rounded-2xl bg-muted/60 p-1">
                {(['Tasks', 'Habits', 'Goals'] as const).map(value => (
                  <button
                    type="button"
                    role="tab"
                    key={value}
                    data-focus-kind-tab={value}
                    aria-selected={kind === value}
                    onClick={() => setKind(value)}
                    className={`whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
                <div className="flex min-w-0 flex-nowrap items-center gap-0.5 overflow-x-auto pb-0.5 sm:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {BUCKETS.map(value => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={bucket === value}
                      onClick={() => setBucket(value)}
                      className={`whitespace-nowrap shrink-0 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        bucket === value
                          ? 'bg-primary/15 text-primary font-semibold'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quick multi-select bar for tasks */}
            {kind === 'Tasks' && selectableTasks.length > 0 && (
              <div className="flex shrink-0 items-center justify-between gap-2 px-0.5 text-xs">
                <span className="hidden text-muted-foreground font-medium sm:inline">
                  Tip: Hold <span className="rounded border border-border/60 bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold">Shift</span> + click or use Shift + ↑ / ↓ for a range
                </span>
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  className="ml-auto whitespace-nowrap shrink-0 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                >
                  {selectableTasks.every(item => draftIds.has(item.id))
                    ? 'Deselect visible'
                    : 'Select all visible'}
                </button>
              </div>
            )}

            {/* Single-scroll items list */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 space-y-2">
              {kind === 'Tasks' ? (
                orderedTaskRows.length ? orderedTaskRows.slice(0, visibleTaskLimit).map(({ task: item, depth, childCount }) => {
                  const selected = draftIds.has(item.id);
                  const focusedSeconds = getFocusSecondsForTask(item.id);
                  const parentTask = item.parentTaskId ? allTasksById.get(item.parentTaskId) : undefined;
                  const meta = resolveEffectiveTaskMetadata(item, allTasksById, childrenByParentId);
                  const showOrphanParent = depth === 0 && Boolean(item.parentTaskId);
                  const pendingChildren = depth === 0
                    ? (childrenByParentId.get(item.id) ?? []).filter((child) => child.status === 'pending')
                    : [];
                  const hasUnqueuedFamily = pendingChildren.length > 0
                    && (!selected || pendingChildren.some((child) => !draftIds.has(child.id)));
                  return (
                    <div
                      key={item.id}
                      className={depth === 1 ? 'ml-3 border-l-2 border-border/60 pl-3' : 'flex items-stretch gap-1.5'}
                    >
                      <button
                        type="button"
                        data-focus-picker-item="Tasks"
                        data-focus-picker-id={item.id}
                        aria-pressed={selected}
                        disabled={!selected && draft.length >= FOCUS_QUEUE_LIMIT}
                        onClick={(event) => handleTaskClick(item, event)}
                        className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl border px-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          depth === 1 ? 'py-2.5 sm:px-3.5 sm:py-2.5' : 'py-3 sm:px-4 sm:py-3.5'
                        } ${
                          selected
                            ? 'border-primary/40 bg-primary/10 shadow-xs'
                            : 'border-border/60 bg-card/60 hover:bg-muted/60 hover:border-border'
                        }`}
                      >
                        <span className={`flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                          selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'
                        }`}>
                          {selected && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className={`truncate font-semibold text-foreground ${depth === 1 ? 'text-[13px]' : 'text-sm'}`}>{item.title}</span>
                            {depth === 1 && (
                              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                Subtask
                              </span>
                            )}
                            {childCount > 0 && (
                              <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                                {childCount} sub
                              </span>
                            )}
                            {meta.effectivePriority && (
                              <span className="shrink-0 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                                P{meta.effectivePriority}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-xs font-medium text-muted-foreground tabular-nums">
                            {showOrphanParent && (
                              <span className="font-semibold text-primary/90 mr-1.5">
                                Subtask of {parentTask?.title || 'parent'} ·
                              </span>
                            )}
                            {classify(item)}
                            {meta.effectiveEstimatedMinutes > 0 ? ` · ~${formatCompactMinutes(meta.effectiveEstimatedMinutes)}` : ''}
                            {focusedSeconds > 0 ? ` · ${formatDurationSeconds(focusedSeconds)} focused` : ''}
                          </span>
                        </span>
                      </button>
                      {hasUnqueuedFamily && (
                        <button
                          type="button"
                          disabled={draft.length >= FOCUS_QUEUE_LIMIT}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleQueueFamily(item, pendingChildren);
                          }}
                          title={`Add ${item.title} and its ${pendingChildren.length} pending ${pendingChildren.length === 1 ? 'subtask' : 'subtasks'} to queue`}
                          aria-label={`Queue ${item.title} with ${pendingChildren.length} pending subtasks`}
                          className="shrink-0 rounded-2xl border border-border/60 bg-background/60 px-2.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          + subs
                        </button>
                      )}
                    </div>
                  );
                }) : <p className="py-10 text-center text-sm text-muted-foreground">No matching tasks found.</p>
              ) : kind === 'Habits' ? (
                <div className="space-y-2">
                  <p className="px-0.5 text-xs text-muted-foreground">Track one habit alongside your focus session. You can switch habits at any time.</p>
                  {matchingHabits.map(habit => {
                    const target = focusHabitTarget(habit);
                    const tracked = session?.focusHabit?.habitId === habit.id;
                    return (
                      <button key={habit.id} type="button" data-focus-picker-item="Habits" data-focus-picker-id={habit.id} aria-pressed={tracked} onClick={() => timer.setFocusHabit(tracked ? null : target)} className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 sm:px-4 sm:py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tracked ? 'border-primary/40 bg-primary/15 shadow-xs' : 'border-border/60 bg-card/60 hover:bg-muted/60 hover:border-border'}`}>
                        <span className={`flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${tracked ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>
                          {tracked && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{habit.name}</span>
                          <span className="block truncate text-xs font-medium text-muted-foreground tabular-nums">
                            {[target.trackMinutes ? 'Logs focus time' : 'Habit', target.expectedSeconds ? `${target.expectedSeconds / 60} min expected` : ''].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {tracked && <span className="shrink-0 whitespace-nowrap rounded-full bg-primary/20 px-2.5 py-1 text-xs font-bold text-primary">Tracking</span>}
                      </button>
                    );
                  })}
                  {!matchingHabits.length && <p className="py-10 text-center text-sm text-muted-foreground">No matching habits found.</p>}
                </div>
              ) : (
                <div className="space-y-2">
                  {matchingOtherTargets.length ? matchingOtherTargets.map(target => {
                    const selected = draft.some(item => item.taskId === target.taskId);
                    const seconds = progress(target.taskId).totalSeconds;
                    return (
                    <button key={target.taskId} type="button" data-focus-picker-item="Goals" data-focus-picker-id={target.taskId} aria-pressed={selected} disabled={!selected && draft.length >= FOCUS_QUEUE_LIMIT} onClick={() => setDraft(items => selected ? items.filter(item => item.taskId !== target.taskId) : [...items, target])} className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 sm:px-4 sm:py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? 'border-primary/40 bg-primary/10 shadow-xs' : 'border-border/60 bg-card/60 hover:bg-muted/60 hover:border-border'}`}>
                        <span className={`flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-lg border transition-colors ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>
                          {selected && <Check className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{target.taskTitle}</span>
                          <span className="mt-0.5 block truncate text-xs font-medium text-muted-foreground tabular-nums">
                            Goal{seconds > 0 ? ` · ${formatDurationSeconds(seconds)} focused` : ''}
                          </span>
                        </span>
                      </button>
                    );
                  }) : <p className="py-10 text-center text-sm text-muted-foreground">No matching goals found.</p>}
                </div>
              )}
            </div>
          </Dialog.Body>

          <Dialog.Footer className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-border/60 bg-muted/20 px-4 py-3 sm:px-6 sm:py-4">
            <span className="min-w-0 truncate text-xs font-medium text-muted-foreground tabular-nums">
              {kind === 'Habits' ? session?.focusHabit ? `Tracking ${session.focusHabit.name}` : 'No habit selected' : `${draft.length} ${draft.length === 1 ? 'item' : 'items'} in focus queue`}
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {settings.allowUnlinkedFocus && (session?.taskId || session?.focusHabit) && (
                <button
                  type="button"
                  onClick={() => { detachCurrentItem(); closePicker(); }}
                  className="min-h-10 sm:min-h-9 whitespace-nowrap rounded-xl border border-border/70 px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Focus unattached
                </button>
              )}
              <Dialog.Close className="min-h-10 sm:min-h-9 whitespace-nowrap rounded-xl border border-border px-4 py-2 text-xs font-semibold hover:bg-muted transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Cancel</Dialog.Close>
              <button
                type="button"
                disabled={savingQueue || Boolean(keyboardDrag || gesture.activeId)}
                onClick={() => { if (kind === 'Habits') closePicker(); else void saveDraft(); }}
                title={showHints && saveQueueHint && kind !== 'Habits' ? `Save queue (${saveQueueHint})` : undefined}
                className="inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-4 sm:px-5 py-2 text-xs font-semibold text-primary-foreground tabular-nums shadow-sm hover:opacity-90 transition disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{kind === 'Habits' ? 'Done' : `Save queue · ${draft.length}`}</span>
                {showHints && kind !== 'Habits' && shortcutPermitted(saveQueueHint, settings.enableCharacterShortcuts) && (
                  <Kbd className="ml-0.5 hidden h-4 min-w-4 border-primary-foreground/30 bg-primary-foreground/15 px-1 text-[9px] leading-none text-primary-foreground sm:inline-flex">
                    {saveQueueHint}
                  </Kbd>
                )}
              </button>
            </div>
          </Dialog.Footer>
        </div>

        {/* Independent Floating Right-Hand Active Queue Side-Car (appears once >= 1 item is added) */}
        <CssPresence open={draft.length > 0}>
          {(presenceState) => (
            <aside
              data-state={presenceState}
              aria-label="Active focus queue"
              className="ui-presence-slide-right pointer-events-auto flex w-full max-h-[34dvh] shrink-0 flex-col overflow-hidden app-popup-surface rounded-[24px] border border-border/80 shadow-2xl lg:w-[360px] lg:max-h-[min(86dvh,760px)]"
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-muted/20 px-4 py-3 sm:px-5 sm:py-3.5">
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
                  className="whitespace-nowrap text-xs font-medium text-muted-foreground hover:text-destructive transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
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
                className="task-reorder-list min-h-0 flex-1 space-y-2 overflow-y-auto p-3 sm:p-4 overscroll-contain"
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
                        className={`group app-panel-fill rounded-xl border p-2.5 sm:p-3 transition-[background-color,border-color,box-shadow] duration-150 relative select-none ${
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

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={savingQueue || !eligible(target)}
                              onClick={() => void saveDraft(target.taskId)}
                              className="whitespace-nowrap rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground shadow-xs hover:opacity-90 transition disabled:opacity-40"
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

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 pl-0 sm:pl-7">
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
                              className="w-14 rounded border border-border/60 bg-background px-1.5 py-0.5 text-[11px] font-semibold text-foreground tabular-nums text-center focus:outline-none focus:ring-1 focus:ring-primary"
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
        </div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>

    <Dialog.Root open={creating} onOpenChange={setCreating}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10030] bg-black/70" />
      <Dialog.Content
        popupLayout="standard"
        returnFocusTo={createTaskTrigger.current}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const target = createTaskTrigger.current;
          if (target?.isConnected) target.focus({ preventScroll: true });
          else document.getElementById('workspace-main')?.focus({ preventScroll: true });
        }}
        className="z-[10031] max-w-[42.5rem] overflow-hidden app-popup-surface rounded-[24px] sm:rounded-[28px] border border-border/80 p-4 sm:p-6 text-foreground shadow-2xl"
      >
        <Dialog.Header className="mb-3 sm:mb-4 flex items-center justify-between gap-2">
          <Dialog.Title className="text-lg font-semibold tracking-tight">New focus task</Dialog.Title>
          <Dialog.Close aria-label="Close" className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition"><X className="h-4 w-4" /></Dialog.Close>
        </Dialog.Header>
        <Dialog.Body className="space-y-4">
          <Dialog.Description className="text-xs text-muted-foreground">Create a task and add it directly to your focus queue.</Dialog.Description>
        <SmartCaptureInput captureScope="focus-task" autoFocus defaultDateId={today} onClose={() => setCreating(false)}
          onAddTask={async input => {
            const created = await addTask(input);
            if (created) {
              const target = focusTaskTarget(created);
              const saved = await timer.appendFocusQueueTask(target);
              if (saved === 'full') toast.warning('Task created. Remove an item from the full Focus queue to add it.');
              else if (saved !== 'queued') toast.warning('Task created. Reopen the Focus queue to add it.');
            }
            setCreating(false);
          }}
          onAddTaskWithSubtasks={async (parent, subtasks) => {
            const created = await addTaskWithSubtasks(parent, subtasks);
            if (created?.parent) {
              const target = focusTaskTarget(created.parent);
              const saved = await timer.appendFocusQueueTask(target);
              if (saved === 'full') toast.warning('Task created. Remove an item from the full Focus queue to add it.');
              else if (saved !== 'queued') toast.warning('Task created. Reopen the Focus queue to add it.');
            }
            setCreating(false);
            return created;
          }}
        />
        </Dialog.Body>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  </>;
}
