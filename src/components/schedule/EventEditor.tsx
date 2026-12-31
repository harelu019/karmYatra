import { scheduleColors, validScheduleColor } from './calendarColors';
import {AlertControl} from '@/components/alerts/AlertControl';
import { DateField } from '@/components/ui/date-field';
import { useEffect, useRef, useState } from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { CalendarClock, Trash2, X } from 'lucide-react';
import type { CalendarEvent, NewCalendarEvent } from '@/hooks/useCalendarEvents';
import type { Goal } from '@/types/goals';
import { normalizeEventInput } from '@/utils/goalCalendar';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { calendarOccurrenceKey, calendarReminderIssue, type CalendarReminderOverride } from '@/lib/alerts/sources/calendar';

interface Props {
  open: boolean; initial: NewCalendarEvent; event?: CalendarEvent | null; goals?: Goal[];
  onClose: () => void; onSave: (value: NewCalendarEvent) => Promise<void>; onDelete?: () => Promise<void>;
}
/** Events remain calendar events in every view; daily blocks use SegmentModal. */
export function EventEditor({ open, initial, event, goals = [], onClose, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState<NewCalendarEvent>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { calendar } = useCalendarIntegration();
  const [reminder, setReminder] = useState<CalendarReminderOverride | null>(null);
  const busy = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const readOnly = event?.source === 'google' || event?.source === 'ics';
  // A parent re-render must never replace text while an event is being edited.
  const seed = useRef({ initial, event, overrides: calendar.alertPreferences.overrides });
  seed.current = { initial, event, overrides: calendar.alertPreferences.overrides };
  const eventId = event?.id;
  useEffect(() => {
    if (open) { setDraft(seed.current.event ?? seed.current.initial); setError(''); setConfirmDelete(false);
      setReminder(seed.current.event ? seed.current.overrides[calendarOccurrenceKey(seed.current.event)] ?? null : null); }
  }, [open, eventId]);
  const save = async () => {
    if (busy.current || calendar.alertPreferencesLoading) return;
    setError('');
    try {
      if (reminder?.enabled && draft.isAllDay && !reminder.allDayTime) throw new Error('Choose a local reminder time for this all-day event.');
      busy.current = true; setSaving(true);
      if (readOnly && event) await calendar.setEventReminder(event, reminder);
      else await onSave({ ...normalizeEventInput(draft), reminderOverride: reminder });
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save this event. Your changes are still here.'); }
    finally { busy.current = false; setSaving(false); }
  };
  const remove = async () => {
    if (!onDelete || busy.current || readOnly) return;
    busy.current = true; setSaving(true); setError('');
    try { await onDelete(); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete this event. Please retry.'); }
    finally { busy.current = false; setSaving(false); }
  };
  const field = 'kc-field';
  return <Dialog.Root open={open} onOpenChange={next => { if (!next && !busy.current) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="kc-dialog-shade fixed inset-0 z-[220] bg-[var(--app-scrim-bg)]" />
    <Dialog.Content popupLayout="stage" aria-describedby="kc-event-description" className="kc-modal-frame fixed inset-0 z-[221] flex items-center justify-center overflow-y-auto overscroll-contain p-3 outline-none sm:p-5" onPointerDown={event => { if (event.target === event.currentTarget && !busy.current) onClose(); }}
      onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={e => { e.preventDefault(); if (opener.current?.isConnected) opener.current.focus({ preventScroll: true }); }}
      onEscapeKeyDown={e => { if (busy.current) e.preventDefault(); }} onPointerDownOutside={e => { if (busy.current) e.preventDefault(); }}>
      <div className="app-popup-surface kc-small-dialog my-auto flex max-h-[90dvh] w-[min(94vw,560px)] flex-col overflow-hidden rounded-3xl border border-border shadow-2xl">
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={e => { e.preventDefault(); void save(); }}>
        <Dialog.Header className="flex shrink-0 items-center gap-3 border-b border-border/60 p-5 sm:p-6">
          <div className="rounded-xl bg-amber-500/10 p-2 text-amber-600 dark:text-amber-300"><CalendarClock className="h-5 w-5" /></div><div className="flex-1"><Dialog.Title className="font-serif text-xl font-semibold">{event ? 'Event details' : 'New event'}</Dialog.Title><Dialog.Description id="kc-event-description" className="mt-1 text-xs text-muted-foreground">{readOnly ? event?.source === 'google' ? 'From Google Calendar. Edit this event in Google Calendar.' : 'From an imported calendar. Reimport the source to update event details.' : 'Set the date, time and optional reminder.'}</Dialog.Description></div><Dialog.Close disabled={saving} aria-label="Close event" className="kc-icon-button"><X className="h-4 w-4" /></Dialog.Close>
        </Dialog.Header>
        <Dialog.Body className="space-y-4 p-5 sm:p-6">
        <fieldset disabled={saving || readOnly} className="space-y-4 disabled:opacity-70">
          <label className="kc-label">Title<input required maxLength={240} className={field} value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} placeholder="What would you like to remember?" /></label>
          <div className="grid grid-cols-[1fr_auto] items-end gap-3"><label className="kc-label">Day<DateField required min="1000-01-01" max="9998-12-31" className={field} value={draft.dateId} onChange={e => setDraft(d => ({ ...d, dateId: e.target.value }))} /></label><label className="flex min-h-10 items-center gap-2 text-xs font-medium"><input type="checkbox" checked={draft.isAllDay === true} onChange={e => setDraft(d => ({ ...d, isAllDay: e.target.checked }))} />All day</label></div>
          {!draft.isAllDay && <div className="responsive-popup-two-column gap-3"><label className="kc-label">Starts<input type="time" required className={field} value={draft.startTime} onChange={e => setDraft(d => ({ ...d, startTime: e.target.value }))} /></label><label className="kc-label">Ends<input type="time" required={draft.endTime !== '24:00'} disabled={draft.endTime === '24:00'} className={field} value={draft.endTime === '24:00' ? '00:00' : draft.endTime} onChange={e => setDraft(d => ({ ...d, endTime: e.target.value }))} /></label></div>}
          {!draft.isAllDay && <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={draft.endTime === '24:00'} onChange={event => setDraft(current => ({
              ...current, endTime: event.target.checked ? '24:00' : '23:59',
            }))} /> Ends at midnight
          </label>}
          <fieldset className="rounded-xl border border-border bg-muted/15 p-3">
            <legend className="px-1 text-xs font-semibold">Calendar color</legend>
            <div className="flex flex-wrap gap-2">
              {[{ name: 'Default', value: '' }, ...scheduleColors,
                ...(validScheduleColor(draft.color) && !scheduleColors.some(item => item.value === draft.color)
                  ? [{ name: 'Saved color', value: draft.color! }] : [])].map(color => (
                <label key={color.value} className="relative flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring has-[:checked]:border-primary has-[:checked]:bg-primary/10 motion-reduce:transition-none">
                  <input className="sr-only" type="radio" name="schedule-event-color" value={color.value}
                    checked={(draft.color ?? '') === color.value} onChange={() => setDraft(current => ({ ...current, color: color.value }))} />
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-foreground/20 bg-primary"
                    style={color.value ? { backgroundColor: color.value } : undefined} />{color.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="kc-label">Notes<textarea rows={3} maxLength={8000} className={`${field} h-auto py-3`} value={draft.notes ?? ''} onChange={e => setDraft(d => ({ ...d, notes: e.target.value }))} placeholder="Location or anything to remember…" /></label>
          {goals.length > 0 && <div><p className="kc-eyebrow mb-2">Linked goals · optional</p><div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">{goals.filter(goal => goal.status === 'active' || draft.goalIds?.includes(goal.id)).map(goal => <label key={goal.id} className="flex max-w-full items-center gap-2 rounded-full border border-border px-3 py-2 text-xs"><input type="checkbox" checked={draft.goalIds?.includes(goal.id) ?? false} onChange={e => setDraft(d => ({ ...d, goalIds: e.target.checked ? [...(d.goalIds ?? []), goal.id] : (d.goalIds ?? []).filter(id => id !== goal.id) }))} /><span className="truncate">{goal.title}</span></label>)}</div></div>}
        </fieldset>
        <fieldset disabled={saving || calendar.alertPreferencesLoading} className="space-y-3 rounded-2xl border border-border bg-muted/25 p-4">
          <legend className="px-1 text-sm font-medium">karmyatra. reminder</legend>
          <p className="text-xs text-muted-foreground">{readOnly ? 'Saved on this device. This does not change the source calendar.' : 'Reminder choices stay on this device and survive calendar refreshes.'}</p>
          {!calendar.alertPreferences.sources[event?.source ?? 'manual'] && <p className="text-xs text-muted-foreground">Enable {event?.source === 'google' ? 'Google' : event?.source === 'ics' ? 'ICS' : 'manual'} calendar reminders in Audio &amp; Alerts to receive this reminder.</p>}
          {event && calendarReminderIssue(event) && <p className="text-xs text-amber-700 dark:text-amber-300">{calendarReminderIssue(event)}</p>}
          <label className="kc-label">Reminder<select className={field} value={reminder === null ? 'default' : reminder.enabled ? 'custom' : 'off'} onChange={e => setReminder(e.target.value === 'default' ? null : { enabled: e.target.value === 'custom', minutesBefore: reminder?.minutesBefore ?? 10, ...(reminder?.allDayTime ? { allDayTime: reminder.allDayTime } : {}) })}>
            <option value="default">Use source default · timed events 10 min before</option><option value="custom">Custom reminder</option><option value="off">Off for this occurrence</option>
          </select></label>
          {reminder?.enabled && <div className="grid grid-cols-2 gap-3"><label className="kc-label">Minutes before<input className={field} type="number" min={0} max={40320} required value={reminder.minutesBefore} onChange={e => setReminder(value => value ? { ...value, minutesBefore: Number(e.target.value) } : value)} /></label>
            {draft.isAllDay && <label className="kc-label">Local reminder time<input type="time" required className={field} value={reminder.allDayTime ?? ''} onChange={e => setReminder(value => value ? { ...value, allDayTime: e.target.value } : value)} /></label>}</div>}
          {reminder?.enabled && <AlertControl category="calendar" label="This event alert" override={reminder.alertPolicy} onOverrideChange={alertPolicy => setReminder(previous => previous ? {...previous,alertPolicy} : previous)} />}
          {draft.isAllDay && !reminder?.enabled && <p className="text-xs text-muted-foreground">All-day events are silent until you choose Custom reminder and a local reminder time.</p>}
        </fieldset>
        </Dialog.Body>
        <Dialog.Footer className="flex shrink-0 flex-wrap justify-between gap-3 border-t border-border p-5 sm:p-6">
          {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
          {!readOnly && event && onDelete ? confirmDelete ? <span className="flex items-center gap-2 text-xs"><button type="button" disabled={saving} className="text-destructive underline" onClick={() => void remove()}>Delete this event</button><button type="button" onClick={() => setConfirmDelete(false)}>Keep it</button></span> : <button type="button" disabled={saving} onClick={() => setConfirmDelete(true)} className="flex items-center gap-1 text-xs text-destructive"><Trash2 className="h-3.5 w-3.5" />Delete</button> : <span />}
          <button disabled={saving || calendar.alertPreferencesLoading || !draft.title.trim()} type="submit" className="kc-primary">{saving ? 'Saving…' : readOnly ? 'Save reminder' : event ? 'Save changes' : 'Add event'}</button>
        </Dialog.Footer>
      </form>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
