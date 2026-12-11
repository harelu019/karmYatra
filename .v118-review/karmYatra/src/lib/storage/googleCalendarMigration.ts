import { readGoogleCalendarCache, preserveLegacyGoogleCalendar, markGoogleCalendarMigrationComplete } from './googleCalendarCache';
import type { CalendarEvent, GoogleCalendarConnection } from '@/hooks/useCalendarEvents';

export interface LegacyCalendarAdapter {
  read(): Promise<{ events: CalendarEvent[]; connection: GoogleCalendarConnection | null; authoritative: boolean }>;
  finish(events: CalendarEvent[], hadConnection: boolean): Promise<void>;
}
/** One-time migration, not a polling path. Deletions follow a successful durable device write. */
export async function migrateLegacyGoogleCalendar(uid: string, adapter: LegacyCalendarAdapter): Promise<void> {
  if ((await readGoogleCalendarCache(uid)).legacyMigrationComplete) return;
  const legacy = await adapter.read();
  await preserveLegacyGoogleCalendar(uid, legacy.events.filter(event => event.source === 'google'), legacy.connection);
  if (!legacy.authoritative) throw new Error('Connect to the internet to finish moving older calendar copies to this device.');
  await adapter.finish(legacy.events, Boolean(legacy.connection));
  await markGoogleCalendarMigrationComplete(uid);
}
