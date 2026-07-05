import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Archive, Check, Hash, X } from 'lucide-react';
import type { HabitDefinition, HabitSchedule, HabitType } from '../types/habits';
import { SchedulePicker } from './SchedulePicker';

interface HabitEditorProps {
  habit: HabitDefinition;
  onSave: (updates: Omit<Partial<HabitDefinition>, 'id' | 'type'>) => Promise<void>;
  onCancel: () => void;
  onArchive: () => Promise<void>;
}

export function HabitEditor({ habit, onSave, onCancel, onArchive }: HabitEditorProps) {
  const [name, setName] = useState(habit.name);
  const [type] = useState<HabitType>(habit.type); // immutable
  const [targetAtLeast, setTargetAtLeast] = useState(habit.targetAtLeast ?? 1);
  const [targetAtMost, setTargetAtMost] = useState(habit.targetAtMost ?? habit.targetAtLeast ?? 1);
  const [unit, setUnit] = useState(habit.unit ?? '');
  const [schedule, setSchedule] = useState<HabitSchedule>(habit.schedule ?? { type: 'daily' });
  const [allowSkipDays, setAllowSkipDays] = useState(Boolean(habit.allowSkipDays));
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    setSaving(true);
    try {
      await onSave({
        name: trimmedName,
        schedule,
        allowSkipDays,
        ...(type === 'numerical'
          ? {
              targetAtLeast,
              targetAtMost: Math.max(targetAtLeast, targetAtMost),
              unit: unit.trim() || undefined,
            }
          : {}),
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive() {
    setArchiving(true);
    try {
      await onArchive();
    } finally {
      setArchiving(false);
      setConfirmingArchive(false);
    }
  }

  const isArchived = Boolean(habit.archivedAt);

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xl"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onCancel}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${habit.name}`}
        className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-popover shadow-2xl"
        initial={{ opacity: 0, y: 18, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Edit Habit</p>
            <h2 className="truncate text-base font-bold text-foreground">{habit.name}</h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close editor"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex flex-col gap-4 px-4 py-4">
          {/* Name */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Habit name"
              className="h-10 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
            />
          </div>

          {/* Type badge (read-only) */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Type</span>
            <span className="flex items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2.5 py-1 text-[11px] font-bold text-foreground">
              {type === 'numerical' ? <Hash className="h-3 w-3" /> : <Check className="h-3 w-3" />}
              {type}
            </span>
            <span className="text-[10px] text-muted-foreground">(immutable)</span>
          </div>

          {/* Numerical targets + unit */}
          {type === 'numerical' && (
            <div className="rounded-xl border border-border/60 bg-background/35 p-3 flex flex-col gap-2.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Targets</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">At least</label>
                  <input
                    type="number"
                    min={0}
                    value={targetAtLeast}
                    onChange={(e) => setTargetAtLeast(Number(e.target.value))}
                    className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">At most</label>
                  <input
                    type="number"
                    min={0}
                    value={targetAtMost}
                    onChange={(e) => setTargetAtMost(Number(e.target.value))}
                    className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder='Unit label (e.g. "glasses", "pages", "km")'
                className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
              />
            </div>
          )}

          {/* Schedule */}
          <div className="rounded-xl border border-border/60 bg-background/35 p-3">
            <SchedulePicker schedule={schedule} onChange={setSchedule} />
          </div>

          {/* Allow skip days */}
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/60 bg-background/35 px-3 py-2.5">
            <div className="flex-1">
              <p className="text-sm font-semibold text-foreground">Allow skip days</p>
              <p className="text-[11px] font-semibold text-muted-foreground">Show a skip button when tracking</p>
            </div>
            <div
              role="checkbox"
              aria-checked={allowSkipDays}
              onClick={() => setAllowSkipDays(!allowSkipDays)}
              className={`h-5 w-5 cursor-pointer rounded border-2 flex items-center justify-center transition-colors ${
                allowSkipDays ? 'border-primary bg-primary' : 'border-border bg-transparent'
              }`}
            >
              {allowSkipDays && <Check className="h-3 w-3 text-primary-foreground" />}
            </div>
          </label>

          {/* Actions */}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="flex h-11 flex-1 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="flex h-11 w-24 items-center justify-center rounded-xl border border-border bg-background/45 text-sm font-bold text-muted-foreground transition-colors hover:text-foreground"
            >
              Cancel
            </button>
          </div>

          {/* Archive */}
          <div className="border-t border-border/40 pt-2">
            {!confirmingArchive ? (
              <button
                type="button"
                onClick={() => setConfirmingArchive(true)}
                className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-sm font-bold transition-colors ${
                  isArchived
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300'
                }`}
              >
                <Archive className="h-3.5 w-3.5" />
                {isArchived ? 'Unarchive' : 'Archive habit'}
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleArchive}
                  disabled={archiving}
                  className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm font-bold text-rose-600 transition-colors hover:bg-rose-500/15 disabled:opacity-45 dark:text-rose-300"
                >
                  <Archive className="h-3.5 w-3.5" />
                  {archiving ? 'Updating...' : isArchived ? 'Confirm unarchive' : 'Confirm archive'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingArchive(false)}
                  className="flex h-10 w-20 items-center justify-center rounded-xl border border-border bg-background/45 text-sm font-bold text-muted-foreground"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </form>
      </motion.div>
    </AnimatePresence>
  );
}
