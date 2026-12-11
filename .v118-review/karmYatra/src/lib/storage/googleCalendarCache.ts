/** Derived Google data stays on this device, even for signed-in cloud workspaces. */
import { readLocalDocument, transactLocalDocuments } from './localDatabase';
import type { CalendarEvent, GoogleCalendarConnection } from '@/hooks/useCalendarEvents';
import type { GoogleCalendarEventInput, GoogleCalendarTombstones, GoogleCalendarSyncIntervalMinutes } from '@/utils/googleCalendar';

export interface GoogleCalendarCache {
  version: 1;
  revision: number;
  events: CalendarEvent[];
  connection: GoogleCalendarConnection | null;
  legacyMigrationComplete: boolean;
}
const empty = (): GoogleCalendarCache => ({ version: 1, revision: 0, events: [], connection: null, legacyMigrationComplete: false });
const pathFor = (uid: string) => { if (!uid) throw new Error('Open a workspace before accessing Google Calendar.'); return `deviceGoogleCalendar/${encodeURIComponent(uid)}/cache`; };
const decode = (value?: Record<string, unknown>): GoogleCalendarCache => value?.version === 1 ? value as unknown as GoogleCalendarCache : empty();
const listeners = new Map<string, Set<() => void>>();
let channel: BroadcastChannel | undefined;
function notify(uid: string) { listeners.get(uid)?.forEach(listener => listener()); }
function getChannel() {
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    try { channel = new BroadcastChannel('karmyatra:device-google-calendar'); channel.onmessage = event => { if (typeof event.data === 'string') notify(event.data); }; } catch { /* Same-tab persistence still works. */ }
  }
  return channel;
}
export function subscribeGoogleCalendarCache(uid: string, listener: () => void): () => void {
  const group = listeners.get(uid) ?? new Set(); group.add(listener); listeners.set(uid, group); getChannel();
  return () => { group.delete(listener); if (!group.size) { listeners.delete(uid); if (!listeners.size) { channel?.close(); channel = undefined; } } };
}
export async function readGoogleCalendarCache(uid: string): Promise<GoogleCalendarCache> { return decode((await readLocalDocument(pathFor(uid)))?.data); }
async function updateCache<T>(uid: string, change: (cache: GoogleCalendarCache) => { cache: GoogleCalendarCache; result: T }): Promise<T> {
  const path = pathFor(uid);
  const result = await transactLocalDocuments(async read => {
    const previous = decode((await read(path))?.data);
    const next = change(previous);
    return { value: next.result, mutations: [{ path, apply: () => ({ ...next.cache, revision: previous.revision + 1 }) as unknown as Record<string, unknown> }] };
  });
  notify(uid); channel?.postMessage(uid);
  return result;
}
export class GoogleCalendarCacheChangedError extends Error { constructor() { super('Google Calendar changed while syncing. Try syncing again.'); this.name = 'GoogleCalendarCacheChangedError'; } }

export async function applyDeviceGoogleCalendarSync(uid: string, input: {
  sourceId: string; imported: GoogleCalendarEventInput[]; tombstones: GoogleCalendarTombstones;
  fullSync: boolean; connection: GoogleCalendarConnection; expectedRevision: number;
}) {
  return updateCache(uid, cache => {
    if (cache.revision !== input.expectedRevision) throw new GoogleCalendarCacheChangedError();
    const incomingIds = new Set(input.imported.map(event => event.id));
    const occurrences = new Set([...input.tombstones.deletedOccurrenceIds, ...input.imported.map(event => event.sourceOccurrenceId)]);
    const series = new Set(input.tombstones.deletedSeriesIds);
    const previous = new Map(cache.events.map(event => [event.id, event]));
    const kept = cache.events.filter(event => event.sourceCalendarId === input.sourceId && !(input.fullSync && !incomingIds.has(event.id)) && !(event.sourceOccurrenceId && occurrences.has(event.sourceOccurrenceId)) && !(event.sourceEventUid && series.has(event.sourceEventUid)));
    const merged = new Map(kept.map(event => [event.id, event]));
    const now = new Date().toISOString();
    for (const event of input.imported) merged.set(event.id, { ...event, createdAt: previous.get(event.id)?.createdAt ?? now });
    const events = [...merged.values()];
    return { cache: { ...cache, events, connection: input.connection }, result: { addedOrUpdated: input.imported.length, removed: cache.events.filter(event => !merged.has(event.id)).length, queuedForSync: false } };
  });
}
export async function setDeviceGoogleCalendarInterval(uid: string, minutes: GoogleCalendarSyncIntervalMinutes): Promise<void> {
  await updateCache(uid, cache => {
    if (!cache.connection) throw new Error('Connect Google Calendar before changing its sync frequency.');
    return { cache: { ...cache, connection: { ...cache.connection, autoSyncIntervalMinutes: minutes } }, result: undefined };
  });
}
export async function clearDeviceGoogleCalendar(uid: string): Promise<void> {
  await updateCache(uid, cache => ({ cache: { ...cache, events: [], connection: null }, result: undefined }));
}
/** Save a durable local copy before the migration adapter is allowed to delete old cloud copies. */
export async function preserveLegacyGoogleCalendar(uid: string, events: CalendarEvent[], connection: GoogleCalendarConnection | null): Promise<void> {
  await updateCache(uid, cache => {
    if (cache.revision > 0 || cache.connection || cache.events.length) return { cache, result: undefined };
    // A fresh Google sync repairs any incomplete snapshot left by the old importer.
    const { syncToken: _legacyCursor, ...metadata } = connection ?? {};
    return { cache: { ...cache, events: events.filter(event => event.source === 'google'), connection: connection ? metadata as GoogleCalendarConnection : null }, result: undefined };
  });
}
export async function markGoogleCalendarMigrationComplete(uid: string): Promise<void> {
  await updateCache(uid, cache => ({ cache: { ...cache, legacyMigrationComplete: true }, result: undefined }));
}
