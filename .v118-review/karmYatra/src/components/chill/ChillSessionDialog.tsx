import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useState, type CSSProperties } from 'react';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Check, Coffee, Star, Trash2, X } from 'lucide-react';
import { useChillSessions } from '@/hooks/useChillSessions';
import { makeChillRecord } from '@/utils/chillTime';
import { formatDurationSeconds } from '@/utils/focusTime';
import type { ChillSession } from '@/types/chill';

export function localDateTime(value: string) {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 19);
}

function BreakDateTime({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [date = '', time = ''] = value.split('T');
  const fieldClass = 'h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground tabular-nums transition-colors focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary';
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

export function ChillSessionDialog({ session, onClose, anchorElement }: { session: ChillSession | null; onClose: () => void; anchorElement?: HTMLElement | null }) {
  const renderedSession = useExitRetainedValue(session);
  return renderedSession ? <ChillSessionDialogContent key={renderedSession.id} session={renderedSession} open={Boolean(session)} onClose={onClose} anchorElement={anchorElement} /> : null;
}

function ChillSessionDialogContent({ session, open, onClose, anchorElement }: { session: ChillSession; open: boolean; onClose: () => void; anchorElement?: HTMLElement | null }) {
  const { save, remove } = useChillSessions();
  const [start, setStart] = useState(localDateTime(session.startedAt));
  const [end, setEnd] = useState(localDateTime(session.endedAt));
  const [notes, setNotes] = useState(session.notes);
  const [rating, setRating] = useState<number | undefined>(session.rating);
  const [ratingNote] = useState(session.ratingNote ?? '');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const previewStart = Date.parse(start === localDateTime(session.startedAt) ? session.startedAt : start);
  const previewEnd = Date.parse(end === localDateTime(session.endedAt) ? session.endedAt : end);
  const derivedSeconds = Number.isFinite(previewStart) && Number.isFinite(previewEnd) && previewEnd > previewStart
    ? Math.floor((previewEnd - previewStart) / 1000)
    : 0;
  const derivedLabel = derivedSeconds < 60 ? `${derivedSeconds}s` : formatDurationSeconds(derivedSeconds);
  const plannedSeconds = session.plannedDurationSeconds;
  const overtimeSeconds = typeof plannedSeconds === 'number' && derivedSeconds > plannedSeconds
    ? derivedSeconds - plannedSeconds
    : 0;

  const saveEdits = () => {
    // Preserve the original instant, including the offset during the repeated DST hour.
    const startAt = Date.parse(start === localDateTime(session.startedAt) ? session.startedAt : start);
    const endAt = Date.parse(end === localDateTime(session.endedAt) ? session.endedAt : end);
    const edited = makeChillRecord(
      session.id, startAt, endAt, session.source, notes, session.mode, rating, ratingNote.trim() || notes, session.plannedDurationSeconds,
    );
    if (!edited || endAt > Date.now()) { setError('Enter a start and end in the past, at least one second apart.'); return; }
    try { save(edited); onClose(); }
    catch { setError('Could not save this session on this device. Please try again.'); }
  };

  const subtitle = session.id.startsWith('cycle_break_')
    ? 'Recorded between focus phases'
    : session.source === 'untracked'
      ? 'Assigned from untracked time'
      : 'Recorded with the Break timer';

  return (
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen && !deleting) onClose(); }}>
      <DialogContent
        contextual
        hideClose
        anchorElement={anchorElement}
        style={{ '--contextual-max-width': '480px' } as CSSProperties}
        className="flex max-h-[calc(100dvh-2rem)] w-[min(94vw,480px)] flex-col overflow-hidden rounded-2xl border border-border/80 p-0 shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-500/12 text-teal-600 dark:bg-teal-400/15 dark:text-teal-300">
              <Coffee className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold leading-tight text-foreground">Break session</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</DialogDescription>
            </div>
          </div>
          <DialogClose
            aria-label="Close break session dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </DialogClose>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-xs">
            <span className="text-muted-foreground">Total break</span>
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span className="font-semibold text-foreground">{derivedLabel}</span>
              {typeof plannedSeconds === 'number' && (
                <>
                  <span aria-hidden="true" className="text-muted-foreground/50">·</span>
                  <span className="text-teal-700 dark:text-teal-300">
                    Planned {plannedSeconds < 60 ? `${plannedSeconds}s` : formatDurationSeconds(plannedSeconds)}
                  </span>
                </>
              )}
              {overtimeSeconds > 0 && (
                <>
                  <span aria-hidden="true" className="text-muted-foreground/50">·</span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    +{overtimeSeconds < 60 ? `${overtimeSeconds}s` : formatDurationSeconds(overtimeSeconds)} overtime
                  </span>
                </>
              )}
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
                  aria-label={`${val} star`}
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
                {rating ? `${rating}/5 stars` : 'Not rated'}
              </span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <BreakDateTime value={start} onChange={setStart} label="Start" />
            <BreakDateTime value={end} onChange={setEnd} label="End" />
          </div>

          <label className="block space-y-1.5">
            <span className="block text-xs font-medium text-muted-foreground">Session notes &amp; remarks</span>
            <textarea
              rows={3}
              maxLength={5000}
              value={notes}
              onChange={event => setNotes(event.target.value)}
              placeholder="Insights, mindful reflections, or what to pick up next…"
              className="w-full resize-none rounded-xl border border-border/80 bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors"
            />
          </label>

          {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{error}</p>}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-6 py-4">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-destructive">Delete?</span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try { await remove(session.id); onClose(); }
                  catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not delete this session.'); }
                  finally { setDeleting(false); }
                }}
              >
                Delete session
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={deleting} onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete
            </button>
          )}

          <div className="flex items-center gap-2 ml-auto">
            <Button variant="outline" size="sm" disabled={deleting} onClick={onClose} className="rounded-xl">
              Cancel
            </Button>
            <Button size="sm" disabled={deleting} onClick={saveEdits} className="gap-1.5 rounded-xl">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Save
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
