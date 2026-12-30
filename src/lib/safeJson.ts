import { reportNonFatal } from '@/lib/diagnostics';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SafeJsonOptions<T> {
  /** Fallback value returned if input is nullish, empty, invalid JSON, or fails validation. */
  fallback: T;
  /** Optional structural guard to reject unexpected parsed shapes cleanly. */
  validate?: (value: unknown) => value is T;
  /** Privacy-safe diagnostic scope recorded if parsing fails (never logs raw payload). */
  scope?: string;
}

/**
 * Safely parses a JSON string without throwing on corrupt payloads.
 * Logs only the scope and error metadata via `reportNonFatal` when `scope` is provided.
 */
export function safeJsonParse<T>(raw: string | null | undefined, options: SafeJsonOptions<T>): T {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return options.fallback;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (options.validate && !options.validate(parsed)) {
      if (options.scope) {
        reportNonFatal(options.scope, new Error('Parsed value failed shape validation'));
      }
      return options.fallback;
    }
    return parsed as T;
  } catch (error) {
    if (options.scope) {
      reportNonFatal(options.scope, error);
    }
    return options.fallback;
  }
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Safely returns browser sessionStorage when accessible, or null in restricted contexts. */
export function getSafeSessionStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

/** Reads and safely parses a JSON record from storage without throwing in restricted environments. */
export function readStorageJson<T>(
  key: string,
  options: SafeJsonOptions<T>,
  storage: StorageLike | null = resolveDefaultStorage(),
): T {
  if (!storage) return options.fallback;
  try {
    return safeJsonParse(storage.getItem(key), options);
  } catch (error) {
    if (options.scope) reportNonFatal(options.scope, error);
    return options.fallback;
  }
}

/** Writes a JSON value to storage, returning false on quota/privacy errors instead of crashing. */
export function writeStorageJson(
  key: string,
  value: unknown,
  scope?: string,
  storage: StorageLike | null = resolveDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    if (scope) reportNonFatal(scope, error);
    return false;
  }
}

/** Reads a plain string preference from storage, falling back cleanly when unavailable. */
export function readStorageText(
  key: string,
  fallback = '',
  scope?: string,
  storage: StorageLike | null = resolveDefaultStorage(),
): string {
  if (!storage) return fallback;
  try {
    return storage.getItem(key) ?? fallback;
  } catch (error) {
    if (scope) reportNonFatal(scope, error);
    return fallback;
  }
}

/** Writes a plain string preference to storage, returning false instead of throwing on failure. */
export function writeStorageText(
  key: string,
  value: string,
  scope?: string,
  storage: StorageLike | null = resolveDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch (error) {
    if (scope) reportNonFatal(scope, error);
    return false;
  }
}
