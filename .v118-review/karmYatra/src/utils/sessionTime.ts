import { Timestamp } from 'firebase/firestore';

type TimestampLike = { seconds?: unknown; nanoseconds?: unknown; _seconds?: unknown; _nanoseconds?: unknown };

export function sessionTimestampMillis(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (value instanceof Timestamp) return value.toMillis();
  if (!value || typeof value !== 'object') return null;

  const timestamp = value as TimestampLike & { toMillis?: () => number; toDate?: () => Date };
  if (typeof timestamp.toMillis === 'function') {
    const milliseconds = timestamp.toMillis();
    return Number.isFinite(milliseconds) ? milliseconds : null;
  }
  if (typeof timestamp.toDate === 'function') {
    const milliseconds = timestamp.toDate().getTime();
    return Number.isFinite(milliseconds) ? milliseconds : null;
  }

  const seconds = timestamp.seconds ?? timestamp._seconds;
  const nanoseconds = timestamp.nanoseconds ?? timestamp._nanoseconds;
  if (!Number.isSafeInteger(seconds) || !Number.isInteger(nanoseconds) ||
      (nanoseconds as number) < 0 || (nanoseconds as number) >= 1_000_000_000) return null;
  const milliseconds = (seconds as number) * 1000 + Math.floor((nanoseconds as number) / 1_000_000);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

export function sessionTimestampIso(value: unknown): string | null {
  if (typeof value === 'string') return Number.isFinite(Date.parse(value)) ? value : null;
  const milliseconds = sessionTimestampMillis(value);
  if (milliseconds === null) return null;
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
