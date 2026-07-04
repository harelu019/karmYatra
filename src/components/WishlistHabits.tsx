import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';

interface WishlistHabitsProps {
  habits: string[];
  onAdd: (habit: string) => Promise<void>;
  onRemove: (index: number) => Promise<void>;
}

export function WishlistHabits({ habits, onAdd, onRemove }: WishlistHabitsProps) {
  const [expanded, setExpanded] = useState(habits.length > 0);
  const [habit, setHabit] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = habit.trim();
    if (!trimmed) return;

    setSaving(true);
    try {
      await onAdd(trimmed);
      setHabit('');
      setExpanded(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl">
      <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
              Wishlist Habits
            </p>
            <p className="truncate text-xs text-muted-foreground">
              Overall habits to remember for the day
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
      </div>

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
              <form onSubmit={handleAdd} className="flex gap-2">
                <input
                  type="text"
                  value={habit}
                  onChange={(event) => setHabit(event.target.value)}
                  placeholder="Read 10 pages, meditate, stretch..."
                  className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <button
                  type="submit"
                  disabled={saving || habit.trim().length === 0}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
                  aria-label="Add wishlist habit"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>

              {habits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  No wishlist habits yet.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {habits.map((item, index) => (
                    <div
                      key={`${item}-${index}`}
                      className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                        {item}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemove(index)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                        aria-label="Remove wishlist habit"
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

