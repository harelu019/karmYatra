import { useState } from 'react';
import { useLocation } from 'wouter';
import { ExternalLink, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChillOvertimeClock } from '@/components/chill/ChillClock';
import type { AlertRow } from '@/lib/alerts/model';
import { alertRoute } from '@/lib/alerts/planner';
import { acknowledgeAlert, snoozeAlert } from '@/lib/alerts/service';
import { toast } from '@/lib/toast';
import { SnoozeControl } from './SnoozeControl';

const categoryName = {
  focus: 'Focus target',
  cycleBreak: 'Cycle break',
  breakCountdown: 'Break countdown',
  breakReminder: 'Break reminder',
  flow: 'Focus milestone',
  task: 'Task reminder',
  calendar: 'Calendar',
  routine: 'Routine',
  maintenance: 'Maintenance',
};

const statusName = {
  armed: 'Scheduled',
  active: 'Active',
  acknowledged: 'Stopped',
  snoozed: 'Snoozed',
  cancelled: 'Cancelled',
  expired: 'Missed',
  'quiet-hours': 'Quiet hours',
  paused: 'Paused',
};

const time = (value: number) =>
  new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const needsAction = (r: AlertRow) =>
  r.status === 'active' &&
  (r.soundMode === 'alarm' ||
    r.audio === 'blocked' ||
    r.audio === 'failed' ||
    r.banner === 'failed' ||
    r.banner === 'blocked' ||
    r.attention);

const channelSummary = (r: AlertRow) =>
  [
    r.audio === 'blocked'
      ? 'Sound blocked'
      : r.audio === 'failed'
        ? 'Sound failed'
        : r.audio === 'running' || r.audio === 'accepted'
          ? 'Audio started'
          : r.audio === 'unknown'
            ? 'Audio unconfirmed'
            : '',
    r.banner === 'accepted'
      ? 'Banner submitted'
      : r.banner === 'blocked'
        ? 'Banner blocked'
        : r.banner === 'failed'
          ? 'Banner failed'
          : r.banner === 'unknown'
            ? 'Banner unconfirmed'
            : '',
  ]
    .filter(Boolean)
    .join(' · ');

export function AlertCard({
  row,
  onOpen,
  spotlight = false,
}: {
  row: AlertRow;
  onOpen?: () => void;
  spotlight?: boolean;
}) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const path = alertRoute(row.route, row.taskId);
  const act = async (action: () => Promise<void> | undefined) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'This alert could not be updated. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const repair = row.audio === 'blocked' || row.audio === 'failed' || row.banner === 'blocked' || row.banner === 'failed';
  const context = row.timerContext;
  return (
    <article className={spotlight ? 'ky-alarm-card' : 'rounded-xl border border-border/70 bg-card p-3'}>
      <p className="text-[11px] font-medium text-muted-foreground">
        {categoryName[row.category]} · <time dateTime={new Date(row.fireAt).toISOString()}>{time(row.fireAt)}</time>
      </p>
      <h3 className={spotlight ? 'mt-3 break-words font-serif text-2xl font-semibold sm:text-3xl' : 'mt-1 break-words text-sm font-semibold'}>
        {row.title}
      </h3>
      <p className="mt-0.5 break-words text-xs text-muted-foreground">{row.body}</p>
      {row.status === 'active' && context?.breakDeadline !== undefined && (
        <p className="mt-2 font-mono text-lg font-semibold">
          <ChillOvertimeClock deadline={context.breakDeadline} plannedSeconds={context.breakDurationSeconds} keepRunningDuringImmersion />
        </p>
      )}
      {context && (context.focusCycles !== undefined || context.breakCycles !== undefined || context.taskTitle) && (
        <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs">
          {context.focusCycles !== undefined && (
            <div>
              <dt className="text-muted-foreground">Focus cycles</dt>
              <dd className="font-semibold tabular-nums">{context.focusCycles}</dd>
            </div>
          )}
          {context.breakCycles !== undefined && (
            <div>
              <dt className="text-muted-foreground">Break cycles</dt>
              <dd className="font-semibold tabular-nums">{context.breakCycles}</dd>
            </div>
          )}
          {context.taskTitle && (
            <div className="min-w-0 flex-1 basis-32">
              <dt className="text-muted-foreground">Current task</dt>
              <dd className="break-words font-semibold">{context.taskTitle}</dd>
            </div>
          )}
        </dl>
      )}
      {!spotlight && <p className="mt-2 text-xs">{[statusName[row.status], channelSummary(row)].filter(Boolean).join(' · ')}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {row.status === 'active' && (
          <>
            <Button size="sm" disabled={busy} onClick={() => void act(() => acknowledgeAlert(row.id))}>
              <VolumeX />
              {row.soundMode === 'alarm' ? 'Stop alarm' : 'Dismiss'}
            </Button>
            <SnoozeControl size="sm" disabled={busy} onSnooze={(chosenMinutes) => act(() => snoozeAlert(row.id, chosenMinutes))} />
          </>
        )}
        {path && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onOpen?.();
              navigate(path);
            }}
          >
            {row.category === 'calendar'
              ? 'Open event'
              : row.category === 'task'
                ? 'Open task'
                : row.route.startsWith('/focus')
                  ? 'Open timer'
                  : 'Open'}
            <ExternalLink />
          </Button>
        )}
        {repair && (
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              onOpen?.();
              navigate('/settings?category=notificationsSound');
            }}
          >
            Check delivery
          </Button>
        )}
      </div>
    </article>
  );
}
