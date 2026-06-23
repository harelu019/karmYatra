import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Star, Loader2 } from 'lucide-react';
import type { Goal, CheckInEntry, GoalHealth } from '../types/goals';

interface WeeklyCheckInModalProps {
  isOpen: boolean;
  goals: Goal[];
  onSave: (checkIns: CheckInEntry[]) => Promise<void>;
  onClose: () => void;
  saving: boolean;
}

const HEALTH_OPTIONS: {
  value: Exclude<GoalHealth, 'completed'>;
  label: string;
  color: string;
  activeBg: string;
  activeBorder: string;
}[] = [
  {
    value: 'on-track',
    label: 'On-Track',
    color: 'text-emerald-500',
    activeBg: 'bg-emerald-500/15',
    activeBorder: 'border-emerald-500',
  },
  {
    value: 'medium',
    label: 'Medium',
    color: 'text-amber-500',
    activeBg: 'bg-amber-500/15',
    activeBorder: 'border-amber-500',
  },
  {
    value: 'at-risk',
    label: 'At-Risk',
    color: 'text-red-500',
    activeBg: 'bg-red-500/15',
    activeBorder: 'border-red-500',
  },
  {
    value: 'off-track',
    label: 'Off-Track',
    color: 'text-slate-500',
    activeBg: 'bg-slate-500/15',
    activeBorder: 'border-slate-500',
  },
];

export function WeeklyCheckInModal({
  isOpen,
  goals,
  onSave,
  onClose,
  saving,
}: WeeklyCheckInModalProps) {
  const [selections, setSelections] = useState<
    Record<string, Exclude<GoalHealth, 'completed'>>
  >({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) {
      const initial: Record<string, Exclude<GoalHealth, 'completed'>> = {};
      goals.forEach((g) => {
        initial[g.id] =
          g.health !== 'completed' ? (g.health as Exclude<GoalHealth, 'completed'>) : 'on-track';
      });
      setSelections(initial);
      setNotes({});
    }
  }, [isOpen, goals]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  async function handleSave() {
    const checkIns: CheckInEntry[] = goals.map((g) => ({
      goalId: g.id,
      health: selections[g.id] ?? 'on-track',
      notes: notes[g.id]?.trim() || undefined,
    }));
    await onSave(checkIns);
  }

  const today = new Date();
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - today.getDay());
  const weekLabel = `${startOfWeek.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${today.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          <motion.div
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Weekly Check-In"
            className="
              fixed z-50 inset-x-0 bottom-0
              sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2
              sm:w-full sm:max-w-lg
              bg-[hsl(var(--popover))] border border-[hsl(var(--border))]
              rounded-t-2xl sm:rounded-2xl shadow-2xl
              flex flex-col max-h-[88vh]
            "
            initial={{ opacity: 0, y: 60 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-[hsl(var(--border))] shrink-0">
              <div>
                <h2 className="text-base font-semibold text-[hsl(var(--foreground))]">
                  Weekly Check-In
                </h2>
                <p className="text-xs text-[hsl(var(--muted-foreground))] mt-0.5">
                  {weekLabel}
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="
                  w-8 h-8 flex items-center justify-center rounded-lg
                  text-[hsl(var(--muted-foreground))]
                  hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]
                  transition-colors
                "
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Goal list */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {goals.length === 0 ? (
                <p className="text-sm text-center text-[hsl(var(--muted-foreground))] py-8">
                  No active weekly or monthly goals to check in on.
                </p>
              ) : (
                goals.map((goal) => (
                  <div key={goal.id} className="space-y-2.5">
                    {/* Goal label */}
                    <div className="flex items-center gap-2">
                      {goal.type === 'stretch' && (
                        <Star className="w-3 h-3 text-amber-400 shrink-0 fill-amber-400" />
                      )}
                      <span className="text-sm font-medium text-[hsl(var(--foreground))] leading-snug">
                        {goal.title}
                      </span>
                      <span className="text-[10px] text-[hsl(var(--muted-foreground))] bg-[hsl(var(--muted))] px-1.5 py-0.5 rounded-full capitalize shrink-0">
                        {goal.horizon}
                      </span>
                    </div>

                    {/* Health buttons */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {HEALTH_OPTIONS.map((opt) => {
                        const selected = selections[goal.id] === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              setSelections((prev) => ({
                                ...prev,
                                [goal.id]: opt.value,
                              }))
                            }
                            className={`
                              py-2.5 rounded-xl border text-[11px] font-semibold
                              transition-all duration-150
                              min-h-[44px]
                              ${
                                selected
                                  ? `${opt.activeBg} ${opt.activeBorder} ${opt.color}`
                                  : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-[hsl(var(--muted-foreground))/50]'
                              }
                            `}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Notes */}
                    <input
                      type="text"
                      placeholder="Notes (optional)…"
                      value={notes[goal.id] ?? ''}
                      onChange={(e) =>
                        setNotes((prev) => ({
                          ...prev,
                          [goal.id]: e.target.value,
                        }))
                      }
                      className="
                        w-full px-3 py-2 rounded-lg text-xs
                        bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                        text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))]
                        focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                        transition-colors
                      "
                    />
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="flex gap-2 px-5 pb-5 pt-3 border-t border-[hsl(var(--border))] shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="
                  flex-1 py-3 rounded-xl text-sm font-medium
                  border border-[hsl(var(--border))]
                  text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]
                  hover:bg-[hsl(var(--muted))]
                  disabled:opacity-50 disabled:cursor-not-allowed
                  transition-colors
                "
              >
                Skip
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || goals.length === 0}
                className="
                  flex-[2] py-3 rounded-xl text-sm font-medium
                  bg-violet-600 hover:bg-violet-500 text-white
                  flex items-center justify-center gap-2
                  disabled:opacity-50 disabled:cursor-not-allowed
                  transition-colors
                "
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                Save Check-In
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
