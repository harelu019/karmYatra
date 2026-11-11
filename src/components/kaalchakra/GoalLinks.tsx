import { DateField } from '@/components/ui/date-field';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Check, ChevronDown, Link2, Pin, Target } from 'lucide-react';
import { motion } from 'framer-motion';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useKaalchakra } from '@/context/KaalchakraContext';
import type { Goal } from '@/types/goals';
import { countdownLabel, goalDeadlineId } from '@/utils/kaalchakra';
import { KaalchakraDialog } from './KaalchakraDialog';

function GoalLinkRow({ goal }: { goal: Goal }) {
  const { updateGoal, primary } = useKaalchakra();
  const [deadline, setDeadline] = useState(goalDeadlineId(goal.deadline) ?? '');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { setDeadline(goalDeadlineId(goal.deadline) ?? ''); }, [goal.deadline]);
  const save = async (changes: Parameters<typeof updateGoal>[1]) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await updateGoal(goal.id, changes); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'This change could not be saved. Please retry.'); }
    finally { setBusy(false); }
  };
  return <div className="app-glass-surface rounded-2xl border border-border/70 bg-background/40 p-4">
    <div className="flex items-start gap-3"><input aria-label={`Show ${goal.title} in Goal Calendar`} type="checkbox" disabled={busy} checked={goal.showInKaalchakra === true} onChange={event => void save({ showInKaalchakra: event.target.checked })} className="mt-1 h-4 w-4 accent-amber-600" /><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{goal.title}</p><p className="mt-1 text-[11px] capitalize text-muted-foreground">{goal.term === 'long' ? 'Long-term' : 'Short-term'} goal · {goal.status}</p></div>{goal.showInKaalchakra && goal.status === 'active' && <button type="button" disabled={busy || !goalDeadlineId(goal.deadline)} onClick={() => void save({ kaalchakraPinnedAt: primary?.id === goal.id && goal.kaalchakraPinnedAt ? null : new Date().toISOString() })} aria-label={`Pin ${goal.title} as your main countdown`} aria-pressed={primary?.id === goal.id && Boolean(goal.kaalchakraPinnedAt)} className="kc-icon-button"><Pin className={`h-4 w-4 ${primary?.id === goal.id && goal.kaalchakraPinnedAt ? 'fill-amber-500 text-amber-600 dark:text-amber-300' : ''}`} /></button>}</div>
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void save({ deadline: deadline || null }); }}><label className="kc-label min-w-0 flex-1">Goal deadline<DateField min="1000-01-01" max="9998-12-31" disabled={busy} value={deadline} onChange={event => setDeadline(event.target.value)} className="kc-field" /></label><button type="submit" disabled={busy || deadline === (goalDeadlineId(goal.deadline) ?? '')} className="kc-secondary">{busy ? 'Saving…' : 'Save date'}</button></form>
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
  </div>;
}

export function GoalLinks({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { goals, loading, error } = useKaalchakra();
  const [search, setSearch] = useState('');
  const available = goals.filter(goal => (goal.status === 'active' || goal.showInKaalchakra) && goal.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <KaalchakraDialog open={open} onClose={onClose} title="What are you moving toward?" description="Link your existing goals. Dates stay connected to Goals everywhere in Karmyatra. Pin one goal to make it your main countdown.">
    <input aria-label="Find an existing goal" value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a goal…" className="kc-field mb-4" />
    {loading && <p role="status" className="mb-3 text-sm text-muted-foreground">Loading your goals…</p>}{error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
    <div className="space-y-3">{available.map(goal => <GoalLinkRow key={goal.id} goal={goal} />)}</div>
    {!loading && !available.length && <p className="py-8 text-center text-sm text-muted-foreground">{goals.length ? 'No matching active or linked goals.' : 'Your calendar begins with something that matters to you.'}</p>}
    <Link href="/goals" onClick={onClose} className="kc-secondary mt-5 inline-flex items-center gap-2"><Target className="h-4 w-4" />Open Goals</Link>
  </KaalchakraDialog>;
}

export function GoalPill({ onManage }: { onManage: () => void }) {
  const { linkedGoals, selectedId, selectGoal, calendarId } = useKaalchakra();
  const [open, setOpen] = useState(false);
  const selected = linkedGoals.find(goal => goal.id === selectedId);
  return <div className="kc-goal-pill"><Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-4 py-2.5 text-xs font-semibold sm:text-sm"><span className="kc-pill-orbit"><Target className="h-3.5 w-3.5" /></span><span className="min-w-0 flex-1 truncate">{selected?.title ?? 'All linked goals'}</span><ChevronDown className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} /></button></PopoverTrigger><PopoverContent align="center" sideOffset={12} className="z-[210] w-[min(90vw,360px)] rounded-2xl border-border bg-card p-2">
      <p className="kc-eyebrow px-3 pb-2 pt-2">Choose your perspective</p>
      <div role="group" aria-label="Goal calendars" className="max-h-[40dvh] space-y-1 overflow-y-auto">{[{ id: 'all', title: 'All linked goals' }, ...linkedGoals].map(goal => <button type="button" key={goal.id} aria-pressed={selectedId === goal.id} onClick={() => { selectGoal(goal.id); setOpen(false); }} className="relative flex w-full items-center gap-3 overflow-hidden rounded-xl px-3 py-3 text-left text-sm">
        {selectedId === goal.id && <motion.span layoutId="kaalchakra-pill-selection" className="absolute inset-0 rounded-xl bg-amber-500/10" transition={{ type: 'spring', stiffness: 400, damping: 35 }} />}
        <span className="relative min-w-0 flex-1"><span className="block truncate font-medium">{goal.title}</span>{'status' in goal && <span className="mt-0.5 block text-[10px] text-muted-foreground">{countdownLabel(goal, calendarId)}</span>}</span>{selectedId === goal.id && <Check className="relative h-4 w-4 text-amber-600 dark:text-amber-300" />}
      </button>)}</div><button type="button" onClick={() => { setOpen(false); onManage(); }} className="kc-secondary mt-2 w-full">Manage goal links</button>
    </PopoverContent></Popover><span className="h-5 w-px bg-border" /><button type="button" onClick={onManage} className="shrink-0 px-3 py-2 text-muted-foreground hover:text-foreground" aria-label="Manage goal links"><Link2 className="h-4 w-4" /></button></div>;
}
