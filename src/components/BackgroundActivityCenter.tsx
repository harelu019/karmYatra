import * as React from 'react';
import { AlertCircle, CheckCircle2, Clock3, LoaderCircle, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  dismissBackgroundActivity,
  getBackgroundActivities,
  subscribeBackgroundActivities,
  type BackgroundActivity,
} from '@/lib/backgroundActivities';
import {
  getCloudReadHealth,
  getCloudWriteHealth,
  subscribeCloudReadHealth,
  subscribeCloudWriteHealth,
  type CloudReadHealth,
  type CloudWriteHealth,
} from '@/lib/dataStore';
import { useAuth } from '@/context/AuthContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

function useActivities(): BackgroundActivity[] {
  return React.useSyncExternalStore(subscribeBackgroundActivities, getBackgroundActivities, getBackgroundActivities);
}

function useCloudReadHealth(): CloudReadHealth {
  return React.useSyncExternalStore(subscribeCloudReadHealth, getCloudReadHealth, getCloudReadHealth);
}

function useCloudWriteHealth(): CloudWriteHealth {
  return React.useSyncExternalStore(subscribeCloudWriteHealth, getCloudWriteHealth, getCloudWriteHealth);
}

type DisplayActivity = BackgroundActivity & { persistent?: boolean };

function activityPercent(activity: BackgroundActivity): number | null {
  if (!activity.progress || activity.progress.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round(activity.progress.current / activity.progress.total * 100)));
}

function ActivityRow({ activity, persistent = false, activeWorkspaceKey }: { activity: DisplayActivity; persistent?: boolean; activeWorkspaceKey: string }) {
  const Icon = activity.status === 'failed'
    ? AlertCircle
    : activity.status === 'completed'
      ? CheckCircle2
      : activity.status === 'queued'
        ? Clock3
        : LoaderCircle;
  const percent = activityPercent(activity);

  return (
    <li className="rounded-xl border border-border/60 bg-background/55 p-3">
      <div className="flex items-start gap-2.5">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${activity.status === 'failed' ? 'text-destructive' : activity.status === 'completed' ? 'text-emerald-500' : 'text-primary'} ${activity.status === 'running' ? 'animate-spin' : ''}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold leading-5">{activity.title}</p>
            {!persistent && <button type="button" onClick={() => dismissBackgroundActivity(activity.id)} className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Dismiss ${activity.title}`}><X className="h-3.5 w-3.5" /></button>}
          </div>
          {(activity.detail || activity.workspaceKey && activity.workspaceKey !== activeWorkspaceKey) && <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {activity.detail}{activity.workspaceKey && activity.workspaceKey !== activeWorkspaceKey ? ' · Finishing in the previous workspace.' : ''}
          </p>}
          {activity.error && <p role="alert" className="mt-1.5 text-[11px] leading-relaxed text-destructive">{activity.error}</p>}
          {percent !== null && <div className="mt-2.5">
            <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground"><span>{activity.progress?.current.toLocaleString()} of {activity.progress?.total.toLocaleString()} {activity.progress?.unit ?? 'items'}</span><span>{percent}%</span></div>
            <div role="progressbar" aria-label={activity.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${percent}%` }} /></div>
          </div>}
        </div>
      </div>
    </li>
  );
}

export function BackgroundActivityCenter() {
  const activities = useActivities();
  const reads = useCloudReadHealth();
  const writes = useCloudWriteHealth();
  const { isLocalWorkspace, user } = useAuth();
  const { isOnline } = useOnlineStatus();
  const activeWorkspaceKey = isLocalWorkspace ? 'device' : user?.uid ? `account:${user.uid}` : 'account-login';

  const persistentActivities = React.useMemo<DisplayActivity[]>(() => {
    const items: DisplayActivity[] = [];
    if (!isLocalWorkspace && reads.pendingServerReads > 0) {
      items.push({
        id: 'cloud-refresh',
        title: isOnline ? 'Refreshing saved data' : 'Saved data is available offline',
        detail: isOnline
          ? `Checking ${reads.pendingServerReads} data ${reads.pendingServerReads === 1 ? 'stream' : 'streams'} for the latest copy.`
          : 'Cloud refresh will continue when the connection returns.',
        status: isOnline ? 'running' : 'queued',
        startedAt: Date.now(), updatedAt: Date.now(), persistent: true,
      });
    }
    if (!isLocalWorkspace && writes.pendingWrites > 0) {
      items.push({
        id: 'cloud-writes',
        title: 'Syncing saved changes',
        detail: `${writes.pendingWrites} ${writes.pendingWrites === 1 ? 'change is' : 'changes are'} waiting for cloud confirmation.`,
        status: isOnline ? 'running' : 'queued',
        startedAt: Date.now(), updatedAt: Date.now(), persistent: true,
      });
    }
    if (!isLocalWorkspace && reads.failedReads > 0) {
      items.push({
        id: 'cloud-read-errors',
        title: 'Some saved data could not refresh',
        detail: `${reads.failedReads} data ${reads.failedReads === 1 ? 'stream needs' : 'streams need'} attention. Reopen the affected page after checking your connection.`,
        status: 'failed',
        startedAt: Date.now(), updatedAt: Date.now(), persistent: true,
      });
    }
    if (isLocalWorkspace && reads.pendingLocalReads > 0) {
      items.push({
        id: 'local-data-load',
        title: 'Loading saved data',
        detail: `Opening ${reads.pendingLocalReads} on-device ${reads.pendingLocalReads === 1 ? 'data stream' : 'data streams'}.`,
        status: 'running',
        startedAt: Date.now(), updatedAt: Date.now(), persistent: true,
      });
    }
    if (isLocalWorkspace && reads.failedLocalReads > 0) {
      items.push({
        id: 'local-data-errors',
        title: 'Some on-device data could not load',
        detail: `${reads.failedLocalReads} data ${reads.failedLocalReads === 1 ? 'stream needs' : 'streams need'} attention. Reopen the affected page or workspace.`,
        status: 'failed',
        startedAt: Date.now(), updatedAt: Date.now(), persistent: true,
      });
    }
    if (!isLocalWorkspace && writes.lastWriteError) {
      items.push({
        id: 'cloud-write-error',
        title: 'A cloud save needs attention',
        detail: 'The change remains available on this device when supported. Reconnect and try again.',
        error: writes.lastWriteError,
        status: 'failed',
        startedAt: Date.now(), updatedAt: Date.now(), persistent: true,
      });
    }
    return items;
  }, [isLocalWorkspace, isOnline, reads.pendingServerReads, reads.failedReads, reads.pendingLocalReads, reads.failedLocalReads, writes.pendingWrites, writes.lastWriteError]);

  const visibleActivities = React.useMemo<DisplayActivity[]>(() => [
    ...activities.filter((item) => item.status !== 'completed'),
    ...persistentActivities,
    ...activities.filter((item) => item.status === 'completed'),
  ], [activities, persistentActivities]);
  const activeCount = visibleActivities.filter((item) => item.status === 'running' || item.status === 'queued').length;
  const needsAttention = visibleActivities.some((item) => item.status === 'failed');
  if (!visibleActivities.length) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${needsAttention ? 'border-destructive/40 text-destructive' : 'border-border/60'}`} aria-label={`Background activity: ${activeCount} active${needsAttention ? ', attention needed' : ''}`} title="Background activity">
          {needsAttention ? <AlertCircle className="h-4 w-4" /> : activeCount ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {activeCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold leading-none text-primary-foreground">{activeCount > 9 ? '9+' : activeCount}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(22rem,calc(100vw-1.5rem))] p-3">
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <div><p className="text-sm font-semibold">Background activity</p><p className="text-[10px] text-muted-foreground">You can keep working while these finish.</p></div>
          {activeCount > 0 && <span className="text-[10px] font-medium text-muted-foreground">{activeCount} active</span>}
        </div>
        <ul className="max-h-[min(60vh,26rem)] space-y-2 overflow-y-auto">
          {visibleActivities.map((activity) => <ActivityRow key={activity.id} activity={activity} persistent={Boolean(activity.persistent)} activeWorkspaceKey={activeWorkspaceKey} />)}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
