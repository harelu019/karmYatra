import { useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc, writeBatch } from '@/lib/dataStore';
import { useAuth } from '@/context/AuthContext';
import { db } from '@/lib/firebase';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import type { ImportedCalendarEvent } from '@/utils/icsImport';
import type { GoogleCalendarEventInput, GoogleCalendarTombstones } from '@/utils/googleCalendar';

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
}

export type NewCalendarEvent = Omit<CalendarEvent, 'id' | 'createdAt'>;

const IMPORT_BATCH_SIZE = 400;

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

  const addEvent = async (input: NewCalendarEvent) => {
    if (!uid) throw new Error('Sign in to add an event');
    await addDoc(collection(db, 'users', uid, 'calendarEvents'), { ...input, createdAt: new Date().toISOString() });
  };
  const editEvent = async (id: string, changes: Partial<NewCalendarEvent>) => {
    if (!uid) throw new Error('Sign in to edit an event');
    await updateDoc(doc(db, 'users', uid, 'calendarEvents', id), changes);
  };
  const removeEvent = async (id: string) => {
    if (!uid) throw new Error('Sign in to delete an event');
    await deleteDoc(doc(db, 'users', uid, 'calendarEvents', id));
  };

  const commitWrites = async (writes: Array<{ kind: 'set'; id: string; data: Record<string, unknown> } | { kind: 'delete'; id: string }>) => {
    if (!uid || !writes.length) return false;
    const batches = [] as Array<ReturnType<typeof writeBatch>>;
    for (let offset = 0; offset < writes.length; offset += IMPORT_BATCH_SIZE) {
      const batch = writeBatch(db);
      for (const operation of writes.slice(offset, offset + IMPORT_BATCH_SIZE)) {
        const reference = doc(db, 'users', uid, 'calendarEvents', operation.id);
        if (operation.kind === 'set') batch.set(reference, operation.data);
        else batch.delete(reference);
      }
      batches.push(batch);
    }
    const queuedOffline = uid !== LOCAL_WORKSPACE_UID && typeof navigator !== 'undefined' && !navigator.onLine;
    if (queuedOffline) {
      // Firestore stores these batches in its persistent local cache immediately.
      // Attach a background handler so the UI can return while data health tracks sync.
      void Promise.all(batches.map((batch) => batch.commit())).catch(() => {});
      return true;
    }
    for (const batch of batches) await batch.commit();
    return false;
  };

  const replaceImportedCalendar = async (sourceId: string, imported: ImportedCalendarEvent[]) => {
    if (!uid) throw new Error('Sign in to import calendar events');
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
    const queuedForSync = await commitWrites(writes);
    return { addedOrUpdated: imported.length, removed: previousCalendarEvents.filter((event) => !incomingIds.has(event.id)).length, queuedForSync };
  };

  const removeImportedCalendar = async (sourceId: string) => {
    if (!uid) throw new Error('Sign in to remove an imported calendar');
    const imported = events.filter((event) => event.source === 'ics' && event.sourceCalendarId === sourceId);
    const writes = imported.map((event) => ({ kind: 'delete' as const, id: event.id }));
    const queuedForSync = await commitWrites(writes);
    return { count: imported.length, queuedForSync };
  };

  const saveGoogleCalendarConnection = async (connection: GoogleCalendarConnection) => {
    if (!uid) throw new Error('Open a workspace before connecting Google Calendar');
    await setDoc(doc(db, 'users', uid, 'calendarConnections', 'google'), connection, { merge: true });
  };

  const removeGoogleCalendarConnection = async () => {
    if (!uid) throw new Error('Open a workspace before disconnecting Google Calendar');
    const current = currentEvents.current;
    const sourceIds = new Set(current.filter((event) => event.source === 'google' && event.sourceCalendarId).map((event) => event.sourceCalendarId!));
    if (googleCalendarConnection?.sourceCalendarId) sourceIds.add(googleCalendarConnection.sourceCalendarId);
    for (const sourceId of sourceIds) await removeGoogleCalendarEvents(sourceId);
    await deleteDoc(doc(db, 'users', uid, 'calendarConnections', 'google'));
  };

  const applyGoogleCalendarSync = async (
    sourceId: string,
    imported: GoogleCalendarEventInput[],
    tombstones: GoogleCalendarTombstones,
    fullSync: boolean,
  ) => {
    if (!uid) throw new Error('Open a workspace before syncing Google Calendar');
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
    const queuedForSync = await commitWrites(writes);
    const removed = writes.filter((write) => write.kind === 'delete').length;
    return { addedOrUpdated: imported.length, removed, queuedForSync };
  };

  const removeGoogleCalendarEvents = async (sourceId: string) => {
    if (!uid) throw new Error('Open a workspace before removing Google Calendar events');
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
