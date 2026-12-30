import { useState, useEffect } from 'react';
import { X, Star, Loader2 } from 'lucide-react';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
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
    label: 'On track',
    color: 'text-amber-600 dark:text-amber-300',
    activeBg: 'bg-amber-500/15',
    activeBorder: 'border-amber-500',
  },
  {
    value: 'at-risk',
    label: 'At risk',
    color: 'text-red-500',
    activeBg: 'bg-red-500/15',
    activeBorder: 'border-red-500',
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

  async function handleSave() {
    const checkIns: CheckInEntry[] = goals.map((g) => ({
      goalId: g.id,
      goalTitle: g.title,
      health: selections[g.id] ?? 'on-track',
      notes: notes[g.id]?.trim() || undefined,
    }));
    await onSave(checkIns);
  }

  const today = new Date();
  const dayLabel = today.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <ResponsivePopup.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
    >
      <ResponsivePopup.Portal>
        <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
        <ResponsivePopup.Content
          popupLayout="stage"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (saving) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (saving) event.preventDefault();
          }}
          className="z-50 items-end p-0 sm:items-center sm:p-5"
        >
          <div className="ui-presence-surface app-popup-surface flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[hsl(var(--border))] bg-[hsl(var(--popover))] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
            {/* Header */}
            <ResponsivePopup.Header className="flex items-center justify-between border-b border-[hsl(var(--border))] px-5 pb-4 pt-5">
              <div>
                <ResponsivePopup.Title className="text-base font-semibold text-[hsl(var(--foreground))]">
                  Daily Checkup
                </ResponsivePopup.Title>
                <p className="mt-0.5 text-xs text-[hsl(var(--muted-foreground))]">
                  {dayLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[hsl(var(--muted-foreground))] transition-colors hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))] disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </ResponsivePopup.Header>

            {/* Goal list */}
            <ResponsivePopup.Body className="space-y-5 px-5 py-4">
              {goals.length === 0 ? (
                <p className="text-sm text-center text-[hsl(var(--muted-foreground))] py-8">
                  No active goals to check in on.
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
                        {goal.term === 'long' ? 'Long' : 'Short'}
                      </span>
                    </div>

                    {/* Health buttons */}
                    <div className="grid grid-cols-2 gap-1.5">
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
                              transition-colors duration-150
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
                      placeholder="Notes for tomorrow's intentions..."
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
            </ResponsivePopup.Body>

            {/* Footer */}
            <ResponsivePopup.Footer className="flex gap-2 border-t border-[hsl(var(--border))] px-5 pb-5 pt-3">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="flex-1 rounded-xl border border-[hsl(var(--border))] py-3 text-sm font-medium text-[hsl(var(--muted-foreground))] transition-colors hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || goals.length === 0}
                className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                Save Checkup
              </button>
            </ResponsivePopup.Footer>
          </div>
        </ResponsivePopup.Content>
      </ResponsivePopup.Portal>
    </ResponsivePopup.Root>
  );
}
