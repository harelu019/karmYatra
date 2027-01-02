import { useEffect, useState } from 'react';
import { CalendarDays, CalendarRange, Repeat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { RecurrenceEditScope } from '@/types/tasks';

export type RepeatingSubtaskActionKind = 'add' | 'edit' | 'reorder' | 'delete';

interface SubtaskScopeDialogProps {
  open: boolean;
  action: RepeatingSubtaskActionKind;
  subtaskTitle?: string;
  parentTitle?: string;
  dateLabel?: string;
  busy?: boolean;
  onConfirm: (scope: RecurrenceEditScope) => void | Promise<void>;
  onCancel: () => void;
}

const ACTION_COPY: Record<RepeatingSubtaskActionKind, { title: string; confirmLabel: string; destructive?: boolean }> = {
  add: { title: 'Add subtask to repeating task', confirmLabel: 'Add subtask' },
  edit: { title: 'Apply subtask changes', confirmLabel: 'Save changes' },
  reorder: { title: 'Save subtask order', confirmLabel: 'Save order' },
  delete: { title: 'Delete repeating subtask', confirmLabel: 'Delete subtask', destructive: true },
};

const SCOPE_OPTIONS: ReadonlyArray<{
  value: RecurrenceEditScope;
  label: string;
  icon: typeof CalendarDays;
  description: (action: RepeatingSubtaskActionKind, dateLabel?: string) => string;
}> = [
  {
    value: 'occurrence',
    label: 'This day only',
    icon: CalendarDays,
    description: (action, dateLabel) => {
      const when = dateLabel ? `on ${dateLabel}` : 'on this day';
      if (action === 'add') return `Creates a one-off subtask only ${when}.`;
      if (action === 'delete') return `Removes this subtask only ${when}.`;
      if (action === 'reorder') return `Reorders subtasks only ${when}.`;
      return `Updates this subtask only ${when}.`;
    },
  },
  {
    value: 'future',
    label: 'This and future',
    icon: CalendarRange,
    description: (action, dateLabel) => {
      const when = dateLabel ? `from ${dateLabel} onward` : 'from this day onward';
      if (action === 'add') return `Adds this subtask ${when}; past days stay unchanged.`;
      if (action === 'delete') return `Stops repeating this subtask ${when}; past history stays intact.`;
      if (action === 'reorder') return `Applies this order ${when}; past days stay unchanged.`;
      return `Applies edits ${when}; past completed history stays intact.`;
    },
  },
  {
    value: 'series',
    label: 'All occurrences',
    icon: Repeat,
    description: (action) => {
      if (action === 'add') return 'Adds this subtask to the full repeat series.';
      if (action === 'delete') return 'Removes this repeating subtask from the series.';
      if (action === 'reorder') return 'Applies this subtask order to the full series.';
      return 'Updates this repeating subtask across the full series.';
    },
  },
];

// Reusable scope picker for add/edit/reorder/delete operations on repeating parent subtasks.
export function SubtaskScopeDialog({
  open,
  action,
  subtaskTitle,
  parentTitle,
  dateLabel,
  busy = false,
  onConfirm,
  onCancel,
}: SubtaskScopeDialogProps) {
  const [selected, setSelected] = useState<RecurrenceEditScope>('future');

  useEffect(() => {
    if (open) setSelected('future');
  }, [open, action, subtaskTitle]);

  const copy = ACTION_COPY[action];
  const subtitle = subtaskTitle
    ? parentTitle
      ? `“${subtaskTitle}” in repeating task “${parentTitle}”`
      : `“${subtaskTitle}”`
    : parentTitle
      ? `Repeating task “${parentTitle}”`
      : 'This task repeats on a schedule.';

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !busy) onCancel(); }}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription className="break-words">{subtitle}</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Choose which occurrences to update" className="space-y-2 py-1">
          {SCOPE_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = selected === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                onClick={() => setSelected(option.value)}
                className={`flex w-full items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-[background-color,border-color,transform] duration-150 active:scale-[0.99] focus-visible:outline-ring motion-reduce:transition-none ${
                  active
                    ? 'border-primary/60 bg-primary/10 text-foreground'
                    : 'border-border/60 bg-background/50 text-foreground/85 hover:bg-muted/60'
                }`}
              >
                <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-tight">{option.label}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                    {option.description(action, dateLabel)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={copy.destructive ? 'destructive' : 'default'}
            disabled={busy}
            onClick={() => void onConfirm(selected)}
          >
            {busy ? 'Applying…' : copy.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
