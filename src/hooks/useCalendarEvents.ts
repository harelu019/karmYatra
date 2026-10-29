import { useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc, writeBatch } from '@/lib/dataStore';
import { useAuth } from '@/context/AuthContext';
import { auth, db } from '@/lib/firebase';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import type { ImportedCalendarEvent } from '@/utils/icsImport';
import type { GoogleCalendarEventInput, GoogleCalendarSyncIntervalMinutes, GoogleCalendarTombstones } from '@/utils/googleCalendar';

export interface CalendarEvent {
  id: string;
  title: string;
  dateId: string;
  startTime: string;
  endTime: string;
  notes?: string;
  createdAt: string;
  source?: 'ics' | 'google';
  sourceCalendarId?: string;
  sourceCalendarName?: string;
  sourceEventUid?: string;
  sourceOccurrenceId?: string;
  isAllDay?: boolean;
}

export interface GoogleCalendarConnection {
  accountEmail: string;
  sourceCalendarId: string;
  syncToken?: string;
  connectedAt: string;
  lastSyncedAt?: string;
  /** 0 means manual only; existing connections default to five minutes. */
  autoSyncIntervalMinutes?: GoogleCalendarSyncIntervalMinutes;
}

export type NewCalendarEvent = Omit<CalendarEvent, 'id' | 'createdAt'>;

const IMPORT_BATCH_SIZE = 400;

export interface CalendarWriteProgress {
  stage: 'writing' | 'queued';
  current: number;
  total: number;
}

export function useCalendarEvents() {
  const { user } = useAuth();
  const uid = user?.uid;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [googleCalendarConnection, setGoogleCalendarConnection] = useState<GoogleCalendarConnection | null>(null);
  const currentEvents = useRef<CalendarEvent[]>([]);

  useEffect(() => { currentEvents.current = events; }, [events]);

  useEffect(() => {
    if (!uid) { setEvents([]); setGoogleCalendarConnection(null); setLoading(false); return; }
    setLoading(true);
    const unsubscribeEvents = onSnapshot(collection(db, 'users', uid, 'calendarEvents'), (snapshot) => {
      setEvents(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as CalendarEvent)));
      setLoading(false);
    }, () => setLoading(false));
    const unsubscribeConnection = onSnapshot(doc(db, 'users', uid, 'calendarConnections', 'google'), (snapshot) => {
      setGoogleCalendarConnection(snapshot.exists() ? snapshot.data() as GoogleCalendarConnection : null);
    }, () => setGoogleCalendarConnection(null));
    return () => { unsubscribeEvents(); unsubscribeConnection(); };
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
    await addDoc(collection(db, 'users', workspaceUid, 'calendarEvents'), { ...input, createdAt: new Date().toISOString() });
  };
  const editEvent = async (id: string, changes: Partial<NewCalendarEvent>) => {
    const workspaceUid = getWritableUid('Open a workspace before editing an event');
    await updateDoc(doc(db, 'users', workspaceUid, 'calendarEvents', id), changes);
  };
  const removeEvent = async (id: string) => {
    const workspaceUid = getWritableUid('Open a workspace before deleting an event');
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
      void Promise.all(batches.map((batch) => batch.commit())).catch(() => {});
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

  const saveGoogleCalendarConnection = async (connection: GoogleCalendarConnection) => {
    const workspaceUid = getWritableUid('Open a workspace before connecting Google Calendar');
    await setDoc(doc(db, 'users', workspaceUid, 'calendarConnections', 'google'), connection, { merge: true });
  };

  const removeGoogleCalendarConnection = async () => {
    const workspaceUid = getWritableUid('Open a workspace before disconnecting Google Calendar');
    const current = currentEvents.current;
    const sourceIds = new Set(current.filter((event) => event.source === 'google' && event.sourceCalendarId).map((event) => event.sourceCalendarId!));
    if (googleCalendarConnection?.sourceCalendarId) sourceIds.add(googleCalendarConnection.sourceCalendarId);
    for (const sourceId of sourceIds) await removeGoogleCalendarEvents(sourceId);
    await deleteDoc(doc(db, 'users', workspaceUid, 'calendarConnections', 'google'));
  };

  const applyGoogleCalendarSync = async (
    sourceId: string,
    imported: GoogleCalendarEventInput[],
    tombstones: GoogleCalendarTombstones,
    fullSync: boolean,
    onProgress?: (progress: CalendarWriteProgress) => void,
  ) => {
    getWritableUid('Open a workspace before syncing Google Calendar');
    const previousCalendarEvents = currentEvents.current.filter((event) => event.source === 'google' && event.sourceCalendarId === sourceId);
    const incomingIds = new Set(imported.map((event) => event.id));
    const changedOccurrences = new Set([...tombstones.deletedOccurrenceIds, ...imported.map((event) => event.sourceOccurrenceId)]);
    const deletedSeries = new Set(tombstones.deletedSeriesIds);
    const writes: Array<{ kind: 'set'; id: string; data: Record<string, unknown> } | { kind: 'delete'; id: string }> = [];
    for (const event of imported) {
      const previous = currentEvents.current.find((item) => item.id === event.id);
      const { id, ...values } = event;
      writes.push({ kind: 'set', id, data: { ...values, createdAt: previous?.createdAt ?? new Date().toISOString() } });
    }
    for (const oldEvent of previousCalendarEvents) {
      const wasUpdatedOrDeleted = !!oldEvent.sourceOccurrenceId && changedOccurrences.has(oldEvent.sourceOccurrenceId);
      const seriesWasDeleted = !!oldEvent.sourceEventUid && deletedSeries.has(oldEvent.sourceEventUid);
      const absentFromFullSync = fullSync && !incomingIds.has(oldEvent.id);
      if (wasUpdatedOrDeleted || seriesWasDeleted || absentFromFullSync) writes.push({ kind: 'delete', id: oldEvent.id });
    }
    const queuedForSync = await commitWrites(writes, onProgress);
    const removed = writes.filter((write) => write.kind === 'delete').length;
    return { addedOrUpdated: imported.length, removed, queuedForSync };
  };

  const removeGoogleCalendarEvents = async (sourceId: string) => {
    getWritableUid('Open a workspace before removing Google Calendar events');
    const imported = currentEvents.current.filter((event) => event.source === 'google' && event.sourceCalendarId === sourceId);
    const writes = imported.map((event) => ({ kind: 'delete' as const, id: event.id }));
    const queuedForSync = await commitWrites(writes);
    return { count: imported.length, queuedForSync };
  };

  return {
    events, loading, addEvent, editEvent, removeEvent, replaceImportedCalendar, removeImportedCalendar,
    googleCalendarConnection, saveGoogleCalendarConnection, removeGoogleCalendarConnection,
    applyGoogleCalendarSync, removeGoogleCalendarEvents,
  };
}
