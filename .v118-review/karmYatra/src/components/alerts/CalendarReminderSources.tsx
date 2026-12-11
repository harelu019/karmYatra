import { useState } from 'react';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { calendarReminderIssue, type CalendarAlertSource } from '@/lib/alerts/sources/calendar';

/** Source subscriptions live in AppDataProviders, independently of calendar navigation. */
export function CalendarReminderSources() {
  const { calendar } = useCalendarIntegration();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<CalendarAlertSource | null>(null);
  const legacy = calendar.events.some(event => calendarReminderIssue(event));
  return <div className="space-y-3 rounded-xl border border-border p-4">
    <p className="text-sm font-medium">Calendar sources on this device</p>
    <p className="text-xs text-muted-foreground">Choose which calendars can remind you. Other calendar apps may send duplicate notifications. Timed events default to 10 minutes before; all-day events need an explicit local time in the event editor.</p>
    {([['manual', 'Manual events'], ['ics', 'Imported ICS calendars'], ['google', 'Google Calendar']] as const).map(([source, label]) => <label key={source} className="flex min-h-10 items-center justify-between gap-4 text-sm"><span>{label}</span><input type="checkbox" aria-label={`Enable ${label} reminders`} disabled={saving !== null || calendar.alertPreferencesLoading} checked={calendar.alertPreferences.sources[source]} onChange={event => {
      setSaving(source); setError(''); void calendar.setCalendarAlertSourceEnabled(source, event.target.checked).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not save this calendar choice.')).finally(() => setSaving(null));
    }} /></label>)}
    <p className="text-xs text-muted-foreground">Google Calendar reminders use the events cached on this device. Offline changes and cancellations arrive after the next successful sync.</p>
    {legacy && <p className="text-xs text-amber-700 dark:text-amber-300">Some older imported events need reimporting or resyncing before reminders can be scheduled. Their original times were not retained.</p>}
    {(error || calendar.alertPreferencesError) && <p role="alert" className="text-xs text-destructive">{error || calendar.alertPreferencesError}</p>}
  </div>;
}
