import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { collapseMotion, UI_TRANSITION } from '@/lib/uiMotion';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { ChevronDown, MoreVertical, Pencil, Sun, Trash2 } from 'lucide-react';
import type { HabitDefinition } from '../types/habits';
import { HabitIcon } from './habits/HabitIcon';
import { getHabitTargetLabel } from '../utils/habitTargets';

interface AllDayHabitsProps {
  habits: HabitDefinition[];
  onRemove?: (habitId: string) => Promise<void>;
  onEdit?: (habit: HabitDefinition) => void;
}

export function AllDayHabits({ habits, onRemove, onEdit }: AllDayHabitsProps) {
  const activeHabits = habits.filter((habit) => !habit.archivedAt);
  const [expanded, setExpanded] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<HabitDefinition | null>(null);

  return (
    <section className="overflow-hidden rounded-2xl border border-border app-panel-fill">
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
            <Sun className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
              All-Day Habits
            </p>
            <p className="truncate text-xs text-muted-foreground">
              Habits tracked at the top of the calendar day
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {activeHabits.length > 0 && (
            <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
              {activeHabits.length}
            </span>
          )}
          <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={UI_TRANSITION}>
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          </motion.div>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            {...collapseMotion()}
            className="overflow-hidden"
          >
            <div className="space-y-3 px-4 py-4">
              {activeHabits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  No all-day habits yet. Use New Habit in the Tracker tab to add one.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {activeHabits.map((habit) => (
                    <div
                      key={habit.id}
                      className="app-glass-surface flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <HabitIcon name={habit.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">{habit.name}</p>
                        <p className="text-[11px] font-semibold capitalize text-muted-foreground">
                          {getHabitTargetLabel(habit)}
                        </p>
                      </div>
                      {(onEdit || onRemove) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              onPointerDownCapture={(event) => event.stopPropagation()}
                              onMouseDownCapture={(event) => event.stopPropagation()}
                              onTouchStartCapture={(event) => event.stopPropagation()}
                              onClick={(event) => event.stopPropagation()}
                              aria-label="More all-day habit actions"
                              title="More actions"
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-52 rounded-2xl"
                            onClick={(event) => event.stopPropagation()}
                          >
                            {onEdit && (
                              <DropdownMenuItem
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onEdit(habit);
                                }}
                                className="mx-1 cursor-pointer gap-2 rounded-xl"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit all-day habit
                              </DropdownMenuItem>
                            )}
                            {onRemove && (
                              <DropdownMenuItem
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setPendingDelete(habit);
                                }}
                                className="mx-1 cursor-pointer gap-2 rounded-xl text-rose-500 focus:text-rose-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove all-day habit
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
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
        title={pendingDelete ? `Delete all-day habit "${pendingDelete.name}"?` : 'Delete all-day habit?'}
        description="This removes the habit from your all-day list."
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (!pendingDelete || !onRemove) return;
          const id = pendingDelete.id;
          setPendingDelete(null);
          return onRemove(id);
        }}
      />
    </section>
  );
}
