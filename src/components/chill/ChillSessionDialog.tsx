import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useChillSessions } from '@/hooks/useChillSessions';
import { makeChillRecord } from '@/utils/chillTime';
import type { ChillSession } from '@/types/chill';

export function localDateTime(value: string) {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 19);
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
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveEdits = () => {
    // Preserve the original instant, including the offset during the repeated DST hour.
    const startAt = Date.parse(start === localDateTime(session.startedAt) ? session.startedAt : start);
    const endAt = Date.parse(end === localDateTime(session.endedAt) ? session.endedAt : end);
    const edited = makeChillRecord(session.id, startAt, endAt, session.source, notes, session.mode);
    if (!edited || endAt > Date.now()) { setError('Enter a start and end in the past, at least one second apart.'); return; }
    try { save(edited); onClose(); }
    catch { setError('Could not save this session on this device. Please try again.'); }
  };

  return <Dialog open={open} onOpenChange={open => { if (!open && !deleting) onClose(); }}>
    <DialogContent anchorElement={anchorElement}>
      <DialogHeader><DialogTitle>Break session</DialogTitle>
        <DialogDescription>{session.id.startsWith('cycle_break_') ? 'Recorded between focus phases' : session.source === 'untracked' ? 'Assigned from untracked time' : 'Recorded with the Break timer'}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Start<Input type="datetime-local" step="1" value={start} onChange={event => setStart(event.target.value)} /></label>
        <label className="grid gap-1 text-sm">End<Input type="datetime-local" step="1" value={end} onChange={event => setEnd(event.target.value)} /></label>
      </div>
      <label className="grid gap-1 text-sm">Notes<textarea rows={4} maxLength={5000} value={notes} onChange={event => setNotes(event.target.value)} className="rounded-lg border border-input bg-background p-2" /></label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {confirmDelete && <p role="status" className="text-sm text-muted-foreground">Delete this session and its notes?</p>}
      <DialogFooter>
        <Button variant={confirmDelete ? 'destructive' : 'ghost'} disabled={deleting} onClick={async () => {
          if (!confirmDelete) { setConfirmDelete(true); return; }
          setDeleting(true);
          try { await remove(session.id); onClose(); }
          catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not delete this session.'); }
          finally { setDeleting(false); }
        }}>{confirmDelete ? 'Delete session' : 'Delete'}</Button>
        <Button variant="outline" disabled={deleting} onClick={onClose}>Cancel</Button>
        <Button disabled={deleting} onClick={saveEdits}>Save</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
