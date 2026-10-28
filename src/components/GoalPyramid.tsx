import { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  MoreVertical,
  Star,
  Clock,
  AlertTriangle,
  ChevronDown,
  Loader2,
  X,
  CheckCircle2,
  RotateCcw,
  CalendarDays,
  Trash2,
  Target,
} from 'lucide-react';
import { toast } from 'sonner';
import { useGoals } from '../hooks/useGoals';
import { useTasks } from '../hooks/useTasks';
import { useCheckIns } from '../hooks/useCheckIns';
import { GoalEditModal } from './GoalEditModal';
import { WeeklyCheckInModal } from './WeeklyCheckInModal';
import type { Goal, GoalHorizon, CheckInEntry } from '../types/goals';
import { HORIZONS, HORIZON_CONFIG, HEALTH_CONFIG } from '../types/goals';

// ── Helpers ────────────────────────────────────────────────────────

function getDaysRemaining(deadline: string): number {
  const target = new Date(deadline);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
}

function deadlineChip(days: number): { text: string; color: string; bg: string } {
  if (days < 0) return { text: 'Overdue', color: 'text-red-500', bg: 'bg-red-500/10' };
  if (days === 0) return { text: 'Today', color: 'text-red-500', bg: 'bg-red-500/10' };
  if (days === 1) return { text: '1 day', color: 'text-amber-500', bg: 'bg-amber-500/10' };
  if (days <= 7) return { text: `${days}d`, color: 'text-amber-500', bg: 'bg-amber-500/10' };
  return { text: `${days}d`, color: 'text-emerald-500', bg: 'bg-emerald-500/10' };
}

// ── Tier tab accent colours ────────────────────────────────────────

const TIER_ACCENT: Record<GoalHorizon, { active: string; dot: string; tab: string }> = {
  ultimate: {
    active: 'border-violet-500 text-violet-400',
    dot: 'bg-violet-400',
    tab: 'text-violet-400',
  },
  yearly: {
    active: 'border-blue-500 text-blue-400',
    dot: 'bg-blue-400',
    tab: 'text-blue-400',
  },
  halfYearly: {
    active: 'border-sky-500 text-sky-400',
    dot: 'bg-sky-400',
    tab: 'text-sky-400',
  },
  quarterly: {
    active: 'border-teal-500 text-teal-400',
    dot: 'bg-teal-400',
    tab: 'text-teal-400',
  },
  monthly: {
    active: 'border-emerald-500 text-emerald-400',
    dot: 'bg-emerald-400',
    tab: 'text-emerald-400',
  },
  weekly: {
    active: 'border-amber-500 text-amber-400',
    dot: 'bg-amber-400',
    tab: 'text-amber-400',
  },
};

// ── Health left-border colours (used instead of overflow-hidden bar) ─

const HEALTH_LEFT_BORDER: Record<string, string> = {
  'on-track': 'border-l-emerald-500',
  'medium':   'border-l-amber-500',
  'at-risk':  'border-l-red-500',
  'off-track':'border-l-slate-500',
  'completed':'border-l-violet-500',
};

// ── Goal card 3-dot menu ───────────────────────────────────────────

interface GoalMenuProps {
  onEdit: () => void;
  onArchive: () => void;
}

function GoalMenu({ onEdit, onArchive }: GoalMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        aria-label="Goal options"
        className="
          w-7 h-7 flex items-center justify-center rounded-lg
          text-[hsl(var(--muted-foreground))]
          hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]
          transition-colors
        "
      >
        <MoreVertical className="w-3.5 h-3.5" />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -4 }}
              transition={{ duration: 0.1 }}
              className="
                absolute right-0 top-8 z-50
                bg-[hsl(var(--popover))] border border-[hsl(var(--border))]
                rounded-xl shadow-xl w-32 overflow-hidden
              "
            >
              <button
                type="button"
                onClick={() => { setOpen(false); onEdit(); }}
                className="w-full text-left px-3.5 py-2.5 text-sm text-[hsl(var(--foreground))] hover:bg-[hsl(var(--muted))] transition-colors"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => { setOpen(false); onArchive(); }}
                className="w-full text-left px-3.5 py-2.5 text-sm text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))] transition-colors"
              >
                Archive
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Compact goal card ──────────────────────────────────────────────

interface GoalCardProps {
  goal: Goal;
  parentGoalTitle?: string;
  linkedTaskCount: number;
  onEdit: (goal: Goal) => void;
  onArchive: (goal: Goal) => void;
  index: number;
}

function GoalCard({ goal, parentGoalTitle, linkedTaskCount, onEdit, onArchive, index }: GoalCardProps) {
  const health = HEALTH_CONFIG[goal.health];
  const isCompleted = goal.status === 'completed';
  const days = goal.deadline ? getDaysRemaining(goal.deadline) : null;
  const chip = days !== null ? deadlineChip(days) : null;

  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: isCompleted ? 0.6 : 1, x: 0 }}
      exit={{ opacity: 0, x: 10, scale: 0.97 }}
      transition={{ duration: 0.16, delay: index * 0.04 }}
      className={`
        relative rounded-xl border border-l-[3px]
        ${health.bg} ${health.border} ${HEALTH_LEFT_BORDER[goal.health]}
      `}
    >
      <div className="flex items-center gap-2.5 pl-4 pr-2 py-3">
        {/* Title + meta */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`
                text-[13px] font-semibold text-[hsl(var(--foreground))] leading-snug
                ${isCompleted ? 'line-through opacity-60' : ''}
              `}
            >
              {goal.title}
            </span>
            {goal.type === 'stretch' && (
              <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
            )}
          </div>

          {/* Chips row */}
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            {/* Health label (small) */}
            <span className={`text-[10px] font-medium ${health.color}`}>
              {health.label}
            </span>

            {/* Deadline chip */}
            {chip && (
              <>
                <span className="text-[hsl(var(--muted-foreground))] opacity-40 text-[10px]">·</span>
                <div className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded-md ${chip.bg}`}>
                  {days! <= 1 ? (
                    <AlertTriangle className={`w-2.5 h-2.5 ${chip.color}`} />
                  ) : (
                    <Clock className={`w-2.5 h-2.5 ${chip.color}`} />
                  )}
                  <span className={`text-[10px] font-semibold ${chip.color}`}>{chip.text}</span>
                </div>
              </>
            )}

            {/* Description preview */}
            {goal.description && (
              <>
                <span className="text-[hsl(var(--muted-foreground))] opacity-40 text-[10px]">·</span>
                <span className="text-[10px] text-[hsl(var(--muted-foreground))] truncate max-w-[120px]">
                  {goal.description}
                </span>
              </>
            )}
            {parentGoalTitle && (
              <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-400">
                Aligned · {parentGoalTitle}
              </span>
            )}
            {linkedTaskCount > 0 && (
              <Link href={`/tasks?goalId=${encodeURIComponent(goal.id)}`} onClick={(event) => { event.stopPropagation(); window.dispatchEvent(new CustomEvent('lumina_tasks_search', { detail: { goalId: goal.id } })); }} className="rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-400 transition hover:bg-sky-500/15 hover:text-sky-300">
                {linkedTaskCount} supporting task{linkedTaskCount === 1 ? '' : 's'} →
              </Link>
            )}
          </div>
        </div>

        {/* 3-dot menu */}
        <GoalMenu onEdit={() => onEdit(goal)} onArchive={() => onArchive(goal)} />
      </div>

      {typeof goal.currentValue === 'number' && typeof goal.targetValue === 'number' && goal.targetValue > 0 && (
        <div className="mx-4 mb-3">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
            <span className="font-medium text-[hsl(var(--muted-foreground))]">Measured progress</span>
            <span className="font-mono font-semibold text-[hsl(var(--foreground))]">{goal.currentValue}{goal.progressUnit ? ` ${goal.progressUnit}` : ''} / {goal.targetValue}{goal.progressUnit ? ` ${goal.progressUnit}` : ''}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[hsl(var(--background))/70]">
            <div className="h-full rounded-full bg-violet-400 transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, (goal.currentValue / goal.targetValue) * 100))}%` }} />
          </div>
        </div>
      )}

      {goal.checkInNotes && goal.checkInNotes.length > 0 && (
        <div className="mx-3 mb-3 rounded-xl border border-[hsl(var(--border))/60] bg-[hsl(var(--background))/45] px-3 py-2">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[hsl(var(--muted-foreground))]">
            Checkup Notes
          </p>
          <div className="space-y-1.5">
            {[...goal.checkInNotes].slice(-3).reverse().map((entry) => (
              <div key={entry.id} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[11px] font-medium leading-snug text-[hsl(var(--foreground))]">
                    {entry.note}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[hsl(var(--muted-foreground))]">
                    {new Date(entry.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}

// ── Empty slot ─────────────────────────────────────────────────────

function EmptySlot({ onAdd, label }: { onAdd: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className="
        w-full flex items-center gap-2.5 pl-4 pr-3 py-3 rounded-xl
        border border-dashed border-[hsl(var(--border))]
        text-[hsl(var(--muted-foreground))]
        hover:border-[hsl(var(--muted-foreground))/50] hover:text-[hsl(var(--foreground))]
        transition-colors group
      "
    >
      <Plus className="w-3.5 h-3.5 shrink-0 group-hover:text-violet-400 transition-colors" />
      <span className="text-xs">{label}</span>
    </button>
  );
}

// ── Tier tabs ─────────────────────────────────────────────────────

interface TierTabsProps {
  active: GoalHorizon;
  goalCounts: Record<GoalHorizon, number>;
  onChange: (h: GoalHorizon) => void;
}

function TierTabs({ active, goalCounts, onChange }: TierTabsProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={scrollRef}
      className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
      style={{ scrollbarWidth: 'none' }}
    >
      {HORIZONS.map((horizon) => {
        const cfg = HORIZON_CONFIG[horizon];
        const accent = TIER_ACCENT[horizon];
        const isActive = active === horizon;
        const count = goalCounts[horizon];

        return (
          <button
            key={horizon}
            type="button"
            onClick={() => onChange(horizon)}
            className={`
              shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl
              text-xs font-semibold border
              transition-all duration-150 whitespace-nowrap
              ${
                isActive
                  ? `${accent.active} bg-[hsl(var(--muted))]`
                  : 'border-transparent text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] hover:bg-[hsl(var(--muted))/50]'
              }
            `}
          >
            {/* Active tier dot */}
            {isActive && (
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accent.dot}`} />
            )}
            {cfg.shortLabel}
            {count > 0 && (
              <span
                className={`
                  text-[10px] font-bold px-1 py-0 rounded-full
                  ${isActive ? 'bg-[hsl(var(--foreground))/10]' : 'bg-[hsl(var(--muted))]'}
                `}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ── Active tier panel ─────────────────────────────────────────────

interface TierPanelProps {
  horizon: GoalHorizon;
  goals: Goal[];
  allGoals: Goal[];
  allTasks: ReturnType<typeof useTasks>['allTasks'];
  canAdd: boolean;
  onAdd: () => void;
  onEdit: (goal: Goal) => void;
  onArchive: (goal: Goal) => void;
}

function TierPanel({ horizon, goals, allGoals, allTasks, canAdd, onAdd, onEdit, onArchive }: TierPanelProps) {
  const cfg = HORIZON_CONFIG[horizon];
  const accent = TIER_ACCENT[horizon];

  // Show either actual goals or empty slots up to max
  const slots = Array.from({ length: cfg.maxGoals });

  return (
    <motion.div
      key={horizon}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16 }}
      className="space-y-2"
    >
      {/* Tier description row */}
      <div className="flex items-center justify-between px-0.5">
        <p className="text-[11px] text-[hsl(var(--muted-foreground))]">
          {cfg.description}
        </p>
        <span className={`text-[10px] font-semibold ${accent.tab}`}>
          {goals.length}/{cfg.maxGoals}
        </span>
      </div>

      {/* Slots */}
      <div className="space-y-2">
        <AnimatePresence>
          {goals.map((goal, i) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              parentGoalTitle={allGoals.find((candidate) => candidate.id === goal.parentGoalId)?.title}
              linkedTaskCount={allTasks.filter((task) => task.goalId === goal.id && task.status === 'pending').length}
              index={i}
              onEdit={onEdit}
              onArchive={onArchive}
            />
          ))}
        </AnimatePresence>

        {/* Empty slot placeholders */}
        {canAdd && goals.length < cfg.maxGoals && (
          <AnimatePresence>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <EmptySlot
                onAdd={onAdd}
                label={
                  goals.length === 0
                    ? `Add your first ${cfg.shortLabel.toLowerCase()} goal`
                    : 'Add another goal'
                }
              />
            </motion.div>
          </AnimatePresence>
        )}

        {!canAdd && (
          <div className="w-full text-center py-2 text-[10px] text-[hsl(var(--muted-foreground))] opacity-60">
            Tier full · edit or archive a goal to add more
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ── Archive Section ────────────────────────────────────────────────

interface ArchiveSectionProps {
  archivedGoals: Goal[];
  onRestore: (goalId: string, horizon: GoalHorizon) => Promise<void>;
  onDelete: (goalId: string) => Promise<void>;
  canAddToTier: (horizon: GoalHorizon) => boolean;
}

function ArchiveSection({ archivedGoals, onRestore, onDelete, canAddToTier }: ArchiveSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleRestore(goal: Goal) {
    if (!canAddToTier(goal.horizon)) {
      toast.error(`The ${HORIZON_CONFIG[goal.horizon].label} tier is full (max ${HORIZON_CONFIG[goal.horizon].maxGoals} goals).`);
      return;
    }
    setRestoringId(goal.id);
    try {
      await onRestore(goal.id, goal.horizon);
      toast.success('Restored to ' + HORIZON_CONFIG[goal.horizon].shortLabel);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not restore.');
    } finally {
      setRestoringId(null);
    }
  }

  async function handleDelete(goal: Goal) {
    if (!window.confirm(`Permanently delete "${goal.title}"? This action cannot be undone.`)) return;
    setDeletingId(goal.id);
    try {
      await onDelete(goal.id);
      toast.success('Goal permanently deleted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete.');
    } finally {
      setDeletingId(null);
    }
  }

  if (archivedGoals.length === 0) return null;

  const completedCount = archivedGoals.filter(g => g.status === 'completed').length;
  const archivedCount  = archivedGoals.filter(g => g.status === 'archived').length;

  return (
    <div className="rounded-xl border border-[hsl(var(--border))] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="
          w-full flex items-center justify-between px-4 py-3
          text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]
          hover:bg-[hsl(var(--muted))/30]
          transition-colors
        "
      >
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-widest">Archive & Completed</span>
          {completedCount > 0 && (
            <span className="text-[10px] bg-emerald-500/15 text-emerald-500 px-1.5 py-0.5 rounded-full font-bold">
              ✓ {completedCount}
            </span>
          )}
          {archivedCount > 0 && (
            <span className="text-[10px] bg-[hsl(var(--muted))] px-1.5 py-0.5 rounded-full font-medium">
              {archivedCount}
            </span>
          )}
        </div>
        <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
          <ChevronDown className="w-4 h-4" />
        </motion.div>
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="border-t border-[hsl(var(--border))] divide-y divide-[hsl(var(--border))/50]">
              {archivedGoals.map((goal) => {
                const isCompleted = goal.status === 'completed';
                const dateLabel = isCompleted
                  ? goal.completedAt
                    ? new Date(goal.completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                    : null
                  : goal.archivedAt
                    ? new Date(goal.archivedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                    : null;

                return (
                  <div key={goal.id} className="flex items-center gap-3 px-4 py-2.5">
                    {/* Status icon */}
                    {isCompleted ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <div className="w-3.5 h-3.5 rounded-full border border-[hsl(var(--border))] shrink-0 opacity-40" />
                    )}

                    <div className="flex-1 min-w-0">
                      <p className={`text-[12px] truncate ${
                        isCompleted
                          ? 'text-emerald-500/80 font-medium'
                          : 'text-[hsl(var(--muted-foreground))] line-through'
                      }`}>
                        {goal.title}
                      </p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className={`text-[10px] ${isCompleted ? 'text-emerald-500/60' : 'text-[hsl(var(--muted-foreground))] opacity-60'}`}>
                          {HORIZON_CONFIG[goal.horizon]?.shortLabel}
                        </span>
                        {isCompleted && (
                          <span className="text-[9px] font-bold bg-emerald-500/10 text-emerald-500 px-1.5 py-0.5 rounded">
                            Completed
                          </span>
                        )}
                        {dateLabel && (
                          <>
                            <span className="opacity-30 text-[9px]">·</span>
                            <span className="text-[10px] text-[hsl(var(--muted-foreground))] opacity-60">
                              {dateLabel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRestore(goal)}
                        disabled={restoringId === goal.id || deletingId === goal.id}
                        aria-label={`Restore ${goal.title}`}
                        className="
                          flex items-center gap-1 px-2 py-1.5 rounded-lg
                          text-[11px] font-semibold text-violet-400
                          hover:bg-violet-500/10
                          disabled:opacity-50 disabled:cursor-not-allowed
                          transition-colors
                        "
                      >
                        {restoringId === goal.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        Restore
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(goal)}
                        disabled={restoringId === goal.id || deletingId === goal.id}
                        aria-label={`Delete ${goal.title}`}
                        className="
                          flex items-center justify-center p-1.5 rounded-lg
                          text-red-400 hover:bg-red-500/10
                          disabled:opacity-50 disabled:cursor-not-allowed
                          transition-colors
                        "
                      >
                        {deletingId === goal.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Wishlist Section ───────────────────────────────────────────────

interface WishlistSectionProps {
  wishlistGoals: Goal[];
  onEdit: (goal: Goal) => void;
  onAddWishlist: () => void;
}

function WishlistSection({ wishlistGoals, onEdit, onAddWishlist }: WishlistSectionProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-[hsl(var(--border))] overflow-hidden bg-card/5">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[hsl(var(--border))/40] bg-muted/20">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="
            flex-1 flex items-center justify-between py-1.5 text-left
            text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]
            transition-colors
          "
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-widest">Wishlist Goals</span>
            {wishlistGoals.length > 0 && (
              <span className="text-[10px] bg-violet-500/15 text-violet-400 px-1.5 py-0.5 rounded-full font-bold">
                {wishlistGoals.length}
              </span>
            )}
          </div>
          <motion.div animate={{ rotate: expanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
            <ChevronDown className="w-4 h-4" />
          </motion.div>
        </button>

        <button
          type="button"
          onClick={onAddWishlist}
          className="
            flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold
            text-violet-400 hover:bg-violet-500/10 transition-colors shrink-0
          "
        >
          <Plus className="w-3.5 h-3.5" />
          Add Idea
        </button>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            {wishlistGoals.length === 0 ? (
              <div className="text-center py-6 text-xs text-[hsl(var(--muted-foreground))] opacity-60">
                No ideas in wishlist yet. Add goals to work on later.
              </div>
            ) : (
              <div className="border-t border-[hsl(var(--border))] divide-y divide-[hsl(var(--border))/50]">
                {wishlistGoals.map((goal) => (
                  <div key={goal.id} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/15 transition-colors">
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] font-medium text-[hsl(var(--foreground))] truncate">
                        {goal.title}
                      </p>
                      {goal.description && (
                        <p className="text-[10px] text-[hsl(var(--muted-foreground))] truncate mt-0.5">
                          {goal.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onEdit(goal)}
                      className="
                        flex items-center gap-1 px-2.5 py-1.5 rounded-lg
                        text-[11px] font-semibold text-violet-400
                        hover:bg-violet-500/10 transition-colors shrink-0
                      "
                    >
                      View / Activate
                    </button>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Check-in summary bar ───────────────────────────────────────────

interface SummaryBarProps {
  onTrack: number;
  medium: number;
  atRisk: number;
  offTrack: number;
  total: number;
  onReopen: () => void;
  onDismiss: () => void;
}

function SummaryBar({ onTrack, medium, atRisk, offTrack, total, onReopen, onDismiss }: SummaryBarProps) {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden"
    >
      <button
        type="button"
        onClick={onReopen}
        className="
          w-full flex items-center gap-2 px-3.5 py-2.5 rounded-xl
          bg-[hsl(var(--card))] border border-[hsl(var(--border))]
          hover:bg-[hsl(var(--muted))/40]
          transition-colors text-left
        "
      >
        <CheckCircle2 className="w-4 h-4 text-violet-400 shrink-0" />
        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
          {onTrack > 0 && <span className="text-[11px] font-bold text-emerald-500">{onTrack} on-track</span>}
          {medium > 0 && <span className="text-[11px] font-bold text-amber-500">{medium} medium</span>}
          {atRisk > 0 && <span className="text-[11px] font-bold text-red-500">{atRisk} at-risk</span>}
          {offTrack > 0 && <span className="text-[11px] font-bold text-slate-500">{offTrack} off-track</span>}
          <span className="text-[10px] text-[hsl(var(--muted-foreground))]">/ {total} today</span>
        </div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onDismiss(); }}
          aria-label="Dismiss"
          className="
            shrink-0 w-6 h-6 flex items-center justify-center rounded-md
            text-[hsl(var(--muted-foreground))]
            hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]
            transition-colors
          "
        >
          <X className="w-3 h-3" />
        </button>
      </button>
    </motion.div>
  );
}

export function GoalPyramid() {
  const {
    goals,
    loading,
    error,
    addGoal,
    updateGoal,
    archiveGoal,
    restoreGoal,
    getActiveGoalsByHorizon,
    getArchivedGoals,
    getCheckInGoals,
    getWishlistGoals,
    canAddToTier,
    deleteGoal,
  } = useGoals();
  const { allTasks } = useTasks();

  const { saving: checkInSaving, lastSummary, saveCheckIn, clearSummary } = useCheckIns();

  const [activeTab, setActiveTab] = useState<GoalHorizon>('weekly');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [addingHorizon, setAddingHorizon] = useState<GoalHorizon | null>(null);
  const [addingStatus, setAddingStatus] = useState<Goal['status']>('active');
  const [checkInOpen, setCheckInOpen] = useState(false);
  const handledGoalSearch = useRef<string | null>(null);

  function openAdd(horizon: GoalHorizon) {
    setEditingGoal(null);
    setAddingHorizon(horizon);
    setAddingStatus('active');
    setModalOpen(true);
  }

  function openAddWishlist() {
    setEditingGoal(null);
    setAddingHorizon('weekly');
    setAddingStatus('wishlist');
    setModalOpen(true);
  }

  const openEdit = useCallback((goal: Goal) => {
    setEditingGoal(goal);
    setAddingHorizon(goal.horizon);
    setAddingStatus(goal.status);
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (loading) return;
    const requestedId = new URLSearchParams(window.location.search).get('goalId');
    if (!requestedId || requestedId === handledGoalSearch.current) return;
    const requestedGoal = goals.find((goal) => goal.id === requestedId);
    if (!requestedGoal) return;
    handledGoalSearch.current = requestedId;
    setActiveTab(requestedGoal.horizon);
    openEdit(requestedGoal);
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [goals, loading, openEdit]);

  useEffect(() => {
    const handleOpenGoal = (event: Event) => {
      const requestedId = (event as CustomEvent<{ goalId?: string }>).detail?.goalId;
      const requestedGoal = goals.find((goal) => goal.id === requestedId);
      if (!requestedGoal) return;
      setActiveTab(requestedGoal.horizon);
      openEdit(requestedGoal);
      window.history.replaceState(window.history.state, '', window.location.pathname);
    };
    window.addEventListener('lumina_goal_open', handleOpenGoal);
    return () => window.removeEventListener('lumina_goal_open', handleOpenGoal);
  }, [goals, openEdit]);

  function handleClose() {
    setModalOpen(false);
    setEditingGoal(null);
    setAddingHorizon(null);
    setAddingStatus('active');
  }

  async function handleArchive(goal: Goal) {
    try {
      await archiveGoal(goal.id);
      toast('Goal archived.', {
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              await restoreGoal(goal.id, goal.horizon);
              toast.success('Goal restored.');
            } catch {
              toast.error('Could not undo.');
            }
          },
        },
        duration: 5000,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not archive.');
    }
  }

  async function handleCheckInSave(checkIns: CheckInEntry[]) {
    await saveCheckIn(checkIns, (goalId, health) =>
      updateGoal(goalId, { health })
    );
    setCheckInOpen(false);
    toast.success('Daily checkup saved!');
  }

  // Build goal count per tier for tab badges
  const goalCounts = HORIZONS.reduce<Record<GoalHorizon, number>>((acc, h) => {
    acc[h] = getActiveGoalsByHorizon(h).length;
    return acc;
  }, {} as Record<GoalHorizon, number>);

  const activeGoals = getActiveGoalsByHorizon(activeTab);
  const archivedGoals = getArchivedGoals();
  const wishlistGoals = getWishlistGoals();
  const northStar = goals.find((goal) => goal.horizon === 'ultimate' && goal.status === 'active');
  const alignedCount = northStar ? goals.filter((goal) => goal.parentGoalId === northStar.id && goal.status === 'active').length : 0;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 text-violet-400 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 text-red-400 text-sm">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        {error}
      </div>
    );
  }

  return (
    <>
      <div className="w-full space-y-3">

        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-violet-500/15 flex items-center justify-center">
              <svg className="w-3.5 h-3.5 text-violet-400" viewBox="0 0 16 16" fill="none">
                <path d="M8 2L14 13H2L8 2Z" fill="currentColor" fillOpacity="0.85" />
              </svg>
            </div>
            <h2 className="text-sm font-semibold text-[hsl(var(--foreground))]">
              Expedition Map
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setCheckInOpen(true)}
            className="
              flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium
              bg-violet-600 hover:bg-violet-500 text-white
              transition-colors
            "
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Daily Checkup
          </button>
        </div>

        {/* North Star card anchors the optional goal-alignment map. */}
        <section className="rounded-2xl border border-violet-400/20 bg-card/65 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300"><Target className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-300">North Star</p>
                  {northStar ? <>
                    <p className="mt-1 truncate text-base font-semibold text-foreground">{northStar.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{alignedCount ? `${alignedCount} active milestone${alignedCount === 1 ? '' : 's'} aligned to this destination` : 'Add milestone goals and link them here as you build your route.'}</p>
                    {typeof northStar.currentValue === 'number' && typeof northStar.targetValue === 'number' && northStar.targetValue > 0 && <div className="mt-3 max-w-md"><div className="mb-1 flex justify-between text-[10px] text-muted-foreground"><span>Measured progress</span><span>{northStar.currentValue}{northStar.progressUnit ? ` ${northStar.progressUnit}` : ''} / {northStar.targetValue}{northStar.progressUnit ? ` ${northStar.progressUnit}` : ''}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-violet-400" style={{ width: `${Math.min(100, Math.max(0, (northStar.currentValue / northStar.targetValue) * 100))}%` }} /></div></div>}
                  </> : <>
                    <p className="mt-1 text-sm font-semibold text-foreground">Choose a destination worth moving toward.</p>
                    <p className="mt-1 text-xs text-muted-foreground">A North Star is optional. You can also keep short-term goals independent.</p>
                  </>}
                </div>
                {!northStar && <button type="button" onClick={() => openAdd('ultimate')} className="shrink-0 rounded-xl bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/25">Set destination</button>}
              </div>
        </section>

        {/* ── Summary bar (post check-in) ─────────────────────────── */}
        <AnimatePresence>
          {lastSummary && (
            <SummaryBar
              key="summary"
              onTrack={lastSummary.onTrack}
              medium={lastSummary.medium}
              atRisk={lastSummary.atRisk}
              offTrack={lastSummary.offTrack}
              total={lastSummary.total}
              onReopen={() => setCheckInOpen(true)}
              onDismiss={clearSummary}
            />
          )}
        </AnimatePresence>

        {/* ── Tier tabs ────────────────────────────────────────────── */}
        <TierTabs
          active={activeTab}
          goalCounts={goalCounts}
          onChange={setActiveTab}
        />

        {/* ── Active tier goals ─────────────────────────────────────── */}
        <AnimatePresence>
          <TierPanel
            key={activeTab}
            horizon={activeTab}
            goals={activeGoals}
            allGoals={goals}
            allTasks={allTasks}
            canAdd={canAddToTier(activeTab)}
            onAdd={() => openAdd(activeTab)}
            onEdit={openEdit}
            onArchive={handleArchive}
          />
        </AnimatePresence>

        {/* ── Archive ───────────────────────────────────────────────── */}
        <ArchiveSection
          archivedGoals={archivedGoals}
          onRestore={restoreGoal}
          onDelete={deleteGoal}
          canAddToTier={canAddToTier}
        />

        {/* ── Wishlist ──────────────────────────────────────────────── */}
        <WishlistSection
          wishlistGoals={wishlistGoals}
          onEdit={openEdit}
          onAddWishlist={openAddWishlist}
        />
      </div>

      {/* ── Modals ──────────────────────────────────────────────────── */}
      <GoalEditModal
        isOpen={modalOpen}
        goal={editingGoal}
        presetHorizon={addingHorizon ?? undefined}
        presetStatus={addingStatus}
        allGoals={goals}
        onSave={async (newGoal) => {
          await addGoal(newGoal);
          toast.success(newGoal.status === 'wishlist' ? 'Idea saved to wishlist.' : 'Goal added.');
        }}
        onUpdate={async (id, updates) => {
          await updateGoal(id, updates);
          toast.success('Goal updated.');
        }}
        onArchive={async (id) => {
          await archiveGoal(id);
          toast.success('Goal archived.');
        }}
        onClose={handleClose}
      />

      <WeeklyCheckInModal
        isOpen={checkInOpen}
        goals={getCheckInGoals()}
        onSave={handleCheckInSave}
        onClose={() => setCheckInOpen(false)}
        saving={checkInSaving}
      />
    </>
  );
}
