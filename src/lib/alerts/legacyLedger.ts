import type { AlertRow } from './model';
import { readStorageJson, writeStorageJson } from '@/lib/safeJson';

export function legacyOccurrenceId(id: string) {
  return id.replace(/(:end|:warning):\d+$/, '$1').replace(/^(flow:.*):\d+:(\d+)$/, '$1:$2');
}

interface Entry {
  id?: string;
  status?: string;
  fireAt?: number;
  updatedAt?: number;
  snoozedUntil?: number;
  alertJournal?: number;
}
type Entries = Record<string, Entry>;

/** Keep a downgrade from replaying a handled occurrence. The current executors
 * ignore their own compatibility entries when importing original v1 records. */
export function updateRollbackLedger(entries: Entries, rows: AlertRow[]): boolean {
  const byId = new Map(rows.map(row => [row.id, row]));
  const latest = new Map<string, AlertRow>();
  for (const row of rows) {
    if (row.id.startsWith('test:') || row.category === 'calendar' || row.remoteTimer) continue;
    let root = row;
    const visited = new Set<string>();
    while (root.parentId && byId.has(root.parentId) && !visited.has(root.id)) {
      visited.add(root.id);
      root = byId.get(root.parentId)!;
    }
    if (root.parentId || (row.status === 'armed' && !row.parentId) || row.status === 'cancelled') continue;
    const id = legacyOccurrenceId(root.id);
    const previous = latest.get(id);
    if (!previous || row.updatedAt > previous.updatedAt ||
        (row.updatedAt === previous.updatedAt && row.fireAt > previous.fireAt)) latest.set(id,row);
  }
  let changed = false;
  for (const [id,row] of latest) {
    const snoozed = row.status === 'armed' && !!row.parentId;
    const status = snoozed ? 'snoozed' : 'delivered';
    const previous = entries[id];
    if (previous && (previous.updatedAt ?? 0) > row.updatedAt) continue;
    if (previous?.status === status && previous.fireAt === row.fireAt) continue;
    entries[id] = {id, status, fireAt:row.fireAt, updatedAt:row.updatedAt, alertJournal:2,
      ...(snoozed ? {snoozedUntil:row.fireAt} : {})};
    changed = true;
  }
  return changed;
}

export function persistRollbackLedger(namespace: string, rows: AlertRow[]) {
  const key = `karmyatra:notification-schedule:v1:${namespace}`;
  const stored = readStorageJson<{ version?: number; entries?: Entries } | null>(key, { fallback: null });
  const ledger = stored?.version === 1 && stored.entries && typeof stored.entries === 'object'
    ? { version: 1, entries: stored.entries } : { version: 1, entries: {} as Entries };
  if (updateRollbackLedger(ledger.entries, rows)) {
    writeStorageJson(key, ledger);
  }
}
