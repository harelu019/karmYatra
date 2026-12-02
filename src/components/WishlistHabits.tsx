import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { collapseMotion, UI_TRANSITION } from '@/lib/uiMotion';
import { ChevronDown, Star, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface WishlistHabitsProps {
  habits: string[];
  onRemove: (index: number) => Promise<void>;
}

export function WishlistHabits({ habits, onRemove }: WishlistHabitsProps) {
  const [expanded, setExpanded] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ index: number; item: string } | null>(null);

  return (
    <section className="app-glass-surface overflow-hidden rounded-2xl border border-border bg-card/45 surface-tint">
      <div className="flex items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
              <Star className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                Wishlist Habits
              </p>
              <p className="truncate text-xs text-muted-foreground">
                Overall habits to remember for the day
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {habits.length > 0 && (
              <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                {habits.length}
              </span>
            )}
            <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={UI_TRANSITION}>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </motion.div>
          </div>
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            {...collapseMotion()}
            className="overflow-hidden"
          >
            <div className="space-y-3 px-4 py-4">
              {habits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  No wishlist habits yet. Use New Habit in the Tracker tab to add one.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {habits.map((item, index) => (
                    <div
                      key={`${item}-${index}`}
                      className="app-glass-surface flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                        {item}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingDelete({ index, item })}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground ui-control hover:bg-rose-500/10 hover:text-rose-500"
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

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        title={pendingDelete ? `Delete "${pendingDelete.item}"?` : 'Delete wishlist habit?'}
        description="This removes the item from your wishlist habits."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (!pendingDelete) return;
          const idx = pendingDelete.index;
          setPendingDelete(null);
          return onRemove(idx);
        }}
      />
    </section>
  );
}
