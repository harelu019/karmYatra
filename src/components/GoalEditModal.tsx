import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Star, Trash2, Save, Loader2, CheckCircle2, Layers } from 'lucide-react';
import type {
  Goal,
  NewGoal,
  GoalHorizon,
  GoalCommitmentType,
  GoalStatus,
  GoalHealth,
} from '../types/goals';
import { HORIZON_CONFIG, HORIZONS } from '../types/goals';
import type { GoalUpdate } from '../hooks/useGoals';
import { getLocalTodayId } from '../utils/localDate';

interface GoalEditModalProps {
  isOpen: boolean;
  goal?: Goal | null;
  presetHorizon?: GoalHorizon;
  presetStatus?: GoalStatus;
  allGoals: Goal[];
  onSave: (goal: NewGoal) => Promise<void>;
  onUpdate: (goalId: string, updates: GoalUpdate) => Promise<void>;
  onArchive: (goalId: string) => Promise<void>;
  onClose: () => void;
}

export function GoalEditModal({
  isOpen,
  goal,
  presetHorizon,
  presetStatus,
  allGoals,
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
  const [health, setHealth] = useState<GoalHealth>('on-track');
  const [selectedHorizon, setSelectedHorizon] = useState<GoalHorizon>('weekly');
  const [parentGoalId, setParentGoalId] = useState('');
  const [currentValue, setCurrentValue] = useState('');
  const [targetValue, setTargetValue] = useState('');
  const [progressUnit, setProgressUnit] = useState('');
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (goal) {
        setTitle(goal.title);
        setDescription(goal.description ?? '');
        setType(goal.type);
        setDeadline(goal.deadline ?? '');
        setStatus(goal.status);
        setHealth(goal.health ?? 'on-track');
        setSelectedHorizon(goal.horizon ?? 'weekly');
        setParentGoalId(goal.parentGoalId ?? '');
        setCurrentValue(goal.currentValue == null ? '' : String(goal.currentValue));
        setTargetValue(goal.targetValue == null ? '' : String(goal.targetValue));
        setProgressUnit(goal.progressUnit ?? '');
      } else {
        setTitle('');
        setDescription('');
        setType('committed');
        setDeadline('');
        setStatus(presetStatus ?? 'active');
        setHealth('on-track');
        setSelectedHorizon(presetHorizon ?? 'weekly');
        setParentGoalId('');
        setCurrentValue('');
        setTargetValue('');
        setProgressUnit('');
      }
      setError('');
    }
  }, [goal, isOpen, presetHorizon, presetStatus]);

  const parentCandidates = allGoals.filter((candidate) =>
    candidate.id !== goal?.id && (candidate.status === 'active' || candidate.id === goal?.parentGoalId) &&
    HORIZONS.indexOf(candidate.horizon) > HORIZONS.indexOf(selectedHorizon)
  );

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
    if (description.length > 200) return 'Notes must be 200 characters or less.';
    if ((currentValue && !targetValue) || (!currentValue && targetValue)) return 'Enter both a current value and a target to track progress.';
    if (currentValue && (!Number.isFinite(Number(currentValue)) || !Number.isFinite(Number(targetValue)) || Number(targetValue) <= 0)) return 'Progress values must be valid numbers and the target must be greater than zero.';
    if (parentGoalId && !parentCandidates.some((candidate) => candidate.id === parentGoalId)) return 'Choose a destination from a longer goal horizon, or clear the alignment.';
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
        const updates: GoalUpdate = {};
        
        if (title.trim() !== goal.title) {
          updates.title = title.trim();
        }
        
        const currentDesc = description.trim();
        const initialDesc = (goal.description ?? '').trim();
        if (currentDesc !== initialDesc) {
          updates.description = currentDesc || null;
        }
        
        if (type !== goal.type) {
          updates.type = type;
        }
        
        const currentDeadline = deadline;
        const initialDeadline = goal.deadline ?? '';
        if (currentDeadline !== initialDeadline) {
          updates.deadline = currentDeadline || null;
        }

        if (selectedHorizon !== goal.horizon) {
          updates.horizon = selectedHorizon;
        }
        if (parentGoalId !== (goal.parentGoalId ?? '')) updates.parentGoalId = parentGoalId || null;
        const nextCurrentValue = currentValue ? Number(currentValue) : null;
        const nextTargetValue = targetValue ? Number(targetValue) : null;
        if (nextCurrentValue !== (goal.currentValue ?? null)) updates.currentValue = nextCurrentValue;
        if (nextTargetValue !== (goal.targetValue ?? null)) updates.targetValue = nextTargetValue;
        const nextUnit = progressUnit.trim();
        if (nextUnit !== (goal.progressUnit ?? '')) updates.progressUnit = nextUnit || null;
        
        if (status !== goal.status) {
          updates.status = status;
          if (status === 'completed') {
            updates.completedAt = new Date().toISOString();
            updates.health = 'completed';
            updates.archivedAt = null;
          } else if (status === 'archived') {
            updates.archivedAt = new Date().toISOString();
            updates.completedAt = null;
          } else {
            updates.completedAt = null;
            updates.archivedAt = null;
            if (health === 'completed') {
              updates.health = 'on-track';
            }
          }
        }

        if (status !== 'completed' && health !== goal.health) {
          updates.health = health;
        }

        if (Object.keys(updates).length > 0) {
          await onUpdate(goal.id, updates);
        }
      } else {
        const payload: NewGoal = {
          title: title.trim(),
          description: description.trim() || undefined,
          type,
          status,
          health: status === 'completed' ? 'completed' : health,
          deadline: deadline || undefined,
          horizon: selectedHorizon,
          parentGoalId: parentGoalId || undefined,
          currentValue: currentValue ? Number(currentValue) : undefined,
          targetValue: targetValue ? Number(targetValue) : undefined,
          progressUnit: progressUnit.trim() || undefined,
        };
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

  const todayISO = getLocalTodayId();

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
              max-h-[90vh] flex flex-col
            "
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-[hsl(var(--border))] shrink-0">
              <div>
                <h2 className="text-base font-semibold text-[hsl(var(--foreground))]">
                  {isEditMode ? 'Edit Goal' : 'Add Goal'}
                </h2>
                <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[hsl(var(--muted-foreground))]">
                  <Layers className="w-3 h-3 text-violet-400" />
                  <span>{HORIZON_CONFIG[selectedHorizon]?.label ?? selectedHorizon}</span>
                </div>
              </div>
              <button
                type="button"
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
            <form onSubmit={handleSubmit} className="px-5 py-4 space-y-4 overflow-y-auto flex-1">

              {/* Title */}
              <div>
                <label
                  htmlFor="goal-title"
                  className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  Title <span className="text-red-400">*</span>
                </label>
                <input
                  id="goal-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What do you want to achieve?"
                  maxLength={80}
                  className="
                    w-full px-3.5 py-2.5 rounded-xl text-sm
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

              {/* Tier / Horizon Selection */}
              <div>
                <label htmlFor="goal-horizon" className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                  Goal Tier / Horizon
                </label>
                <select
                  id="goal-horizon"
                  value={selectedHorizon}
                  onChange={(e) => setSelectedHorizon(e.target.value as GoalHorizon)}
                  className="
                    w-full px-3.5 py-2.5 rounded-xl text-sm
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    transition-colors
                  "
                >
                  {HORIZONS.map((h) => {
                    const cfg = HORIZON_CONFIG[h];
                    return (
                      <option key={h} value={h} className="bg-[hsl(var(--popover))] text-[hsl(var(--foreground))]">
                        {cfg.label} ({cfg.description} — Max {cfg.maxGoals})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label htmlFor="goal-parent" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[hsl(var(--muted-foreground))]">
                  Aligned destination <span className="font-normal normal-case tracking-normal">(optional)</span>
                </label>
                <select id="goal-parent" value={parentGoalId} onChange={(event) => setParentGoalId(event.target.value)} className="w-full rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-3.5 py-2.5 text-sm text-[hsl(var(--foreground))] focus:outline-none focus:ring-2 focus:ring-violet-500">
                  <option value="">Independent goal</option>
                  {parentCandidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{HORIZON_CONFIG[candidate.horizon].shortLabel} · {candidate.title}</option>)}
                </select>
                <p className="mt-1 text-[10px] text-[hsl(var(--muted-foreground))]">Connect this milestone to a longer-range goal. Unlinked goals remain independent.</p>
              </div>

              <div className="rounded-xl border border-[hsl(var(--border))/70] bg-[hsl(var(--background))/35] p-3.5">
                <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-[hsl(var(--muted-foreground))]">
                  Measurable progress <span className="font-normal normal-case tracking-normal">(optional)</span>
                </label>
                <div className="grid grid-cols-[1fr_1fr_minmax(82px,0.8fr)] gap-2">
                  <label className="min-w-0">
                    <span className="mb-1 block text-[10px] text-[hsl(var(--muted-foreground))]">Now</span>
                    <input type="number" value={currentValue} onChange={(event) => setCurrentValue(event.target.value)} inputMode="decimal" placeholder="0" className="w-full rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-2.5 py-2 text-sm text-[hsl(var(--foreground))] focus:outline-none focus:ring-2 focus:ring-violet-500" />
                  </label>
                  <label className="min-w-0">
                    <span className="mb-1 block text-[10px] text-[hsl(var(--muted-foreground))]">Target</span>
                    <input type="number" value={targetValue} onChange={(event) => setTargetValue(event.target.value)} inputMode="decimal" placeholder="e.g. 20" className="w-full rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-2.5 py-2 text-sm text-[hsl(var(--foreground))] focus:outline-none focus:ring-2 focus:ring-violet-500" />
                  </label>
                  <label className="min-w-0">
                    <span className="mb-1 block text-[10px] text-[hsl(var(--muted-foreground))]">Unit</span>
                    <input value={progressUnit} onChange={(event) => setProgressUnit(event.target.value)} maxLength={16} placeholder="hours" className="w-full rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--muted))] px-2.5 py-2 text-sm text-[hsl(var(--foreground))] focus:outline-none focus:ring-2 focus:ring-violet-500" />
                  </label>
                </div>
                <p className="mt-2 text-[10px] text-[hsl(var(--muted-foreground))]">Progress is calculated only from the values you enter.</p>
              </div>

              {/* Committed / Stretch toggle */}
              <div>
                <label className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                  Commitment Level
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: 'committed', label: 'Committed', icon: null },
                      { value: 'stretch', label: 'Stretch Goal', icon: <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> },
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
                            ? 'border-violet-500 bg-violet-500/10 text-violet-400 font-bold'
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

              {/* Health selector (if not completed and not wishlist) */}
              {status !== 'completed' && status !== 'wishlist' && (
                <div>
                  <label className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                    Current Health
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { val: 'on-track', label: 'On Track', color: 'bg-emerald-500 text-emerald-400' },
                      { val: 'medium', label: 'Medium', color: 'bg-amber-500 text-amber-400' },
                      { val: 'at-risk', label: 'At Risk', color: 'bg-rose-500 text-rose-400' },
                      { val: 'off-track', label: 'Off Track', color: 'bg-slate-500 text-slate-400' },
                    ].map((item) => (
                      <button
                        key={item.val}
                        type="button"
                        onClick={() => setHealth(item.val as any)}
                        className={`h-10 rounded-xl text-[10px] font-bold border transition-all flex flex-col items-center justify-center gap-1 ${
                          health === item.val
                            ? 'border-violet-500 bg-violet-500/10 text-[hsl(var(--foreground))]'
                            : 'border-[hsl(var(--border))] hover:bg-[hsl(var(--muted))] text-[hsl(var(--muted-foreground))]'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${item.color.split(' ')[0]}`} />
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes / Description */}
              <div>
                <label
                  htmlFor="goal-desc"
                  className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  Notes <span className="text-[hsl(var(--muted-foreground))] font-normal">(optional)</span>
                </label>
                <textarea
                  id="goal-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Context, why it matters, key steps…"
                  maxLength={200}
                  rows={2}
                  className="
                    w-full px-3.5 py-2.5 rounded-xl text-sm resize-none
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
                  className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide"
                >
                  Deadline <span className="text-[hsl(var(--muted-foreground))] font-normal">(optional)</span>
                </label>
                <input
                  id="goal-deadline"
                  type="date"
                  value={deadline}
                  min={todayISO}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="
                    w-full px-3.5 py-2.5 rounded-xl text-sm
                    bg-[hsl(var(--muted))] border border-[hsl(var(--border))]
                    text-[hsl(var(--foreground))]
                    focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent
                    transition-colors
                  "
                />
              </div>

              {/* Status Section */}
              <div>
                <label className="block text-xs font-bold text-[hsl(var(--muted-foreground))] mb-1.5 uppercase tracking-wide">
                  Status
                </label>
                {(status === 'wishlist' || (goal && goal.status === 'wishlist')) ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setStatus('wishlist')}
                      className={`
                        flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold
                        transition-all duration-150
                        ${
                          status === 'wishlist'
                            ? 'border-violet-500 bg-violet-500/10 text-violet-400 font-bold'
                            : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40'
                        }
                      `}
                    >
                      Wishlist Idea
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus('active')}
                      className={`
                        flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold
                        transition-all duration-150
                        ${
                          status === 'active'
                            ? 'border-violet-500 bg-violet-600 text-white font-bold shadow-md'
                            : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40'
                        }
                      `}
                    >
                      Activate in Pyramid
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setStatus((s) => (s === 'active' ? 'completed' : 'active'))
                    }
                    className={`
                      flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border w-full text-xs font-semibold
                      transition-all duration-150
                      ${
                        status === 'completed'
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400 font-bold'
                          : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:border-violet-400/40 hover:text-[hsl(var(--foreground))]'
                      }
                    `}
                  >
                    <CheckCircle2
                      className={`w-4 h-4 ${status === 'completed' ? 'text-emerald-400' : 'text-[hsl(var(--muted-foreground))]'}`}
                    />
                    {status === 'completed' ? 'Marked as Completed' : 'Active (Click to Mark Completed)'}
                  </button>
                )}
              </div>

              {/* Error */}
              <AnimatePresence>
                {error && (
                  <motion.p
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="text-xs text-red-400 bg-red-400/10 border border-red-400/20 px-3 py-2 rounded-xl"
                  >
                    {error}
                  </motion.p>
                )}
              </AnimatePresence>

              {/* Actions */}
              <div className="flex items-center gap-2 pt-2 pb-1 shrink-0">
                {isEditMode && (
                  <button
                    type="button"
                    onClick={handleArchive}
                    disabled={archiving || saving}
                    title="Archive goal"
                    aria-label="Archive goal"
                    className="
                      flex items-center justify-center w-11 h-11 rounded-xl shrink-0
                      border border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))]
                      hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20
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
                    flex-1 h-11 rounded-xl text-xs font-semibold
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
                    flex-1 h-11 rounded-xl text-xs font-bold
                    bg-violet-600 hover:bg-violet-500 text-white
                    flex items-center justify-center gap-2
                    shadow-lg shadow-violet-600/20
                    disabled:opacity-50 disabled:cursor-not-allowed
                    transition-all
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
