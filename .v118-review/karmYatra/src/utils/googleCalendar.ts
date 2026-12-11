import type { CalendarOccurrenceMetadata } from '@/lib/alerts/sources/calendar';

export interface GoogleCalendarEventInput extends CalendarOccurrenceMetadata {
  id: string;
  title: string;
  dateId: string;
  startTime: string;
  endTime: string;
  notes?: string;
  source: 'google';
  sourceCalendarId: string;
  sourceCalendarName: string;
  sourceEventUid: string;
  sourceOccurrenceId: string;
  isAllDay: boolean;
  availability?: 'free' | 'busy';
}

export interface GoogleCalendarTombstones {
  deletedOccurrenceIds: string[];
  deletedSeriesIds: string[];
}

export interface GoogleCalendarSyncResult {
  events: GoogleCalendarEventInput[];
  tombstones: GoogleCalendarTombstones;
  nextSyncToken: string;
}

export const GOOGLE_CALENDAR_SYNC_INTERVALS = [0, 5, 15, 30] as const;
export type GoogleCalendarSyncIntervalMinutes = typeof GOOGLE_CALENDAR_SYNC_INTERVALS[number];

export function normalizeGoogleCalendarSyncInterval(value: unknown): GoogleCalendarSyncIntervalMinutes {
  return typeof value === 'number' && GOOGLE_CALENDAR_SYNC_INTERVALS.includes(value as GoogleCalendarSyncIntervalMinutes)
    ? value as GoogleCalendarSyncIntervalMinutes
    : 5;
}

export interface GoogleCalendarEventResource {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  recurringEventId?: string;
  transparency?: 'opaque' | 'transparent';
}

interface GoogleEventsListResponse {
  items?: GoogleCalendarEventResource[];
  nextPageToken?: string;
  nextSyncToken?: string;
  error?: { message?: string };
}

const API_ROOT = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const MAX_PAGES = 500;
const MAX_EVENTS = 25_000;
const MAX_EVENT_SEGMENTS = 15_000;

function hashText(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ (code + index), 0x85ebca6b);
  }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

function dateId(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function timeId(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function parseCivilDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const result = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dateId(result) === value ? result : null;
}

function makeEventId(sourceCalendarId: string, eventId: string, date: string): string {
  return `google_${hashText(`${sourceCalendarId}|${eventId}|${date}`)}`;
}

function notesFor(event: GoogleCalendarEventResource): string | undefined {
  return [event.description?.trim(), event.location?.trim() ? `Location: ${event.location.trim()}` : '']
    .filter(Boolean).join('\n').slice(0, 8_000) || undefined;
}

function materializeEvent(
  event: GoogleCalendarEventResource,
  sourceCalendarId: string,
  sourceCalendarName: string,
): GoogleCalendarEventInput[] {
  if (!event.id || event.status === 'cancelled' || !event.start || !event.end) return [];
  const title = (event.summary?.trim() || 'Untitled event').slice(0, 300);
  const notes = notesFor(event);
  const sourceEventUid = event.recurringEventId || event.id;
  const sourceOccurrenceId = event.id;
  const occurrence: CalendarOccurrenceMetadata = event.start.date ? {
    sourceTimeSemantics: 'date', sourceStartDate: event.start.date, sourceEndDate: event.end.date,
  } : {
    sourceTimeSemantics: 'instant', sourceStartAt: event.start.dateTime, sourceEndAt: event.end.dateTime,
    ...(event.start.timeZone ? { sourceTimeZone: event.start.timeZone } : {}),
  };
  const availability = event.transparency === 'transparent' ? 'free' as const : 'busy' as const;
  const segments: GoogleCalendarEventInput[] = [];

  if (event.start.date && event.end.date) {
    const start = parseCivilDate(event.start.date);
    const end = parseCivilDate(event.end.date);
    if (!start || !end || end <= start) return [];
    const cursor = new Date(start);
    while (cursor < end) {
      if (segments.length >= MAX_EVENT_SEGMENTS) throw new Error('A Google Calendar event spans too many dates to import safely.');
      const day = dateId(cursor);
      segments.push({ ...occurrence, availability, id: makeEventId(sourceCalendarId, event.id, day), title, dateId: day, startTime: '', endTime: '', notes,
        source: 'google', sourceCalendarId, sourceCalendarName, sourceEventUid, sourceOccurrenceId, isAllDay: true });
      cursor.setDate(cursor.getDate() + 1);
    }
    return segments;
  }

  if (!event.start.dateTime || !event.end.dateTime) return [];
  const start = new Date(event.start.dateTime);
  const end = new Date(event.end.dateTime);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor < end) {
    if (segments.length >= MAX_EVENT_SEGMENTS) throw new Error('A Google Calendar event spans too many dates to import safely.');
    const nextDay = new Date(cursor);
    nextDay.setDate(nextDay.getDate() + 1);
    const segmentStart = start > cursor ? start : cursor;
    const segmentEnd = end < nextDay ? end : nextDay;
    const day = dateId(cursor);
    segments.push({
      ...occurrence, availability,
      id: makeEventId(sourceCalendarId, event.id, day), title, dateId: day,
      startTime: timeId(segmentStart), endTime: segmentEnd >= nextDay ? '24:00' : timeId(segmentEnd), notes,
      source: 'google', sourceCalendarId, sourceCalendarName, sourceEventUid, sourceOccurrenceId, isAllDay: false,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return segments;
}

async function fetchPage(accessToken: string, query: URLSearchParams, signal?: AbortSignal): Promise<GoogleEventsListResponse> {
  const response = await fetch(`${API_ROOT}?${query}`, {
    headers: { Authorization: `Bearer ${accessToken}` }, signal,
  });
  let body: GoogleEventsListResponse;
  try { body = await response.json() as GoogleEventsListResponse; }
  catch { body = {}; }
  if (!response.ok) {
    if (response.status === 410) {
      throw new Error(`Google Calendar sync failed (410): ${body.error?.message || 'The sync cursor expired.'}`);
    }
    if (response.status === 401) {
      throw new Error('Google Calendar access expired or was declined. Reconnect to continue syncing.');
    }
    if (response.status === 403) {
      const detail = body.error?.message ?? '';
      if (/accessNotConfigured|calendar.*api.*(disabled|not been used)|has not been used/i.test(detail)) {
        throw new Error('Google Calendar API is disabled for this Google Cloud project. Enable the Calendar API, then reconnect.');
      }
      if (/insufficientPermissions|insufficient authentication scopes/i.test(detail)) {
        throw new Error('Google Calendar read access was not granted. Reconnect and approve the requested Calendar permission.');
      }
      throw new Error(detail || 'Google Calendar denied this request. Check the granted Calendar access and try again.');
    }
    throw new Error(body.error?.message || `Google Calendar sync failed (${response.status}).`);
  }
  return body;
}

export async function fetchGoogleCalendarChanges(options: {
  accessToken: string;
  signal?: AbortSignal;
  sourceCalendarId: string;
  sourceCalendarName: string;
  syncToken?: string;
}): Promise<GoogleCalendarSyncResult | { invalidSyncToken: true }> {
  const events: GoogleCalendarEventInput[] = [];
  const tombstones: GoogleCalendarTombstones = { deletedOccurrenceIds: [], deletedSeriesIds: [] };
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '2500' });
    if (options.syncToken) query.set('syncToken', options.syncToken);
    if (pageToken) query.set('pageToken', pageToken);
    let result: GoogleEventsListResponse;
    try { result = await fetchPage(options.accessToken, query, options.signal); }
    catch (error) {
      if (options.syncToken && error instanceof Error && error.message.includes('(410)')) return { invalidSyncToken: true };
      throw error;
    }

    for (const event of result.items ?? []) {
      if (!event.id) continue;
      if (event.status === 'cancelled') {
        if (event.recurringEventId) tombstones.deletedOccurrenceIds.push(event.id);
        else tombstones.deletedSeriesIds.push(event.id);
        continue;
      }
      events.push(...materializeEvent(event, options.sourceCalendarId, options.sourceCalendarName));
      if (events.length > MAX_EVENTS) throw new Error('This Google calendar is too large to sync in one pass.');
    }

    pageToken = result.nextPageToken;
    if (!pageToken) {
      nextSyncToken = result.nextSyncToken;
      break;
    }
  }

  if (pageToken) throw new Error('Google Calendar returned too many pages to safely sync.');
  if (!nextSyncToken) throw new Error('Google Calendar did not return a sync checkpoint. Try syncing again.');
  return { events, tombstones, nextSyncToken };
}

export function googleCalendarSourceId(email: string): string {
  return `google_${hashText(email.trim().toLowerCase())}`;
}

/** A token from another open window's older account must never be used for the newly selected account. */
export function googleCalendarAccountForSync(currentEmail?: string, tokenEmail?: string | null, requestedEmail?: string): string {
  if (!requestedEmail && currentEmail && tokenEmail && currentEmail.trim().toLowerCase() !== tokenEmail.trim().toLowerCase()) {
    throw new Error('Google Calendar account changed in another window. Reconnect to continue syncing.');
  }
  const email = requestedEmail || tokenEmail || currentEmail;
  if (!email) throw new Error('Connect a Google account before syncing.');
  return email;
}
