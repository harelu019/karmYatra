import { ChillOvertimeClock } from '@/components/chill/ChillClock';
import { AnimatePresence, motion } from 'framer-motion';
import * as Dialog from '@radix-ui/react-dialog';
import { BrandIcon } from '@/components/BrandIcon';
import { useSettings } from '@/context/SettingsContext';
import { useWallClock } from '@/hooks/useWallClock';
import { surfaceMotion } from '@/lib/uiMotion';
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useLocation } from 'wouter';
import { Bell, BellRing, ChevronDown, Download, ExternalLink, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import type { AlertRow } from '@/lib/alerts/model';
import { alertRoute } from '@/lib/alerts/planner';
import { acknowledgeAlert, snoozeAlert, retryAlertService, useAlertCenter } from '@/lib/alerts/service';
import { saveTextFile } from '@/lib/platform/files';
import { isDesktopApp } from '@/lib/platform/runtime';
import { toast } from '@/lib/toast';
import { SnoozeControl } from './SnoozeControl';
import './alert-center.css';

const categoryName = {focus:'Focus target',cycleBreak:'Cycle break',breakCountdown:'Break countdown',breakReminder:'Break reminder',flow:'Focus milestone',task:'Task reminder',calendar:'Calendar',routine:'Routine',maintenance:'Maintenance'};
const statusName = {armed:'Scheduled',active:'Active',acknowledged:'Stopped',snoozed:'Snoozed',cancelled:'Cancelled',expired:'Missed', 'quiet-hours':'Quiet hours',paused:'Paused'};
const time = (value: number) => new Date(value).toLocaleString(undefined,{month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});
const needsAction = (r: AlertRow) => r.status === 'active' && (r.soundMode === 'alarm' || r.audio === 'blocked' || r.audio === 'failed' || r.banner === 'failed' || r.banner === 'blocked' || r.attention);
const channelSummary = (r: AlertRow) => [
  r.audio === 'blocked' ? 'Sound blocked' : r.audio === 'failed' ? 'Sound failed' : r.audio === 'running' || r.audio === 'accepted' ? 'Audio started' : r.audio === 'unknown' ? 'Audio unconfirmed' : '',
  r.banner === 'accepted' ? 'Banner submitted' : r.banner === 'blocked' ? 'Banner blocked' : r.banner === 'failed' ? 'Banner failed' : r.banner === 'unknown' ? 'Banner unconfirmed' : '',
].filter(Boolean).join(' · ');

function AlertCard({ row, onOpen, spotlight = false }: { row: AlertRow; onOpen?: () => void; spotlight?: boolean }) {
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const path = alertRoute(row.route,row.taskId);
  const act = async (action: () => Promise<void> | undefined) => {
    if (busy) return;
    setBusy(true);
    try { await action(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'This alert could not be updated. Try again.'); }
    finally { setBusy(false); }
  };
  const repair = row.audio === 'blocked' || row.audio === 'failed' || row.banner === 'blocked' || row.banner === 'failed';
  const context = row.timerContext;
  return <article className={spotlight ? "ky-alarm-card" : "rounded-xl border border-border/70 bg-card p-3"}>
    <p className="text-[11px] font-medium text-muted-foreground">{categoryName[row.category]} · <time dateTime={new Date(row.fireAt).toISOString()}>{time(row.fireAt)}</time></p>
    <h3 className={spotlight ? "mt-3 break-words font-serif text-2xl font-semibold sm:text-3xl" : "mt-1 break-words text-sm font-semibold"}>{row.title}</h3>
    <p className="mt-0.5 break-words text-xs text-muted-foreground">{row.body}</p>
    {row.status === 'active' && context?.breakDeadline !== undefined && <p className="mt-2 font-mono text-lg font-semibold"><ChillOvertimeClock deadline={context.breakDeadline} plannedSeconds={context.breakDurationSeconds} /></p>}
    {context && (context.focusCycles !== undefined || context.breakCycles !== undefined || context.taskTitle) && <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs">
      {context.focusCycles !== undefined && <div><dt className="text-muted-foreground">Focus cycles</dt><dd className="font-semibold tabular-nums">{context.focusCycles}</dd></div>}
      {context.breakCycles !== undefined && <div><dt className="text-muted-foreground">Break cycles</dt><dd className="font-semibold tabular-nums">{context.breakCycles}</dd></div>}
      {context.taskTitle && <div className="min-w-0 flex-1 basis-32"><dt className="text-muted-foreground">Current task</dt><dd className="break-words font-semibold">{context.taskTitle}</dd></div>}
    </dl>}
    {!spotlight && <p className="mt-2 text-xs">{[statusName[row.status],channelSummary(row)].filter(Boolean).join(' · ')}</p>}
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {row.status === 'active' && <>
        <Button size="sm" disabled={busy} onClick={() => void act(() => acknowledgeAlert(row.id))}><VolumeX />{row.soundMode === 'alarm' ? 'Stop alarm' : 'Dismiss'}</Button>
        <SnoozeControl size="sm" disabled={busy} onSnooze={(chosenMinutes) => act(() => snoozeAlert(row.id, chosenMinutes))} />
      </>}
      {path && <Button variant="ghost" size="sm" onClick={() => { onOpen?.(); navigate(path); }}>{row.category === 'calendar' ? 'Open event' : row.category === 'task' ? 'Open task' : row.route.startsWith('/focus') ? 'Open timer' : 'Open'}<ExternalLink /></Button>}
      {repair && <Button variant="link" size="sm" onClick={() => {onOpen?.(); navigate('/settings?category=notificationsSound');}}>Check delivery</Button>}
    </div>
  </article>;
}

async function exportDiagnostics(rows: AlertRow[]) {
  // IDs can contain workspace, task and provider identifiers. Use ordinal references for support exports.
  const entries = rows.slice().sort((a,b) => b.updatedAt - a.updatedAt).slice(0,250).map((r,i) => ({
    occurrence:i+1, category:r.category, scheduledAt:r.fireAt, updatedAt:r.updatedAt,
    status:r.status, audio:r.audio, banner:r.banner, mode:r.soundMode,
  }));
  await saveTextFile('karmyatra-alert-diagnostics.json',JSON.stringify({version:1,platform:isDesktopApp() ? 'desktop':'web',exportedAt:Date.now(),entries},null,2),{name:'Alert diagnostics', extensions:['json']});
}

export function AlertCenter() {
  const {rows,error,arming,remoteStale} = useAlertCenter();
  const [open,setOpen] = useState(false);
  const active = rows.filter(r => r.status === 'active').sort((a,b) => b.fireAt-a.fireAt);
  const pending = rows.filter(r => r.status === 'armed').sort((a,b) => a.fireAt-b.fireAt);
  const recent = rows.filter(r => r.status !== 'armed').sort((a,b) => b.updatedAt-a.updatedAt);
  const missed = recent.filter(row => row.status === 'expired');
  const count = active.filter(needsAction).length + missed.length;
  const [reviewMissed, setReviewMissed] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const dismissMissed = async () => {
    setDismissing(true);
    try {
      await Promise.all(missed.map(row => acknowledgeAlert(row.id)));
      setReviewMissed(false);
    } catch {
      toast.error('Some missed alerts could not be dismissed. Try again.');
    } finally {
      setDismissing(false);
    }
  };
  return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild>
    <Button variant="ghost" size="icon" className="touch-target-expand relative shrink-0 rounded-xl" aria-label={`Alert center${count ? ', '+count+' need attention' : ''}`} title="Alert center"><Bell />
      {(count > 0 || error) && <span className="absolute right-1 top-1 min-w-3 rounded-md bg-primary px-1 text-center text-[9px] tabular-nums text-primary-foreground">{count || '!'}</span>}
    </Button></PopoverTrigger>
    <PopoverContent
      align="end"
      collisionPadding={8}
      aria-label="Alert center"
      className="w-[min(26rem,calc(100vw-1rem))] p-0"
      scrollClassName="p-4"
      onInteractOutside={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-snooze-popover]')) event.preventDefault();
      }}
    >
      <div className="flex items-center justify-between"><h2 className="font-serif text-xl">Alert center</h2>
        <Button size="icon" variant="ghost" aria-label="Export redacted alert diagnostics" title="Export redacted diagnostics" onClick={() => {void exportDiagnostics(rows).catch(() => toast.error('Could not export alert diagnostics.'));}}><Download /></Button></div>
      {arming && <p role="status" className="text-xs text-muted-foreground">Arming reminders…</p>}
      {error && <p role="alert" className="rounded-lg bg-muted p-2 text-xs">Reminders need attention. {error} <button className="underline" onClick={retryAlertService}>Retry</button></p>}
      {remoteStale && <p className="text-xs text-muted-foreground">Using the last timer update from your other device.</p>}
      {!!missed.length && <section aria-label="Missed reminders" className="my-2 rounded-lg bg-muted p-2 text-sm">
        <p>{missed.length} {missed.length === 1 ? 'reminder passed' : 'reminders passed'} the delivery window.</p>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" aria-expanded={reviewMissed} onClick={() => setReviewMissed(value => !value)}>{reviewMissed ? 'Hide missed' : 'Open missed'}</Button>
          <Button size="sm" variant="ghost" disabled={dismissing} onClick={() => void dismissMissed()}>Dismiss missed</Button>
        </div>
        {reviewMissed && <div className="max-h-[25dvh] space-y-1 overflow-y-auto">{missed.slice(0,100).map(row => <AlertCard key={row.id} row={row} onOpen={() => setOpen(false)} />)}</div>}
      </section>}
      <Tabs defaultValue={active.length ? 'active' : pending.length ? 'upcoming':'recent'} className="mt-2"><TabsList className="w-full">
        {['Active','Upcoming','Recent'].map(tab=><TabsTrigger className="flex-1" key={tab} value={tab.toLowerCase()}>{tab}</TabsTrigger>)}
      </TabsList>
        {([['active',active,'No active alerts.'],['upcoming',pending,'No upcoming reminders.'],['recent',recent,'No recent alerts.']] as const).map(([key,items,empty]) =>
          <TabsContent key={key} value={key} className="max-h-[min(60dvh,32rem)] space-y-2 overflow-y-auto p-0.5">
            {items.slice(0,100).map(row=><AlertCard key={row.id} row={row} onOpen={() => setOpen(false)} />)}
            {!items.length && <p className="py-5 text-center text-sm text-muted-foreground">{empty}</p>}
          </TabsContent>)}
      </Tabs>
    </PopoverContent>
  </Popover>;
}

function AlarmClock() {
  const { settings } = useSettings();
  const clock = useWallClock(1000);
  const date = new Date(clock);
  return <time className="font-mono text-lg font-semibold tabular-nums text-foreground" dateTime={date.toISOString()}>
    {date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: settings.timeFormat === '12h' })}
  </time>;
}

export function AlarmPanel() {
  const { rows } = useAlertCenter();
  const active = rows.filter(row => row.status === 'active' && (needsAction(row) || !['flow', 'maintenance'].includes(row.category)))
    .sort((a, b) => b.fireAt - a.fireAt || a.id.localeCompare(b.id));
  const signature = active.map(row => row.id).sort().join('|');
  const [collapsed, setCollapsed] = useState(false);
  const [attentionRequest, setAttentionRequest] = useState<number | null>(null);
  useEffect(() => { setCollapsed(false); }, [signature]);
  useEffect(() => {
    if (!isDesktopApp()) return;
    let disposed = false;
    const registration = listen<{ requestId: number }>('desktop:attention-requested', ({ payload }) => {
      if (!disposed) { setCollapsed(false); setAttentionRequest(payload.requestId); }
    });
    return () => { disposed = true; void registration.then(stop => stop()).catch(() => {}); };
  }, []);

  const centered = !collapsed && (attentionRequest !== null || active.some(row => row.attention));
  useEffect(() => {
    if (attentionRequest === null || !signature || !centered) return;
    const frame = requestAnimationFrame(() => {
      void invoke('attention_panel_ready', { requestId: attentionRequest }).catch(() => {});
    });
    return () => cancelAnimationFrame(frame);
  }, [signature, attentionRequest, centered]);
  useEffect(() => { if (!signature) setAttentionRequest(null); }, [signature]);
  if (!active.length) return null;
  const stopAll = () => Promise.all(active.map(row => acknowledgeAlert(row.id))).catch(() => toast.error('Some alerts could not be stopped. Try again.'));
  const heading = active.length > 1 ? `${active.length} active alarms` : 'Active alarm';
  const minimize = () => { setCollapsed(true); setAttentionRequest(null); };

  if (centered) return <Dialog.Root open onOpenChange={open => { if (!open) minimize(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="ui-scrim fixed inset-0 z-[11400] bg-black/55" />
      <Dialog.Content
        data-snooze-portal-host="true"
        className="ui-dialog app-popup-surface ky-alarm-surface fixed left-1/2 top-1/2 z-[11401] max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-visible rounded-[var(--app-radius-panel)] border border-border bg-popover shadow-xl"
      >
        <div className="grid max-h-[calc(100dvh-1.5rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-[var(--app-radius-panel)]">
          <header className="relative flex items-start justify-between gap-2 border-b border-border/60 px-5 py-4 sm:px-6">
            <BrandIcon className="pointer-events-none absolute -right-3 -top-6 size-40 text-primary opacity-[.055]" />
            <div className="relative flex min-w-0 items-center gap-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><BrandIcon className="size-5" /></span>
              <div><p className="text-[10px] font-semibold tracking-[.16em] text-primary">karmyatra.</p><Dialog.Title className="font-serif text-lg font-semibold">{heading}</Dialog.Title></div>
            </div>
            <AlarmClock />
          </header>
          <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-4 sm:p-5">
            <AnimatePresence initial={false}>{active.map(row => <motion.div key={row.id} {...surfaceMotion()}><AlertCard row={row} spotlight onOpen={minimize} /></motion.div>)}</AnimatePresence>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-5 py-3">
            <Dialog.Description className="text-xs text-muted-foreground">Stopping the alarm keeps the timer running.</Dialog.Description>
            <div className="flex flex-wrap gap-1">
              {active.length > 1 && <Button size="sm" variant="outline" onClick={() => void stopAll()}>Stop all</Button>}
              <Dialog.Close asChild><Button size="sm" variant="ghost">Minimize</Button></Dialog.Close>
            </div>
          </footer>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;

  return <aside aria-label="Active reminders" className="ky-alarm-panel app-popup-surface pointer-events-auto fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] right-3 z-[100] w-[min(26rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-popover p-3 shadow-lg md:bottom-4 sm:right-6"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); minimize(); } }}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" aria-expanded={!collapsed} className="flex min-h-9 items-center gap-2 rounded-lg px-1 text-sm font-semibold" onClick={() => setCollapsed(value => !value)}>
        <BellRing className="size-4 text-primary" /><span role="status">{active.length === 1 ? active[0].title : `${active.length} reminders`}</span><ChevronDown className={`size-4 transition-transform motion-reduce:transition-none ${collapsed ? 'rotate-180' : ''}`} />
      </button>
      {active.length > 1 && <Button size="sm" variant="outline" onClick={() => void stopAll()}>Stop all</Button>}
    </div>
    {!collapsed ? <div className="mt-2 max-h-[min(50dvh,23rem)] space-y-2 overflow-y-auto">{active.map(row => <AlertCard key={row.id} row={row} />)}</div>
      : <div className="mt-2 flex flex-wrap items-center gap-2">{active[0].timerContext?.breakDeadline !== undefined && <span className="font-mono text-sm font-semibold"><ChillOvertimeClock deadline={active[0].timerContext.breakDeadline} plannedSeconds={active[0].timerContext.breakDurationSeconds} /></span>}<Button size="sm" onClick={() => { void acknowledgeAlert(active[0].id)?.catch(() => toast.error('Could not stop the alarm.')); }}>Stop {active.length > 1 ? 'first alert' : 'alert'}</Button>
        <SnoozeControl size="sm" onSnooze={(chosenMinutes) => { const pending = snoozeAlert(active[0].id, chosenMinutes); if (!pending) return; return pending.catch(() => { toast.error('Could not snooze the alert.'); }); }} /></div>}
  </aside>;
}
