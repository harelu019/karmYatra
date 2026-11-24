import * as React from 'react';
import { flushBufferedCloudWrites, getCloudWriteHealth, subscribeCloudWriteHealth, type CloudWriteHealth } from './dataStore';
import { getFirestoreNetworkPaused, resumeFirestoreNetwork, subscribeFirestoreNetwork } from './firebaseNetwork';
import {
  flushOfflineIntents,
  listOfflineIntents,
  subscribeOfflineIntents,
  type OfflineIntentRecord,
} from './offlineIntentQueue';
import {
  getPendingDayClosures,
  retryDayClosure,
  subscribeDayClosureQueue,
  type PendingDayClosure,
} from './dayClosure';
import { LOCAL_WORKSPACE_UID, readAccountOutbox } from './storage/localDatabase';
import {
  getDesktopSnapshotState,
  subscribeDesktopSnapshotState,
  type DesktopSnapshotState,
} from './platform/desktopSnapshots';
import { auth } from './firebase';
import { isActiveAccount } from './accountSync';

export type SyncStatusMode = 'device' | 'offline' | 'scheduled' | 'syncing' | 'attention' | 'synced';

export interface WorkspaceSyncHealth {
  mode: SyncStatusMode;
  label: string;
  detail: string;
  isOnline: boolean;
  isLocalWorkspace: boolean;
  firestorePaused: boolean;
  writeHealth: CloudWriteHealth;
  queuedIntents: OfflineIntentRecord[];
  pendingDayClosures: PendingDayClosure[];
  pendingCount: number;
  failedCount: number;
  desktopSnapshot: DesktopSnapshotState;
}

export async function retryWorkspaceSync(uid: string, includeFailed = true): Promise<{
  flushed: number;
  failed: number;
  remaining: number;
}> {
  if (!uid || uid === LOCAL_WORKSPACE_UID) return { flushed: 0, failed: 0, remaining: 0 };
  if (!isActiveAccount(uid)) throw new Error('Sign in to this account to resume sync. Your device changes are still saved.');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('Reconnect to the internet to sync.');
  await resumeFirestoreNetwork(0);
  if (getFirestoreNetworkPaused()) throw new Error('Cloud connectivity is unavailable. Your changes remain queued.');
  let bufferedFlushed = 0;
  let bufferedFailed = 0;
  try {
    const bufferedResult = await flushBufferedCloudWrites();
    bufferedFlushed = bufferedResult.flushed;
    bufferedFailed = bufferedResult.failed;
  } catch {
    bufferedFailed += 1;
  }
  const intentResult = bufferedFailed
    ? { flushed: 0, failed: 0, remaining: (await listOfflineIntents(uid)).length }
    : await flushOfflineIntents(uid, { includeFailed });
  const pendingClosures = await getPendingDayClosures(uid);
  for (const closure of pendingClosures) {
    if (closure.state === 'conflict') continue;
    try {
      await retryDayClosure(closure, () => isActiveAccount(uid) && auth.currentUser?.uid === uid);
    } catch {
      // Closure error state is persisted in dayClosureQueue for UI visibility.
    }
  }
  return {
    flushed: intentResult.flushed + bufferedFlushed,
    failed: intentResult.failed + bufferedFailed,
    remaining: (await readAccountOutbox(uid)).length + intentResult.remaining + (await getPendingDayClosures(uid)).length,
  };
}

export function useWorkspaceSyncHealth(uid: string, isLocalWorkspace: boolean, isOfflineSession = false): WorkspaceSyncHealth {
  const [isOnline, setIsOnline] = React.useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [firestorePaused, setFirestorePaused] = React.useState(() => getFirestoreNetworkPaused());
  const [writeHealth, setWriteHealth] = React.useState<CloudWriteHealth>(() => getCloudWriteHealth());
  const [queuedIntents, setQueuedIntents] = React.useState<OfflineIntentRecord[]>([]);
  const [pendingDayClosures, setPendingDayClosures] = React.useState<PendingDayClosure[]>([]);
  const [desktopSnapshot, setDesktopSnapshot] = React.useState<DesktopSnapshotState>(() => getDesktopSnapshotState());

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  React.useEffect(() => subscribeFirestoreNetwork(setFirestorePaused), []);
  React.useEffect(() => subscribeCloudWriteHealth(setWriteHealth), []);
  React.useEffect(() => subscribeDesktopSnapshotState(() => setDesktopSnapshot(getDesktopSnapshotState())), []);

  React.useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!uid || isLocalWorkspace) {
        if (active) setQueuedIntents([]);
        return;
      }
      void listOfflineIntents(uid).then((items) => {
        if (active) setQueuedIntents(items);
      }).catch(() => {});
    };
    refresh();
    const unsubscribe = subscribeOfflineIntents(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid, isLocalWorkspace]);

  React.useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!uid || isLocalWorkspace) {
        if (active) setPendingDayClosures([]);
        return;
      }
      void getPendingDayClosures(uid).then((items) => {
        if (active) setPendingDayClosures(items);
      }).catch(() => {});
    };
    refresh();
    const unsubscribe = subscribeDayClosureQueue(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid, isLocalWorkspace]);

  return React.useMemo(() => {
    if (isLocalWorkspace) {
      return {
        mode: 'device',
        label: 'On device',
        detail: 'Saved locally on this device. No network connection required.',
        isOnline,
        isLocalWorkspace,
        firestorePaused,
        writeHealth,
        queuedIntents: [],
        pendingDayClosures: [],
        pendingCount: 0,
        failedCount: 0,
        desktopSnapshot,
      };
    }

    const failedIntents = queuedIntents.filter((item) => item.state === 'failed');
    const pendingIntents = queuedIntents.filter((item) => item.state !== 'failed');
    const failedClosures = pendingDayClosures.filter((item) => item.state === 'failed' || item.state === 'conflict');
    const pendingClosures = pendingDayClosures.filter((item) => item.state === 'pending');

    const failedCount = failedIntents.length + failedClosures.length + (writeHealth.lastWriteError ? 1 : 0);
    const inFlightWrites = writeHealth.pendingWrites + writeHealth.pendingSnapshotWrites;
    const bufferedWrites = writeHealth.bufferedWrites;
    const pendingCount =
      bufferedWrites
      + inFlightWrites
      + pendingIntents.length
      + pendingClosures.length;

    let mode: SyncStatusMode = 'synced';
    let label = 'Synced';
    let detail = 'All workspace changes are saved and confirmed.';

    if (failedCount > 0) {
      mode = 'attention';
      label = `${failedCount} need${failedCount === 1 ? 's' : ''} review`;
      detail = failedIntents[0]?.lastError || failedClosures[0]?.error || writeHealth.lastWriteError || 'Some queued changes need attention.';
    } else if (isOfflineSession && isOnline) {
      mode = 'offline';
      label = 'Account reconnect required';
      detail = 'Your workspace is available on this device. Sign in again to resume cloud sync.';
    } else if (!isOnline || firestorePaused) {
      mode = 'offline';
      label = pendingCount > 0 ? `Offline · ${pendingCount}` : 'Offline';
      detail = pendingCount > 0
        ? `${pendingCount} change${pendingCount === 1 ? '' : 's'} queued on this device and ready to sync when online.`
        : 'Working offline from local storage. Edits remain safe on this device.';
    } else if (inFlightWrites > 0 || pendingIntents.some((item) => item.state === 'replaying')) {
      mode = 'syncing';
      label = `Syncing · ${pendingCount}`;
      detail = `${pendingCount} change${pendingCount === 1 ? '' : 's'} syncing to your cloud workspace.`;
    } else if (bufferedWrites > 0) {
      mode = 'scheduled';
      label = `Sync scheduled · ${bufferedWrites}`;
      detail = `Batching ${bufferedWrites} pending cloud ${bufferedWrites === 1 ? 'change' : 'changes'} in a 10s quiet window.`;
    } else if (pendingCount > 0) {
      mode = 'syncing';
      label = `Syncing · ${pendingCount}`;
      detail = `${pendingCount} change${pendingCount === 1 ? '' : 's'} syncing to your cloud workspace.`;
    }

    return {
      mode,
      label,
      detail,
      isOnline,
      isLocalWorkspace,
      firestorePaused,
      writeHealth,
      queuedIntents,
      pendingDayClosures,
      pendingCount,
      failedCount,
      desktopSnapshot,
    };
  }, [
    isLocalWorkspace,
    isOfflineSession,
    isOnline,
    firestorePaused,
    writeHealth,
    queuedIntents,
    pendingDayClosures,
    desktopSnapshot,
  ]);
}
