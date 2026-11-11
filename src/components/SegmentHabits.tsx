import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Layers, Pencil } from 'lucide-react';
import type { HabitDefinition } from '../types/habits';
import { HabitIcon } from './habits/HabitIcon';
import { getHabitTargetLabel } from '../utils/habitTargets';

export interface SegmentHabitEntry {
  habit: HabitDefinition;
  segmentNames: string[];
}

interface SegmentHabitsProps {
  entries: SegmentHabitEntry[];
  onEdit: (habit: HabitDefinition) => void;
}

export function SegmentHabits({ entries, onEdit }: SegmentHabitsProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="overflow-hidden rounded-2xl border border-border app-panel-fill">
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
            <Layers className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
              Segment Habits
            </p>
            <p className="truncate text-xs text-muted-foreground">
              Habits created inside your time blocks
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {entries.length > 0 && (
            <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
              {entries.length}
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
              {entries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  No segment habits yet. Add habits while creating or editing a block.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {entries.map(({ habit, segmentNames }) => (
                    <div
                      key={habit.id}
                      className="app-glass-surface flex items-center gap-2 rounded-xl border border-border/60 bg-background/45 px-3 py-2.5"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <HabitIcon name={habit.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">{habit.name}</p>
                        <p className="truncate text-[11px] font-semibold capitalize text-muted-foreground">
                          {getHabitTargetLabel(habit)}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] font-medium normal-case text-muted-foreground/80">
                          <Layers className="h-3 w-3 shrink-0" />
                          {segmentNames.join(', ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEdit(habit)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label="Edit segment habit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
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
