import { validScheduleColor } from '@/components/schedule/calendarColors';
import { normalizeEventInput } from '@/utils/goalCalendar';
import { applyDeviceGoogleCalendarSync, clearDeviceGoogleCalendar, readGoogleCalendarCache, setDeviceGoogleCalendarInterval, subscribeGoogleCalendarCache, type GoogleCalendarCache } from '@/lib/storage/googleCalendarCache';
import { migrateLegacyGoogleCalendar } from '@/lib/storage/googleCalendarMigration';
import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, getDoc, getDocs, query, where, setDoc, updateDoc, writeBatch } from '@/lib/dataStore';
import { useAuth } from '@/context/AuthContext';
import { auth, db } from '@/lib/firebase';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import type { ImportedCalendarEvent } from '@/utils/icsImport';
import type { GoogleCalendarEventInput, GoogleCalendarSyncIntervalMinutes, GoogleCalendarTombstones } from '@/utils/googleCalendar';
import { emptyCalendarAlertPreferences, type CalendarAlertSource, type CalendarOccurrenceMetadata, type CalendarReminderOverride } from '@/lib/alerts/sources/calendar';
import { readCalendarAlertPreferences, setCalendarAlertSourceEnabled as saveCalendarAlertSource, setCalendarEventReminder, subscribeCalendarAlertPreferences } from '@/lib/storage/calendarAlertPreferences';
import { reportNonFatal } from '@/lib/diagnostics';

export interface CalendarEvent extends CalendarOccurrenceMetadata {
  id: string;
  title: string;
  dateId: string;
  startTime: string;
  endTime: string;
  notes?: string;
  color?: string;
  createdAt: string;
  source?: 'manual' | 'ics' | 'google';
  sourceCalendarId?: string;
  sourceCalendarName?: string;
  sourceEventUid?: string;
  sourceOccurrenceId?: string;
  isAllDay?: boolean;
  /** Free calendar entries provide context without reserving focus time. */
  availability?: 'free' | 'busy';
  goalIds?: string[];
}

export interface GoogleCalendarConnection {
  accountEmail: string;
  sourceCalendarId: string;
  syncToken?: string;
  /** Refresh pre-availability caches once before resuming incremental sync. */
  availabilityVersion?: 1;
  connectedAt: string;
  lastSyncedAt?: string;
  /** 0 means manual only; existing connections default to five minutes. */
  autoSyncIntervalMinutes?: GoogleCalendarSyncIntervalMinutes;
}

export type NewCalendarEvent = Omit<CalendarEvent, 'id' | 'createdAt'> & { reminderOverride?: CalendarReminderOverride | null };

const IMPORT_BATCH_SIZE = 400;

export interface CalendarWriteProgress {
  stage: 'writing' | 'queued';
  current: number;
  total: number;
}

export function useCalendarEvents() {
  const { user } = useAuth();
  const uid = user?.uid;
  const [nativeEvents, setNativeEvents] = useState<CalendarEvent[]>([]);
  const [legacyEvents, setLegacyEvents] = useState<CalendarEvent[]>([]);
  const [deviceCache, setDeviceCache] = useState<GoogleCalendarCache | null>(null);
  const [loading, setLoading] = useState(true);
  const [eventError, setEventError] = useState('');
  const [cacheReadError, setCacheReadError] = useState('');
  const [cacheMigrationError, setCacheMigrationError] = useState('');
  const [eventScope, setEventScope] = useState(uid);
  const [savedAlertPreferences, setAlertPreferences] = useState(emptyCalendarAlertPreferences);
  const [alertPreferencesScope, setAlertPreferencesScope] = useState(uid);
  const [alertPreferencesLoading, setAlertPreferencesLoading] = useState(true);
  const alertPreferences = alertPreferencesScope === uid ? savedAlertPreferences : emptyCalendarAlertPreferences();
  const [alertPreferencesError, setAlertPreferencesError] = useState('');
  const googleCalendarCacheError = cacheReadError || cacheMigrationError;
  const googleCalendarConnection = deviceCache?.connection ?? null;
  const events = eventScope === uid ? [...new Map([...legacyEvents, ...nativeEvents, ...(deviceCache?.events ?? [])].map(event => [event.id, event])).values()] : [];
  const currentEvents = useRef<CalendarEvent[]>([]);
  currentEvents.current = events;

  useEffect(() => {
    setAlertPreferences(emptyCalendarAlertPreferences()); setAlertPreferencesScope(uid); setAlertPreferencesError(''); setAlertPreferencesLoading(true);
    if (!uid) { setAlertPreferencesLoading(false); return; }
    let active = true, request = 0;
    const refresh = async () => {
      const ticket = ++request;
      try { const preferences = await readCalendarAlertPreferences(uid); if (active && ticket === request) { setAlertPreferences(preferences); setAlertPreferencesError(''); } }
      catch { if (active) setAlertPreferencesError('Calendar reminder settings could not be read on this device.'); }
      finally { if (active && ticket === request) setAlertPreferencesLoading(false); }
    };
    const unsubscribe = subscribeCalendarAlertPreferences(uid, () => { void refresh(); });
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus); void refresh();
    return () => { active = false; unsubscribe(); window.removeEventListener('focus', onFocus); };
  }, [uid]);
  const setCalendarAlertSourceEnabled = useCallback(async (source: CalendarAlertSource, enabled: boolean) => {
    if (!uid) throw new Error('Open a workspace before changing reminders.');
    await saveCalendarAlertSource(uid, source, enabled);
  }, [uid]);
  const setEventReminder = useCallback(async (event: CalendarEvent, reminder: CalendarReminderOverride | null) => {
    if (!uid) throw new Error('Open a workspace before changing reminders.');
    await setCalendarEventReminder(uid, event, reminder);
  }, [uid]);

  useEffect(() => {
    setEventScope(uid); setEventError(''); setNativeEvents([]); setLegacyEvents([]); setDeviceCache(null); setCacheReadError(''); setCacheMigrationError('');
    if (!uid) { setLoading(false); return; }
    let active = true, reading = 0, migrating = false;
    setLoading(true);
    const refresh = async () => {
      const request = ++reading;
      try { const cache = await readGoogleCalendarCache(uid); if (active && request === reading) { setDeviceCache(cache); setCacheReadError(''); } }
      catch { if (active) setCacheReadError('Google Calendar could not open its cache on this device.'); }
    };
    const unsubscribeLocal = subscribeGoogleCalendarCache(uid, () => { void refresh(); });
    void refresh();
    const refreshOnFocus = () => { void refresh(); };
    window.addEventListener('focus', refreshOnFocus);
    // The live cloud query can never read Google cache documents, including old copies.
    const unsubscribeEvents = onSnapshot(query(collection(db, 'users', uid, 'calendarEvents'), where('source', 'in', ['manual', 'ics'])), snapshot => {
      if (active) { setNativeEvents(snapshot.docs.map(item => ({ ...item.data(), id: item.id } as CalendarEvent))); setEventError(''); setLoading(false); }
    }, () => { if (active) { setLoading(false); setEventError('Calendar events could not refresh. Saved events are still shown.'); } });
    const migrate = async () => {
      if (migrating || !active) return;
      migrating = true;
      try {
        await migrateLegacyGoogleCalendar(uid, {
          read: async () => {
            const [snapshot, connection] = await Promise.all([
              getDocs(collection(db, 'users', uid, 'calendarEvents')),
              getDoc(doc(db, 'users', uid, 'calendarConnections', 'google')),
            ]);
            const old = snapshot.docs.map(item => ({ ...item.data(), id: item.id } as CalendarEvent));
            if (active) setLegacyEvents(old.filter(event => !event.source));
            return { events: old, connection: connection.exists() ? connection.data() as GoogleCalendarConnection : null, authoritative: !snapshot.metadata.fromCache && !connection.metadata.fromCache };
          },
          finish: async (old, hadConnection) => {
            const operations = old.filter(event => event.source === 'google' || !event.source);
            for (let start = 0; start < operations.length; start += IMPORT_BATCH_SIZE) {
              const batch = writeBatch(db);
              for (const event of operations.slice(start, start + IMPORT_BATCH_SIZE)) {
                const ref = doc(db, 'users', uid, 'calendarEvents', event.id);
                if (event.source === 'google') batch.delete(ref);
                else batch.update(ref, { source: 'manual' });
              }
              await batch.commit();
            }
            if (hadConnection) await deleteDoc(doc(db, 'users', uid, 'calendarConnections', 'google'));
          },
        });
        if (active) { setCacheMigrationError(''); setLegacyEvents([]); }
      } catch (error) { if (active) setCacheMigrationError(error instanceof Error ? error.message : 'Older calendar copies could not be moved to this device.'); }
      finally { migrating = false; if (active) setLoading(false); }
    };
    void migrate();
    window.addEventListener('online', migrate);
    return () => { active = false; unsubscribeEvents(); unsubscribeLocal(); window.removeEventListener('online', migrate); window.removeEventListener('focus', refreshOnFocus); };
  }, [uid]);

  const getWritableUid = (message: string) => {
    if (!uid) throw new Error(message);
    if (uid !== LOCAL_WORKSPACE_UID && auth.currentUser?.uid !== uid) {
      throw new Error('Your Firebase account session is not ready for calendar changes. Reopen the correct workspace and try again.');
    }
    return uid;
  };

  const addEvent = async (input: NewCalendarEvent) => {
    const workspaceUid = getWritableUid('Open a workspace before adding an event');
    if (input.source === 'google') throw new Error('Use the device cache for Google Calendar events.');
    const { reminderOverride, ...fields } = input;
    const value = { ...normalizeEventInput(fields), color: validScheduleColor(fields.color) ?? '', source: input.source === 'ics' ? 'ics' as const : 'manual' as const, createdAt: new Date().toISOString() };
    const reference = doc(collection(db, 'users', workspaceUid, 'calendarEvents'));
    // Save choices against the reserved ID before publishing the event. Until
    // the event exists these choices cannot arm anything, and a failed local
    // write cannot accidentally expose the source default instead of Off.
    if (reminderOverride !== undefined) await setCalendarEventReminder(workspaceUid, { ...value, id: reference.id }, reminderOverride);
    await setDoc(reference, value);
  };
  const editEvent = async (id: string, changes: Partial<NewCalendarEvent>) => {
    const workspaceUid = getWritableUid('Open a workspace before editing an event');
    if (changes.source === 'google' || currentEvents.current.find(event => event.id === id)?.source === 'google') throw new Error('Google Calendar events are read-only. Edit them in Google Calendar.');
    const previous = currentEvents.current.find(event => event.id === id);
    if (!previous) throw new Error('This event is no longer available. Reopen the calendar.');
    if (previous.source === 'ics') throw new Error('Imported calendar events are read-only.');
    const value = normalizeEventInput({ ...previous, ...changes });
    await updateDoc(doc(db, 'users', workspaceUid, 'calendarEvents', id), {
      title: value.title, dateId: value.dateId, startTime: value.startTime, endTime: value.endTime,
      notes: value.notes, color: validScheduleColor(value.color) ?? '', isAllDay: value.isAllDay === true, goalIds: value.goalIds,
    });
    if (changes.reminderOverride !== undefined) await setCalendarEventReminder(workspaceUid, previous, changes.reminderOverride);
  };
  const placeEvent = async (id: string, expected: Pick<CalendarEvent, 'dateId' | 'startTime' | 'endTime' | 'isAllDay'>,
    placement: Pick<CalendarEvent, 'dateId' | 'startTime' | 'endTime' | 'isAllDay'>) => {
    const workspaceUid = getWritableUid('Open a workspace before editing an event');
    const current = currentEvents.current.find(event => event.id === id);
    if (!current || (current.source && current.source !== 'manual')) throw new Error('This event is unavailable for editing.');
    if (current.dateId !== expected.dateId || current.startTime !== expected.startTime ||
      current.endTime !== expected.endTime || Boolean(current.isAllDay) !== Boolean(expected.isAllDay)) {
      throw new Error('This event moved while you were editing. Try again from its new time.');
    }
    const { dateId, startTime, endTime, isAllDay } = normalizeEventInput({ ...current, ...placement });
    await updateDoc(doc(db, 'users', workspaceUid, 'calendarEvents', id), { dateId, startTime, endTime, isAllDay: Boolean(isAllDay) });
  };

  const removeEvent = async (id: string) => {
    const workspaceUid = getWritableUid('Open a workspace before deleting an event');
    if (currentEvents.current.find(event => event.id === id)?.source === 'google') throw new Error('Google Calendar events are read-only. Remove them in Google Calendar.');
    await deleteDoc(doc(db, 'users', workspaceUid, 'calendarEvents', id));
  };

  const commitWrites = async (
    writes: Array<{ kind: 'set'; id: string; data: Record<string, unknown> } | { kind: 'delete'; id: string }>,
    onProgress?: (progress: CalendarWriteProgress) => void,
  ) => {
    if (!writes.length) return false;
    const workspaceUid = getWritableUid('Open a workspace before changing calendar events');
    const batches = [] as Array<ReturnType<typeof writeBatch>>;
    for (let offset = 0; offset < writes.length; offset += IMPORT_BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const operation of writes.slice(offset, offset + IMPORT_BATCH_SIZE)) {
        const reference = doc(db, 'users', workspaceUid, 'calendarEvents', operation.id);
        if (operation.kind === 'set') batch.set(reference, operation.data);
        else batch.delete(reference);
      }
      batches.push(batch);
    }
    const queuedOffline = uid !== LOCAL_WORKSPACE_UID && typeof navigator !== 'undefined' && !navigator.onLine;
    if (queuedOffline) {
      // Firestore stores these batches in its persistent local cache immediately.
      // Attach a background handler so the UI can return while data health tracks sync.
      onProgress?.({ stage: 'queued', current: 0, total: writes.length });
      void Promise.all(batches.map((batch) => batch.commit())).catch((err) => {
        reportNonFatal('useCalendarEvents.offlineBatchCommit', err);
      });
      return true;
    }
    let completed = 0;
    for (const batch of batches) {
      await batch.commit();
      completed += Math.min(IMPORT_BATCH_SIZE, writes.length - completed);
      onProgress?.({ stage: 'writing', current: completed, total: writes.length });
    }
    return false;
  };

  const replaceImportedCalendar = async (
    sourceId: string,
    imported: ImportedCalendarEvent[],
    onProgress?: (progress: CalendarWriteProgress) => void,
  ) => {
    getWritableUid('Open a workspace before importing calendar events');
    const incomingIds = new Set(imported.map((event) => event.id));
    const previousCalendarEvents = events.filter((event) => event.source === 'ics' && event.sourceCalendarId === sourceId);
    const writes: Array<{ kind: 'set'; id: string; data: Record<string, unknown> } | { kind: 'delete'; id: string }> = [];
    for (const event of imported) {
      const previous = events.find((item) => item.id === event.id);
      const { id, ...values } = event;
      writes.push({ kind: 'set', id, data: { ...values, createdAt: previous?.createdAt ?? new Date().toISOString() } });
    }
    for (const oldEvent of previousCalendarEvents) {
      if (!incomingIds.has(oldEvent.id)) writes.push({ kind: 'delete', id: oldEvent.id });
    }
    const queuedForSync = await commitWrites(writes, onProgress);
    return { addedOrUpdated: imported.length, removed: previousCalendarEvents.filter((event) => !incomingIds.has(event.id)).length, queuedForSync };
  };

  const removeImportedCalendar = async (sourceId: string) => {
    getWritableUid('Open a workspace before removing an imported calendar');
    const imported = events.filter((event) => event.source === 'ics' && event.sourceCalendarId === sourceId);
    const writes = imported.map((event) => ({ kind: 'delete' as const, id: event.id }));
    const queuedForSync = await commitWrites(writes);
    return { count: imported.length, queuedForSync };
  };

  const getGoogleCalendarCacheState = useCallback(() => {
    if (!uid) throw new Error('Open a workspace before syncing Google Calendar.');
    return readGoogleCalendarCache(uid);
  }, [uid]);
  const saveGoogleCalendarSyncInterval = useCallback(async (minutes: GoogleCalendarSyncIntervalMinutes) => {
    if (!uid) throw new Error('Open a workspace before changing Google Calendar.');
    await setDeviceGoogleCalendarInterval(uid, minutes);
  }, [uid]);
  const removeGoogleCalendarConnection = useCallback(async () => {
    if (!uid) throw new Error('Open a workspace before disconnecting Google Calendar.');
    await clearDeviceGoogleCalendar(uid);
  }, [uid]);
  const applyGoogleCalendarSync = useCallback(async (
    sourceId: string, imported: GoogleCalendarEventInput[], tombstones: GoogleCalendarTombstones, fullSync: boolean,
    connection: GoogleCalendarConnection, expectedRevision: number, onProgress?: (progress: CalendarWriteProgress) => void,
  ) => {
    if (!uid) throw new Error('Open a workspace before syncing Google Calendar.');
    const result = await applyDeviceGoogleCalendarSync(uid, { sourceId, imported, tombstones, fullSync, connection, expectedRevision });
    onProgress?.({ stage: 'writing', current: imported.length, total: imported.length });
    return result;
  }, [uid]);

  return {
    events, loading, eventError, addEvent, editEvent, placeEvent, removeEvent, replaceImportedCalendar, removeImportedCalendar,
    googleCalendarConnection, googleCalendarCacheError, getGoogleCalendarCacheState, saveGoogleCalendarSyncInterval, removeGoogleCalendarConnection,
    applyGoogleCalendarSync,
    alertPreferences, alertPreferencesError, alertPreferencesLoading, setCalendarAlertSourceEnabled, setEventReminder,
  };
}
