import * as React from 'react';
import type { FocusSession } from '@/types/focus';
import { useTasks } from '@/hooks/useTasks';
import { toLocalDateId } from '@/utils/localDate';
import { toast } from '@/lib/toast';

export function FocusNotesHistory({ sessions, editSession }: {
  sessions: FocusSession[];
  editSession: (id: string, edits: Partial<FocusSession>) => Promise<void>;
}) {
  const { addTask } = useTasks();
  const [date, setDate] = React.useState('');
  const [busy, setBusy] = React.useState<Record<string, string>>({});
  const [added, setAdded] = React.useState<Set<string>>(() => new Set());
  // A synchronous guard prevents a double click before React renders the disabled state.
  const busySessions = React.useRef(new Set<string>());
  const run = async (sessionId: string, row: string, action: () => Promise<void>) => {
    if (busySessions.current.has(sessionId)) return;
    busySessions.current.add(sessionId);
    setBusy(current => ({ ...current, [sessionId]: row }));
    try { await action(); }
    catch { toast.error('Could not complete that action. Please try again.'); }
    finally {
      busySessions.current.delete(sessionId);
      setBusy(current => { const next = { ...current }; delete next[sessionId]; return next; });
    }
  };
  const visible = sessions.filter(item => (item.notes?.trim() || item.distractions?.length) && (!date || toLocalDateId(new Date(item.startedAt)) === date));
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-serif text-2xl font-semibold">Notes & distractions</h2><label className="flex items-center gap-2 text-xs text-muted-foreground">Date <input type="date" value={date} onChange={event => setDate(event.target.value)} className="rounded-lg border border-border bg-card px-2 py-1.5" /></label></div>
    {visible.map(item => {
      const row = (text: string, key: string, remove: () => Promise<void>) => {
        const rowId = `${item.id}:${key}`;
        const isBusy = Boolean(busy[item.id]);
        return <div key={rowId} className="flex items-start gap-3 border-t border-border/50 py-2 text-sm">
          <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{text}</p>
          <button type="button" disabled={isBusy || added.has(rowId)} onClick={() => void run(item.id, rowId, async () => {
            const created = await addTask({ title: text.trim(), dateId: 'inbox', segmentId: '', segmentName: '', isInbox: true });
            if (!created) throw new Error('Task was not created');
            setAdded(current => new Set(current).add(rowId));
          })} className="text-xs text-primary disabled:opacity-50">{busy[item.id] === rowId ? 'Saving…' : added.has(rowId) ? 'Added' : 'Add as task'}</button>
          <button type="button" disabled={isBusy} onClick={() => void run(item.id, `${rowId}:delete`, remove)} className="text-xs text-muted-foreground hover:text-destructive disabled:opacity-50">{busy[item.id] === `${rowId}:delete` ? 'Deleting…' : 'Delete'}</button>
        </div>;
      };
      return <article key={item.id} className="rounded-2xl border border-border bg-card/50 p-4">
        <p className="mb-3 text-xs text-muted-foreground">{new Date(item.startedAt).toLocaleString()} {item.taskTitle ? `· ${item.taskTitle}` : ''}</p>
        {item.notes?.trim() && row(item.notes, 'note', () => editSession(item.id, { notes: '' }))}
        {item.distractions?.map((thought, index) => row(thought, `distraction:${index}:${thought}`, () => editSession(item.id, { distractions: item.distractions?.filter((_, i) => i !== index) })))}
      </article>;
    })}
    {!visible.length && <p className="text-sm text-muted-foreground">No saved notes or distractions for this date.</p>}
  </>;
}
