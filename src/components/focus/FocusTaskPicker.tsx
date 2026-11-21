import { focusHabitTarget } from '@/utils/focusHabitWork';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useTaskFocusProgress } from '@/hooks/useTaskFocusProgress';
import { formatDigitalTimer } from '@/utils/focusTime';
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, CheckCircle2, Plus, Search, SkipBack, SkipForward, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useTasks } from '@/hooks/useTasks';
import { useHabits } from '@/hooks/useHabits';
import { useGoals } from '@/hooks/useGoals';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { motion, useReducedMotion } from 'framer-motion';
import { useSettings } from '@/context/SettingsContext';
import { useTaskReorderGesture } from '@/hooks/useTaskReorderGesture';
import { UI_LAYOUT_TRANSITION } from '@/lib/uiMotion';
import { fireConfettiBurst } from '@/lib/confetti';
import { useSearch } from 'wouter';
import { compareTaskManualOrder } from '@/utils/taskLists';
import { FOCUS_QUEUE_LIMIT, focusTaskTarget, mergeFocusQueueDraft, nextFocusTarget, normalizeFocusQueue, orderFocusQueue, previousFocusTarget } from '@/utils/focusQueue';
import { useWallClock } from '@/hooks/useWallClock';
import { formatDurationSeconds } from '@/utils/focusTime';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import type { SegmentTask } from '@/types/tasks';
import type { FocusTaskTarget } from '@/types/focus';

const BUCKETS = ['All', 'Overdue', 'Today', 'Upcoming', 'Unscheduled', 'Completed'] as const;

function TaskProgressText({ taskId, progress, live, target, compact = false }: {
  taskId: string; progress: ReturnType<typeof useTaskFocusProgress>; live: boolean; target?: number; compact?: boolean;
}) {
  const now = useWallClock(1000, live);
  const { runSeconds, totalSeconds } = progress(taskId, live ? now : undefined);
  return <>
    <p className={`font-mono text-[10px] ${compact ? 'mt-1 tabular-nums opacity-50' : 'text-muted-foreground'}`}>
      {formatDigitalTimer(runSeconds)}{compact && target ? ` / ${formatDigitalTimer(target)} target` : ' this run'}
      {' '}<span aria-hidden="true">·</span> {formatDigitalTimer(totalSeconds)} total
    </p>
    {!compact && Boolean(target) && <span className="grow basis-full text-[10px] text-muted-foreground">
      {runSeconds >= target! ? 'Target reached. Keep going or switch whenever you choose.' : 'An alert will let you know when this run reaches the limit. The timer keeps going.'}
    </span>}
  </>;
}

export function FocusTaskPicker({ minimal = false, immersive = false }: { minimal?: boolean; immersive?: boolean }) {
  const timer = useFocusTimer();
  const { settings } = useSettings();
  const reduced = useReducedMotion() || settings.reduceMotion || settings.performanceMode;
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
  const classify = (item: SegmentTask) => item.status === 'finished' ? 'Completed' : item.isInbox || !item.dateId || item.dateId === 'inbox' ? 'Unscheduled' : item.dateId < today ? 'Overdue' : item.dateId === today ? 'Today' : 'Upcoming';
  const tasks = open && kind === 'Tasks' ? allTasks.filter(item => item.status !== 'dropped' && (bucket === 'All' || classify(item) === bucket) && `${item.title} ${item.segmentName}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b)) : [];
  const matchingHabits = open && kind === 'Habits' ? savedHabits.filter(item => !item.archivedAt && item.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const otherTargets: FocusTaskTarget[] = open && kind === 'Goals' ? goals.filter(item => item.status === 'active').map(item => ({ taskId: `goal:${item.id}`, taskTitle: item.title })) : [];
  const matchingOtherTargets = otherTargets.filter(item => item.taskTitle.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.taskTitle.localeCompare(b.taskTitle));
  const openPicker = async () => {
    if (!await timer.openFocusQueue(owner)) return;
    const current = timer.getActiveSession();
    const currentTask = current?.taskId ? getTaskById(current.taskId) : undefined;
    base.current = normalizeFocusQueue(current?.focusQueue);
    const existing = base.current.filter(target => getTaskById(target.taskId)?.status !== 'dropped');
    setKeyboardDrag(undefined);
    setAnnouncement('');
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

  const markDone = async (element: HTMLButtonElement) => {
    if (!task || task.status !== 'pending' || completedInFlight.current) return;
    completedInFlight.current = true;
    setSavingDone(true);
    const rect = element.getBoundingClientRect();
    const scene = immersive ? element.closest('[data-break-immersive-overlay]') : null;
    try {
      await setTaskStatus(task.id, 'finished');
      toast.success('Task marked finished.');
      if (scene?.isConnected && scene.getAttribute('data-state') === 'open' && motionAllowed.current) {
        fireConfettiBurst({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, 18);
      }
    } catch { toast.error('Could not finish the task. Please try again.'); }
    finally { completedInFlight.current = false; setSavingDone(false); }
  };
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
    if (event.target !== event.currentTarget || gesture.activeId || draft.length < 2) return;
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
  return <>
    <div className={`focus-task-reveal group relative z-20 mx-auto w-full max-w-lg ${minimal ? 'min-h-[44px]' : ''}`}>
      {minimal ? <p title={task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? 'No focus item linked'} className="min-h-5 truncate text-sm font-bold opacity-45">{task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? 'No focus item linked'}</p> : null}
      {session?.focusHabit && session.taskId && session.taskId !== `habit:${session.focusHabit.habitId}` && <p className="truncate text-[11px] font-medium opacity-80" title={session.focusHabit.name}>Tracking {session.focusHabit.name}</p>}
      {session?.taskId && <TaskProgressText taskId={session.taskId} progress={progress} live={live} target={currentTarget} compact />}
      <div className={`${minimal ? 'focus-task-options flex flex-wrap items-center justify-center transition-opacity' : 'flex flex-wrap items-center gap-2'}`}>
        <button ref={optionsTrigger} type="button" onClick={openPicker} className={plain}>{minimal ? session?.taskId ? 'Change focus item' : 'Choose an item to focus' : 'Choose focus items & order'}</button>
        {previous && <button type="button" title={`Previous: ${previous.taskTitle}`} onClick={() => timer.selectFocusQueueTarget(previous.taskId)} className={`${plain} inline-flex items-center gap-1`}><SkipBack className="h-3 w-3" />Previous item</button>}
        {next && <button type="button" title={`Next: ${next.taskTitle}`} onClick={() => timer.selectFocusQueueTarget(next.taskId)} className={`${plain} inline-flex items-center gap-1`}><SkipForward className="h-3 w-3" />Next item</button>}
        {task && <button type="button" disabled={savingDone || task.status !== 'pending'} onClick={event => void markDone(event.currentTarget)} className={`${plain} inline-flex items-center gap-1`}><CheckCircle2 className="h-3 w-3" />{savingDone ? 'Saving…' : task.status === 'finished' ? 'Done' : 'Mark done'}</button>}
        <button type="button" onClick={() => setCreating(true)} className={plain}>New task</button>
      </div>
    </div>
    <Dialog.Root open={open} onOpenChange={nextOpen => { if (!nextOpen) closePicker(); }}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10020] bg-black/70" />
      <Dialog.Content onEscapeKeyDown={event => {
        if (!keyboardDrag) return;
        event.preventDefault();
        setDraft(items => orderFocusQueue(items, keyboardDrag.order));
        setKeyboardDrag(undefined);
        setAnnouncement('Reorder cancelled.');
      }} onCloseAutoFocus={event => { event.preventDefault(); optionsTrigger.current?.focus({ preventScroll: true }); }} className="fixed left-1/2 top-1/2 z-[10021] flex max-h-[88dvh] w-[min(94vw,820px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden app-popup-surface rounded-3xl border border-border outline-none text-foreground shadow-2xl">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-5"><div><Dialog.Title className="font-serif text-2xl font-semibold">Your focus queue</Dialog.Title><Dialog.Description className="mt-1 text-xs text-muted-foreground">Arrange tasks and goals in your queue, or choose a habit to track alongside them.</Dialog.Description></div><Dialog.Close aria-label="Close focus queue" className="rounded-lg p-2 hover:bg-muted"><X className="h-4 w-4" /></Dialog.Close></header>
        <div data-focus-queue-scroll className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {draft.length > 1 && <p id={reorderHelpId} className="mb-2 text-xs text-muted-foreground"><span className="task-reorder-mouse">Drag a row to reorder.</span><span className="task-reorder-touch">Tap twice and hold a row to reorder.</span> Focus a title and press Space to pick up or drop. Move with the arrow keys.</p>}
          <p role="status" className="sr-only">{announcement || gesture.announcement}</p>
          {draft.length > 0 && <ul {...gesture.handlers} aria-label="Focus order and targets" className="task-reorder-list app-section mb-4 divide-y divide-border/40 border-b border-border/40 pb-2" style={{ touchAction: 'pan-y pinch-zoom' }}>{draft.map((target, index) => {
            return <motion.li key={target.taskId} data-task-reorder-row={target.taskId} data-reorder-label={target.taskTitle}
              layout={!reduced && gesture.activeId !== target.taskId ? 'position' : false} transition={UI_LAYOUT_TRANSITION}>
              <div data-task-reorder-content className={`app-row py-3 ${keyboardDrag?.id === target.taskId ? 'ring-1 ring-inset ring-primary' : ''}`}>
              <div className="flex items-center gap-2"><span className="w-5 text-center font-mono text-[10px] text-primary">{index + 1}</span>
              <span tabIndex={draft.length > 1 ? 0 : undefined} role={draft.length > 1 ? 'button' : undefined}
                aria-label={draft.length > 1 ? `Reorder ${target.taskTitle}, position ${index + 1} of ${draft.length}` : undefined}
                aria-describedby={draft.length > 1 ? reorderHelpId : undefined}
                aria-pressed={draft.length > 1 ? keyboardDrag?.id === target.taskId : undefined}
                onKeyDown={event => keyboardReorder(event, target)}
                onClick={event => {
                  if (event.detail !== 0 || draft.length < 2) return;
                  setKeyboardDrag(current => current?.id === target.taskId ? undefined : { id: target.taskId, order: ids });
                  setAnnouncement(`${target.taskTitle}, position ${index + 1} of ${ids.length}.`);
                }}
                className="min-w-0 flex-1 cursor-grab break-words rounded text-xs font-semibold focus-visible:outline focus-visible:outline-primary">{target.taskTitle}</span>
              <button type="button" disabled={savingQueue || !eligible(target)} onClick={() => void saveDraft(target.taskId)} className="shrink-0 px-1 text-[10px] text-primary disabled:opacity-40">Focus now</button>
              <button type="button" onClick={() => setDraft(items => items.filter(item => item.taskId !== target.taskId))} aria-label={`Remove ${target.taskTitle} from queue`} className="rounded-lg p-1.5 hover:bg-muted"><X className="h-3 w-3" /></button></div>
              <div className="mt-2 flex flex-wrap gap-2 pl-7"><label className="ml-auto flex items-center gap-2 text-[10px] text-muted-foreground">Time limit (minutes)<input type="number" min="1" step="1" inputMode="numeric" placeholder="Optional" aria-label={`Focus time limit in minutes for ${target.taskTitle}`} value={target.targetSeconds ? target.targetSeconds / 60 : ''} onChange={event => { const minutes = event.target.valueAsNumber; if (event.target.value && (!Number.isFinite(minutes) || minutes < 1 || !Number.isSafeInteger(Math.round(minutes * 60)))) return; setDraft(items => items.map(item => item.taskId === target.taskId ? { ...item, targetSeconds: event.target.value ? Math.round(minutes * 60) : undefined } : item)); }} className="app-control w-20 rounded-lg border border-border/50 bg-background/60 px-2 py-1.5 text-xs" /></label>
                <TaskProgressText taskId={target.taskId} progress={progress} live={false} target={target.targetSeconds} />
              </div>
            </div></motion.li>;
          })}</ul>}
          <div className="mb-3 flex gap-2"><label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input autoFocus value={search} onChange={event => setSearch(event.target.value)} aria-label="Search focus items" placeholder="Search focus items…" className="h-10 w-full rounded-xl border border-border bg-background pl-10 pr-3 text-sm" /></label><button type="button" onClick={() => { setCreating(true); }} className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground"><Plus className="h-4 w-4" />New task</button></div>
          <div className="mb-3 flex flex-wrap gap-1">{(['Tasks', 'Habits', 'Goals'] as const).map(value => <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${kind === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>{value}</button>)}</div>
          {kind === 'Tasks' && <div className="mb-3 flex flex-wrap gap-1">{BUCKETS.map(value => <button type="button" key={value} aria-pressed={bucket === value} onClick={() => setBucket(value)} className={`rounded-lg px-2 py-1.5 text-[10px] ${bucket === value ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{value}</button>)}</div>}
          {kind === 'Tasks' ? <div className="space-y-1">{tasks.length ? tasks.map(item => {
            const selected = draft.some(target => target.taskId === item.id);
            return <button key={item.id} type="button" aria-pressed={selected} disabled={!selected && draft.length >= FOCUS_QUEUE_LIMIT} onClick={() => setDraft(items => selected ? items.filter(target => target.taskId !== item.id) : [...items, focusTaskTarget(item)])} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left ${selected ? 'border-primary/30 bg-primary/5' : 'border-transparent hover:bg-muted/50'}`}><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{selected && <Check className="h-3 w-3" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{classify(item)}{getFocusSecondsForTask(item.id) > 0 ? ` · ${formatDurationSeconds(getFocusSecondsForTask(item.id))} focused` : ''}</span></span></button>;
          }) : <p className="py-8 text-center text-sm text-muted-foreground">No matching tasks.</p>}</div> : kind === 'Habits' ? <div className="space-y-1">
            <p className="px-2 pb-2 text-xs text-muted-foreground">Track one habit alongside your focus task. You can switch habits at any time.</p>
            {matchingHabits.map(habit => {
              const target = focusHabitTarget(habit);
              const tracked = session?.focusHabit?.habitId === habit.id;
              return <button key={habit.id} type="button" aria-pressed={tracked} onClick={() => timer.setFocusHabit(tracked ? null : target)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left ${tracked ? 'border-primary/30 bg-primary/10' : 'border-transparent hover:bg-muted/60'}`}>
                <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${tracked ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{tracked && <Check className="size-3" />}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{habit.name}</span>
                  <span className="block text-xs text-muted-foreground">{[target.trackMinutes ? 'Logs focus time' : 'Habit', target.expectedSeconds ? `${target.expectedSeconds / 60} min expected` : ''].filter(Boolean).join(' · ')}</span></span>
                {tracked && <span className="shrink-0 text-xs text-primary">Tracking</span>}
              </button>;
            })}
            {!matchingHabits.length && <p className="py-8 text-center text-sm text-muted-foreground">No matching habits.</p>}
          </div> : <div className="space-y-1">{matchingOtherTargets.length ? matchingOtherTargets.map(target => {
            const selected = draft.some(item => item.taskId === target.taskId);
            const seconds = progress(target.taskId).totalSeconds;
            return <button key={target.taskId} type="button" aria-pressed={selected} disabled={!selected && draft.length >= FOCUS_QUEUE_LIMIT} onClick={() => setDraft(items => selected ? items.filter(item => item.taskId !== target.taskId) : [...items, target])} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left ${selected ? 'border-primary/30 bg-primary/5' : 'border-transparent hover:bg-muted/50'}`}><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{selected && <Check className="h-3 w-3" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{target.taskTitle}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">Goal{seconds > 0 ? ` · ${formatDurationSeconds(seconds)} focused` : ''}</span></span></button>;
          }) : <p className="py-8 text-center text-sm text-muted-foreground">No matching {kind.toLowerCase()}.</p>}</div>}
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border p-4"><span className="text-xs text-muted-foreground">{kind === 'Habits' ? session?.focusHabit ? `Tracking ${session.focusHabit.name}` : 'No habit selected' : 'Choose your focus queue.'}</span><div className="flex items-center gap-2"><Dialog.Close className="rounded-xl border border-border px-3 py-2 text-xs">Cancel</Dialog.Close><button type="button" disabled={savingQueue || Boolean(keyboardDrag || gesture.activeId)} onClick={() => { if (kind === 'Habits') closePicker(); else void saveDraft(); }} className="rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40">{kind === 'Habits' ? 'Done' : `Save queue · ${draft.length}`}</button></div></footer>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
    <Dialog.Root open={creating} onOpenChange={setCreating}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10030] bg-black/65" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-[10031] max-h-[90dvh] w-[min(94vw,680px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto app-popup-surface rounded-3xl border border-border p-5 text-foreground shadow-2xl">
        <div className="mb-4 flex items-center justify-between"><Dialog.Title className="text-lg font-semibold">New focus task</Dialog.Title><Dialog.Close aria-label="Close"><X className="h-4 w-4" /></Dialog.Close></div>
        <Dialog.Description className="mb-3 text-xs text-muted-foreground">Create a task and add it to your focus queue.</Dialog.Description>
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
