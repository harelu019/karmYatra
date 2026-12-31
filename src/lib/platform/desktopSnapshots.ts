import { invoke } from '@tauri-apps/api/core';
import { isDesktopApp } from './runtime';
import {
  exportWorkspaceSnapshotData,
  hasWorkspaceSnapshotData,
  LOCAL_WORKSPACE_UID,
  restoreWorkspaceSnapshotDataIfEmpty,
  type WorkspaceSnapshotData,
} from '../storage/localDatabase';
import { localCache } from '../localCache';
import { safeJsonParse } from '@/lib/safeJson';

export interface DesktopWorkspaceSnapshot extends WorkspaceSnapshotData {
  version: 2;
  workspaceUid: string;
  savedAt: number;
  cacheEntries: Record<string, string>;
}

export interface DesktopSnapshotMeta {
  exists: boolean;
  savedAt: number | null;
  bytes: number;
}

export interface DesktopSnapshotState {
  supported: boolean;
  lastSavedAt: number | null;
  lastRestoredAt: number | null;
  lastError: string | null;
  saving: boolean;
}

let state: DesktopSnapshotState = {
  supported: false,
  lastSavedAt: null,
  lastRestoredAt: null,
  lastError: null,
  saving: false,
};
const listeners = new Set<() => void>();
let autoSaveTimer: ReturnType<typeof setTimeout> | undefined;
let saveQueue: Promise<boolean> = Promise.resolve(false);
const saveRequests = new Map<string, { promise: Promise<boolean>; dirty: boolean }>();

function publish(next: Partial<DesktopSnapshotState>) {
  state = { ...state, ...next };
  for (const listener of listeners) {
    try { listener(); } catch { /* Ignore subscriber errors. */ }
  }
}

export function getDesktopSnapshotState(): DesktopSnapshotState {
  return { ...state, supported: isDesktopApp() };
}

export function subscribeDesktopSnapshotState(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function docPrefixesForWorkspace(workspaceUid: string): string[] {
  const encodedUid = encodeURIComponent(workspaceUid);
  const prefixes = [
    `deviceGoogleCalendar/${encodedUid}/`,
    `dayClosureQueue/${encodedUid}/`,
  ];
  // Account workspaces now use the same durable document store as device workspaces.
  prefixes.unshift(`users/${workspaceUid}/`);
  return prefixes;
}

export async function getDesktopSnapshotMeta(workspaceUid: string): Promise<DesktopSnapshotMeta> {
  if (!isDesktopApp() || !workspaceUid) return { exists: false, savedAt: null, bytes: 0 };
  try {
    const meta = await invoke<DesktopSnapshotMeta>('get_workspace_snapshot_meta', { workspaceUid });
    if (meta.exists && meta.savedAt) {
      publish({ supported: true, lastSavedAt: meta.savedAt, lastError: null });
    }
    return meta;
  } catch {
    return { exists: false, savedAt: null, bytes: 0 };
  }
}

export async function saveDesktopWorkspaceSnapshot(workspaceUid: string): Promise<boolean> {
  if (!isDesktopApp() || !workspaceUid) return false;
  const existing = saveRequests.get(workspaceUid);
  if (existing) {
    // Calls while queued share one export. Edits arriving during an active save
    // request at most one follow-up export, so the last edit is still protected.
    existing.dirty = true;
    return existing.promise;
  }
  const request = { promise: Promise.resolve(false), dirty: true };
  const run = async (): Promise<boolean> => {
    let saved = false;
    try {
      while (request.dirty) {
        request.dirty = false;
        publish({ supported: true, saving: true });
        const recoveryData = await exportWorkspaceSnapshotData(workspaceUid, docPrefixesForWorkspace(workspaceUid));
        const savedAt = Date.now();
        const snapshot: DesktopWorkspaceSnapshot = {
          version: 2,
          workspaceUid,
          savedAt,
          ...recoveryData,
          cacheEntries: localCache.exportUserEntries(workspaceUid),
        };
        // Only one serialization of recovery data. The journal is read in the
        // same IDB transaction as its document values, including pending deletes.
        await invoke('save_workspace_snapshot', { workspaceUid, payload: JSON.stringify(snapshot) });
        publish({ supported: true, lastSavedAt: savedAt, lastError: null });
        saved = true;
      }
      return saved;
    } catch (error) {
      publish({
        supported: true,
        lastError: error instanceof Error ? error.message : 'Could not save desktop snapshot',
      });
      return false;
    } finally {
      saveRequests.delete(workspaceUid);
      publish({ saving: false });
    }
  };
  request.promise = saveQueue.then(run, run);
  saveRequests.set(workspaceUid, request);
  saveQueue = request.promise;
  return request.promise;
}

export function scheduleDesktopWorkspaceSnapshot(workspaceUid: string, delayMs = 8_000): void {
  if (!isDesktopApp() || !workspaceUid) return;
  if (autoSaveTimer !== undefined) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = undefined;
    void saveDesktopWorkspaceSnapshot(workspaceUid);
  }, delayMs);
}

export function clearScheduledDesktopSnapshot(): void {
  if (autoSaveTimer !== undefined) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = undefined;
  }
}

export async function restoreDesktopWorkspaceSnapshotIfNeeded(workspaceUid: string): Promise<{
  restored: boolean;
  restoredDocs: number;
  restoredCacheEntries: number;
  savedAt: number | null;
}> {
  if (!isDesktopApp() || !workspaceUid) {
    return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
  }
  try {
    const prefixes = docPrefixesForWorkspace(workspaceUid);
    if (await hasWorkspaceSnapshotData(workspaceUid, prefixes)) {
      await getDesktopSnapshotMeta(workspaceUid);
      return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
    }

    const raw = await invoke<string | null>('load_workspace_snapshot', { workspaceUid });
    if (!raw) return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };

    const parsed = safeJsonParse<Partial<WorkspaceSnapshotData> & {
      version?: number; workspaceUid?: string; savedAt?: number; cacheEntries?: Record<string, string>;
    } | null>(raw, { fallback: null, scope: 'desktopSnapshots:parse' });
    if (!parsed || (parsed.version !== 1 && parsed.version !== 2) || parsed.workspaceUid !== workspaceUid) {
      return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
    }
    // v1 account snapshots held mostly localStorage caches. Keep their original
    // empty-cache guard; v2 can repair a wiped IDB even when legacy caches survive.
    if (parsed.version === 1 && workspaceUid !== LOCAL_WORKSPACE_UID
      && Object.keys(localCache.exportUserEntries(workspaceUid)).length > 0) {
      return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
    }
    if (!Array.isArray(parsed.documents) || !Array.isArray(parsed.offlineIntents)
      || (parsed.version === 2 && !Array.isArray(parsed.accountOutbox))) {
      throw new Error('Desktop snapshot is missing workspace recovery data');
    }
    const restoredData = await restoreWorkspaceSnapshotDataIfEmpty(workspaceUid, prefixes, {
      documents: parsed.documents,
      offlineIntents: parsed.offlineIntents,
      accountOutbox: parsed.accountOutbox ?? [],
      ...(parsed.workspaceMetadata ? { workspaceMetadata: parsed.workspaceMetadata } : {}),
    });
    // The transaction repeats the emptiness check after loading/parsing the file.
    // If another window has edited in the meantime, skip all automatic recovery.
    if (!restoredData.restored) {
      return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
    }
    const restoredDocs = restoredData.documents;
    const restoredCacheEntries = parsed.cacheEntries
      ? localCache.importUserEntries(workspaceUid, parsed.cacheEntries, true)
      : 0;
    const restoredAny = restoredDocs > 0 || restoredData.offlineIntents > 0
      || restoredData.accountOutbox > 0 || restoredCacheEntries > 0 || Boolean(parsed.workspaceMetadata);
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : null;
    if (restoredAny) {
      publish({ supported: true, lastSavedAt: savedAt, lastRestoredAt: Date.now(), lastError: null });
    } else if (savedAt) {
      publish({ supported: true, lastSavedAt: savedAt, lastError: null });
    }
    return { restored: restoredAny, restoredDocs, restoredCacheEntries, savedAt };
  } catch (error) {
    publish({
      supported: true,
      lastError: error instanceof Error ? error.message : 'Could not inspect desktop snapshot',
    });
    return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
  }
}

export async function deleteDesktopWorkspaceSnapshot(workspaceUid: string): Promise<void> {
  if (!isDesktopApp() || !workspaceUid) return;
  try {
    await invoke('delete_workspace_snapshot', { workspaceUid });
    publish({ lastSavedAt: null });
  } catch {
    // Non-fatal
  }
}
