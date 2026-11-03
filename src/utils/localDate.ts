/** Calendar date helpers that deliberately use the user's local timezone. */
export function toLocalDateId(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalTodayId(): string {
  return toLocalDateId(new Date());
}

export function parseLocalDateId(dateId: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateId);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  return toLocalDateId(parsed) === dateId ? parsed : null;
}

export function getMonthDay(dateId: string): string | null {
  const parsed = parseLocalDateId(dateId);
  return parsed ? `${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}` : null;
}
