import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { isDesktopApp } from '@/lib/platform/runtime';
import { saveDesktopWorkspaceSnapshot } from '@/lib/platform/desktopSnapshots';
import { retryWorkspaceSync, useWorkspaceSyncHealth } from '@/lib/syncHealth';
import { toast } from '@/lib/toast';

type StorageInfo = { available: boolean; usage: number | null; quota: number | null; persistent: boolean | null };

function formatBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let number = value / 1024;
  let unit = 0;
  while (number >= 1024 && unit < units.length - 1) {
    number /= 1024;
    unit += 1;
  }
  return `${number.toFixed(1)} ${units[unit]}`;
}

export function OfflineDataHealthPanel({
  lastBackupAt,
  backupReminderEnabled,
}: {
  lastBackupAt: number | null;
  backupReminderEnabled: boolean;
}) {
  const { user, isLocalWorkspace, isOfflineSession, signOut } = useAuth();
  const uid = user?.uid ?? '';
  const health = useWorkspaceSyncHealth(uid, isLocalWorkspace, isOfflineSession);
  const [storageInfo, setStorageInfo] = React.useState<StorageInfo>({
    available: false,
    usage: null,
    quota: null,
    persistent: null,
  });
  const [requestingPersistence, setRequestingPersistence] = React.useState(false);
  const [persistenceMessage, setPersistenceMessage] = React.useState('');
  const [retryingSync, setRetryingSync] = React.useState(false);
  const [savingSnapshot, setSavingSnapshot] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const storage = navigator.storage;
    if (!storage) return;
    void Promise.all([
      storage.estimate().catch(() => null),
      storage.persisted().catch(() => null),
    ]).then(([estimate, persistent]) => {
      if (cancelled) return;
      setStorageInfo({
        available: true,
        usage: estimate?.usage ?? null,
        quota: estimate?.quota ?? null,
        persistent,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const requestPersistence = async () => {
    if (!navigator.storage?.persist) {
      setPersistenceMessage('This app host does not offer a persistent-storage request.');
      return;
    }
    setRequestingPersistence(true);
    setPersistenceMessage('');
    try {
      const granted = await navigator.storage.persist();
      const persistent = await navigator.storage.persisted();
      setStorageInfo((current) => ({ ...current, available: true, persistent }));
      setPersistenceMessage(
        granted || persistent
          ? 'Storage protection is enabled for this app.'
          : 'The browser kept its default storage policy.',
      );
    } catch {
      setPersistenceMessage('Storage protection could not be requested on this device.');
    } finally {
      setRequestingPersistence(false);
    }
  };

  const handleRetrySync = async () => {
    if (!uid || isLocalWorkspace || retryingSync) return;
    if (!health.isOnline) {
      toast.warning('Reconnect to the internet to flush pending cloud sync items.');
      return;
    }
    setRetryingSync(true);
    try {
      const result = await retryWorkspaceSync(uid, true);
      if (result.failed > 0) {
        toast.warning(`${result.failed} queued action${result.failed === 1 ? '' : 's'} need attention.`);
      } else if (result.remaining > 0) {
        toast.info(`${result.remaining} change${result.remaining === 1 ? ' is' : 's are'} saved locally and still waiting to sync.`);
      } else if (result.flushed > 0) {
        toast.success(`Synced ${result.flushed} queued action${result.flushed === 1 ? '' : 's'}.`);
      } else {
        toast.success('Workspace sync is up to date.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Sync could not finish.');
    } finally {
      setRetryingSync(false);
    }
  };

  const handleSaveSnapshot = async () => {
    if (!uid || savingSnapshot) return;
    setSavingSnapshot(true);
    try {
      const saved = await saveDesktopWorkspaceSnapshot(uid);
      if (saved) toast.success('Desktop safety snapshot saved.');
      else toast.error('Desktop snapshot could not be written.');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const nextSyncAt = health.writeHealth.nextSyncAt;
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (health.mode !== 'scheduled' || nextSyncAt === null) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [health.mode, nextSyncAt]);

  const secondsUntilSync =
    health.mode === 'scheduled' && nextSyncAt !== null
      ? Math.max(1, Math.ceil((nextSyncAt - nowMs) / 1000))
      : null;

  const backupDue = !lastBackupAt || Date.now() - lastBackupAt > 30 * 24 * 60 * 60 * 1000;
  const saveStatus = (() => {
    switch (health.mode) {
      case 'device':
        return {
          label: 'Saved on this device',
          detail: 'This workspace writes directly to IndexedDB and works completely offline.',
          icon: CheckCircle2,
          color: 'text-emerald-400',
        };
      case 'attention':
        return {
          label: `${health.failedCount} item${health.failedCount === 1 ? '' : 's'} need attention`,
          detail: health.detail,
          icon: AlertTriangle,
          color: 'text-rose-400',
        };
      case 'offline':
        return {
          label: health.pendingCount > 0 ? `Offline · ${health.pendingCount} queued` : 'Offline',
          detail: health.detail,
          icon: WifiOff,
          color: 'text-amber-400',
        };
      case 'scheduled':
        return {
          label: secondsUntilSync !== null ? `Sync scheduled in ${secondsUntilSync}s` : 'Sync scheduled',
          detail: health.detail,
          icon: Clock3,
          color: 'text-indigo-400',
        };
      case 'syncing':
        return {
          label: `Syncing · ${health.pendingCount} pending`,
          detail: health.detail,
          icon: Clock3,
          color: 'text-sky-400',
        };
      default:
        return {
          label: 'Saved and synced',
          detail: 'All workspace edits are confirmed in local cache and cloud storage.',
          icon: CheckCircle2,
          color: 'text-emerald-400',
        };
    }
  })();
  const StatusIcon = saveStatus.icon;
  const desktopSupported = isDesktopApp();

  return (
    <section className="app-panel p-5">
      <div className="mb-4 flex items-center gap-2">
        <HardDrive className="h-4 w-4 text-primary" />
        <h4 className="text-sm font-semibold">Offline and data health</h4>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="app-section">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StatusIcon className={`h-4 w-4 shrink-0 ${saveStatus.color}`} />
              <p className="text-xs font-semibold">{saveStatus.label}</p>
            </div>
            {!isLocalWorkspace && (
              <button
                type="button"
                onClick={() => { void handleRetrySync(); }}
                disabled={retryingSync || !health.isOnline || isOfflineSession}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-border/70 px-2.5 py-1 text-[10px] font-semibold text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${retryingSync ? 'animate-spin' : ''}`} />
                <span>{retryingSync ? 'Syncing…' : health.failedCount > 0 ? 'Retry sync' : 'Sync now'}</span>
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{saveStatus.detail}</p>
          {isOfflineSession && !isLocalWorkspace && (
            <div className="mt-2 text-[11px] leading-relaxed text-amber-300">
              Your account workspace is restored from this device. Pending changes stay here until the account reconnects.
              {health.isOnline && <button type="button" className="mt-2 block font-semibold underline underline-offset-2" onClick={() => { void signOut().catch(error => toast.error(error instanceof Error ? error.message : 'Could not return to sign-in.')); }}>Sign in again</button>}
            </div>
          )}
          {!isLocalWorkspace && (
            <div className="mt-3 flex flex-wrap gap-3 text-[10px] tabular-nums text-muted-foreground">
              <span>Firestore writes: {health.writeHealth.bufferedWrites + health.writeHealth.pendingWrites + health.writeHealth.pendingSnapshotWrites}</span>
              <span>Queued actions: {health.queuedIntents.length}</span>
              <span>Pending reviews: {health.pendingDayClosures.length}</span>
            </div>
          )}
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            {health.isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {health.isOnline ? 'Internet available' : 'No internet connection'}
          </p>
        </div>

        <div className="app-section">
          <p className="text-xs font-semibold">Last full backup</p>
          <p className="mt-2 text-[11px] tabular-nums text-muted-foreground">
            {lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'No successful backup recorded on this device.'}
          </p>
          {backupReminderEnabled && backupDue && (
            <p className="mt-2 text-[11px] leading-relaxed text-amber-200">
              A gentle reminder: consider exporting a full backup. Offline exports package your cached workspace too.
            </p>
          )}
        </div>

        {desktopSupported && (
          <div className="app-section md:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>Desktop automatic snapshots</span>
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  karmyatra. saves atomic workspace snapshots into your desktop app data folder to guard against WebView cache resets.
                </p>
                <p className="mt-1 text-[10px] tabular-nums text-muted-foreground">
                  {health.desktopSnapshot.saving || savingSnapshot
                    ? 'Writing snapshot…'
                    : health.desktopSnapshot.lastSavedAt
                      ? `Last saved: ${new Date(health.desktopSnapshot.lastSavedAt).toLocaleString()}`
                      : 'Snapshot will save automatically after changes.'}
                  {health.desktopSnapshot.lastRestoredAt
                    ? ` · Restored automatically on ${new Date(health.desktopSnapshot.lastRestoredAt).toLocaleString()}`
                    : ''}
                </p>
                {health.desktopSnapshot.lastError && (
                  <p role="alert" className="mt-1 text-[10px] text-rose-400">
                    {health.desktopSnapshot.lastError}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => { void handleSaveSnapshot(); }}
                disabled={savingSnapshot || health.desktopSnapshot.saving}
                className="shrink-0 whitespace-nowrap rounded-xl border border-border px-3 py-2 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-60"
              >
                {savingSnapshot || health.desktopSnapshot.saving ? 'Saving…' : 'Save desktop snapshot'}
              </button>
            </div>
          </div>
        )}

        <div className="app-section md:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold">Device storage</p>
              <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                Estimated origin storage: {formatBytes(storageInfo.usage)} of {formatBytes(storageInfo.quota)}.
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {storageInfo.persistent === true
                  ? 'Persistent storage is enabled.'
                  : storageInfo.persistent === false
                    ? 'Storage uses the host’s default retention policy.'
                    : 'Storage retention status is unavailable.'}
              </p>
            </div>
            {storageInfo.persistent !== true && typeof navigator.storage?.persist === 'function' && (
              <button
                type="button"
                onClick={() => { void requestPersistence(); }}
                disabled={requestingPersistence}
                className="shrink-0 whitespace-nowrap rounded-xl border border-border px-3 py-2 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-60"
              >
                {requestingPersistence ? 'Requesting…' : 'Protect device storage'}
              </button>
            )}
          </div>
          {persistenceMessage && (
            <p role="status" className="mt-2 text-[10px] text-muted-foreground">{persistenceMessage}</p>
          )}
          <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
            Persistent storage can lower the chance that browser data is evicted under storage pressure. Keep regular backups for recovery.
          </p>
        </div>
      </div>
    </section>
  );
}
