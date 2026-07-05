import { AnimatePresence, motion } from 'framer-motion';
import { Check, Hash, Minus, SkipForward, X } from 'lucide-react';
import type { HabitDefinition, HabitState } from '../types/habits';

interface HabitTrackingModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  habits: HabitDefinition[];
  onUpdateState: (habitId: string, state: HabitState) => Promise<void>;
  onClose: () => void;
}

function getProgressTone(habit: HabitDefinition): string {
  if (habit.state.status === 'skipped') return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300';
  if (habit.type === 'checkmark') {
    return habit.state.status === 'finished'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
      : 'border-border bg-background/45 text-muted-foreground';
  }

  const value = habit.state.value ?? 0;
  const atleast = habit.targetAtLeast ?? 0;
  const atmost = habit.targetAtMost;
  if (value >= atleast && (atmost === undefined || value <= atmost)) {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300';
  }
  if (atmost !== undefined && value > atmost) {
    return 'border-rose-500/30 bg-rose-500/10 text-rose-500';
  }
  return 'border-border bg-background/45 text-muted-foreground';
}

function getNumericalStatus(habit: HabitDefinition, value: number): HabitState {
  const atleast = habit.targetAtLeast ?? 0;
  const atmost = habit.targetAtMost;
  const inRange = value >= atleast && (atmost === undefined || value <= atmost);
  return { status: inRange ? 'finished' : 'pending', value };
}

export function HabitTrackingModal({
  isOpen,
  title,
  subtitle,
  habits,
  onUpdateState,
  onClose,
}: HabitTrackingModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed left-1/2 top-1/2 z-50 max-h-[86vh] w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-foreground">{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close habit tracker"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(86vh-73px)] overflow-y-auto px-4 py-4">
              {habits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                  No habits assigned here yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {habits.map((habit) => {
                    const isDone = habit.state.status === 'finished';
                    const isSkipped = habit.state.status === 'skipped';
                    const currentValue = habit.state.value ?? 0;

                    return (
                      <article
                        key={habit.id}
                        className={`rounded-2xl border p-3 transition-colors ${getProgressTone(habit)}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-bold text-foreground">{habit.name}</h3>
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold">
                              {habit.type === 'numerical' ? <Hash className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                              {habit.type === 'numerical'
                                ? `Atleast ${habit.targetAtLeast ?? 0}${habit.targetAtMost !== undefined ? `, atmost ${habit.targetAtMost}` : ''}`
                                : isDone
                                  ? 'Finished'
                                  : 'Pending'}
                            </p>
                          </div>
                          {habit.allowSkipDays && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateState(
                                  habit.id,
                                  isSkipped
                                    ? { status: 'pending', value: habit.type === 'numerical' ? currentValue : undefined }
                                    : { status: 'skipped', value: habit.type === 'numerical' ? currentValue : undefined }
                                )
                              }
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                                isSkipped
                                  ? 'border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                  : 'border-border bg-background/55 text-muted-foreground hover:text-foreground'
                              }`}
                              aria-label="Toggle skipped"
                            >
                              <SkipForward className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        {habit.type === 'checkmark' ? (
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => onUpdateState(habit.id, { status: isDone ? 'pending' : 'finished' })}
                              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${
                                isDone
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-primary text-primary-foreground'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                              {isDone ? 'Done' : 'Mark Done'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateState(habit.id, { status: 'pending' })}
                              className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-background/55 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
                            >
                              <Minus className="h-3.5 w-3.5" />
                              Pending
                            </button>
                          </div>
                        ) : (
                          <div className="mt-3 flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              value={currentValue}
                              onChange={(event) =>
                                onUpdateState(habit.id, getNumericalStatus(habit, Number(event.target.value)))
                              }
                              className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 text-sm font-bold text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                            />
                            <button
                              type="button"
                              onClick={() => onUpdateState(habit.id, getNumericalStatus(habit, currentValue + 1))}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
                              aria-label="Increase numerical habit"
                            >
                              <Hash className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
