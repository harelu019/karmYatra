/** Date-only deadlines stay on their calendar day in every timezone. */
export function formatCommitmentDate(value?: string, includeTime = true, timeZone?: string): string {
  if (!value) return 'Not recorded';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T12:00:00` : value);
  if (!Number.isFinite(date.getTime())) return 'Not recorded';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'full', ...(includeTime && !dateOnly ? { timeStyle: 'short' as const } : {}), ...(timeZone ? { timeZone } : {}) }).format(date);
}
