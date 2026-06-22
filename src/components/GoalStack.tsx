// ─── GoalStack ──────────────────────────────────────────────────────
// Feature 1: Persistent goal widget for Lumina
//
// Renders as:
//   • Desktop (lg+): sticky sidebar column — place in a flex layout
//   • Mobile/Tablet: full-width card above the reflection section
//
// See INTEGRATION.md for how to wire this into home.tsx / accomplishments.tsx

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Target,
  Calendar,
  BookOpen,
  Plus,
  Settings2,
  CheckCircle2,
  Circle,
  Clock,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { useGoals } from "../hooks/useGoals";
import { GoalEditModal } from "./GoalEditModal";
import type { Goal } from "../types/goals";

// ── Countdown helpers ─────────────────────────────────────────────

function getDaysRemaining(targetDate: string): number {
  const target = new Date(targetDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.ceil(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );
}

function formatCountdown(days: number): {
  text: string;
  urgency: "critical" | "warning" | "normal" | "past";
} {
  if (days < 0) return { text: "Exam passed", urgency: "past" };
  if (days === 0) return { text: "Today!", urgency: "critical" };
  if (days === 1) return { text: "1 day left", urgency: "critical" };
  if (days <= 7) return { text: `${days} days left`, urgency: "critical" };
  if (days <= 30) return { text: `${days} days left`, urgency: "warning" };
  const weeks = Math.floor(days / 7);
  const remaining = days % 7;
  if (remaining === 0) return { text: `${weeks}w left`, urgency: "normal" };
  return { text: `${weeks}w ${remaining}d left`, urgency: "normal" };
}

const urgencyColors = {
  critical: "text-red-400",
  warning: "text-amber-400",
  normal: "text-violet-400",
  past: "text-[hsl(var(--muted-foreground))]",
};

const urgencyBg = {
  critical: "bg-red-500/10",
  warning: "bg-amber-500/10",
  normal: "bg-violet-500/10",
  past: "bg-[hsl(var(--muted))]",
};

// ── Goal type config ──────────────────────────────────────────────

const GOAL_CONFIG = {
  examDate: {
    icon: Calendar,
    label: "Exam",
    iconColor: "text-violet-400",
    iconBg: "bg-violet-500/10",
  },
  rankTarget: {
    icon: Target,
    label: "Target",
    iconColor: "text-blue-400",
    iconBg: "bg-blue-500/10",
  },
  dailyTarget: {
    icon: BookOpen,
    label: "Today",
    iconColor: "text-emerald-400",
    iconBg: "bg-emerald-500/10",
  },
} as const;

// ── Individual Goal Card ──────────────────────────────────────────

interface GoalCardProps {
  goal: Goal;
  onEdit: (goal: Goal) => void;
  onToggleComplete: (goal: Goal) => void;
}

function GoalCard({ goal, onEdit, onToggleComplete }: GoalCardProps) {
  const config = GOAL_CONFIG[goal.type];
  const Icon = config.icon;

  // Countdown data (only for examDate)
  const countdown =
    goal.type === "examDate" && goal.targetDate
      ? formatCountdown(getDaysRemaining(goal.targetDate))
      : null;

  const isCompleted = goal.completed ?? false;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8, scale: 0.97 }}
      transition={{ duration: 0.2 }}
      className={`
        group relative rounded-xl border p-3.5 transition-colors
        bg-[hsl(var(--card))] border-[hsl(var(--border))]
        hover:border-violet-500/40
        ${isCompleted ? "opacity-60" : ""}
      `}
    >
      {/* Header row */}
      <div className="flex items-start gap-2.5">
        {/* Type icon */}
        <div
          className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center ${config.iconBg}`}
        >
          <Icon className={`w-3.5 h-3.5 ${config.iconColor}`} />
        </div>

        {/* Title + meta */}
        <div className="flex-1 min-w-0">
          <p
            className={`text-sm font-medium leading-snug text-[hsl(var(--foreground))] truncate
              ${isCompleted ? "line-through" : ""}
            `}
          >
            {goal.title}
          </p>
          <p className="text-[11px] text-[hsl(var(--muted-foreground))] mt-0.5">
            {config.label}
          </p>
        </div>

        {/* Edit button */}
        <button
          onClick={() => onEdit(goal)}
          aria-label={`Edit goal: ${goal.title}`}
          className="
            shrink-0 w-6 h-6 rounded-md flex items-center justify-center
            text-[hsl(var(--muted-foreground))]
            opacity-0 group-hover:opacity-100 focus-visible:opacity-100
            hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]
            transition-all
          "
        >
          <Settings2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Countdown (examDate) */}
      {countdown && (
        <div
          className={`mt-2.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg ${urgencyBg[countdown.urgency]}`}
        >
          {countdown.urgency === "critical" ? (
            <AlertTriangle
              className={`w-3 h-3 ${urgencyColors[countdown.urgency]}`}
            />
          ) : (
            <Clock className={`w-3 h-3 ${urgencyColors[countdown.urgency]}`} />
          )}
          <span
            className={`text-[11px] font-semibold ${urgencyColors[countdown.urgency]}`}
          >
            {countdown.text}
          </span>
          {goal.targetDate && (
            <span className="text-[11px] text-[hsl(var(--muted-foreground))] ml-auto">
              {new Date(goal.targetDate).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
              })}
            </span>
          )}
        </div>
      )}

      {/* AIR target (rankTarget) */}
      {goal.type === "rankTarget" && goal.targetValue && (
        <div className="mt-2.5 flex items-center gap-2">
          <span className="text-[11px] text-[hsl(var(--muted-foreground))]">
            Target
          </span>
          <span className="text-xs font-bold text-blue-400">
            AIR {goal.targetValue.toLocaleString()}
          </span>
        </div>
      )}

      {/* Checkbox (dailyTarget) */}
      {goal.type === "dailyTarget" && (
        <button
          onClick={() => onToggleComplete(goal)}
          aria-label={isCompleted ? "Mark as incomplete" : "Mark as complete"}
          className="mt-2.5 flex items-center gap-2 text-[11px] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] transition-colors"
        >
          {isCompleted ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <Circle className="w-4 h-4 shrink-0" />
          )}
          <span>{isCompleted ? "Done!" : "Tap to complete"}</span>
        </button>
      )}
    </motion.div>
  );
}

// ── Empty State ───────────────────────────────────────────────────

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex flex-col items-center text-center py-6 px-4"
    >
      <div className="w-10 h-10 rounded-full bg-violet-500/10 flex items-center justify-center mb-3">
        <Target className="w-5 h-5 text-violet-400" />
      </div>
      <p className="text-sm font-medium text-[hsl(var(--foreground))] mb-1">
        No goals yet
      </p>
      <p className="text-xs text-[hsl(var(--muted-foreground))] mb-4 max-w-[180px]">
        Add up to 3 goals to keep your "why" visible every day.
      </p>
      <button
        onClick={onAdd}
        className="
          flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium
          bg-violet-600 hover:bg-violet-500 text-white
          transition-colors
        "
      >
        <Plus className="w-3.5 h-3.5" />
        Add First Goal
      </button>
    </motion.div>
  );
}

// ── Main GoalStack Component ──────────────────────────────────────

export function GoalStack() {
  const { goals, loading, error, addGoal, updateGoal, deleteGoal } = useGoals();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  function openAddModal() {
    setEditingGoal(null);
    setModalOpen(true);
  }

  function openEditModal(goal: Goal) {
    setEditingGoal(goal);
    setModalOpen(true);
  }

  function handleClose() {
    setModalOpen(false);
    setEditingGoal(null);
  }

  async function handleToggleComplete(goal: Goal) {
    await updateGoal(goal.id, { completed: !goal.completed });
  }

  const canAddMore = goals.length < 3;

  return (
    <>
      {/* ── Widget panel ──────────────────────────────────────────── */}
      <div
        className="
          w-full rounded-2xl border border-[hsl(var(--border))]
          bg-[hsl(var(--card))] overflow-hidden
        "
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[hsl(var(--border))]">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-violet-500/15 flex items-center justify-center">
              <Target className="w-3.5 h-3.5 text-violet-400" />
            </div>
            <h2 className="text-sm font-semibold text-[hsl(var(--foreground))]">
              Goal Stack
            </h2>
            {goals.length > 0 && (
              <span className="text-[10px] font-medium text-[hsl(var(--muted-foreground))] bg-[hsl(var(--muted))] px-1.5 py-0.5 rounded-full">
                {goals.length}/3
              </span>
            )}
          </div>
          {canAddMore && !loading && (
            <button
              onClick={openAddModal}
              aria-label="Add new goal"
              className="
                flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium
                text-violet-400 hover:text-violet-300
                hover:bg-violet-500/10
                transition-colors
              "
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          )}
        </div>

        {/* Content */}
        <div className="p-3">
          {/* Loading skeleton */}
          {loading && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-5 h-5 text-violet-400 animate-spin" />
            </div>
          )}

          {/* Error state */}
          {!loading && error && (
            <div className="flex items-center gap-2 px-3 py-3 rounded-lg bg-red-500/10 text-red-400 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {/* Empty state */}
          {!loading && !error && goals.length === 0 && (
            <EmptyState onAdd={openAddModal} />
          )}

          {/* Goal cards */}
          {!loading && !error && goals.length > 0 && (
            <motion.div layout className="space-y-2">
              <AnimatePresence mode="popLayout">
                {goals.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    onEdit={openEditModal}
                    onToggleComplete={handleToggleComplete}
                  />
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </div>
      </div>

      {/* ── Edit / Create modal ───────────────────────────────────── */}
      <GoalEditModal
        isOpen={modalOpen}
        goal={editingGoal}
        onSave={addGoal}
        onUpdate={updateGoal}
        onDelete={deleteGoal}
        onClose={handleClose}
      />
    </>
  );
}
