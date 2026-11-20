import { invoke } from '@tauri-apps/api/core';
import { isDesktopApp } from './runtime';
import {
  countLocalDocuments,
  LOCAL_WORKSPACE_UID,
  readAllLocalDocuments,
  restoreLocalDocuments,
  restoreOfflineIntentRecords,
  type StoredDocument,
} from '../storage/localDatabase';
import { listOfflineIntents } from '../offlineIntentQueue';
import { localCache } from '../localCache';

export interface DesktopWorkspaceSnapshot {
  version: 1;
  workspaceUid: string;
  savedAt: number;
  documents: StoredDocument[];
  offlineIntents: Record<string, unknown>[];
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
  if (workspaceUid === LOCAL_WORKSPACE_UID) {
    prefixes.unshift(`users/${LOCAL_WORKSPACE_UID}/`);
  }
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
  const run = async (): Promise<boolean> => {
    publish({ supported: true, saving: true });
    try {
      const prefixes = docPrefixesForWorkspace(workspaceUid);
      const docGroups = await Promise.all(prefixes.map((prefix) => readAllLocalDocuments(prefix)));
      const documents = docGroups.flat();
      const offlineIntents = (await listOfflineIntents(workspaceUid)) as unknown as Record<string, unknown>[];
      const cacheEntries = localCache.exportUserEntries(workspaceUid);
      const savedAt = Date.now();
      const snapshot: DesktopWorkspaceSnapshot = {
        version: 1,
        workspaceUid,
        savedAt,
        documents,
        offlineIntents,
        cacheEntries,
      };
      const payload = JSON.stringify(snapshot);
      await invoke('save_workspace_snapshot', { workspaceUid, payload });
      publish({ supported: true, saving: false, lastSavedAt: savedAt, lastError: null });
      return true;
    } catch (error) {
      publish({
        supported: true,
        saving: false,
        lastError: error instanceof Error ? error.message : 'Could not save desktop snapshot',
      });
      return false;
    }
  };
  saveQueue = saveQueue.then(run, run);
  return saveQueue;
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
    const existingCounts = await Promise.all(prefixes.map((prefix) => countLocalDocuments(prefix)));
    const totalExistingDocs = existingCounts.reduce((sum, count) => sum + count, 0);
    const existingCacheCount = Object.keys(localCache.exportUserEntries(workspaceUid)).length;

    // Only hydrate automatically when WebView storage looks freshly wiped or missing for this workspace.
    const needsHydration = workspaceUid === LOCAL_WORKSPACE_UID
      ? totalExistingDocs === 0
      : totalExistingDocs === 0 && existingCacheCount === 0;

    if (!needsHydration) {
      await getDesktopSnapshotMeta(workspaceUid);
      return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
    }

    const raw = await invoke<string | null>('load_workspace_snapshot', { workspaceUid });
    if (!raw) return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };

    const parsed = JSON.parse(raw) as Partial<DesktopWorkspaceSnapshot>;
    if (parsed.version !== 1 || parsed.workspaceUid !== workspaceUid) {
      return { restored: false, restoredDocs: 0, restoredCacheEntries: 0, savedAt: null };
    }

    const allowedPrefixes = docPrefixesForWorkspace(workspaceUid);
    const safeDocs = Array.isArray(parsed.documents)
      ? parsed.documents.filter((doc): doc is StoredDocument =>
          Boolean(doc && typeof doc.path === 'string' && allowedPrefixes.some((prefix) => doc.path.startsWith(prefix))),
        )
      : [];

    const restoredDocs = await restoreLocalDocuments(safeDocs, 'if-empty');
    if (Array.isArray(parsed.offlineIntents) && parsed.offlineIntents.length) {
      const safeIntents = parsed.offlineIntents.filter(
        (intent): intent is Record<string, unknown> =>
          Boolean(intent && typeof intent === 'object' && intent.uid === workspaceUid),
      );
      await restoreOfflineIntentRecords(safeIntents);
    }
    const restoredCacheEntries = parsed.cacheEntries
      ? localCache.importUserEntries(workspaceUid, parsed.cacheEntries, true)
      : 0;

    const restoredAny = restoredDocs > 0 || restoredCacheEntries > 0;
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
