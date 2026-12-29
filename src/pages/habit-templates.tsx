import { useState } from 'react';
import { format } from 'date-fns';
import { CalendarDays, CopyPlus, LayoutTemplate, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useHabits } from '@/hooks/useHabits';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface HabitTemplatesPanelProps {
  dateId: string;
  embedded?: boolean;
}

type PendingAction =
  | { kind: 'apply-day'; template: ReturnType<typeof useHabits>['dayTemplates'][number]; dateLabel: string }
  | { kind: 'delete-day'; id: string; name: string }
  | { kind: 'delete-segment'; id: string; name: string };

export function HabitTemplatesPanel({ dateId: targetDate, embedded = false }: HabitTemplatesPanelProps) {
  const [dayTemplateName, setDayTemplateName] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const {
    segments, allDayHabits, segmentTemplates, dayTemplates, wishlistHabits,
    saveDayTemplate, saveSegmentTemplate, applySegmentTemplate, applyDayTemplate,
    deleteSegmentTemplate, deleteDayTemplate,
  } = useHabits(targetDate);

  async function handleSaveDay(event: React.FormEvent) {
    event.preventDefault();
    try {
      await saveDayTemplate(dayTemplateName);
      setDayTemplateName('');
      toast.success('Day template saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save day template');
    }
  }

  function requestApplyDay(template: typeof dayTemplates[number]) {
    const dateLabel = format(new Date(`${targetDate}T12:00:00`), 'EEEE, MMM d');
    setPendingAction({ kind: 'apply-day', template, dateLabel });
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    if (action.kind === 'apply-day') {
      try {
        await applyDayTemplate(action.template);
        toast.success(`Template applied to ${action.dateLabel}`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not apply day template');
      }
      return;
    }
    if (action.kind === 'delete-day') {
      try {
        await deleteDayTemplate(action.id);
        toast.success('Template deleted');
      } catch {
        toast.error('Could not delete template');
      }
      return;
    }
    try {
      await deleteSegmentTemplate(action.id);
      toast.success('Template deleted');
    } catch {
      toast.error('Could not delete template');
    }
  }

  return (
    <div id="schedule-templates" className="flex w-full flex-col gap-3 sm:gap-5">
      <div className="flex flex-col gap-2 sm:gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {!embedded && <p className="font-serif text-lg sm:text-xl font-semibold text-foreground">Reusable plans</p>}
          <p className="mt-1 max-w-2xl text-xs sm:text-sm text-muted-foreground">Templates are blueprints. They only become part of your habit history after you apply and track them.</p>
        </div>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">Selected day · {format(new Date(`${targetDate}T12:00:00`), 'MMM d')}</span>
      </div>

      <div className="grid gap-3 sm:gap-5 xl:grid-cols-2">
        <section className="rounded-xl sm:rounded-2xl border border-border/70 app-panel-fill p-3 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-serif text-lg font-semibold text-foreground">Day plans</h2>
              <p className="text-xs text-muted-foreground">Save and apply a complete daily rhythm.</p>
            </div>
          </div>
          <form onSubmit={handleSaveDay} className="mb-4 flex gap-2">
            <input
              value={dayTemplateName}
              onChange={(event) => setDayTemplateName(event.target.value)}
              placeholder="Name this day plan"
              className="h-10 min-w-0 flex-1 rounded-xl border border-border/70 bg-background/60 px-3 text-sm text-foreground placeholder:text-muted-foreground"
            />
            <button disabled={!dayTemplateName.trim()} className="rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-45">
              Save current day
            </button>
          </form>
          <p className="mb-3 text-[11px] tabular-nums text-muted-foreground">
            Current date has {segments.length} time blocks, {allDayHabits.length} all-day habits{wishlistHabits.length ? `, and ${wishlistHabits.length} wishlist items` : ''}.
          </p>
          <div className="divide-y divide-border/50 border-t border-border/50">
            {dayTemplates.map((template) => (
              <article key={template.id} className="py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-foreground">{template.name}</h3>
                    <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                      {template.segments.length} blocks · {(template.allDayHabits?.length ?? 0) + template.segments.reduce((count, segment) => count + segment.habits.length, 0)} habits
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingAction({ kind: 'delete-day', id: template.id, name: template.name })}
                    aria-label={`Delete ${template.name}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => requestApplyDay(template)}
                  className="mt-2.5 flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-primary/10 text-xs font-bold text-primary transition hover:bg-primary/15"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                  Apply to {format(new Date(`${targetDate}T12:00:00`), 'MMM d')}
                </button>
              </article>
            ))}
            {dayTemplates.length === 0 && (
              <p className="mt-2 rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                No day plans saved yet. Save the selected date above to create your first one.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-xl sm:rounded-2xl border border-border/70 app-panel-fill p-3 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <LayoutTemplate className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-serif text-lg font-semibold text-foreground">Time-block templates</h2>
              <p className="text-xs text-muted-foreground">Add one reusable block to the selected date.</p>
            </div>
          </div>
          <div className="mb-4 divide-y divide-border/50 border-y border-border/50">
            <p className="py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Save a block from {format(new Date(`${targetDate}T12:00:00`), 'MMM d')}
            </p>
            {segments.map((segment) => (
              <div key={segment.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate text-xs font-medium tabular-nums text-foreground">{segment.startTime} · {segment.name}</span>
                <button
                  type="button"
                  onClick={() => void saveSegmentTemplate(segment).then(() => toast.success('Block template saved')).catch(() => toast.error('Could not save block template'))}
                  className="rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-primary hover:bg-primary/10"
                >
                  Save template
                </button>
              </div>
            ))}
            {segments.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">No time blocks on this date to save.</p>
            )}
          </div>
          <div className="divide-y divide-border/50">
            {segmentTemplates.map((template) => (
              <article key={template.id} className="flex items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{template.name}</p>
                  <p className="mt-1 text-[10px] tabular-nums text-muted-foreground">{template.startTime}–{template.endTime} · {template.habits.length} habits</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void applySegmentTemplate(template).then(() => toast.success('Block added to selected date')).catch(() => toast.error('Could not apply block'))}
                    className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-[10px] font-bold text-primary hover:bg-primary/15"
                  >
                    Add block
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingAction({ kind: 'delete-segment', id: template.id, name: template.name })}
                    aria-label={`Delete ${template.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))}
            {segmentTemplates.length === 0 && (
              <p className="mt-2 rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">No time-block templates saved yet.</p>
            )}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => { if (!open) setPendingAction(null); }}
        title={
          pendingAction?.kind === 'apply-day'
            ? `Apply “${pendingAction.template.name}”?`
            : pendingAction
              ? `Delete “${pendingAction.name}”?`
              : ''
        }
        description={
          pendingAction?.kind === 'apply-day'
            ? `This replaces ${pendingAction.dateLabel}'s current habit plan.`
            : 'This template will be removed permanently.'
        }
        confirmLabel={pendingAction?.kind === 'apply-day' ? 'Apply plan' : 'Delete'}
        destructive={pendingAction?.kind !== 'apply-day'}
        onConfirm={executePendingAction}
      />
    </div>
  );
}
