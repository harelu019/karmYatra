import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Archive, ChevronDown, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { LoopHabitTracker } from '@/components/LoopHabitTracker';
import { HabitEditor } from '@/components/HabitEditor';
import { HabitCreator } from '@/components/HabitCreator';
import { WishlistHabits } from '@/components/WishlistHabits';
import { HabitIcon } from '@/components/habits/HabitIcon';
import { useHabits } from '@/hooks/useHabits';
import { toast } from 'sonner';
import { coerceHabitDefinition } from '@/utils/habitNormalization';
import type { HabitDefinition } from '@/types/habits';
import { getHabitTargetLabel } from '@/utils/habitTargets';

export default function HabitTrackerPage() {
  const {
    segments,
    allDayHabits,
    segmentTemplates,
    dayTemplates,
    wishlistHabits,
    historyLogs,
    updateHistoryState,
    editHabit,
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
  const [isCreatingHabit, setIsCreatingHabit] = useState(false);
  const [archivedExpanded, setArchivedExpanded] = useState(false);

  const archivedHabits = useMemo(() => {
    const byId = new Map<string, HabitDefinition>();
    const collect = (habit: HabitDefinition | null | undefined) => {
      if (habit?.archivedAt) byId.set(habit.id, habit);
    };
    allDayHabits.forEach(collect);
    segments.forEach((segment) => segment.habits.forEach(collect));
    segmentTemplates.forEach((template) => template.habits.forEach(collect));
    dayTemplates.forEach((template) => {
      template.allDayHabits?.forEach(collect);
      template.segments.forEach((segment) => segment.habits.forEach(collect));
    });
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [allDayHabits, segments, segmentTemplates, dayTemplates]);

  const masterHabits = useMemo(() => {
    const map = new Map<string, HabitDefinition>();
    const addHabit = (rawHabit: unknown) => {
      const habit = coerceHabitDefinition(rawHabit);
      if (!habit) return;
      if (habit.archivedAt) return;
      const key = habit.name.trim().toLowerCase();
      if (!key || map.has(key)) return;
      map.set(key, habit);
    };

    allDayHabits.forEach(addHabit);
    segments.forEach((segment) => segment.habits.forEach(addHabit));
    segmentTemplates.forEach((template) => template.habits.forEach(addHabit));
    dayTemplates.forEach((template) => {
      template.allDayHabits?.forEach(addHabit);
      template.segments.forEach((segment) => segment.habits.forEach(addHabit));
    });

    return Array.from(map.values());
  }, [allDayHabits, segments, segmentTemplates, dayTemplates]);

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
    <div className="flex flex-col bg-background lumina-mesh-bg">
      <main className="relative flex flex-1 py-5 sm:py-8">
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-3 sm:gap-6 sm:px-4 md:px-6">
          <header className="flex flex-col gap-4 border-b border-border/50 pb-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">Habit tracker · Consistency</p>
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Review habit history, spot patterns, and make small adjustments that help routines stick.</p>
              </div>

              <button
                type="button"
                onClick={() => setIsCreatingHabit(true)}
                className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:bg-primary/95 hover:shadow-lg active:translate-y-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Habit</span>
              </button>
            </div>

          </header>


          <LoopHabitTracker
            habits={masterHabits}
            plannedHabitOrder={plannedHabitOrder}
            historyLogs={historyLogs}
            onUpdateHistory={updateHistoryState}
            onArchive={archiveHabit}
            onDelete={deleteHabit}
            onEdit={setEditingHabit}
            exportBackup={exportBackup}
            restoreBackup={restoreBackup}
          />

          <div className="grid items-start gap-4 md:grid-cols-2">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.08 }}
            >
              <WishlistHabits habits={wishlistHabits} onRemove={removeWishlistHabit} />
            </motion.div>

            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.12 }}
              className="overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl"
            >
            <button
              type="button"
              onClick={() => setArchivedExpanded((current) => !current)}
              aria-expanded={archivedExpanded}
              className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
                  <Archive className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Archived Habits</span>
                  <span className="block truncate text-xs text-muted-foreground">Restore or permanently delete habits you’ve put away</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {archivedHabits.length > 0 && <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">{archivedHabits.length}</span>}
                <motion.span animate={{ rotate: archivedExpanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </motion.span>
              </span>
            </button>
            <AnimatePresence initial={false}>
              {archivedExpanded && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                  <div className="space-y-2 px-4 py-4">
                    {archivedHabits.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">No archived habits.</p>
                    ) : archivedHabits.map((habit) => (
                      <div key={habit.id} className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <HabitIcon name={habit.icon} className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{habit.name}</span>
                          <span className="block truncate text-[11px] font-semibold text-muted-foreground">{getHabitTargetLabel(habit)}</span>
                        </span>
                        <button type="button" onClick={() => setEditingHabit(habit)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={`Edit ${habit.name}`} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={async () => { try { await unarchiveHabit(habit.id); toast.success('Habit restored'); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not restore habit'); } }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-emerald-500/10 hover:text-emerald-600" aria-label={`Restore ${habit.name}`} title="Restore">
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={async () => {
                          if (!confirm(`Permanently delete “${habit.name}” and its history? This cannot be undone.`)) return;
                          try { await deleteHabit(habit.id); toast.success('Archived habit deleted'); }
                          catch (error) { toast.error(error instanceof Error ? error.message : 'Could not delete habit'); }
                        }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500" aria-label={`Delete ${habit.name}`} title="Delete permanently">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            </motion.section>
          </div>

          {isCreatingHabit && (
            <AnimatePresence>
              <motion.div
                className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xl"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsCreatingHabit(false)}
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Create New Habit"
                className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-popover p-4 shadow-2xl"
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.96 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between pb-3 border-b border-border mb-3">
                  <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">Create New Habit</h3>
                  <button
                    type="button"
                    onClick={() => setIsCreatingHabit(false)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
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
              </motion.div>
            </AnimatePresence>
          )}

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
        </div>
      </main>
    </div>
  );
}
