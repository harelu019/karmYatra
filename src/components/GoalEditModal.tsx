import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Star, Lock, Trash2, Save, Loader2, CheckCircle2 } from 'lucide-react';
import type {
  Goal,
  NewGoal,
  GoalHorizon,
  GoalCommitmentType,
  GoalStatus,
} from '../types/goals';
import { HORIZON_CONFIG } from '../types/goals';

interface GoalEditModalProps {
  isOpen: boolean;
  goal?: Goal | null;
  presetHorizon?: GoalHorizon;
  presetStatus?: GoalStatus;
  onSave: (goal: NewGoal) => Promise<void>;
  onUpdate: (goalId: string, updates: Partial<Goal>) => Promise<void>;
  onArchive: (goalId: string) => Promise<void>;
  onClose: () => void;
}

export function GoalEditModal({
  isOpen,
  goal,
  presetHorizon,
  presetStatus,
  onSave,
  onUpdate,
  onArchive,
  onClose,
}: GoalEditModalProps) {
  const isEditMode = Boolean(goal);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<GoalCommitmentType>('committed');
  const [deadline, setDeadline] = useState('');
  const [status, setStatus] = useState<GoalStatus>('active');
  const [selectedHorizon, setSelectedHorizon] = useState<GoalHorizon>('weekly');
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState('');

  const horizonLabel = HORIZON_CONFIG[selectedHorizon]?.label ?? selectedHorizon;

  useEffect(() => {
    if (isOpen) {
      if (goal) {
        setTitle(goal.title);
        setDescription(goal.description ?? '');
        setType(goal.type);
        setDeadline(goal.deadline ?? '');
        setStatus(goal.status);
        setSelectedHorizon(goal.horizon);
      } else {
        setTitle('');
        setDescription('');
        setType('committed');
        setDeadline('');
        setStatus(presetStatus ?? 'active');
        setSelectedHorizon(presetHorizon ?? 'weekly');
      }
      setError('');
    }
  }, [goal, isOpen, presetHorizon, presetStatus]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  function validate(): string | null {
    if (!title.trim()) return 'Goal title is required.';
    if (title.trim().length > 80) return 'Title must be 80 characters or less.';
    if (description.length > 200) return 'Description must be 200 characters or less.';
    return null;
  }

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
      if (isEditMode && goal) {
        const updates: Partial<Goal> = {};
        
        if (title.trim() !== goal.title) {
          updates.title = title.trim();
        }
        
        const currentDesc = description.trim();
        const initialDesc = goal.description ?? '';
        if (currentDesc !== initialDesc) {
          updates.description = currentDesc; // will be "" to delete field
        }
        
        if (type !== goal.type) {
          updates.type = type;
        }
        
        const currentDeadline = deadline;
        const initialDeadline = goal.deadline ?? '';
        if (currentDeadline !== initialDeadline) {
          updates.deadline = currentDeadline; // will be "" to delete field
        }
        
        if (status !== goal.status) {
          updates.status = status;
          if (status === 'completed' && goal.status !== 'completed') {
            updates.completedAt = new Date().toISOString();
          } else if (status !== 'completed' && goal.status === 'completed') {
            updates.completedAt = undefined;
          }
        }

        if (selectedHorizon !== goal.horizon) {
          updates.horizon = selectedHorizon;
        }

        // Only execute update if there are actual changes
        if (Object.keys(updates).length > 0) {
          await onUpdate(goal.id, updates);
        }
      } else {
        const payload: NewGoal = {
          title: title.trim(),
          description: description.trim() || undefined,
          type,
          status,
          health: 'on-track',
          deadline: deadline || undefined,
          horizon: selectedHorizon,
        } as NewGoal;
        await onSave(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive() {
    if (!goal) return;
    setArchiving(true);
    try {
      await onArchive(goal.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not archive goal.');
    } finally {
      setArchiving(false);
    }
  }

  const todayISO = new Date().toISOString().split('T')[0];

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="backdrop"
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-2xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          <motion.div
            key="modal"
            role="dialog"
            aria-modal="true"
            aria-label={isEditMode ? 'Edit goal' : 'Add goal'}
            className="
              fixed z-50 inset-x-0 bottom-0
              sm:inset-auto sm:top-1/2 sm:left-1/2
              sm:-translate-x-1/2 sm:-translate-y-1/2
              sm:w-full sm:max-w-md
              bg-[hsl(var(--popover))] border border-[hsl(var(--border))]
              rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden
            "
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-[hsl(var(--border))]">
              <div>
                <h2 className="text-base font-semibold text-[hsl(var(--foreground))]">
                  {isEditMode ? 'Edit Goal' : 'Add Goal'}
                </h2>
                {/* Horizon badge — locked */}
                {status !== 'wishlist' && (
                  <div className="flex items-center gap-1 mt-0.5">
                    <Lock className="w-2.5 h-2.5 text-[hsl(var(--muted-foreground))]" />
                    <span className="text-[11px] text-[hsl(var(--muted-foreground))]">
                      {horizonLabel}
                    </span>
                  </div>
                )}
              </div>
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

              {/* Committed / Stretch toggle */}
              <div>
                <label className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                  Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: 'committed', label: 'Committed', icon: null },
                      { value: 'stretch', label: 'Stretch', icon: <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setType(opt.value as GoalCommitmentType)}
                      aria-pressed={type === opt.value}
                      className={`
                        flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border
                        text-sm font-medium transition-all duration-150
                        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500
                        ${
                          type === opt.value
                            ? 'border-violet-500 bg-violet-500/10 text-violet-400'
                            : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40 hover:text-[hsl(var(--foreground))]'
                        }
                      `}
                    >
                      {opt.icon}
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Title */}
              <div>
                <label
                  htmlFor="goal-title"
                  className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  Title <span className="text-red-400">*</span>
                </label>
                <input
                  id="goal-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What do you want to achieve?"
                  maxLength={80}
                  className="
                    w-full px-3 py-2.5 rounded-lg text-sm
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    transition-colors
                  "
                />
                <p className="text-[10px] text-[hsl(var(--muted-foreground))] mt-1 text-right">
                  {title.length}/80
                </p>
              </div>

              {/* Horizon / Category Selection (only visible for wishlist goals) */}
              {(status === 'wishlist' || (goal && goal.status === 'wishlist')) && (
                <div>
                  <label htmlFor="goal-horizon" className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                    Goal Tier / Horizon
                  </label>
                  <select
                    id="goal-horizon"
                    value={selectedHorizon}
                    onChange={(e) => setSelectedHorizon(e.target.value as GoalHorizon)}
                    className="
                      w-full px-3 py-2.5 rounded-lg text-sm
                      bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                      text-[hsl(var(--foreground))]
                      focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                      transition-colors
                    "
                  >
                    <option value="weekly">Weekly Goal (Max 3)</option>
                    <option value="monthly">Monthly Goal (Max 3)</option>
                    <option value="quarterly">Quarterly Goal (Max 3)</option>
                    <option value="halfYearly">6-Month Goal (Max 3)</option>
                    <option value="yearly">Yearly Goal (Max 3)</option>
                    <option value="ultimate">Ultimate Destination (Max 1)</option>
                  </select>
                </div>
              )}

              {/* Description */}
              <div>
                <label
                  htmlFor="goal-desc"
                  className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  Notes <span className="text-[hsl(var(--muted-foreground))]">(optional)</span>
                </label>
                <textarea
                  id="goal-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Context, why it matters…"
                  maxLength={200}
                  rows={2}
                  className="
                    w-full px-3 py-2.5 rounded-lg text-sm resize-none
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))] placeholder:text-[hsl(var(--muted-foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    transition-colors
                  "
                />
                <p className="text-[10px] text-[hsl(var(--muted-foreground))] mt-1 text-right">
                  {description.length}/200
                </p>
              </div>

              {/* Deadline */}
              <div>
                <label
                  htmlFor="goal-deadline"
                  className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  Deadline <span className="text-[hsl(var(--muted-foreground))]">(optional)</span>
                </label>
                <input
                  id="goal-deadline"
                  type="date"
                  value={deadline}
                  min={todayISO}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="
                    w-full px-3 py-2.5 rounded-lg text-sm
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    transition-colors
                  "
                />
              </div>

              {/* Status toggle (edit mode only) */}
              {isEditMode && goal?.status !== 'archived' && (
                <div>
                  <label className="block text-xs font-medium text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                    Status
                  </label>
                  {goal?.status === 'wishlist' ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setStatus('wishlist')}
                        className={`
                          flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold
                          transition-all duration-150
                          ${
                            status === 'wishlist'
                              ? 'border-violet-500 bg-violet-500/10 text-violet-400 font-bold'
                              : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40'
                          }
                        `}
                      >
                        Wishlist
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatus('active')}
                        className={`
                          flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold
                          transition-all duration-150
                          ${
                            status === 'active'
                              ? 'border-violet-500 bg-violet-600 text-white font-bold'
                              : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40'
                          }
                        `}
                      >
                        Activate Goal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setStatus((s) => (s === 'active' ? 'completed' : 'active'))
                      }
                      className={`
                        flex items-center gap-2 px-3 py-2.5 rounded-xl border w-full text-sm font-medium
                        transition-all duration-150
                        ${
                          status === 'completed'
                            ? 'border-violet-500 bg-violet-500/10 text-violet-400'
                            : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40'
                        }
                      `}
                    >
                      <CheckCircle2
                        className={`w-4 h-4 ${status === 'completed' ? 'text-violet-400' : 'text-[hsl(var(--muted-foreground))]'}`}
                      />
                      {status === 'completed' ? 'Completed' : 'Mark as Completed'}
                    </button>
                  )}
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
              <div className="flex items-center gap-2 pt-1 pb-1">
                {isEditMode && (
                  <button
                    type="button"
                    onClick={handleArchive}
                    disabled={archiving || saving}
                    aria-label="Archive goal"
                    className="
                      flex items-center justify-center w-9 h-9 rounded-lg shrink-0
                      border border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))]
                      hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]
                      disabled:opacity-50 disabled:cursor-not-allowed
                      transition-colors
                    "
                  >
                    {archiving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  disabled={saving || archiving}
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
                  disabled={saving || archiving}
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
