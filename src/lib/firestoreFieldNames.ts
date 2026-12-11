import type * as cloud from 'firebase/firestore';

const FIELD_KEY_PREFIX = 'karmyatra_firestore_field_v1_';

export function encodeFirestoreFieldKey(key: string): string {
  if ((key.startsWith('__') && key.endsWith('__')) || key.startsWith(FIELD_KEY_PREFIX)) {
    return `${FIELD_KEY_PREFIX}${encodeURIComponent(key)}`;
  }
  return key;
}

function decodeFirestoreFieldKey(key: string): string {
  if (!key.startsWith(FIELD_KEY_PREFIX)) return key;
  try {
    return decodeURIComponent(key.slice(FIELD_KEY_PREFIX.length));
  } catch {
    return key;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function encodeFirestoreFieldNames(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(encodeFirestoreFieldNames);
  if (!isPlainRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    encodeFirestoreFieldKey(key),
    encodeFirestoreFieldNames(item),
  ]));
}

export function decodeFirestoreFieldNames(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeFirestoreFieldNames);
  if (!isPlainRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    decodeFirestoreFieldKey(key),
    decodeFirestoreFieldNames(item),
  ]));
}

export function setFirestoreDocument<T>(
  set: (data: cloud.DocumentData, options?: cloud.SetOptions) => T,
  data: unknown,
  options?: cloud.SetOptions,
): T {
  const compatible = encodeFirestoreFieldNames(data) as cloud.DocumentData;
  return options ? set(compatible, options) : set(compatible);
}
