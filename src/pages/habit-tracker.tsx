import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Navbar } from '@/components/Navbar';
import { LoopHabitTracker } from '@/components/LoopHabitTracker';
import { HabitEditor } from '@/components/HabitEditor';
import { useHabits } from '@/hooks/useHabits';
import { toast } from 'sonner';
import { coerceHabitDefinition } from '@/utils/habitNormalization';
import type { HabitDefinition } from '@/types/habits';

export default function HabitTrackerPage() {
  const {
    segments,
    allDayHabits,
    segmentTemplates,
    dayTemplates,
    historyLogs,
    updateHistoryState,
    editHabit,
    archiveHabit,
    unarchiveHabit,
    exportBackup,
    restoreBackup,
  } = useHabits();

  const [editingHabit, setEditingHabit] = useState<HabitDefinition | null>(null);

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
    <div className="flex min-h-screen flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative flex flex-1 py-5 sm:py-8">
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-3 sm:gap-6 sm:px-4 md:px-6">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
          >
            <div className="min-w-0">
              <div className="mb-3 flex items-center gap-2">
                <div className="h-px w-5 rounded-full bg-primary/40" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                  Habit Tracker
                </p>
              </div>
              <h1 className="font-serif text-[2.2rem] font-bold italic leading-none tracking-tight text-foreground sm:text-5xl">
                Tracker
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Review history, edit prior logs, inspect analytics, and export or restore a JSON backup.
              </p>
              <div className="mt-3 h-1 w-12 rounded-full bg-gradient-to-r from-primary to-primary/25" />
            </div>
          </motion.div>

          <LoopHabitTracker
            habits={masterHabits}
            plannedHabitOrder={plannedHabitOrder}
            historyLogs={historyLogs}
            onUpdateHistory={updateHistoryState}
            onArchive={archiveHabit}
            onEdit={setEditingHabit}
            exportBackup={exportBackup}
            restoreBackup={restoreBackup}
          />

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
