import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Hash, Plus, Trash2 } from 'lucide-react';
import type { HabitDefinition, HabitType } from '../types/habits';

interface AllDayHabitsProps {
  habits: HabitDefinition[];
  onAdd: (habit: HabitDefinition) => Promise<void>;
  onRemove: (habitId: string) => Promise<void>;
}

function createHabitId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `habit_${crypto.randomUUID()}`;
  }
  return `habit_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function AllDayHabits({ habits, onAdd, onRemove }: AllDayHabitsProps) {
  const [expanded, setExpanded] = useState(habits.length > 0);
  const [name, setName] = useState('');
  const [type, setType] = useState<HabitType>('checkmark');
  const [targetAtLeast, setTargetAtLeast] = useState(1);
  const [targetAtMost, setTargetAtMost] = useState(1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (habits.length > 0) {
      setExpanded(true);
    }
  }, [habits.length]);

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    setSaving(true);
    try {
      await onAdd({
        id: createHabitId(),
        name: trimmed,
        type,
        targetAtLeast: type === 'numerical' ? targetAtLeast : undefined,
        targetAtMost: type === 'numerical' ? Math.max(targetAtLeast, targetAtMost) : undefined,
        allowSkipDays: true,
        skipDays: [],
        schedule: { type: 'daily' },
        state: type === 'numerical' ? { status: 'pending', value: 0 } : { status: 'pending' },
      });
      setName('');
      setType('checkmark');
      setTargetAtLeast(1);
      setTargetAtMost(1);
    } finally {
      setSaving(false);
    }
  }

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
              <form onSubmit={handleAdd} className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Water, posture, mindful breaks..."
                    className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                  <button
                    type="submit"
                    disabled={saving || name.trim().length === 0}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
                    aria-label="Add all-day habit"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(['checkmark', 'numerical'] as HabitType[]).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setType(item)}
                      className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold capitalize transition-colors ${
                        type === item
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {item === 'numerical' && <Hash className="h-3 w-3" />}
                      {item}
                    </button>
                  ))}
                </div>

                {type === 'numerical' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      value={targetAtLeast}
                      onChange={(event) => setTargetAtLeast(Number(event.target.value))}
                      aria-label="All-day atleast target"
                      className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                    <input
                      type="number"
                      min={0}
                      value={targetAtMost}
                      onChange={(event) => setTargetAtMost(Number(event.target.value))}
                      aria-label="All-day atmost target"
                      className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                )}
              </form>

              {habits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  No all-day habits yet.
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
                        onClick={() => onRemove(habit.id)}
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
