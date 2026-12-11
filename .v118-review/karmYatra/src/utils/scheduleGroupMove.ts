import type { ScheduleGestureItem, ScheduleGesturePreview } from '../hooks/useScheduleGesture';

const dateNumber = (date: string) => Date.parse(`${date}T00:00:00Z`);
const shiftDate = (date: string, days: number) => new Date(dateNumber(date) + days * 86400000).toISOString().slice(0, 10);

/** Compute the whole group before writing anything; never silently clamp an item. */
export function scheduleGroupMove(items: ScheduleGestureItem[], leader: ScheduleGesturePreview): ScheduleGesturePreview[] {
  const days = (dateNumber(leader.slot.dateId) - dateNumber(leader.item.slot.dateId)) / 86400000;
  if (!Number.isInteger(days)) throw new Error('The selected date is invalid.');
  const minutes = leader.slot.start - leader.item.slot.start;
  if (leader.shelf && !leader.dayOnly && items.some(item => !item.untimed && !item.allDay)) {
    throw new Error('Move selected items on the calendar timeline to keep their times.');
  }
  return items.map(item => {
    if (item.dailyBlock && days) throw new Error('Daily blocks cannot be moved to another day.');
    if ((item.untimed || item.allDay) && minutes) throw new Error('All-day and unscheduled items cannot move by a time offset.');
    const start = item.slot.start + minutes;
    const end = item.durationMinutes === undefined ? item.slot.end + minutes : Math.min(1440, start + item.durationMinutes);
    const actualEnd = start + (item.durationMinutes ?? item.slot.end - item.slot.start);
    if (!item.untimed && !item.allDay && (start < 0 || start >= 1440 || (!item.dailyBlock && actualEnd > 1440) || (item.dailyBlock && end > start + 1440))) {
      throw new Error('The move would place a selected item outside its allowed time range.');
    }
    return { item, slot: { dateId: shiftDate(item.slot.dateId, days), start, end },
      kind: 'move', shelf: Boolean(item.untimed || item.allDay), dayOnly: Boolean(leader.dayOnly) };
  });
}
