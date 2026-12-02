import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CalendarDays, ChevronDown, Loader2, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useGoals } from '../hooks/useGoals';
import { useTasks } from '../hooks/useTasks';
import { useCheckIns } from '../hooks/useCheckIns';
import { GoalEditModal } from './GoalEditModal';
import { WeeklyCheckInModal } from './WeeklyCheckInModal';
import type { CheckInEntry, Goal, GoalTerm } from '../types/goals';
import { GoalWallBoard } from './goals/GoalWallBoard';
import { GoalSpotlight } from './goals/GoalSpotlight';
import { commitmentStatusUpdate } from '@/utils/commitmentStatus';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

function ArchiveSection({ goals, onRestore, onDelete }: { goals: Goal[]; onRestore: (goal: Goal) => Promise<void>; onDelete: (goal: Goal) => Promise<void> }) {
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  return <section className={`app-glass-surface overflow-hidden border border-border bg-card/5 transition-[border-radius] ${expanded ? 'rounded-2xl' : 'rounded-full'}`}>
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="flex h-12 w-full items-center justify-between px-5 text-left text-xs font-semibold uppercase tracking-widest text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground">
      <span>Archived Goals <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px]">{goals.length}</span></span><ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
    </button>
    <AnimatePresence initial={false}><motion.div initial={{ height: 0 }} animate={{ height: expanded ? 'auto' : 0 }} exit={{ height: 0 }} transition={{ duration: 0.2, ease: 'easeInOut' }} className="overflow-hidden">{expanded && <div className="divide-y divide-border/50 border-t border-border">
      {goals.length === 0 ? <p className="px-4 py-5 text-xs text-muted-foreground">No archived goals.</p> : goals.map((goal) => <div key={goal.id} className="flex items-center gap-3 px-4 py-2.5">
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-foreground">{goal.title}</p><p className="text-[10px] text-muted-foreground">{goal.term === 'long' ? 'Long' : 'Short'} goal</p></div>
        <button type="button" disabled={busyId === goal.id} onClick={async () => { setBusyId(goal.id); try { await onRestore(goal); } finally { setBusyId(null); } }} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-violet-400 hover:bg-violet-500/10 disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" /> Restore</button>
        <button type="button" disabled={busyId === goal.id} onClick={async () => { setBusyId(goal.id); try { await onDelete(goal); } finally { setBusyId(null); } }} aria-label={`Delete ${goal.title}`} className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/10 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
      </div>)}
    </div>}</motion.div></AnimatePresence>
  </section>;
}

interface WishlistSectionProps {
  wishlistGoals: Goal[];
  onEdit: (goal: Goal) => void;
  onAddWishlist: () => void;
}

function WishlistSection({ wishlistGoals, onEdit, onAddWishlist }: WishlistSectionProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={`app-glass-surface overflow-hidden border border-[hsl(var(--border))] bg-card/5 transition-[border-radius] ${expanded ? 'rounded-2xl' : 'rounded-full'}`}>
      <div className={`flex h-12 items-center justify-between px-5 ${expanded ? 'border-b border-[hsl(var(--border))/40]' : ''}`}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="
            flex-1 flex items-center justify-between py-1.5 text-left
            text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]
            transition-colors
          "
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-widest">Wishlist Goals</span>
            {wishlistGoals.length > 0 && (
              <span className="text-[10px] bg-violet-500/15 text-violet-400 px-1.5 py-0.5 rounded-full font-bold">
                {wishlistGoals.length}
              </span>
            )}
          </div>
          <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={{ duration: 0.2, ease: 'easeInOut' }}>
            <ChevronDown className="w-4 h-4" />
          </motion.div>
        </button>

        <button
          type="button"
          onClick={onAddWishlist}
          className="
            flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold
            text-violet-400 hover:bg-violet-500/10 transition-colors shrink-0
          "
        >
          <Plus className="w-3.5 h-3.5" />
          Add Idea
        </button>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            {wishlistGoals.length === 0 ? (
              <div className="text-center py-6 text-xs text-[hsl(var(--muted-foreground))] opacity-60">
                No ideas in wishlist yet. Add goals to work on later.
              </div>
            ) : (
              <div className="border-t border-[hsl(var(--border))] divide-y divide-[hsl(var(--border))/50]">
                {wishlistGoals.map((goal) => (
                  <div key={goal.id} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/15 transition-colors">
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] font-medium text-[hsl(var(--foreground))] truncate">
                        {goal.title}
                      </p>
                      {goal.description && (
                        <p className="text-[10px] text-[hsl(var(--muted-foreground))] truncate mt-0.5">
                          {goal.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onEdit(goal)}
                      className="
                        flex items-center gap-1 px-2.5 py-1.5 rounded-lg
                        text-[11px] font-semibold text-violet-400
                        hover:bg-violet-500/10 transition-colors shrink-0
                      "
                    >
                      View / Activate
                    </button>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function GoalPyramid() {
  const { goals, loading, error, addGoal, updateGoal, archiveGoal, restoreGoal, getArchivedGoals, getCompletedGoals, getCheckInGoals, getWishlistGoals, deleteGoal, reorderGoals } = useGoals();
  const { allTasks } = useTasks();
  const { saving: checkInSaving, lastSummary, saveCheckIn, clearSummary } = useCheckIns();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [addingTerm, setAddingTerm] = useState<GoalTerm>('short');
  const [addingStatus, setAddingStatus] = useState<Goal['status']>('active');
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [focusNudgeDismissedCount, setFocusNudgeDismissedCount] = useState(0);
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [pendingDeleteGoal, setPendingDeleteGoal] = useState<Goal | null>(null);
  const renderedSpotlightId = useExitRetainedValue(spotlightId);
  const handledGoalSearch = useRef<string | null>(null);
  const activeGoals = goals.filter((goal) => goal.status === 'active');
  const brokenGoals = goals.filter(goal => goal.status === 'broken');
  const completedGoals = getCompletedGoals();
  const archivedGoals = getArchivedGoals();
  const wishlistGoals = getWishlistGoals();

  const openAdd = (term: GoalTerm, status: Goal['status'] = 'active') => {
    setEditingGoal(null); setAddingTerm(term); setAddingStatus(status); setModalOpen(true);
  };
  const openEdit = useCallback((goal: Goal) => {
    setEditingGoal(goal); setAddingTerm(goal.term); setAddingStatus(goal.status); setModalOpen(true);
  }, []);
  useEffect(() => {
    if (loading) return;
    const requestedId = new URLSearchParams(window.location.search).get('goalId');
    if (!requestedId || requestedId === handledGoalSearch.current) return;
    const goal = goals.find((item) => item.id === requestedId);
    if (goal) { handledGoalSearch.current = requestedId; openEdit(goal); window.history.replaceState(window.history.state, '', window.location.pathname); }
  }, [goals, loading, openEdit]);
  useEffect(() => {
    const handle = (event: Event) => {
      const id = (event as CustomEvent<{ goalId?: string }>).detail?.goalId;
      const goal = goals.find((item) => item.id === id);
      if (goal) openEdit(goal);
    };
    window.addEventListener('lumina_goal_open', handle);
    return () => window.removeEventListener('lumina_goal_open', handle);
  }, [goals, openEdit]);
  useEffect(() => {
    const onNew = () => {
      if (!modalOpen && !checkInOpen) openAdd('short');
    };
    window.addEventListener('karmyatra:new-item', onNew);
    return () => window.removeEventListener('karmyatra:new-item', onNew);
  }, [checkInOpen, modalOpen]);

  const changeStatus = async (goal: Goal, status: 'active' | 'completed' | 'broken') => {
    await updateGoal(goal.id, commitmentStatusUpdate(status));
    toast.success(status === 'broken' ? 'Marked as broken. You can restore this goal any time.' : status === 'completed' ? 'Added to your foundation.' : 'Goal restored.');
  };
  const restore = async (goal: Goal) => {
    try { await restoreGoal(goal.id); toast.success('Goal restored.'); }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Could not restore goal.'); }
  };
  const remove = async (goal: Goal) => {
    setPendingDeleteGoal(goal);
  };
  const checkInSave = async (checkIns: CheckInEntry[]) => {
    await saveCheckIn(checkIns, (goalId, health) => updateGoal(goalId, { health }));
    setCheckInOpen(false); toast.success('Goal checkup saved.');
  };

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-violet-400" /></div>;
  if (error) return <div className="rounded-xl bg-red-500/10 p-4 text-sm text-red-400">{error}</div>;
  return <>
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-600 dark:text-amber-300">Your goals</p>
          <h2 className="font-serif text-2xl font-semibold text-foreground">The Goals Wall</h2>
          <p className="mt-1 text-xs text-muted-foreground">Arrange the blocks your way. Completed goals settle beneath the work in progress.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => openAdd('short')} className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"><Plus className="h-3.5 w-3.5" /> Short goal</button>
          <button type="button" onClick={() => openAdd('long')} className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"><Plus className="h-3.5 w-3.5" /> Long goal</button>
        </div>
      </div>
      {lastSummary && <div className="app-glass-surface flex items-center justify-between rounded-xl border border-border bg-card/60 px-4 py-2 text-xs"><span>{lastSummary.onTrack} on track · {lastSummary.atRisk} at risk</span><button type="button" onClick={clearSummary} aria-label="Dismiss checkup summary"><X className="h-3.5 w-3.5" /></button></div>}
      {activeGoals.length >= 5 && activeGoals.length > focusNudgeDismissedCount && <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p className="flex-1">You have {activeGoals.length} active goals. Choosing one main focus may help you make steadier progress. You can still add as many goals as you need.</p><button type="button" onClick={() => setFocusNudgeDismissedCount(activeGoals.length)} aria-label="Dismiss focus reminder"><X className="h-3.5 w-3.5" /></button></div>}
      <section aria-label="Goal wall" className="app-glass-surface rounded-2xl border border-border/60 bg-background/25 p-2.5 sm:p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3"><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />On track</span><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />At risk</span><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />Completed</span><span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-zinc-500" />Broken · restorable</span></div>
          <button type="button" onClick={() => setCheckInOpen(true)} className="flex items-center gap-1 font-medium hover:text-foreground"><CalendarDays className="h-3 w-3" /> Daily checkup</button>
        </div>
        {activeGoals.length + completedGoals.length + brokenGoals.length === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">Add a goal to start your wall.</p> : <GoalWallBoard goals={[...activeGoals, ...brokenGoals, ...completedGoals]} onExpand={goal => setSpotlightId(goal.id)} onDrop={async (ids, placement) => { try { await reorderGoals(ids, placement); } catch (error) { toast.error('Could not save the new layout.'); throw error; } }} />}
      </section>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <ArchiveSection goals={archivedGoals} onRestore={restore} onDelete={remove} />
        <WishlistSection wishlistGoals={wishlistGoals} onEdit={openEdit} onAddWishlist={() => openAdd('short', 'wishlist')} />
      </div>
    </div>
    <AnimatePresence>
    {renderedSpotlightId && goals.find(goal => goal.id === renderedSpotlightId) && <GoalSpotlight key={renderedSpotlightId} open={Boolean(spotlightId)} goal={goals.find(goal => goal.id === renderedSpotlightId)!} goals={goals} tasks={allTasks} onClose={() => setSpotlightId(null)} onEdit={openEdit} onStatus={changeStatus} />}
    </AnimatePresence>
    <GoalEditModal isOpen={modalOpen} goal={editingGoal} presetTerm={addingTerm} presetStatus={addingStatus} allGoals={goals} onSave={async (goal) => { await addGoal(goal); toast.success(goal.status === 'wishlist' ? 'Idea saved to wishlist.' : 'Goal added.'); }} onUpdate={async (id, updates) => { await updateGoal(id, updates); toast.success('Goal updated.'); }} onArchive={async (id) => { await archiveGoal(id); toast.success('Goal archived.'); }} onClose={() => { setModalOpen(false); setEditingGoal(null); }} />
    <WeeklyCheckInModal isOpen={checkInOpen} goals={getCheckInGoals()} onSave={checkInSave} onClose={() => setCheckInOpen(false)} saving={checkInSaving} />
    <ConfirmDialog
      open={Boolean(pendingDeleteGoal)}
      onOpenChange={(open) => { if (!open) setPendingDeleteGoal(null); }}
      title={pendingDeleteGoal ? `Permanently delete "${pendingDeleteGoal.title}"?` : 'Delete goal?'}
      description="This cannot be undone."
      confirmLabel="Delete permanently"
      destructive
      onConfirm={async () => {
        if (!pendingDeleteGoal) return;
        const target = pendingDeleteGoal;
        setPendingDeleteGoal(null);
        try { await deleteGoal(target.id); toast.success('Goal deleted.'); }
        catch (err) { toast.error(err instanceof Error ? err.message : 'Could not delete goal.'); }
      }}
    />
  </>;
}
