import * as React from 'react';
import { Check, Star, Timer, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useCategories } from '@/hooks/useCategories';
import { useTasks } from '@/hooks/useTasks';
import { toast } from '@/lib/toast';
import { FocusSession } from '@/types/focus';
import { resolveCategoryReference } from '@/utils/categoryResolution';
import { formatDurationSeconds } from '@/utils/focusTime';

interface EditSessionModalProps {
  session: FocusSession | null;
  onClose: () => void;
  onSave: (sessionId: string, edits: Partial<FocusSession>) => Promise<void>;
  onDelete: (sessionId: string) => Promise<void>;
  anchorElement?: HTMLElement | null;
}

function toLocalDateTimeInput(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 19);
}

function SessionDateTime({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const [date = '', time = ''] = value.split('T');
  const fieldClass =
    'h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground tabular-nums transition-colors focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary';

  return (
    <div role="group" aria-label={label} className="space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <DateField
        aria-label={`${label} date`}
        value={date}
        onChange={(event) => onChange(`${event.target.value}T${time}`)}
        className={fieldClass}
        required
      />
      <input
        type="time"
        step="1"
        aria-label={`${label} time`}
        value={time}
        onChange={(event) => onChange(`${date}T${event.target.value}`)}
        className={fieldClass}
        required
      />
    </div>
  );
}

const RATING_LABELS: Record<number, string> = {
  1: 'Struggled',
  2: 'Distracted',
  3: 'Moderate',
  4: 'Strong focus',
  5: 'Peak flow',
};

export function EditSessionModal({
  session,
  onClose,
  onSave,
  onDelete,
  anchorElement,
}: EditSessionModalProps) {
  const renderedSession = useExitRetainedValue(session);
  return renderedSession ? (
    <EditSessionDialogContent
      key={renderedSession.id}
      session={renderedSession}
      open={Boolean(session)}
      onClose={onClose}
      onSave={onSave}
      onDelete={onDelete}
      anchorElement={anchorElement}
    />
  ) : null;
}

function EditSessionDialogContent({
  session,
  open,
  onClose,
  onSave,
  onDelete,
  anchorElement,
}: {
  session: FocusSession;
  open: boolean;
  onClose: () => void;
  onSave: (sessionId: string, edits: Partial<FocusSession>) => Promise<void>;
  onDelete: (sessionId: string) => Promise<void>;
  anchorElement?: HTMLElement | null;
}) {
  const { allTasks } = useTasks();
  const { categories, allCategories } = useCategories();

  const initialResolved = React.useMemo(
    () => resolveCategoryReference(session, allCategories),
    [session, allCategories],
  );

  const [startedAt, setStartedAt] = React.useState(() => toLocalDateTimeInput(session.startedAt));
  const [endedAt, setEndedAt] = React.useState(() => toLocalDateTimeInput(session.endedAt));
  const [selectedCategoryId, setSelectedCategoryId] = React.useState<string>(() => initialResolved.categoryId ?? '');
  const [taskId, setTaskId] = React.useState<string>(session.taskId || '');
  const [rating, setRating] = React.useState<number | undefined>(
    typeof session.rating === 'number' && session.rating >= 1 && session.rating <= 5 ? session.rating : undefined,
  );
  const [notes, setNotes] = React.useState<string>(session.notes || session.ratingNote || '');
  const [submitting, setSubmitting] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    setStartedAt(toLocalDateTimeInput(session.startedAt));
    setEndedAt(toLocalDateTimeInput(session.endedAt));
    setSelectedCategoryId(resolveCategoryReference(session, allCategories).categoryId ?? '');
    setTaskId(session.taskId || '');
    setRating(
      typeof session.rating === 'number' && session.rating >= 1 && session.rating <= 5
        ? session.rating
        : undefined,
    );
    setNotes(session.notes || session.ratingNote || '');
    setConfirmDelete(false);
    setError('');
  }, [session, allCategories]);

  const oldStart = Date.parse(session.startedAt);
  const oldEnd = Date.parse(session.endedAt);
  const previewStart = startedAt === toLocalDateTimeInput(session.startedAt) ? oldStart : Date.parse(startedAt);
  const previewEnd = endedAt === toLocalDateTimeInput(session.endedAt) ? oldEnd : Date.parse(endedAt);
  const changedTime = previewStart !== oldStart || previewEnd !== oldEnd;
  const scale = oldEnd > oldStart ? (previewEnd - previewStart) / (oldEnd - oldStart) : 1;
  const derivedSeconds =
    Number.isFinite(previewStart) && Number.isFinite(previewEnd) && previewEnd > previewStart
      ? Math.max(
          1,
          changedTime
            ? Math.round(
                session.activeIntervals?.length && Number.isFinite(scale)
                  ? session.durationSeconds * scale
                  : (previewEnd - previewStart) / 1000,
              )
            : session.durationSeconds,
        )
      : 0;
  const derivedLabel = derivedSeconds < 60 ? `${derivedSeconds}s` : formatDurationSeconds(derivedSeconds);

  const modeLabel =
    session.mode === 'ultradian'
      ? 'Ultradian sprint'
      : session.mode === 'flow'
        ? 'Flow state'
        : 'Pomodoro focus';
  const subtitle = session.isManual ? `${modeLabel} · Added manually` : `${modeLabel} · Recorded focus`;

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!Number.isFinite(previewStart) || !Number.isFinite(previewEnd) || previewEnd <= previewStart) {
      setError('End time must be at least one second after start time.');
      return;
    }
    setSubmitting(true);
    try {
      const linked = allTasks.find((t) => t.id === taskId);
      const trimmedNotes = notes.trim();
      const chosenCategory = allCategories.find((c) => c.id === selectedCategoryId) ?? null;
      await onSave(session.id, {
        startedAt: new Date(previewStart).toISOString(),
        endedAt: new Date(previewEnd).toISOString(),
        durationSeconds: derivedSeconds,
        ...(changedTime && session.activeIntervals?.length && Number.isFinite(scale)
          ? {
              activeIntervals: session.activeIntervals.map((interval) => ({
                start: previewStart + (interval.start - oldStart) * scale,
                end: previewStart + (interval.end - oldStart) * scale,
              })),
            }
          : {}),
        categoryId: chosenCategory?.id ?? null,
        subject: chosenCategory?.name ?? null,
        taskId: linked ? linked.id : null,
        taskTitle: linked ? linked.title : null,
        rating: rating ?? undefined,
        notes: trimmedNotes,
        ratingNote: trimmedNotes || undefined,
      });
      toast.success('Focus session updated');
      onClose();
    } catch (err: unknown) {
      console.error('[EditSessionModal] Error updating session:', err);
      const msg = err instanceof Error ? err.message : 'Failed to update session';
      setError(msg);
      toast.error(`Failed to update session: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError('');
    try {
      await onDelete(session.id);
      toast.success('Session deleted');
      onClose();
    } catch (err: unknown) {
      console.error('[EditSessionModal] Error deleting session:', err);
      const msg = err instanceof Error ? err.message : 'Failed to delete session';
      setError(msg);
      toast.error(`Failed to delete session: ${msg}`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !submitting && !deleting) onClose(); }}>
      <DialogContent
        contextual
        hideClose
        anchorElement={anchorElement}
        style={{ '--contextual-max-width': '500px' } as React.CSSProperties}
        className="flex max-h-[calc(100dvh-2rem)] w-[min(94vw,500px)] flex-col overflow-hidden rounded-2xl border border-border/80 p-0 shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Timer className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold leading-tight text-foreground">Focus session</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-xs text-muted-foreground">
                {subtitle}
              </DialogDescription>
            </div>
          </div>
          <DialogClose
            aria-label="Close focus session dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </DialogClose>
        </header>

        <form onSubmit={(e) => void handleSave(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-xs">
              <span className="text-muted-foreground">Total focus</span>
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span className="font-semibold text-foreground">{derivedLabel}</span>
                <span aria-hidden="true" className="text-muted-foreground/50">·</span>
                <span className="inline-flex items-center gap-1.5 font-sans text-muted-foreground">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: initialResolved.color }} />
                  {initialResolved.displayLabel}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">Quality rating</span>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRating(rating === val ? undefined : val)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl transition-transform hover:scale-105 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`${val} star${val > 1 ? 's' : ''}`}
                    aria-pressed={rating === val}
                  >
                    <Star
                      className={`h-5 w-5 transition-colors ${
                        typeof rating === 'number' && rating >= val
                          ? 'fill-amber-400 text-amber-500 dark:fill-amber-400 dark:text-amber-400'
                          : 'text-muted-foreground/35 hover:text-muted-foreground/70'
                      }`}
                    />
                  </button>
                ))}
                <span className="ml-2 text-xs font-medium text-muted-foreground tabular-nums">
                  {rating ? `${rating}/5 · ${RATING_LABELS[rating]}` : 'Not rated'}
                </span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <SessionDateTime value={startedAt} onChange={setStartedAt} label="Start" />
              <SessionDateTime value={endedAt} onChange={setEndedAt} label="End" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-muted-foreground">Focus category</span>
                <select
                  value={selectedCategoryId}
                  onChange={(event) => setSelectedCategoryId(event.target.value)}
                  className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  {initialResolved.kind === 'archived' && initialResolved.categoryId && !categories.some((c) => c.id === initialResolved.categoryId) && (
                    <option value={initialResolved.categoryId}>
                      {initialResolved.displayLabel}
                    </option>
                  )}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-muted-foreground">Linked task</span>
                <select
                  value={taskId}
                  onChange={(event) => setTaskId(event.target.value)}
                  className="h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors"
                >
                  <option value="">None (Unlinked)</option>
                  {allTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                {Boolean(session.taskAttributions?.length) && (
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Time is split across {session.taskAttributions?.length} tasks. Changing this replaces that split.
                  </p>
                )}
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">Session notes &amp; remarks</span>
              <textarea
                rows={3}
                maxLength={5000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="What moved forward, friction noticed, or next pick-up point…"
                className="w-full resize-none rounded-xl border border-border/80 bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors"
              />
            </label>

            {error && (
              <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-6 py-4">
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-destructive">Delete?</span>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleting || submitting}
                  onClick={() => void handleDelete()}
                >
                  Delete session
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={deleting || submitting}
                  onClick={() => setConfirmDelete(false)}
                >
                  Keep
                </Button>
              </div>
            ) : (
              <button
                type="button"
                disabled={deleting || submitting}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete
              </button>
            )}

            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deleting || submitting}
                onClick={onClose}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={deleting || submitting}
                className="gap-1.5 rounded-xl"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Save
              </Button>
            </div>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
