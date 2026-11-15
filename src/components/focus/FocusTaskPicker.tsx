import { focusHabitTarget } from '@/utils/focusHabitWork';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useTaskFocusProgress } from '@/hooks/useTaskFocusProgress';
import { formatDigitalTimer } from '@/utils/focusTime';
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowDown, ArrowUp, Check, CheckCircle2, Plus, Search, SkipForward, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useTasks } from '@/hooks/useTasks';
import { useHabits } from '@/hooks/useHabits';
import { useGoals } from '@/hooks/useGoals';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { getLocalTodayId } from '@/utils/localDate';
import { compareTaskManualOrder } from '@/utils/taskLists';
import { nextFocusTarget, normalizeFocusQueue } from '@/utils/focusQueue';
import { formatDurationSeconds } from '@/utils/focusTime';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import type { SegmentTask } from '@/types/tasks';
import type { FocusTaskTarget } from '@/types/focus';

const snapshot = (task: SegmentTask): FocusTaskTarget => ({ taskId: task.id, taskTitle: task.title, segmentId: task.segmentId ?? null, segmentName: task.segmentName ?? null, categoryId: task.categoryId ?? null, ...(typeof task.estimatedMinutes === 'number' && Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes > 0 ? { targetSeconds: Math.round(task.estimatedMinutes * 60) } : {}) });
const BUCKETS = ['All', 'Overdue', 'Today', 'Upcoming', 'Unscheduled', 'Completed'] as const;
export function FocusTaskPicker({ minimal = false }: { minimal?: boolean }) {
  const timer = useFocusTimer();
  const progress = useTaskFocusProgress();
  const { allTasks, toggleTaskStatus, addTask } = useTasks();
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
  const session = timer.activeSession;
  const task = allTasks.find(item => item.id === session?.taskId);
  const queue = session?.focusQueue ?? [];
  // Keep persisted targets even while their source data is loading or no longer available.
  const availableQueue = queue.filter(target => !allTasks.some(item => item.id === target.taskId && item.status === 'dropped'));
  const next = nextFocusTarget(availableQueue, session?.taskId);
  const { todayId: activityTodayId } = useActivityDay();
  const today = activityTodayId;
  const classify = (item: SegmentTask) => item.status === 'finished' ? 'Completed' : item.isInbox || !item.dateId || item.dateId === 'inbox' ? 'Unscheduled' : item.dateId < today ? 'Overdue' : item.dateId === today ? 'Today' : 'Upcoming';
  const tasks = allTasks.filter(item => item.status !== 'dropped' && (bucket === 'All' || classify(item) === bucket) && `${item.title} ${item.segmentName}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b));
  const matchingHabits = kind === 'Habits' ? savedHabits.filter(item => !item.archivedAt && item.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const otherTargets: FocusTaskTarget[] = kind === 'Goals' ? goals.filter(item => item.status === 'active').map(item => ({ taskId: `goal:${item.id}`, taskTitle: item.title })) : [];
  const matchingOtherTargets = otherTargets.filter(item => item.taskTitle.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.taskTitle.localeCompare(b.taskTitle));
  const openPicker = () => {
    const existing = normalizeFocusQueue(availableQueue);
    if (task && !existing.some(target => target.taskId === task.id)) existing.unshift(snapshot(task));
    setKind(session?.focusHabit && !session.taskId ? 'Habits' : 'Tasks'); setBucket('Today'); setSearch(''); setDraft(existing); setOpen(true);
  };
  React.useEffect(() => {
    window.addEventListener('karmyatra:choose-focus-task', openPicker);
    return () => window.removeEventListener('karmyatra:choose-focus-task', openPicker);
  }, [openPicker]);
  React.useEffect(() => {
    if (session?.focusHabit !== undefined || !session?.taskId?.startsWith('habit:')) return;
    const habit = savedHabits.find(item => session.taskId === `habit:${item.id}` && !item.archivedAt);
    if (habit) timer.adoptLegacyFocusHabit(focusHabitTarget(habit));
  }, [session?.focusHabit, session?.taskId, savedHabits, timer.adoptLegacyFocusHabit]);
  const markDone = async () => {
    if (!task || savingDone) return;
    setSavingDone(true);
    try { if (task.status !== 'finished') await toggleTaskStatus(task.id); toast.success('Task marked finished.'); }
    catch { toast.error('Could not finish the task. Please try again.'); }
    finally { setSavingDone(false); }
  };
  const choose = (target?: FocusTaskTarget) => timer.setLinkedTask(target?.taskId ?? null, target?.taskTitle ?? null, target?.segmentId, target?.segmentName, target?.categoryId);
  const reorder = (index: number, direction: -1 | 1) => setDraft(items => {
    if (index + direction < 0 || index + direction >= items.length) return items;
    const updated = [...items]; [updated[index], updated[index + direction]] = [updated[index + direction], updated[index]]; return updated;
  });
  const currentProgress = session?.taskId ? progress(session.taskId) : null;
  const currentTarget = queue.find(target => target.taskId === session?.taskId)?.targetSeconds;
  const plain = 'rounded-md px-1.5 py-1 text-[10px] font-medium opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100 disabled:opacity-20';
  return <>
    <div className={`focus-task-reveal group relative z-20 mx-auto w-full max-w-lg ${minimal ? 'min-h-[44px]' : ''}`}>
      {minimal ? <p title={task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? 'No focus item linked'} className="min-h-5 truncate text-sm font-bold opacity-45">{task?.title ?? session?.taskTitle ?? session?.focusHabit?.name ?? 'No focus item linked'}</p> : null}
      {session?.focusHabit && session.taskId && session.taskId !== `habit:${session.focusHabit.habitId}` && <p className="truncate text-[11px] font-medium opacity-80" title={session.focusHabit.name}>Tracking {session.focusHabit.name}</p>}
      {currentProgress && <p className="mt-1 text-[10px] font-mono tabular-nums opacity-50">{formatDigitalTimer(currentProgress.runSeconds)}{currentTarget ? ` / ${formatDigitalTimer(currentTarget)} target` : ' this run'} <span aria-hidden="true">·</span> {formatDigitalTimer(currentProgress.totalSeconds)} total</p>}
      <div className={`${minimal ? 'focus-task-options flex flex-wrap items-center justify-center transition-opacity' : 'flex flex-wrap items-center gap-2'}`}>
        <button type="button" onClick={openPicker} className={plain}>{minimal ? session?.taskId ? 'Change focus item' : 'Choose an item to focus' : 'Choose focus items & order'}</button>
        {next && <button type="button" title={`Next: ${next.taskTitle}`} onClick={() => choose(next)} className={`${plain} inline-flex items-center gap-1`}><SkipForward className="h-3 w-3" />Next item</button>}
        {task && <button type="button" disabled={savingDone || task.status === 'finished'} onClick={() => void markDone()} className={`${plain} inline-flex items-center gap-1`}><CheckCircle2 className="h-3 w-3" />{savingDone ? 'Saving…' : task.status === 'finished' ? 'Done' : 'Mark done'}</button>}
        <button type="button" onClick={() => setCreating(true)} className={plain}>New task</button>
      </div>
    </div>
    <Dialog.Root open={open} onOpenChange={setOpen}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[10020] bg-black/70" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-[10021] flex max-h-[88dvh] w-[min(94vw,820px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden app-popup-surface rounded-3xl border border-border outline-none text-foreground shadow-2xl">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-5"><div><Dialog.Title className="font-serif text-2xl font-semibold">Your focus queue</Dialog.Title><Dialog.Description className="mt-1 text-xs text-muted-foreground">Arrange tasks and goals in your queue, or choose a habit to track alongside them.</Dialog.Description></div><Dialog.Close aria-label="Close focus queue" className="rounded-lg p-2 hover:bg-muted"><X className="h-4 w-4" /></Dialog.Close></header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {draft.length > 0 && <section aria-label="Focus order and targets" className="app-section mb-4 divide-y divide-border/40 border-b border-border/40 pb-2">{draft.map((target, index) => {
            const time = progress(target.taskId);
            return <div key={target.taskId} className="app-row py-3">
              <div className="flex items-center gap-2"><span className="w-5 text-center font-mono text-[10px] text-primary">{index + 1}</span><span className="min-w-0 flex-1 break-words text-xs font-semibold">{target.taskTitle}</span><button type="button" onClick={() => { timer.setFocusQueue(draft, target.taskId); setOpen(false); }} className="shrink-0 px-1 text-[10px] text-primary">Focus now</button><button type="button" disabled={!index} onClick={() => reorder(index, -1)} aria-label={`Move ${target.taskTitle} earlier`} className="rounded-lg p-1.5 hover:bg-muted disabled:opacity-20"><ArrowUp className="h-3 w-3" /></button><button type="button" disabled={index === draft.length - 1} onClick={() => reorder(index, 1)} aria-label={`Move ${target.taskTitle} later`} className="rounded-lg p-1.5 hover:bg-muted disabled:opacity-20"><ArrowDown className="h-3 w-3" /></button><button type="button" onClick={() => setDraft(items => items.filter(item => item.taskId !== target.taskId))} aria-label={`Remove ${target.taskTitle} from queue`} className="rounded-lg p-1.5 hover:bg-muted"><X className="h-3 w-3" /></button></div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pl-7"><p className="font-mono text-[10px] text-muted-foreground">{formatDigitalTimer(time.runSeconds)} this run · {formatDigitalTimer(time.totalSeconds)} total</p><label className="flex items-center gap-2 text-[10px] text-muted-foreground">Time limit (minutes)<input type="number" min="1" step="1" inputMode="numeric" placeholder="Optional" aria-label={`Focus time limit in minutes for ${target.taskTitle}`} value={target.targetSeconds ? target.targetSeconds / 60 : ''} onChange={event => { const minutes = event.target.valueAsNumber; if (event.target.value && (!Number.isFinite(minutes) || minutes < 1 || !Number.isSafeInteger(Math.round(minutes * 60)))) return; setDraft(items => items.map(item => item.taskId === target.taskId ? { ...item, targetSeconds: event.target.value ? Math.round(minutes * 60) : undefined } : item)); }} className="app-control w-20 rounded-lg border border-border/50 bg-background/60 px-2 py-1.5 text-xs" /></label></div>
              {!!target.targetSeconds && <p className="mt-1 pl-7 text-[10px] text-muted-foreground">{time.runSeconds >= target.targetSeconds ? 'Target reached. Keep going or switch whenever you choose.' : 'An alert will let you know when this run reaches the limit. The timer keeps going.'}</p>}
            </div>;
          })}</section>}
          <div className="mb-3 flex gap-2"><label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input autoFocus value={search} onChange={event => setSearch(event.target.value)} aria-label="Search focus items" placeholder="Search focus items…" className="h-10 w-full rounded-xl border border-border bg-background pl-10 pr-3 text-sm" /></label><button type="button" onClick={() => { setCreating(true); }} className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground"><Plus className="h-4 w-4" />New task</button></div>
          <div className="mb-3 flex flex-wrap gap-1">{(['Tasks', 'Habits', 'Goals'] as const).map(value => <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${kind === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>{value}</button>)}</div>
          {kind === 'Tasks' && <div className="mb-3 flex flex-wrap gap-1">{BUCKETS.map(value => <button type="button" key={value} aria-pressed={bucket === value} onClick={() => setBucket(value)} className={`rounded-lg px-2 py-1.5 text-[10px] ${bucket === value ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{value}</button>)}</div>}
          {kind === 'Tasks' ? <div className="space-y-1">{tasks.length ? tasks.map(item => {
            const selected = draft.some(target => target.taskId === item.id);
            return <button key={item.id} type="button" aria-pressed={selected} disabled={!selected && draft.length >= 50} onClick={() => setDraft(items => selected ? items.filter(target => target.taskId !== item.id) : [...items, snapshot(item)])} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left ${selected ? 'border-primary/30 bg-primary/5' : 'border-transparent hover:bg-muted/50'}`}><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{selected && <Check className="h-3 w-3" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{classify(item)}{getFocusSecondsForTask(item.id) > 0 ? ` · ${formatDurationSeconds(getFocusSecondsForTask(item.id))} focused` : ''}</span></span></button>;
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
            return <button key={target.taskId} type="button" aria-pressed={selected} disabled={!selected && draft.length >= 50} onClick={() => setDraft(items => selected ? items.filter(item => item.taskId !== target.taskId) : [...items, target])} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left ${selected ? 'border-primary/30 bg-primary/5' : 'border-transparent hover:bg-muted/50'}`}><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{selected && <Check className="h-3 w-3" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{target.taskTitle}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">Goal{seconds > 0 ? ` · ${formatDurationSeconds(seconds)} focused` : ''}</span></span></button>;
          }) : <p className="py-8 text-center text-sm text-muted-foreground">No matching {kind.toLowerCase()}.</p>}</div>}
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border p-4"><span className="text-xs text-muted-foreground">{kind === 'Habits' ? session?.focusHabit ? `Tracking ${session.focusHabit.name}` : 'No habit selected' : 'Choose your focus queue.'}</span><button type="button" disabled={kind !== 'Habits' && !draft.length} onClick={() => { if (kind !== 'Habits') timer.setFocusQueue(draft, session?.taskId); setOpen(false); }} className="rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40">{kind === 'Habits' ? 'Done' : `Save queue · ${draft.length}`}</button></footer>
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
            const target = snapshot(created);
            const current = normalizeFocusQueue([...queue.filter(item => item.taskId !== created.id).slice(0, 49), target]);
            timer.setFocusQueue(current, created.id);
            setDraft(current);
          }
          setCreating(false);
        }} />
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  </>;
}
