import { useSearch } from 'wouter';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ChevronDown, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { CssCollapse } from '@/components/ui/css-motion';
import { LoopHabitTracker } from '@/components/LoopHabitTracker';
import { HabitEditor } from '@/components/HabitEditor';
import { HabitCreator } from '@/components/HabitCreator';
import { WishlistHabits } from '@/components/WishlistHabits';
import { HabitIcon } from '@/components/habits/HabitIcon';
import { useHabits } from '@/hooks/useHabits';
import { toast } from '@/lib/toast';
import { coerceHabitDefinition } from '@/utils/habitNormalization';
import type { HabitDefinition } from '@/types/habits';
import { getHabitTargetLabel } from '@/utils/habitTargets';
import { isSystemHabit } from '@/utils/dayScheduleTiming';

export default function HabitTrackerPage() {
  const {
    savedHabits,
    savedHabitsLoading,
    savedHabitsError,
    segments,
    allDayHabits,
    segmentTemplates,
    dayTemplates,
    wishlistHabits,
    historyLogs,
    updateHistoryState,
    editHabit,
    reorderHabits,
    resetHabitOrder,
    archiveHabit,
    unarchiveHabit,
    deleteHabit,
    addWishlistHabit,
    removeWishlistHabit,
    addAllDayHabit,
    exportBackup,
    restoreBackup,
  } = useHabits();

  const [editingHabit, setEditingHabit] = useState<HabitDefinition | null>(null);
  const [habitOpener, setHabitOpener] = useState<HTMLElement | null>(null);
  const [isCreatingHabit, setIsCreatingHabit] = useState(false);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [pendingDeleteHabit, setPendingDeleteHabit] = useState<HabitDefinition | null>(null);

  const search = useSearch();
  const request = new URLSearchParams(search).get('habitId');
  const handledRequest = useRef<string | null>(null);
  useEffect(() => {
    if (!request) { handledRequest.current = null; return; }
    if (request === handledRequest.current) return;
    const habit = savedHabits.find(item => item.id === request);
    if (!habit) return;
    handledRequest.current = request;
    setEditingHabit(habit);
  }, [request, savedHabits]);

  useEffect(() => {
    const onNew = () => {
      setHabitOpener(document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setIsCreatingHabit(true);
    };
    window.addEventListener('karmyatra:new-item', onNew);
    return () => window.removeEventListener('karmyatra:new-item', onNew);
  }, []);

  const archivedHabits = useMemo(() => savedHabits.filter(habit => habit.archivedAt).sort((a, b) => a.name.localeCompare(b.name)), [savedHabits]);
  const masterHabits = useMemo(() => savedHabits.filter(habit => !habit.archivedAt), [savedHabits]);

  // Order habits appear in today's actual day-plan: segments first (already time-sorted by
  // useHabits), in the sequence they're scheduled, then any remaining all-day habits. Used as
  // the tracker's default sort so the list mirrors how the day was actually planned.
  const plannedHabitOrder = useMemo(() => {
    const order: string[] = [];
    const seen = new Set<string>();
    const addKey = (rawName: string) => {
      const key = rawName.trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      order.push(key);
    };

    segments.forEach((segment) => segment.habits.forEach((habit) => addKey(habit.name)));
    allDayHabits.forEach((habit) => addKey(habit.name));

    return order;
  }, [segments, allDayHabits]);

  return (
    <div className="app-glass-canvas flex flex-col bg-background lumina-mesh-bg">
      <main className="workspace-page relative flex flex-1">
        <div className="flex w-full flex-1 flex-col gap-4 sm:gap-6">
          {savedHabitsLoading && <p role="status" className="text-xs text-muted-foreground">Loading saved habits…</p>}
          {savedHabitsError && <p role="alert" className="text-xs text-destructive">{savedHabitsError} Cached habits remain available.</p>}
          <LoopHabitTracker
            habits={masterHabits}
            plannedHabitOrder={plannedHabitOrder}
            historyLogs={historyLogs}
            onUpdateHistory={updateHistoryState}
            onArchive={archiveHabit}
            onReorder={reorderHabits}
            onResetOrder={async () => {
              try { await resetHabitOrder(); toast.success('Habit order reset to the day plan.'); }
              catch (error) { toast.error(error instanceof Error ? error.message : 'Could not reset habit order.'); }
            }}
            onDelete={deleteHabit}
            onEdit={setEditingHabit}
            onCreate={anchor => { setHabitOpener(anchor); setIsCreatingHabit(true); }}
            exportBackup={exportBackup}
            restoreBackup={restoreBackup}
          />

          <div className="grid items-start gap-4 md:grid-cols-2">
            <div className="ui-enter-surface">
              <WishlistHabits habits={wishlistHabits} onRemove={removeWishlistHabit} />
            </div>

            <section className="ui-enter-surface overflow-hidden rounded-2xl border border-border app-panel-fill">
            <button
              type="button"
              data-keyboard-filter-trigger
              onClick={() => setArchivedExpanded((current) => !current)}
              aria-expanded={archivedExpanded}
              className="ui-control flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left hover:bg-muted/40"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
                  <Archive className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Archived Habits</span>
                  <span className="block truncate text-xs text-muted-foreground">Restore or delete habits you’ve put away</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {archivedHabits.length > 0 && <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">{archivedHabits.length}</span>}
                <span className={`inline-flex transition-transform duration-200 ${archivedExpanded ? 'rotate-180' : ''}`}>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </span>
              </span>
            </button>
            <CssCollapse open={archivedExpanded}>
                  <div className="space-y-2 px-4 py-4">
                    {archivedHabits.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">No archived habits.</p>
                    ) : archivedHabits.map((habit) => (
                      <div key={habit.id} className="app-glass-surface flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <HabitIcon name={habit.icon} className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{habit.name}</span>
                          <span className="block truncate text-[11px] font-semibold text-muted-foreground">
                            {getHabitTargetLabel(habit)}
                            {isSystemHabit(habit) ? ' · Built-in · Archive only' : ''}
                          </span>
                        </span>
                        <button type="button" onClick={() => setEditingHabit(habit)} className="ui-control flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground  hover:bg-muted hover:text-foreground" aria-label={`Edit ${habit.name}`} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={async () => { try { await unarchiveHabit(habit.id); toast.success('Habit restored'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not restore habit'); } }} className="ui-control flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground  hover:bg-emerald-500/10 hover:text-emerald-600" aria-label={`Restore ${habit.name}`} title="Restore">
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        {!isSystemHabit(habit) && (
                          <button type="button" onClick={() => setPendingDeleteHabit(habit)} className="ui-control flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground  hover:bg-rose-500/10 hover:text-rose-500" aria-label={`Delete ${habit.name}`} title="Delete habit">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
            </CssCollapse>
            </section>
          </div>

          <Dialog open={isCreatingHabit} onOpenChange={setIsCreatingHabit}>
            <DialogContent contextual anchorElement={habitOpener} aria-describedby={undefined} className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto">
              <DialogHeader><DialogTitle>New habit</DialogTitle></DialogHeader>
                <HabitCreator
                  onAddWishlist={async (name) => {
                    await addWishlistHabit(name);
                    toast.success('Habit added to wishlist');
                    setIsCreatingHabit(false);
                  }}
                  onAddAllDay={async (habit) => {
                    await addAllDayHabit(habit);
                    toast.success('Habit created successfully');
                    setIsCreatingHabit(false);
                  }}
                />
            </DialogContent>
          </Dialog>

          {editingHabit && (
            <HabitEditor
              key={editingHabit.id}
              habit={editingHabit}
              historyLogs={historyLogs}
              onSave={async (updates) => {
                try {
                  await editHabit(editingHabit.id, updates);
                  setEditingHabit(null);
                  toast.success('Habit updated');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Could not update habit');
                  throw err;
                }
              }}
              onArchive={async () => {
                try {
                  if (editingHabit.archivedAt) {
                    await unarchiveHabit(editingHabit.id);
                    toast.success('Habit unarchived');
                  } else {
                    await archiveHabit(editingHabit.id);
                    toast.success('Habit archived');
                  }
                  setEditingHabit(null);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Could not update habit');
                }
              }}
              onCancel={() => setEditingHabit(null)}
            />
          )}
          <ConfirmDialog
            open={Boolean(pendingDeleteHabit)}
            onOpenChange={(open) => { if (!open) setPendingDeleteHabit(null); }}
            title={pendingDeleteHabit ? `Delete “${pendingDeleteHabit.name}”?` : 'Delete habit?'}
            description="Saved check-ins will remain in past day reviews."
            confirmLabel="Delete habit"
            destructive
            onConfirm={async () => {
              if (!pendingDeleteHabit) return;
              const target = pendingDeleteHabit;
              setPendingDeleteHabit(null);
              try {
                await deleteHabit(target.id);
                toast.success('Archived habit deleted');
              } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Could not delete habit');
              }
            }}
          />
        </div>
      </main>
    </div>
  );
}
