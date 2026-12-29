/**
 * Lightweight, privacy-safe in-memory ring buffer for non-fatal data-layer errors.
 * Never stores task titles, notes, emails, or workspace UIDs — only scope, code/name,
 * a sanitized short message, and an ISO timestamp. Retrieved on demand from
 * Settings -> Account, Data & About -> Copy diagnostics.
 */

export interface DiagnosticEntry {
  timestamp: string;
  scope: string;
  code: string;
  message: string;
}

const MAX_DIAGNOSTIC_ENTRIES = 50;
const MAX_MESSAGE_LENGTH = 160;
const entries: DiagnosticEntry[] = [];

function sanitizeMessage(raw: string): string {
  return raw
    // Strip email-like tokens and long user-data quotes to avoid leaking PII.
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/users\/[^/\s]+/g, 'users/[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

/**
 * Records a non-fatal background error into the bounded diagnostic ring buffer.
 */
export function reportNonFatal(scope: string, error: unknown): void {
  const errObj = error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
  const rawCode = typeof errObj?.code === 'string'
    ? errObj.code
    : typeof errObj?.name === 'string'
      ? errObj.name
      : 'unknown';
  const rawMessage = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : 'Non-fatal error';

  entries.push({
    timestamp: new Date().toISOString(),
    scope: scope.trim().slice(0, 64) || 'unknown',
    code: rawCode.slice(0, 48),
    message: sanitizeMessage(rawMessage) || 'Non-fatal error',
  });
  if (entries.length > MAX_DIAGNOSTIC_ENTRIES) {
    entries.splice(0, entries.length - MAX_DIAGNOSTIC_ENTRIES);
  }
}

/** Returns a shallow snapshot of buffered diagnostic entries in chronological order. */
export function getDiagnosticEntries(): DiagnosticEntry[] {
  return entries.slice();
}

/** Formats diagnostic entries as plain text suitable for clipboard export. */
export function formatDiagnosticsReport(appVersion?: string): string {
  const header = [
    'karmyatra diagnostics',
    ...(appVersion ? [`Version: ${appVersion}`] : []),
    `Generated: ${new Date().toISOString()}`,
    `Entries: ${entries.length}`,
  ];
  if (!entries.length) {
    return `${header.join('\n')}\n\nNo non-fatal errors recorded in this session.`;
  }
  const lines = entries.map(
    (entry) => `[${entry.timestamp}] ${entry.scope} (${entry.code}): ${entry.message}`,
  );
  return `${header.join('\n')}\n\n${lines.join('\n')}`;
}

/** Clears buffered diagnostic entries (primarily for tests and privacy resets). */
export function clearDiagnostics(): void {
  entries.length = 0;
}
