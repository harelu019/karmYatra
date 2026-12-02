import * as React from 'react';
import { db } from '@/lib/firebase';
import { readAccountOutbox, type AccountOutboxRecord } from '@/lib/storage/localDatabase';
import { previewAccountSyncIssue, resolveAccountSyncIssue, type AccountSyncIssuePreview, type AccountSyncResolution } from '@/lib/accountSyncRecovery';
import { Link } from 'wouter';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { dismissOfflineIntent } from '@/lib/offlineIntentQueue';
import { saveDesktopWorkspaceSnapshot } from '@/lib/platform/desktopSnapshots';
import { retryWorkspaceSync, useWorkspaceSyncHealth } from '@/lib/syncHealth';
import { toast } from '@/lib/toast';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface SidebarConnectionStatusProps {
  collapsed: boolean;
  onNavigate?: () => void;
}

export function SidebarConnectionStatus({ collapsed, onNavigate }: SidebarConnectionStatusProps) {
  const { user, isLocalWorkspace, isOfflineSession, signOut } = useAuth();
  const { settings } = useSettings();
  const systemReducedMotion = usePrefersReducedMotion();
  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);
  const uid = user?.uid ?? '';
  const health = useWorkspaceSyncHealth(uid, isLocalWorkspace, isOfflineSession);
  const [open, setOpen] = React.useState(false);
  const [retrying, setRetrying] = React.useState(false);
  const [savingSnapshot, setSavingSnapshot] = React.useState(false);
  const [accountIssues, setAccountIssues] = React.useState<AccountOutboxRecord[]>([]);
  const [review, setReview] = React.useState<{ id: string; rows: AccountSyncIssuePreview[] } | null>(null);
  const [resolving, setResolving] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    setReview(null);
    if (!uid || isLocalWorkspace) { setAccountIssues([]); return; }
    void readAccountOutbox(uid).then(records => {
      if (active) setAccountIssues(records.filter(item => item.state === 'failed' || item.state === 'conflict'));
    }).catch(() => {});
    return () => { active = false; };
  }, [uid, isLocalWorkspace, open, health.writeHealth.lastWriteError, health.writeHealth.bufferedWrites]);

  const handleReviewAccountIssue = async (item: AccountOutboxRecord) => {
    setResolving(item.id);
    try { setReview({ id: item.id, rows: await previewAccountSyncIssue(db, uid, item) }); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Cloud version could not load.'); }
    finally { setResolving(null); }
  };

  const handleResolveAccountIssue = async (id: string, choice: AccountSyncResolution) => {
    if (review?.id !== id) return;
    setResolving(id);
    try {
      await resolveAccountSyncIssue(db, uid, id, choice, review.rows);
      setAccountIssues((await readAccountOutbox(uid)).filter(item => item.state === 'failed' || item.state === 'conflict'));
      setReview(null);
      toast.success(choice === 'keep-local' ? 'This device version is queued for sync. Later edits are preserved.' : 'Cloud version restored. Later local edits are preserved.');
    } catch (error) {
      setReview(null);
      toast.error(error instanceof Error ? error.message : 'The sync decision could not be saved.');
    } finally { setResolving(null); }
  };

  const nextSyncAt = health.writeHealth.nextSyncAt;
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (health.mode !== 'scheduled' || nextSyncAt === null) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [health.mode, nextSyncAt]);

  if (!uid) return null;

  const badgeCount = health.failedCount > 0 ? health.failedCount : health.pendingCount;
  const secondsUntilSync =
    health.mode === 'scheduled' && nextSyncAt !== null
      ? Math.max(1, Math.ceil((nextSyncAt - nowMs) / 1000))
      : null;

  const visual = (() => {
    switch (health.mode) {
      case 'device':
        return {
          icon: HardDrive,
          toneClass: 'text-emerald-600 dark:text-emerald-300',
          pillClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
          title: 'On-device workspace',
        };
      case 'attention':
        return {
          icon: AlertTriangle,
          toneClass: 'text-rose-600 dark:text-rose-300',
          pillClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
          title: 'Sync needs review',
        };
      case 'offline':
        return {
          icon: WifiOff,
          toneClass: 'text-amber-600 dark:text-amber-300',
          pillClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
          title: 'Working offline',
        };
      case 'scheduled':
        return {
          icon: Clock3,
          toneClass: 'text-indigo-600 dark:text-indigo-300',
          pillClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
          title: secondsUntilSync !== null ? `Sync in ${secondsUntilSync}s` : 'Sync scheduled',
        };
      case 'syncing':
        return {
          icon: RefreshCw,
          toneClass: 'text-sky-600 dark:text-sky-300',
          pillClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
          title: 'Syncing changes',
        };
      default:
        return {
          icon: CheckCircle2,
          toneClass: 'text-emerald-600 dark:text-emerald-300',
          pillClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
          title: 'Synced',
        };
    }
  })();

  const StatusIcon = visual.icon;

  const handleRetrySync = async () => {
    if (!uid || isLocalWorkspace || retrying) return;
    if (!health.isOnline) {
      toast.warning('Connect to the internet to finish syncing queued changes.');
      return;
    }
    setRetrying(true);
    try {
      const result = await retryWorkspaceSync(uid, true);
      if (result.failed > 0) {
        toast.warning(`${result.failed} queued change${result.failed === 1 ? '' : 's'} still need attention.`);
      } else if (result.remaining > 0) {
        toast.info(`${result.remaining} change${result.remaining === 1 ? ' is' : 's are'} saved locally and still waiting to sync.`);
      } else if (result.flushed > 0) {
        toast.success(`Synced ${result.flushed} queued change${result.flushed === 1 ? '' : 's'}.`);
      } else {
        toast.success('Workspace sync checked — everything is up to date.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Sync could not complete.');
    } finally {
      setRetrying(false);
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

  const handleDismissIntent = async (id: string) => {
    try {
      await dismissOfflineIntent(id);
      toast.info('Removed queued action.');
    } catch {
      toast.error('Could not remove queued action.');
    }
  };

  const triggerButton = (
    <button
      type="button"
      aria-label={`Sync status: ${health.label}`}
      className="sidebar-link group relative flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className={`sidebar-icon relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${visual.toneClass}`}>
        <StatusIcon
          className={`h-4 w-4 ${health.mode === 'syncing' && !reducedMotion ? 'animate-spin' : ''}`}
          strokeWidth={2}
          aria-hidden="true"
        />
      </span>
      {!collapsed && (
        <>
          <span className="relative z-10 min-w-0 flex-1 truncate text-left text-foreground/90">
            Sync
          </span>
          {badgeCount > 0 && <span className={`relative z-10 shrink-0 rounded-md border px-1 text-[10px] font-semibold tabular-nums ${visual.pillClass}`}>
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>}
        </>
      )}
      {collapsed && badgeCount > 0 && (
        <span className={`absolute right-1.5 top-1.5 z-20 min-w-4 rounded-full border px-1 text-center text-[9px] font-bold leading-4 tabular-nums ${visual.pillClass}`}>
          {badgeCount > 99 ? '99+' : badgeCount}
        </span>
      )}
    </button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {collapsed ? (
        <Tooltip delayDuration={150}>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" className="text-xs font-semibold">
            {health.label} — {health.detail}
          </TooltipContent>
        </Tooltip>
      ) : (
        <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      )}

      <PopoverContent side="top" align="start" scrollClassName="space-y-3" className="w-80 p-3.5">
        <div className="flex items-start gap-2.5">
          <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${visual.pillClass}`}>
            <StatusIcon
              className={`h-3.5 w-3.5 ${health.mode === 'syncing' && !reducedMotion ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground">{visual.title}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{health.detail}</p>
          </div>
        </div>

        {isOfflineSession && !isLocalWorkspace && (
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-800 dark:text-amber-200">
            Your account workspace is restored from this device. Pending changes stay here until your account reconnects.
            {health.isOnline && <button type="button" className="mt-2 block font-semibold underline underline-offset-2" onClick={() => { void signOut().catch(error => toast.error(error instanceof Error ? error.message : 'Could not return to sign-in.')); }}>Sign in again</button>}
          </div>
        )}

        {!isLocalWorkspace && (
          <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border/60 bg-muted/30 p-2 text-center">
            <div>
              <p className="text-[10px] text-muted-foreground">Writes</p>
              <p className="text-xs font-semibold tabular-nums text-foreground">
                {health.writeHealth.bufferedWrites + health.writeHealth.pendingWrites + health.writeHealth.pendingSnapshotWrites}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Queued</p>
              <p className="text-xs font-semibold tabular-nums text-foreground">
                {health.queuedIntents.length}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Reviews</p>
              <p className="text-xs font-semibold tabular-nums text-foreground">
                {health.pendingDayClosures.length}
              </p>
            </div>
          </div>
        )}

        {accountIssues.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-foreground">Saved changes needing review</p>
            <p className="text-[10px] leading-relaxed text-muted-foreground">Compare this device with the latest cloud version. Any later edits stay queued.</p>
            {accountIssues.map(item => (
              <div key={item.id} className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
                <p className="text-[11px] font-medium text-foreground">{[...new Set(item.ops.map(op => String(op.path).split('/')[2]))].join(', ')} · {item.ops.length} change{item.ops.length === 1 ? '' : 's'}</p>
                <p className="text-[10px] leading-relaxed text-muted-foreground">{item.lastError || 'This saved change could not sync.'}</p>
                {review?.id === item.id ? (
                  <>
                    {review.rows.map(row => (
                      <details key={row.path} className="text-[10px] text-muted-foreground">
                        <summary className="cursor-pointer font-medium text-foreground">{String(row.local?.title || row.server?.title || row.path.split('/').slice(-2).join('/'))}</summary>
                        <p className="mt-2 font-semibold">This device</p>
                        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-1.5">{row.local ? JSON.stringify(row.local, null, 2) : 'Deleted on this device'}</pre>
                        <p className="mt-2 font-semibold">Latest cloud version</p>
                        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-1.5">{row.server ? JSON.stringify(row.server, null, 2) : 'Deleted from the cloud'}</pre>
                      </details>
                    ))}
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={Boolean(resolving) || !health.isOnline || isOfflineSession} onClick={() => { void handleResolveAccountIssue(item.id, 'keep-local'); }} className="rounded-md bg-primary px-2 py-1.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">Keep this device version</button>
                      <button type="button" disabled={Boolean(resolving) || !health.isOnline || isOfflineSession} onClick={() => { void handleResolveAccountIssue(item.id, 'use-server'); }} className="rounded-md border border-border bg-background px-2 py-1.5 text-[10px] font-semibold text-foreground disabled:opacity-50">Use cloud version</button>
                    </div>
                  </>
                ) : <button type="button" disabled={Boolean(resolving) || !health.isOnline || isOfflineSession} onClick={() => { void handleReviewAccountIssue(item); }} className="rounded-md border border-border bg-background px-2 py-1.5 text-[10px] font-semibold text-foreground disabled:opacity-50">{resolving === item.id ? 'Loading cloud version…' : 'Compare versions'}</button>}
              </div>
            ))}
          </div>
        )}

        {health.queuedIntents.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Queued actions
            </p>
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
              {health.queuedIntents.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-border/60 bg-card/60 px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-medium text-foreground">{item.label}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {item.state === 'failed'
                        ? item.lastError || 'Needs review'
                        : item.state === 'replaying'
                          ? 'Syncing…'
                          : 'Waiting for connection'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { void handleDismissIntent(item.id); }}
                    aria-label={`Dismiss ${item.label}`}
                    className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {health.desktopSnapshot.supported && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span>Desktop backup</span>
              </p>
              <p className="mt-0.5 truncate text-[10px] tabular-nums text-muted-foreground">
                {health.desktopSnapshot.saving || savingSnapshot
                  ? 'Saving snapshot…'
                  : health.desktopSnapshot.lastSavedAt
                    ? `Saved ${new Date(health.desktopSnapshot.lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : 'Not saved yet'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => { void handleSaveSnapshot(); }}
              disabled={savingSnapshot || health.desktopSnapshot.saving}
              className="shrink-0 whitespace-nowrap rounded-lg border border-border/70 bg-background px-2 py-1 text-[10px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              Save now
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2">
          {!isLocalWorkspace ? (
            <button
              type="button"
              onClick={() => { void handleRetrySync(); }}
              disabled={retrying || !health.isOnline || isOfflineSession}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${retrying && !reducedMotion ? 'animate-spin' : ''}`} />
              <span>
                {retrying
                  ? 'Syncing…'
                  : health.failedCount > 0
                    ? 'Retry sync'
                    : 'Sync now'}
              </span>
            </button>
          ) : (
            <span className="text-[10px] text-muted-foreground">Stored offline on device</span>
          )}

          <PopoverClose asChild>
            <Link
              href="/settings?category=data"
              onClick={onNavigate}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-border/70 px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
            >
              Data health
            </Link>
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}
