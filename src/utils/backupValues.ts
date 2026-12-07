import { Timestamp } from 'firebase/firestore';

const BACKUP_TIMESTAMP_TAG = '__karmyatra_backup_timestamp_v1';
type TimestampParts = { seconds: number; nanoseconds: number };

function isPlainObject(value: object): value is Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function timestampParts(value: unknown): TimestampParts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const parts = value as Record<string, unknown>;
  if (!Number.isSafeInteger(parts.seconds) || !Number.isInteger(parts.nanoseconds)) return null;
  return { seconds: parts.seconds as number, nanoseconds: parts.nanoseconds as number };
}

function timestampFromParts(parts: TimestampParts): Timestamp {
  if (parts.nanoseconds < 0 || parts.nanoseconds >= 1_000_000_000) {
    throw new Error('Invalid Firestore timestamp in backup');
  }
  try {
    return new Timestamp(parts.seconds, parts.nanoseconds);
  } catch {
    throw new Error('Invalid Firestore timestamp in backup');
  }
}

/** Convert SDK timestamps into an explicit JSON shape that survives a file round trip. */
export function serializeBackupValue(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return { [BACKUP_TIMESTAMP_TAG]: { seconds: value.seconds, nanoseconds: value.nanoseconds } };
  }
  if (value instanceof Date) {
    const timestamp = Timestamp.fromDate(value);
    return { [BACKUP_TIMESTAMP_TAG]: { seconds: timestamp.seconds, nanoseconds: timestamp.nanoseconds } };
  }
  if (Array.isArray(value)) return value.map(serializeBackupValue);
  if (value && typeof value === 'object' && isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeBackupValue(item)]));
  }
  return value;
}

function isExactShape(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

function legacyTimestampParts(value: Record<string, unknown>): TimestampParts | null {
  const isFirestoreJson = value.type === 'firestore/timestamp/1.0';
  const keys = isFirestoreJson
    ? ['type', 'seconds', 'nanoseconds']
    : ['seconds', 'nanoseconds'];
  if (isExactShape(value, keys)) return timestampParts(value);

  const underscoreKeys = isFirestoreJson
    ? ['type', '_seconds', '_nanoseconds']
    : ['_seconds', '_nanoseconds'];
  if (!isExactShape(value, underscoreKeys)) return null;
  return timestampParts({ seconds: value._seconds, nanoseconds: value._nanoseconds });
}

/** Rehydrate current and legacy JSON timestamp forms before writing to a workspace. */
export function restoreBackupValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(restoreBackupValue);
  if (!value || typeof value !== 'object' || !isPlainObject(value)) return value;

  const record = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, BACKUP_TIMESTAMP_TAG)) {
    if (!isExactShape(record, [BACKUP_TIMESTAMP_TAG])) throw new Error('Invalid Firestore timestamp in backup');
    const parts = timestampParts(record[BACKUP_TIMESTAMP_TAG]);
    if (!parts) throw new Error('Invalid Firestore timestamp in backup');
    return timestampFromParts(parts);
  }

  const legacy = legacyTimestampParts(record);
  if (legacy) return timestampFromParts(legacy);

  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, restoreBackupValue(item)]));
}
