import * as React from 'react';
import { AlertTriangle, CheckCircle2, Clock3, HardDrive, Wifi, WifiOff } from 'lucide-react';
import { getCloudWriteHealth, subscribeCloudWriteHealth, type CloudWriteHealth } from '@/lib/dataStore';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useAuth } from '@/context/AuthContext';

type StorageInfo = { available: boolean; usage: number | null; quota: number | null; persistent: boolean | null };

function formatBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let number = value / 1024;
  let unit = 0;
  while (number >= 1024 && unit < units.length - 1) { number /= 1024; unit += 1; }
  return `${number.toFixed(1)} ${units[unit]}`;
}

export function OfflineDataHealthPanel({ lastBackupAt, backupReminderEnabled }: { lastBackupAt: number | null; backupReminderEnabled: boolean }) {
  const { isLocalWorkspace } = useAuth();
  const { isOnline } = useOnlineStatus();
  const [writeHealth, setWriteHealth] = React.useState<CloudWriteHealth>(() => getCloudWriteHealth());
  const [storageInfo, setStorageInfo] = React.useState<StorageInfo>({ available: false, usage: null, quota: null, persistent: null });
  const [requestingPersistence, setRequestingPersistence] = React.useState(false);
  const [persistenceMessage, setPersistenceMessage] = React.useState('');

  React.useEffect(() => subscribeCloudWriteHealth(setWriteHealth), []);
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
    return () => { cancelled = true; };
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
      setPersistenceMessage(granted || persistent ? 'Storage protection is enabled for this app.' : 'The browser kept its default storage policy.');
    } catch {
      setPersistenceMessage('Storage protection could not be requested on this device.');
    } finally {
      setRequestingPersistence(false);
    }
  };

  const backupDue = !lastBackupAt || Date.now() - lastBackupAt > 30 * 24 * 60 * 60 * 1000;
  const saveStatus = isLocalWorkspace
    ? { label: 'Saved on this device', detail: 'This workspace writes to local device storage and does not need a network connection.', icon: CheckCircle2, color: 'text-emerald-300' }
    : writeHealth.lastWriteError
      ? { label: 'Needs attention', detail: 'A recent cloud save failed. Reconnect and try the change again.', icon: AlertTriangle, color: 'text-rose-300' }
      : writeHealth.pendingWrites > 0
        ? { label: 'Waiting to sync', detail: `${writeHealth.pendingWrites} cloud change${writeHealth.pendingWrites === 1 ? '' : 's'} still waiting for confirmation.`, icon: Clock3, color: 'text-amber-300' }
        : !isOnline
          ? { label: 'Offline', detail: 'The app is offline. New cloud changes will sync after the connection returns.', icon: WifiOff, color: 'text-amber-300' }
          : { label: 'Saved and synced', detail: 'No cloud changes are waiting to sync.', icon: CheckCircle2, color: 'text-emerald-300' };
  const StatusIcon = saveStatus.icon;

  return <section className="rounded-3xl border border-border/60 bg-card/70 p-5 backdrop-blur-md">
    <div className="mb-4 flex items-center gap-2"><HardDrive className="h-4 w-4 text-primary" /><h4 className="text-sm font-semibold">Offline and data health</h4></div>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
        <div className="flex items-center gap-2"><StatusIcon className={`h-4 w-4 ${saveStatus.color}`} /><p className="text-xs font-semibold">{saveStatus.label}</p></div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{saveStatus.detail}</p>
        <p className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">{isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{isOnline ? 'Internet available' : 'No internet connection'}</p>
      </div>
      <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
        <p className="text-xs font-semibold">Last full backup</p>
        <p className="mt-2 text-[11px] text-muted-foreground">{lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'No successful backup recorded on this device.'}</p>
        {backupReminderEnabled && backupDue && <p className="mt-2 text-[11px] leading-relaxed text-amber-200">A gentle reminder: consider exporting a full backup. A local or cloud copy is not a substitute for a backup file.</p>}
      </div>
      <div className="rounded-2xl border border-border/50 bg-background/40 p-4 md:col-span-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-xs font-semibold">Device storage</p><p className="mt-1 text-[11px] text-muted-foreground">Estimated origin storage: {formatBytes(storageInfo.usage)} of {formatBytes(storageInfo.quota)}.</p><p className="mt-1 text-[10px] text-muted-foreground">{storageInfo.persistent === true ? 'Persistent storage is enabled.' : storageInfo.persistent === false ? 'Storage uses the host’s default retention policy.' : 'Storage retention status is unavailable.'}</p></div>
          {storageInfo.persistent !== true && typeof navigator.storage?.persist === 'function' && <button type="button" onClick={() => { void requestPersistence(); }} disabled={requestingPersistence} className="rounded-xl border border-border px-3 py-2 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-60">{requestingPersistence ? 'Requesting…' : 'Protect device storage'}</button>}
        </div>
        {persistenceMessage && <p role="status" className="mt-2 text-[10px] text-muted-foreground">{persistenceMessage}</p>}
        <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">Persistent storage can lower the chance that browser data is evicted under storage pressure. Keep regular backups for recovery.</p>
      </div>
    </div>
  </section>;
}
