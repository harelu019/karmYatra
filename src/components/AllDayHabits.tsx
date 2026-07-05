import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Trash2 } from 'lucide-react';
import type { HabitDefinition } from '../types/habits';

interface AllDayHabitsProps {
  habits: HabitDefinition[];
  onRemove: (habitId: string) => Promise<void>;
}

export function AllDayHabits({ habits, onRemove }: AllDayHabitsProps) {
  const [expanded, setExpanded] = useState(habits.length > 0);

  useEffect(() => {
    if (habits.length > 0) {
      setExpanded(true);
    }
  }, [habits.length]);

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl">
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
            All-Day Habits
          </p>
          <p className="truncate text-xs text-muted-foreground">
            Habits tracked at the top of the calendar day
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {habits.length > 0 && (
            <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
              {habits.length}
            </span>
          )}
          <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          </motion.div>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="space-y-3 px-4 py-4">
              {habits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  No all-day habits yet. Create one from Habit Creator.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {habits.map((habit) => (
                    <div
                      key={habit.id}
                      className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">{habit.name}</p>
                        <p className="text-[11px] font-semibold capitalize text-muted-foreground">
                          {habit.type === 'numerical'
                            ? `Numerical - atleast ${habit.targetAtLeast ?? 0}, atmost ${habit.targetAtMost ?? 0}`
                            : 'Checkmark'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Delete all-day habit "${habit.name}"?`)) {
                            onRemove(habit.id);
                          }
                        }}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                        aria-label="Remove all-day habit"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
