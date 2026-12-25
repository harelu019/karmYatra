import { clearBufferedCloudWrites } from '@/lib/dataStore';
import { localCache } from '@/lib/localCache';
import { isDesktopApp } from '@/lib/platform/runtime';
import {
  clearScheduledDesktopSnapshot,
  deleteDesktopWorkspaceSnapshot,
} from '@/lib/platform/desktopSnapshots';
import { closeLocalDatabase, LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';

export const ERASE_CONFIRMATION_WORD = 'ERASE';
export const KNOWN_LOCAL_DATABASES = ['karmyatra-workspace', 'karmyatra-alerts'] as const;

export function isEraseConfirmationValid(input: string): boolean {
  return input.trim().toUpperCase() === ERASE_CONFIRMATION_WORD;
}

export interface EraseAllLocalDataDeps {
  activeUid: string | null;
  signOut?: () => Promise<void>;
  cancelPendingSnapshots: () => void;
  clearBufferedWrites: () => void;
  deleteDesktopSnapshots: (uids: string[]) => Promise<void>;
  stopNativeAlerts: () => Promise<void>;
  terminateCloudDb?: () => Promise<void>;
  closeAlertStores?: () => Promise<void>;
  unregisterServiceWorkers?: () => Promise<void>;
  clearLocalCache: () => void;
  clearWebStorage: () => void;
  closeDatabase: () => Promise<void>;
  deleteIndexedDatabases: (names: string[]) => Promise<string[] | void>;
  listIndexedDatabases: () => Promise<string[]>;
  clearBrowserCaches: () => Promise<void>;
  reloadApp: () => void;
}

export function buildDatabaseDeleteList(discovered: string[]): string[] {
  const unique = new Set<string>(KNOWN_LOCAL_DATABASES);
  for (const name of discovered) {
    if (name && name.trim()) unique.add(name);
  }
  return Array.from(unique);
}

function deleteOneDatabase(name: string, timeoutMs = 2500): Promise<{ name: string; status: 'deleted' | 'blocked' | 'error' }> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve({ name, status: 'deleted' });
      return;
    }
    let settled = false;
    const finish = (status: 'deleted' | 'blocked' | 'error') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({ name, status });
    };
    const timer = window.setTimeout(() => finish('blocked'), timeoutMs);
    try {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => finish('deleted');
      request.onerror = () => finish('error');
      request.onblocked = () => finish('blocked');
    } catch {
      finish('error');
    }
  });
}

async function defaultListIndexedDatabases(): Promise<string[]> {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
    return [];
  }
  try {
    const dbs = await indexedDB.databases();
    return dbs
      .map((entry) => entry.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0);
  } catch {
    return [];
  }
}

async function defaultClearBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(keys.map((key) => window.caches.delete(key).catch(() => false)));
  } catch {
    // Cache Storage is optional and may be blocked in restricted contexts.
  }
}

async function defaultUnregisterServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)));
  } catch {
    // Service worker teardown is best-effort in restricted contexts.
  }
}

async function defaultTerminateCloudDb(): Promise<void> {
  try {
    const [{ terminate }, { db }] = await Promise.all([
      import('firebase/firestore'),
      import('@/lib/firebase'),
    ]);
    await terminate(db);
  } catch {
    // Firestore may already be terminated or uninitialized in offline/device-only launches.
  }
}

async function defaultCloseAlertStores(): Promise<void> {
  try {
    const { closeAllAlertWebStores } = await import('@/lib/alerts/web/store');
    await closeAllAlertWebStores();
  } catch {
    // Alert store may never have been initialized in this session.
  }
}

function defaultReloadApp(): void {
  if (typeof window === 'undefined') return;
  if (isDesktopApp()) {
    window.location.hash = '';
    window.location.reload();
    return;
  }
  const base = import.meta.env.BASE_URL || '/';
  window.location.replace(base);
}

/**
 * Erases every piece of local app data on this device so the next load behaves
 * like a brand-new first visit. Cloud accounts remain intact on the server.
 */
export async function eraseAllLocalAppDataWithDeps(deps: EraseAllLocalDataDeps): Promise<void> {
  // Cancel pending writers before deleting anything so no delayed timer restores wiped state.
  deps.cancelPendingSnapshots();
  deps.clearBufferedWrites();

  const snapshotUids = Array.from(
    new Set([deps.activeUid, LOCAL_WORKSPACE_UID].filter((id): id is string => Boolean(id))),
  );
  await deps.stopNativeAlerts().catch(() => {});
  await deps.deleteDesktopSnapshots(snapshotUids).catch(() => {});

  if (deps.signOut) {
    await deps.signOut().catch(() => {});
  }

  // Release Firestore's IndexedDB locks before deleting discovered databases so cached cloud data is actually erased.
  await deps.terminateCloudDb?.().catch(() => {});
  deps.clearLocalCache();
  deps.clearWebStorage();

  await deps.closeAlertStores?.().catch(() => {});
  await deps.closeDatabase().catch(() => {});
  const discovered = await deps.listIndexedDatabases().catch(() => []);
  const blocked = await deps.deleteIndexedDatabases(buildDatabaseDeleteList(discovered)).catch(() => [] as string[]);
  await deps.unregisterServiceWorkers?.().catch(() => {});
  await deps.clearBrowserCaches().catch(() => {});

  if (Array.isArray(blocked) && blocked.length > 0) {
    throw new Error(`Could not finish erasing ${blocked.join(', ')} while another tab or window holds it open. Close other karmyatra. tabs and retry.`);
  }

  deps.reloadApp();
}

export async function eraseAllLocalAppData(options: {
  activeUid: string | null;
  signOut?: () => Promise<void>;
}): Promise<void> {
  await eraseAllLocalAppDataWithDeps({
    activeUid: options.activeUid,
    signOut: options.signOut,
    cancelPendingSnapshots: clearScheduledDesktopSnapshot,
    clearBufferedWrites: clearBufferedCloudWrites,
    deleteDesktopSnapshots: async (uids) => {
      if (!isDesktopApp()) return;
      await Promise.all(uids.map((uid) => deleteDesktopWorkspaceSnapshot(uid)));
    },
    stopNativeAlerts: async () => {
      if (!isDesktopApp()) return;
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('stop_native_alerts');
    },
    terminateCloudDb: defaultTerminateCloudDb,
    closeAlertStores: defaultCloseAlertStores,
    unregisterServiceWorkers: defaultUnregisterServiceWorkers,
    clearLocalCache: () => {
      localCache.clearAllCache();
    },
    clearWebStorage: () => {
      try {
        localStorage.clear();
      } catch {
        // Ignore restricted storage errors.
      }
      try {
        sessionStorage.clear();
      } catch {
        // Ignore restricted storage errors.
      }
    },
    closeDatabase: closeLocalDatabase,
    listIndexedDatabases: defaultListIndexedDatabases,
    deleteIndexedDatabases: async (names) => {
      const results = await Promise.all(names.map((name) => deleteOneDatabase(name)));
      return results.filter((entry) => entry.status !== 'deleted').map((entry) => entry.name);
    },
    clearBrowserCaches: defaultClearBrowserCaches,
    reloadApp: defaultReloadApp,
  });
}
