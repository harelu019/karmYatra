import { DateField } from '@/components/ui/date-field';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
import { useState } from 'react';
import { Archive, Check, Hash, History, Timer, X } from 'lucide-react';
import type { HabitDefinition, HabitHistory, HabitSchedule, HabitTargetOperator, HabitType } from '../types/habits';
import { SchedulePicker } from './SchedulePicker';
import { getHabitBacklog } from '../utils/habitSchedule';
import { isSystemHabit } from '../utils/dayScheduleTiming';
import { HabitIconPicker } from './habits/HabitIcon';

interface HabitEditorProps {
  habit: HabitDefinition;
  /** Needed to compute the habit's current backlog value when the person picks "keep past, apply new target forward". */
  historyLogs?: HabitHistory;
  onSave: (updates: Omit<Partial<HabitDefinition>, 'id' | 'type'>) => Promise<void>;
  onCancel: () => void;
  onArchive: () => Promise<void>;
}

function todayId(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function HabitEditor({ habit, historyLogs, onSave, onCancel, onArchive }: HabitEditorProps) {
  const [name, setName] = useState(habit.name);
  const [type] = useState<HabitType>(habit.type); // immutable
  const [icon, setIcon] = useState(habit.icon ?? 'Sparkles');
  const [trackStreaks, setTrackStreaks] = useState(habit.trackStreaks !== false);
  const [expectedMinutes, setExpectedMinutes] = useState(habit.expectedMinutes?.toString() ?? '');
  const [notes, setNotes] = useState(habit.notes ?? '');
  const [showInHeader, setShowInHeader] = useState(Boolean(habit.showInHeader));
  const [targetOperator, setTargetOperator] = useState<HabitTargetOperator | 'between'>(
    habit.targetOperator ?? (habit.type === 'numerical' && habit.targetAtLeast !== undefined && habit.targetAtMost !== undefined ? 'between' : 'at_least'),
  );
  const [targetAtLeast, setTargetAtLeast] = useState(habit.targetAtLeast ?? 1);
  const [targetAtMost, setTargetAtMost] = useState(habit.targetAtMost ?? habit.targetAtLeast ?? 1);
  const [targetFocusMinutes, setTargetFocusMinutes] = useState(habit.targetFocusMinutes ?? 60);
  const [unit, setUnit] = useState(habit.unit ?? '');
  const [schedule, setSchedule] = useState<HabitSchedule>(habit.schedule ?? { type: 'daily' });
  const [allowSkipDays, setAllowSkipDays] = useState(Boolean(habit.allowSkipDays));
  const [backlogEnabled, setBacklogEnabled] = useState(Boolean(habit.backlogTracking?.enabled));
  const [backlogCountSkipped, setBacklogCountSkipped] = useState(Boolean(habit.backlogTracking?.countSkippedDays));
  const [backlogStartDate, setBacklogStartDate] = useState(habit.backlogTracking?.enabledSince ?? todayId());
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  // When min/max target changes on a habit that already has backlog tracking on,
  // we hold the pending save here and ask how to treat past backlog before committing.
  const [pendingTargetChange, setPendingTargetChange] = useState<{
    targetAtLeast: number;
    targetAtMost: number;
  } | null>(null);

  function buildUpdates(overrides?: { backlogTracking?: HabitDefinition['backlogTracking'] }) {
    const wasBacklogOn = Boolean(habit.backlogTracking?.enabled);
    const backlogTracking: HabitDefinition['backlogTracking'] = overrides?.backlogTracking ?? {
      enabled: backlogEnabled,
      enabledSince: backlogEnabled ? backlogStartDate || todayId() : undefined,
      countSkippedDays: backlogCountSkipped,
      baselineBacklog: wasBacklogOn ? habit.backlogTracking?.baselineBacklog : undefined,
      baselineDate: wasBacklogOn ? habit.backlogTracking?.baselineDate : undefined,
    };

    return {
      name: name.trim(),
      icon,
      schedule,
      allowSkipDays,
      trackStreaks,
      showInHeader,
      expectedMinutes: expectedMinutes ? Number(expectedMinutes) : undefined,
      notes: notes.trim() || undefined,
      ...(type === 'numerical'
        ? targetOperator === 'at_most'
          ? {
            targetAtLeast: undefined,
            targetAtMost,
            targetOperator: 'at_most' as const,
            unit: unit.trim() || undefined,
            backlogTracking: { enabled: false },
          }
          : targetOperator === 'between'
            ? {
              targetAtLeast,
              targetAtMost: Math.max(targetAtLeast, targetAtMost),
              targetOperator: undefined,
              unit: unit.trim() || undefined,
              backlogTracking,
            }
            : {
              targetAtLeast,
              targetAtMost: undefined,
              targetOperator: 'at_least' as const,
              unit: unit.trim() || undefined,
              backlogTracking,
            }
        : type === 'time_based'
          ? { targetFocusMinutes, targetOperator: targetOperator === 'at_most' ? 'at_most' as const : 'at_least' as const }
          : {}),
    };
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    // If backlog tracking is on and the target actually changed, ask how to treat
    // the backlog already accumulated under the old target before saving.
    const targetChanged =
      type === 'numerical' && targetOperator !== 'at_most' &&
      backlogEnabled &&
      habit.backlogTracking?.enabled &&
      (targetAtLeast !== (habit.targetAtLeast ?? 1) || Math.max(targetAtLeast, targetAtMost) !== (habit.targetAtMost ?? habit.targetAtLeast ?? 1));

    if (targetChanged) {
      setPendingTargetChange({ targetAtLeast, targetAtMost: Math.max(targetAtLeast, targetAtMost) });
      return;
    }

    setSaving(true);
    try {
      await onSave(buildUpdates());
    } finally {
      setSaving(false);
    }
  }

  async function resolveTargetChange(mode: 'recalculate' | 'keep_and_rebase') {
    if (!pendingTargetChange) return;
    setSaving(true);
    try {
      const backlogTracking: HabitDefinition['backlogTracking'] =
        mode === 'recalculate'
          ? {
              enabled: true,
              enabledSince: backlogStartDate || todayId(),
              countSkippedDays: backlogCountSkipped,
              // No baseline: full history from enabledSince recalculates under the new target automatically.
              baselineBacklog: undefined,
              baselineDate: undefined,
            }
          : {
              enabled: true,
              enabledSince: backlogStartDate || todayId(),
              countSkippedDays: backlogCountSkipped,
              // Freeze today's backlog (computed under the old target) as the baseline;
              // only days from today forward will use the new target.
              baselineBacklog: getHabitBacklog(habit, historyLogs ?? {}) ?? 0,
              baselineDate: todayId(),
            };

      await onSave(buildUpdates({ backlogTracking }));
      setPendingTargetChange(null);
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
    <>
      <ResponsivePopup.Root
        open
        onOpenChange={(open) => {
          if (!open && !pendingTargetChange) onCancel();
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-enter-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-label={`Edit ${habit.name}`}
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (pendingTargetChange) {
                event.preventDefault();
                setPendingTargetChange(null);
              }
            }}
            className="z-50 items-end p-0 sm:items-center sm:p-5"
          >
            <div className="ui-enter-surface app-popup-surface flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-border bg-popover pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[88dvh] sm:rounded-2xl sm:pb-0">
              <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                {/* Sticky Header */}
                <ResponsivePopup.Header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 bg-popover">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">Edit Habit</p>
                    <ResponsivePopup.Title className="truncate text-base font-bold text-foreground">{habit.name}</ResponsivePopup.Title>
                    {isSystemHabit(habit) && (
                      <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                        Built-in day-timing habit · Auto-logged · Archive only
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onCancel}
                    aria-label="Close editor"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </ResponsivePopup.Header>

                {/* Scrollable Middle Body */}
                <ResponsivePopup.Body className="px-4 py-4 space-y-4">
          {/* Name */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Habit name"
              className="ui-control h-10 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
            />
          </div>

          {/* Type badge (read-only) */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Type</span>
            <span className="flex items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2.5 py-1 text-[11px] font-bold text-foreground">
              {type === 'numerical' ? <Hash className="h-3 w-3" /> : type === 'time_based' ? <Timer className="h-3 w-3" /> : <Check className="h-3 w-3" />}
              {type === 'time_based' ? 'Focus time' : type}
            </span>
            <span className="text-[10px] text-muted-foreground">(immutable)</span>
          </div>

          <div className="app-glass-surface space-y-2 rounded-xl border border-border/60 bg-background/35 p-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Icon</p>
            <HabitIconPicker value={icon} onChange={setIcon} />
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="app-glass-surface flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/35 px-3 py-2.5">
              <span>
                <span className="block text-xs font-bold text-foreground">Track streaks</span>
                <span className="block text-[10px] text-muted-foreground">Include in streak calculations</span>
              </span>
              <input type="checkbox" checked={trackStreaks} onChange={(event) => setTrackStreaks(event.target.checked)} className="h-4 w-4 shrink-0 accent-primary" />
            </label>
            <label className="app-glass-surface flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/35 px-3 py-2.5">
              <span>
                <span className="block text-xs font-bold text-foreground">Show in site header</span>
                <span className="block text-[10px] text-muted-foreground">Add a quick edit shortcut</span>
              </span>
              <input type="checkbox" checked={showInHeader} onChange={(event) => setShowInHeader(event.target.checked)} className="h-4 w-4 shrink-0 accent-primary" />
            </label>
          </div>

          {/* Numerical targets + unit */}
          {type === 'numerical' && (
            <div className="app-glass-surface rounded-xl border border-border/60 bg-background/35 p-3 flex flex-col gap-2.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Targets</p>
              <select value={targetOperator} onChange={(event) => setTargetOperator(event.target.value as HabitTargetOperator | 'between')} className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary">
                <option value="at_least">At least</option>
                <option value="at_most">At most</option>
                <option value="between">Between</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                {targetOperator !== 'at_most' && <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">At least</label>
                  <input
                    type="number"
                    min={0}
                    value={targetAtLeast}
                    onChange={(e) => setTargetAtLeast(Number(e.target.value))}
                    className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>}
                {targetOperator !== 'at_least' && <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">At most</label>
                  <input
                    type="number"
                    min={0}
                    value={targetAtMost}
                    onChange={(e) => setTargetAtMost(Number(e.target.value))}
                    className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>}
              </div>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder='Unit label (e.g. "glasses", "pages", "km")'
                className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary placeholder:text-muted-foreground"
              />

              {/* Backlog tracking is only meaningful for a minimum target. */}
              {targetOperator !== 'at_most' && <div className="app-glass-surface flex flex-col gap-2 rounded-lg border border-border/50 bg-background/40 p-2.5">
                <label className="flex cursor-pointer items-center gap-3">
                  <div className="flex-1">
                    <p className="text-xs font-bold text-foreground">Backlog tracking</p>
                    <p className="text-[10px] font-semibold text-muted-foreground">
                      Carry forward missed units as a running deficit
                    </p>
                  </div>
                  <div
                    role="checkbox"
                    aria-checked={backlogEnabled}
                    onClick={() => setBacklogEnabled(!backlogEnabled)}
                    className={`h-5 w-5 shrink-0 cursor-pointer rounded border-2 flex items-center justify-center ui-control ${
                      backlogEnabled ? 'border-primary bg-primary' : 'border-border bg-transparent'
                    }`}
                  >
                    {backlogEnabled && <Check className="h-3 w-3 text-primary-foreground" />}
                  </div>
                </label>

                {backlogEnabled && (
                  <div className="flex flex-col gap-1.5 border-t border-border/40 pt-2">
                    <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      Start counting from
                    </label>
                    <DateField
                      value={backlogStartDate}
                      max={todayId()}
                      onChange={(e) => setBacklogStartDate(e.target.value)}
                      className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                )}

                {backlogEnabled && (
                  <label className="flex cursor-pointer items-center gap-3 border-t border-border/40 pt-2">
                    <div className="flex-1">
                      <p className="text-[11px] font-semibold text-foreground">Count skipped days</p>
                      <p className="text-[10px] text-muted-foreground">
                        Skipped days still add to backlog instead of being excused
                      </p>
                    </div>
                    <div
                      role="checkbox"
                      aria-checked={backlogCountSkipped}
                      onClick={() => setBacklogCountSkipped(!backlogCountSkipped)}
                      className={`h-4 w-4 shrink-0 cursor-pointer rounded border-2 flex items-center justify-center ui-control ${
                        backlogCountSkipped ? 'border-primary bg-primary' : 'border-border bg-transparent'
                      }`}
                    >
                      {backlogCountSkipped && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                    </div>
                  </label>
                )}
              </div>}
            </div>
          )}

          {type === 'time_based' && (
            <div className="app-glass-surface rounded-xl border border-border/60 bg-background/35 p-3">
              <label className="mb-2 block text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Focus-time target</label>
              <div className="grid grid-cols-[1fr_1.4fr] gap-2">
                <select value={targetOperator} onChange={(event) => setTargetOperator(event.target.value as HabitTargetOperator)} className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary">
                  <option value="at_least">At least</option>
                  <option value="at_most">At most</option>
                </select>
                <input type="number" min={1} step={5} value={targetFocusMinutes} onChange={(event) => setTargetFocusMinutes(Number(event.target.value))} className="ui-control h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary" aria-label="Target minutes" />
              </div>
            </div>
          )}

          {/* Schedule */}
          <div className="app-glass-surface rounded-xl border border-border/60 bg-background/35 p-3">
            <SchedulePicker schedule={schedule} onChange={setSchedule} />
          </div>

          {/* Allow skip days */}
<div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <label className="grid content-start gap-1.5 text-xs font-medium">Expected minutes
                <input type="number" min={1} max={1440} step={1} placeholder="Optional" value={expectedMinutes}
                  onChange={event => setExpectedMinutes(event.target.value)} className="h-9 min-w-0 rounded-xl border border-border bg-background/60 px-3 text-sm" />
                <span className="text-[11px] font-normal text-muted-foreground">Focus asks about completion at 90%.</span>
              </label>
              <label className="grid gap-1.5 text-xs font-medium">Habit notes
                <textarea rows={2} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)}
                  placeholder="Instructions or a reminder…" className="min-w-0 resize-y rounded-xl border border-border bg-background/60 px-3 py-2 text-sm" />
              </label>
            </div>
                      <label className="app-glass-surface flex cursor-pointer items-center gap-3 rounded-xl border border-border/60 bg-background/35 px-3 py-2.5">
            <div className="flex-1">
              <p className="text-sm font-semibold text-foreground">Allow skip days</p>
              <p className="text-[11px] font-semibold text-muted-foreground">Show a skip button when tracking</p>
            </div>
            <div
              role="checkbox"
              aria-checked={allowSkipDays}
              onClick={() => setAllowSkipDays(!allowSkipDays)}
              className={`h-5 w-5 cursor-pointer rounded border-2 flex items-center justify-center ui-control ${
                allowSkipDays ? 'border-primary bg-primary' : 'border-border bg-transparent'
              }`}
            >
              {allowSkipDays && <Check className="h-3 w-3 text-primary-foreground" />}
            </div>
          </label>

                </ResponsivePopup.Body>

                {/* Sticky Footer */}
                <ResponsivePopup.Footer className="border-t border-border/50 px-4 py-3 bg-popover/95 flex flex-col gap-2">
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="flex h-11 flex-1 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground shadow-md shadow-primary/20 ui-control hover:bg-primary/95 disabled:opacity-45"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="flex h-11 w-24 items-center justify-center rounded-xl border border-border bg-background/45 text-sm font-bold text-muted-foreground ui-control hover:text-foreground"
              >
                Cancel
              </button>
            </div>

            {/* Archive button */}
            {!confirmingArchive ? (
              <button
                type="button"
                onClick={() => setConfirmingArchive(true)}
                className={`flex h-9 w-full items-center justify-center gap-2 rounded-xl border text-xs font-bold ui-control ${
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
                  className="flex h-9 flex-1 items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-bold text-rose-600 ui-control hover:bg-rose-500/15 disabled:opacity-45 dark:text-rose-300"
                >
                  <Archive className="h-3.5 w-3.5" />
                  {archiving ? 'Updating...' : isArchived ? 'Confirm unarchive' : 'Confirm archive'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingArchive(false)}
                  className="flex h-9 w-20 items-center justify-center rounded-xl border border-border bg-background/45 text-xs font-bold text-muted-foreground"
                >
                  Cancel
                </button>
              </div>
            )}
                </ResponsivePopup.Footer>
              </form>
            </div>
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>

      <ResponsivePopup.Root
        open={Boolean(pendingTargetChange)}
        onOpenChange={(open) => {
          if (!open && !saving) setPendingTargetChange(null);
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-[60] bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            role="alertdialog"
            aria-label="Choose how to apply the new target to existing backlog"
            aria-describedby={undefined}
            className="z-[60] p-3 sm:p-5"
          >
            <div className="ui-presence-surface app-popup-surface my-auto w-full max-w-sm rounded-2xl border border-border bg-popover p-4 shadow-2xl">
              <div className="mb-3 flex items-center gap-2">
                <History className="h-4 w-4 text-primary" />
                <ResponsivePopup.Title className="text-sm font-bold text-foreground">Target changed — update backlog?</ResponsivePopup.Title>
              </div>
              <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
                You changed the min/max target for this habit while backlog tracking is on.
                How should past backlog be handled?
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => resolveTargetChange('recalculate')}
                  className="flex flex-col items-start gap-0.5 rounded-xl border border-border bg-background/45 px-3 py-2.5 text-left ui-control hover:bg-muted disabled:opacity-45"
                >
                  <span className="text-xs font-bold text-foreground">Recalculate from the start</span>
                  <span className="text-[10px] text-muted-foreground">
                    Re-walk the whole history as if the new target always applied
                  </span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => resolveTargetChange('keep_and_rebase')}
                  className="flex flex-col items-start gap-0.5 rounded-xl border border-border bg-background/45 px-3 py-2.5 text-left ui-control hover:bg-muted disabled:opacity-45"
                >
                  <span className="text-xs font-bold text-foreground">Keep past backlog as-is</span>
                  <span className="text-[10px] text-muted-foreground">
                    Freeze today's backlog and apply the new target only going forward
                  </span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPendingTargetChange(null)}
                  className="flex h-9 items-center justify-center rounded-xl border border-border text-xs font-bold text-muted-foreground ui-control hover:text-foreground disabled:opacity-45"
                >
                  Cancel
                </button>
              </div>
            </div>
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>
    </>
  );
}
