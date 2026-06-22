// ─── GoalEditModal ──────────────────────────────────────────────────
// Modal for creating, editing and deleting goals.
//
// FIX NOTES
// • Goal type is now locked in edit mode — changing type would leave
//   stale Firestore fields (targetDate / targetValue / completed) behind
//   since updateDoc merges rather than replaces. Safer UX: delete & re-add.
// • Backdrop blur raised to backdrop-blur-2xl for readability.

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Target,
  Calendar,
  BookOpen,
  Trash2,
  Save,
  Loader2,
  Lock,
} from 'lucide-react';
import type { Goal, GoalType, NewGoal } from '../types/goals';

interface GoalEditModalProps {
  isOpen: boolean;
  goal?: Goal | null;         // null/undefined = create mode, Goal = edit mode
  onSave: (goal: NewGoal) => Promise<void>;
  onUpdate: (goalId: string, updates: Partial<Goal>) => Promise<void>;
  onDelete: (goalId: string) => Promise<void>;
  onClose: () => void;
}

const GOAL_TYPES: { value: GoalType; label: string; icon: React.ReactNode; desc: string }[] = [
  {
    value: 'examDate',
    label: 'Exam Date',
    icon: <Calendar className="w-4 h-4" />,
    desc: 'Countdown to a key date',
  },
  {
    value: 'rankTarget',
    label: 'Rank Target',
    icon: <Target className="w-4 h-4" />,
    desc: 'AIR or score milestone',
  },
  {
    value: 'dailyTarget',
    label: 'Daily Task',
    icon: <BookOpen className="w-4 h-4" />,
    desc: 'A specific task for today',
  },
];

export function GoalEditModal({
  isOpen,
  goal,
  onSave,
  onUpdate,
  onDelete,
  onClose,
}: GoalEditModalProps) {
  const isEditMode = Boolean(goal);

  const [type, setType] = useState<GoalType>('dailyTarget');
  const [title, setTitle] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [targetValue, setTargetValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  // ── Populate form when editing ──────────────────────────────────
  useEffect(() => {
    if (isOpen) {
      if (goal) {
        setType(goal.type);
        setTitle(goal.title);
        setTargetDate(goal.targetDate ?? '');
        setTargetValue(goal.targetValue?.toString() ?? '');
      } else {
        setType('dailyTarget');
        setTitle('');
        setTargetDate('');
        setTargetValue('');
      }
      setError('');
    }
  }, [goal, isOpen]);

  // ── Close on Escape ─────────────────────────────────────────────
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // ── Validation ──────────────────────────────────────────────────
  function validate(): string | null {
    if (!title.trim()) return 'Goal name is required.';
    if (type === 'examDate' && !targetDate) return 'Please pick the exam date.';
    if (type === 'rankTarget') {
      const val = parseInt(targetValue, 10);
      if (!targetValue || isNaN(val) || val < 1)
        return 'Please enter a valid AIR target (e.g. 500).';
    }
    return null;
  }

  // ── Submit ──────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError('');

    try {
      const payload: NewGoal = {
        type,
        title: title.trim(),
        ...(type === 'examDate' && { targetDate }),
        ...(type === 'rankTarget' && { targetValue: parseInt(targetValue, 10) }),
        ...(type === 'dailyTarget' && { completed: goal?.completed ?? false }),
      };

      if (isEditMode && goal) {
        await onUpdate(goal.id, payload);
      } else {
        await onSave(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  // ── Delete ──────────────────────────────────────────────────────
  async function handleDelete() {
    if (!goal) return;
    setDeleting(true);
    try {
      await onDelete(goal.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete goal.');
    } finally {
      setDeleting(false);
    }
  }

  // ── Today's date as minimum for date input ───────────────────────
  const todayISO = new Date().toISOString().split('T')[0];

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop — heavy blur for readability */}
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-2xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          {/* Modal panel */}
          <motion.div
            key="modal"
            role="dialog"
            aria-modal="true"
            aria-label={isEditMode ? 'Edit goal' : 'Add new goal'}
            className="
              fixed z-50 inset-x-4 bottom-4 sm:inset-auto sm:top-1/2 sm:left-1/2
              sm:-translate-x-1/2 sm:-translate-y-1/2
              w-auto sm:w-full sm:max-w-md
              bg-[hsl(var(--popover))] border border-[hsl(var(--popover-border))]
              ring-1 ring-black/5 rounded-2xl shadow-2xl overflow-hidden
            "
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-[hsl(var(--border))]">
              <h2 className="text-base font-semibold text-[hsl(var(--foreground))]">
                {isEditMode ? 'Edit Goal' : 'Add New Goal'}
              </h2>
              <button
                onClick={onClose}
                aria-label="Close modal"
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

            {/* Form */}
            <form onSubmit={handleSubmit} className="px-5 py-4 space-y-4">

              {/* Goal type selector */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-medium text-[hsl(var(--muted-foreground))] uppercase tracking-wide">
                    Goal Type
                  </label>
                  {isEditMode && (
                    <span className="flex items-center gap-1 text-[10px] font-medium text-[hsl(var(--muted-foreground))] bg-[hsl(var(--muted))] px-2 py-0.5 rounded-full">
                      <Lock className="w-2.5 h-2.5" />
                      Locked — delete &amp; re-add to change
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {GOAL_TYPES.map((gt) => (
                    <button
                      key={gt.value}
                      type="button"
                      onClick={() => !isEditMode && setType(gt.value)}
                      disabled={isEditMode}
                      aria-pressed={type === gt.value}
                      className={`
                        flex flex-col items-center gap-1.5 p-2.5 rounded-xl border text-center
                        transition-all duration-150 focus-visible:outline-none focus-visible:ring-2
                        focus-visible:ring-violet-500
                        ${isEditMode ? 'cursor-default' : ''}
                        ${
                          type === gt.value
                            ? 'border-violet-500 bg-violet-500/10 text-violet-400'
                            : isEditMode
                            ? 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] opacity-40'
                            : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/50 hover:text-[hsl(var(--foreground))]'
                        }
                      `}
                    >
                      {gt.icon}
                      <span className="text-[11px] font-medium leading-tight">{gt.label}</span>
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-[hsl(var(--muted-foreground))]">
                  {GOAL_TYPES.find((g) => g.value === type)?.desc}
                </p>
              </div>

              {/* Goal title */}
              <div>
                <label
                  htmlFor="goal-title"
                  className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  {type === 'examDate' ? 'Exam Name' : type === 'rankTarget' ? 'Goal Name' : 'Task'}
                </label>
                <input
                  id="goal-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    type === 'examDate'
                      ? 'e.g. JEE Main Session 2'
                      : type === 'rankTarget'
                      ? 'e.g. Reach AIR 500'
                      : 'e.g. Complete Physics Ch 4'
                  }
                  maxLength={60}
                  className="
                    w-full px-3 py-2.5 rounded-lg text-sm
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    transition-colors
                  "
                />
              </div>

              {/* Exam date picker */}
              {type === 'examDate' && (
                <div>
                  <label
                    htmlFor="goal-date"
                    className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                  >
                    Exam Date
                  </label>
                  <input
                    id="goal-date"
                    type="date"
                    value={targetDate}
                    min={todayISO}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="
                      w-full px-3 py-2.5 rounded-lg text-sm
                      bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                      text-[hsl(var(--foreground))]
                      focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                      transition-colors
                    "
                  />
                </div>
              )}

              {/* Rank target input */}
              {type === 'rankTarget' && (
                <div>
                  <label
                    htmlFor="goal-rank"
                    className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                  >
                    Target AIR
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[hsl(var(--muted-foreground))] select-none">
                      AIR
                    </span>
                    <input
                      id="goal-rank"
                      type="number"
                      min="1"
                      max="999999"
                      value={targetValue}
                      onChange={(e) => setTargetValue(e.target.value)}
                      placeholder="e.g. 500"
                      className="
                        w-full pl-10 pr-3 py-2.5 rounded-lg text-sm
                        bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                        text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))]
                        focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                        transition-colors
                      "
                    />
                  </div>
                </div>
              )}

              {/* Error */}
              <AnimatePresence>
                {error && (
                  <motion.p
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="text-xs text-red-400 bg-red-400/10 px-3 py-2 rounded-lg"
                  >
                    {error}
                  </motion.p>
                )}
              </AnimatePresence>

              {/* Actions */}
              <div className="flex items-center gap-2 pt-1">
                {/* Delete button (edit mode only) */}
                {isEditMode && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={deleting || saving}
                    aria-label="Delete goal"
                    className="
                      flex items-center justify-center w-9 h-9 rounded-lg shrink-0
                      border border-red-500/30 text-red-400
                      hover:bg-red-500/10 hover:border-red-400
                      disabled:opacity-50 disabled:cursor-not-allowed
                      transition-colors
                    "
                  >
                    {deleting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving || deleting}
                  className="
                    flex-1 py-2.5 rounded-xl text-sm font-medium
                    border border-[hsl(var(--border))]
                    text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]
                    hover:bg-[hsl(var(--muted))]
                    disabled:opacity-50 disabled:cursor-not-allowed
                    transition-colors
                  "
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving || deleting}
                  className="
                    flex-1 py-2.5 rounded-xl text-sm font-medium
                    bg-violet-600 hover:bg-violet-500 text-white
                    flex items-center justify-center gap-2
                    disabled:opacity-50 disabled:cursor-not-allowed
                    transition-colors
                  "
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  {isEditMode ? 'Save Changes' : 'Add Goal'}
                </button>
              </div>
            </form>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
