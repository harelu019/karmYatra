import * as React from 'react';
import { format } from 'date-fns';
import { CalendarClock, RefreshCw, Trash2, Upload } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useAuth } from '@/context/AuthContext';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { readTextDocumentFromUser } from '@/lib/platform/files';
import { startBackgroundActivity } from '@/lib/backgroundActivities';
import { getStartupProgress } from '@/lib/loadingCoordinator';
import { parseIcsCalendarOffMainThread } from '@/utils/icsImportClient';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function PluginsSettings() {
  const { user, isLocalWorkspace } = useAuth();
  const { calendar, googleCalendar } = useCalendarIntegration();
  const { isOnline } = useOnlineStatus();
  const [importingCalendar, setImportingCalendar] = React.useState(false);
  const [removingCalendarId, setRemovingCalendarId] = React.useState<string | null>(null);
  const [confirmingCalendarRemoval, setConfirmingCalendarRemoval] = React.useState<string | null>(null);
  const [confirmingGoogleDisconnect, setConfirmingGoogleDisconnect] = React.useState(false);
  const [importWarnings, setImportWarnings] = React.useState<string[]>([]);

  const importedCalendars = React.useMemo(() => {
    const calendars = new Map<string, { id: string; name: string; eventCount: number }>();
    for (const event of calendar.events) {
      if (event.source !== 'ics' || !event.sourceCalendarId) continue;
      const current = calendars.get(event.sourceCalendarId) ?? {
        id: event.sourceCalendarId,
        name: event.sourceCalendarName || 'Imported calendar',
        eventCount: 0,
      };
      current.eventCount += 1;
      calendars.set(event.sourceCalendarId, current);
    }
    return [...calendars.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [calendar.events]);

  const googleEventCount = calendar.events.filter((event) => event.source === 'google').length;
  const lastSyncedLabel = googleCalendar.connection?.lastSyncedAt && Number.isFinite(new Date(googleCalendar.connection.lastSyncedAt).getTime())
    ? format(new Date(googleCalendar.connection.lastSyncedAt), 'MMM d, h:mm a')
    : null;
  const googleSyncButtonLabel = googleCalendar.status === 'syncing'
    ? 'Syncing…'
    : !isOnline
      ? googleCalendar.connection ? 'Offline · cached' : 'Offline · connect online'
      : googleCalendar.connection
        ? googleCalendar.status === 'connected' ? 'Sync now' : 'Reconnect to sync'
        : 'Connect Google Calendar';

  const importCalendarFile = async () => {
    if (importingCalendar || calendar.loading) return;
    if (!user?.uid) {
      toast.error('Open a workspace before importing a calendar.');
      return;
    }
    setImportingCalendar(true);
    setImportWarnings([]);
    let activity: ReturnType<typeof startBackgroundActivity> | undefined;
    try {
      const file = await readTextDocumentFromUser('.ics,.ical,text/calendar,text/plain', { name: 'iCalendar file', extensions: ['ics', 'ical'] });
      if (!file) return;
      activity = startBackgroundActivity({ title: 'Importing calendar', detail: 'Reading calendar file.', workspaceKey: getStartupProgress().workspaceKey });
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      activity.update({ detail: 'Parsing calendar file in the background.' });
      const imported = await parseIcsCalendarOffMainThread(file.text, file.name);
      if (!imported.events.length) {
        throw new Error(imported.warnings.slice(0, 2).join(' ') || 'No usable events were found in this calendar file.');
      }

      activity.update({ detail: `Writing ${imported.events.length.toLocaleString()} events to this workspace.` });
      const result = await calendar.replaceImportedCalendar(imported.sourceId, imported.events, (progress) => {
        if (progress.stage === 'queued') {
          activity?.update({
            status: 'queued',
            detail: 'Saved on this device; cloud sync will continue in the background.',
          });
        } else {
          activity?.update({
            detail: 'Saving calendar changes.',
            progress: progress.total ? { current: progress.current, total: progress.total, unit: 'events' } : undefined,
          });
        }
      });
      setImportWarnings(imported.warnings);
      activity.complete(result.queuedForSync
        ? 'Saved on this device; cloud sync will continue in the background.'
        : `${imported.events.length.toLocaleString()} events saved.`);
      toast.success(`${imported.calendarName}: ${imported.events.length} event entries ${result.queuedForSync ? 'saved offline and queued to sync' : 'added to your calendar'}`);
      if (imported.skippedEvents) toast.warning(`${imported.skippedEvents} event${imported.skippedEvents === 1 ? ' was' : 's were'} skipped. Review the import notes below.`);
      if (result.removed) toast.info(`${result.removed} old event entr${result.removed === 1 ? 'y' : 'ies'} removed from the updated calendar snapshot.`);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      const message = code === 'unauthenticated' || code === 'permission-denied'
        ? 'Firebase could not authorize this calendar save. Reopen the correct workspace and try importing again.'
        : error instanceof Error ? error.message : 'The calendar could not be imported.';
      activity?.fail(message);
      toast.error(message);
    } finally {
      setImportingCalendar(false);
    }
  };

  const removeImportedCalendar = async (calendarId: string, calendarName: string) => {
    if (confirmingCalendarRemoval !== calendarId) {
      setConfirmingCalendarRemoval(calendarId);
      return;
    }
    setRemovingCalendarId(calendarId);
    try {
      const result = await calendar.removeImportedCalendar(calendarId);
      toast.success(`${calendarName} ${result.queuedForSync ? 'removal queued to sync' : 'removed'} (${result.count} event${result.count === 1 ? '' : 's'})`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The imported calendar could not be removed.');
    } finally {
      setRemovingCalendarId(null);
      setConfirmingCalendarRemoval(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="app-panel p-5">
        <div className="mb-4 flex items-start gap-3">
          <div className="app-glass-surface rounded-xl bg-muted/40 p-2 text-muted-foreground"><CalendarClock className="h-4 w-4" /></div>
          <div>
            <h4 className="text-sm font-semibold">Google Calendar</h4>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Read-only access to your primary calendar. Events appear in Schedule on their original dates and stay cached for offline viewing.</p>
          </div>
        </div>
        <div className="app-section">
          <p className="text-[11px] text-muted-foreground">Current workspace: <span className="font-medium text-foreground">{isLocalWorkspace ? 'On-device' : 'Signed-in account'}</span>. Google Calendar events and sync settings are stored only on this device, separately for each workspace. They are never uploaded to Firebase.</p>
          {googleCalendar.connection && <p className="mt-2 truncate text-xs text-foreground">Connected: {googleCalendar.connection.accountEmail}{lastSyncedLabel ? ` · Last synced ${lastSyncedLabel}` : ''} · {googleEventCount} cached event{googleEventCount === 1 ? '' : 's'}</p>}
          {googleCalendar.connection && googleCalendar.status === 'offline' && <p className="mt-2 text-[11px] text-muted-foreground">Offline. Cached events remain available; syncing resumes when online.</p>}
          {googleCalendar.connection && googleCalendar.status === 'needs-reconnect' && <p className="mt-2 text-[11px] text-muted-foreground">Reconnect to refresh this calendar after a restart or token expiry.</p>}
          {!googleCalendar.connection && googleCalendar.status !== 'syncing' && <p className="mt-2 text-[11px] text-muted-foreground">Connect a Google account to show its primary calendar.</p>}
          {calendar.googleCalendarCacheError && <p role="alert" className="mt-2 text-[11px] text-destructive">{calendar.googleCalendarCacheError}</p>}
          {googleCalendar.lastError && <p role="alert" className="mt-2 text-[11px] text-destructive">{googleCalendar.lastError}</p>}
          {googleCalendar.connection && <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="google-calendar-sync-frequency" className="text-xs text-muted-foreground">Auto-sync frequency</label>
            <Select
              value={String(googleCalendar.connection.autoSyncIntervalMinutes ?? 5)}
              onValueChange={(nextValue) => {
                void googleCalendar.setAutoSyncIntervalMinutes(Number(nextValue)).catch((error) => toast.error(error instanceof Error ? error.message : 'Sync frequency could not be saved.'));
              }}
            >
              <SelectTrigger id="google-calendar-sync-frequency" className="h-9 w-auto min-w-[160px] text-xs app-control" aria-label="Auto-sync frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Manual only</SelectItem>
                <SelectItem value="5">Every 5 minutes</SelectItem>
                <SelectItem value="15">Every 15 minutes</SelectItem>
                <SelectItem value="30">Every 30 minutes</SelectItem>
              </SelectContent>
            </Select>
          </div>}
          {googleCalendar.connection && <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">Automatic sync runs while karmyatra. is open and online. Google access tokens stay in memory; reconnect after a restart or when Google expires the token. Cached events remain available offline.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { void googleCalendar.syncNow(); }} disabled={googleCalendar.status === 'syncing' || !isOnline} className="app-button-secondary inline-flex h-9 items-center gap-2 px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60">
              <RefreshCw className={`h-3.5 w-3.5 ${googleCalendar.status === 'syncing' ? 'animate-spin' : ''}`} />{googleSyncButtonLabel}
            </button>
            {googleCalendar.connection && !confirmingGoogleDisconnect && <button type="button" onClick={() => setConfirmingGoogleDisconnect(true)} className="h-9 rounded-xl px-3 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">Disconnect</button>}
            {googleCalendar.connection && confirmingGoogleDisconnect && <>
              <span className="text-[11px] text-muted-foreground">Remove cached Google events?</span>
              <button type="button" onClick={() => setConfirmingGoogleDisconnect(false)} className="h-9 rounded-xl px-3 text-xs font-semibold hover:bg-muted">Keep</button>
              <button type="button" onClick={() => { void googleCalendar.disconnect().then(() => setConfirmingGoogleDisconnect(false)).catch((error) => toast.error(error instanceof Error ? error.message : 'Google Calendar could not be disconnected.')); }} className="h-9 rounded-xl px-3 text-xs font-semibold text-destructive hover:bg-destructive/10">Remove</button>
            </>}
          </div>
        </div>
      </section>

      <section className="app-panel p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h4 className="text-sm font-semibold">Import an iCalendar file</h4>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">Import .ics or .ical files, including exports from Google Calendar. Timed events and all-day events are placed on each date they cover.</p>
          </div>
          <button type="button" onClick={() => { void importCalendarFile(); }} disabled={importingCalendar || calendar.loading} className="app-button-secondary inline-flex h-9 shrink-0 items-center justify-center gap-2 px-3 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-60">
            <Upload className="h-3.5 w-3.5" />{importingCalendar ? 'Importing…' : calendar.loading ? 'Loading calendars…' : 'Choose .ics / .ical'}
          </button>
        </div>
        {importWarnings.length > 0 && <div role="status" className="mb-4 rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-[11px] leading-relaxed text-amber-100">
          <p className="mb-1 font-semibold">Import notes</p>
          <ul className="list-inside list-disc space-y-1">{importWarnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul>
        </div>}
        <div className="space-y-2">
          {importedCalendars.length ? importedCalendars.map((item) => <div key={item.id} className="app-row">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0"><p className="truncate text-xs font-semibold">{item.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.eventCount} event entr{item.eventCount === 1 ? 'y' : 'ies'}</p></div>
              <button type="button" onClick={() => { void removeImportedCalendar(item.id, item.name); }} disabled={removingCalendarId === item.id} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-60">
                <Trash2 className="h-3 w-3" />{removingCalendarId === item.id ? 'Removing…' : confirmingCalendarRemoval === item.id ? 'Confirm removal' : 'Remove'}
              </button>
            </div>
            {confirmingCalendarRemoval === item.id && <div className="mt-2 flex items-center justify-end gap-2 border-t border-border/50 pt-2 text-[10px]">
              <span className="mr-auto text-muted-foreground">Remove all events from this import?</span>
              <button type="button" onClick={() => setConfirmingCalendarRemoval(null)} className="rounded-md px-2 py-1 font-semibold hover:bg-muted">Keep</button>
              <button type="button" onClick={() => { void removeImportedCalendar(item.id, item.name); }} className="rounded-md bg-destructive/10 px-2 py-1 font-semibold text-destructive hover:bg-destructive/20">Remove</button>
            </div>}
          </div>) : <div className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center">
            <p className="text-xs text-muted-foreground">{calendar.loading ? 'Loading imported calendars…' : 'No iCalendar files imported yet.'}</p>
          </div>}
        </div>
      </section>
    </div>
  );
}
