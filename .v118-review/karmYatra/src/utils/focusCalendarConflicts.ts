import type { CalendarEvent } from '@/hooks/useCalendarEvents';

type ConflictEvent = Pick<CalendarEvent, 'id' | 'dateId' | 'startTime' | 'endTime' | 'isAllDay' | 'availability'>;

/** Respect free entries while retaining busy and legacy calendar reservations. */
export function focusCalendarConflicts<T extends ConflictEvent>(events: readonly T[], now: number, focusEnd: number): T[] {
  if (!(focusEnd > now)) return [];
  return events.filter(event => {
    if (event.availability === 'free' || !/^\d{4}-\d{2}-\d{2}$/.test(event.dateId)) return false;
    if (!event.isAllDay && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.startTime)
      || !/^(24:00|([01]\d|2[0-3]):[0-5]\d)$/.test(event.endTime))) return false;
    const [year, month, day] = event.dateId.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return false;
    const epoch = (time: string) => {
      const [hour, minute] = time.split(':').map(Number);
      return new Date(year, month - 1, day, hour, minute).getTime();
    };
    const start = event.isAllDay ? date.getTime() : epoch(event.startTime);
    const end = event.isAllDay ? new Date(year, month - 1, day + 1).getTime() : epoch(event.endTime);
    return end > now && start < focusEnd && start < end;
  }).sort((a, b) => a.dateId.localeCompare(b.dateId) || a.startTime.localeCompare(b.startTime)).slice(0, 3);
}

export function focusConflictScheduleHref(event: ConflictEvent): string {
  return `/schedule?${new URLSearchParams({ date: event.dateId, event: event.id })}`;
}
