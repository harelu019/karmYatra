import { useEffect, useState } from 'react';
import { CalendarClock, Trash2, X } from 'lucide-react';
import { CalendarEvent, NewCalendarEvent } from '@/hooks/useCalendarEvents';

interface Props {
  open: boolean;
  initial: NewCalendarEvent;
  event?: CalendarEvent | null;
  onClose: () => void;
  onSave: (value: NewCalendarEvent) => Promise<void>;
  onDelete?: () => Promise<void>;
}

export function EventEditor({ open, initial, event, onClose, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState<NewCalendarEvent>(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setDraft(event ?? initial); }, [open, event, initial]);
  if (!open) return null;
  const field = 'h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none';
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <form role="dialog" aria-modal="true" aria-label={event ? 'Edit event' : 'Add event'} onSubmit={async (e) => { e.preventDefault(); if (!draft.title.trim() || draft.endTime <= draft.startTime) return; setSaving(true); try { await onSave({ ...draft, title: draft.title.trim() }); onClose(); } catch { /* Keep the editor open so the user can retry. */ } finally { setSaving(false); } }} className="w-full max-w-lg space-y-4 rounded-3xl border border-sky-400/25 bg-card p-5 shadow-2xl sm:p-6">
      <div className="flex items-center gap-3"><div className="rounded-xl bg-sky-400/15 p-2 text-sky-400"><CalendarClock className="h-5 w-5" /></div><div className="flex-1"><h2 className="font-serif text-xl font-semibold">{event ? 'Event details' : 'Make room for an event'}</h2><p className="text-xs text-muted-foreground">A place on your calendar for a commitment.</p></div><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 hover:bg-muted"><X className="h-4 w-4" /></button></div>
      <label className="block space-y-1 text-xs font-semibold text-muted-foreground">Title<input required autoFocus className={field} value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="Meeting, appointment, event…" /></label>
      <div className="grid grid-cols-3 gap-2"><label className="space-y-1 text-xs font-semibold text-muted-foreground">Day<input required type="date" className={field} value={draft.dateId} onChange={(e) => setDraft((d) => ({ ...d, dateId: e.target.value }))} /></label><label className="space-y-1 text-xs font-semibold text-muted-foreground">Starts<input required type="time" className={field} value={draft.startTime} onChange={(e) => setDraft((d) => ({ ...d, startTime: e.target.value }))} /></label><label className="space-y-1 text-xs font-semibold text-muted-foreground">Ends<input required type="time" className={field} value={draft.endTime} onChange={(e) => setDraft((d) => ({ ...d, endTime: e.target.value }))} /></label></div>
      {draft.endTime <= draft.startTime && <p className="text-xs text-rose-400">End time must be after start time.</p>}
      <label className="block space-y-1 text-xs font-semibold text-muted-foreground">Notes<textarea rows={3} className={`${field} h-auto py-2`} value={draft.notes ?? ''} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} placeholder="Location or anything to remember" /></label>
      <div className="flex items-center justify-between gap-2">{event && onDelete ? <button type="button" onClick={async () => { setSaving(true); try { await onDelete(); onClose(); } catch { /* Keep the editor open so the user can retry. */ } finally { setSaving(false); } }} className="flex items-center gap-1 rounded-xl px-3 py-2 text-xs text-rose-400 hover:bg-rose-400/10"><Trash2 className="h-3.5 w-3.5" />Delete</button> : <span />}<button disabled={saving || !draft.title.trim() || draft.endTime <= draft.startTime} type="submit" className="rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : event ? 'Save event' : 'Add event'}</button></div>
    </form>
  </div>;
}
