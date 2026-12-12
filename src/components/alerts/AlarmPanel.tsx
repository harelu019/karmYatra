import { useEffect, useState } from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { BellRing, ChevronDown } from 'lucide-react';
import { BrandIcon } from '@/components/BrandIcon';
import { ChillOvertimeClock } from '@/components/chill/ChillClock';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/context/SettingsContext';
import { useWallClock } from '@/hooks/useWallClock';
import { useHasOpenDialog } from '@/hooks/useOpenDialog';
import { acknowledgeAlert, snoozeAlert, useAlertCenter } from '@/lib/alerts/service';
import { isDesktopApp } from '@/lib/platform/runtime';
import { toast } from '@/lib/toast';
import { AlertCard, needsAction } from './AlertCard';
import { SnoozeControl } from './SnoozeControl';
import './alert-center.css';

function AlarmClock() {
  const { settings } = useSettings();
  const clock = useWallClock(1000, true, 0, true);
  const date = new Date(clock);
  return (
    <time className="font-mono text-lg font-semibold tabular-nums text-foreground" dateTime={date.toISOString()}>
      {date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: settings.timeFormat === '12h' })}
    </time>
  );
}

export function AlarmPanel() {
  const { rows } = useAlertCenter();
  const active = rows
    .filter((row) => row.status === 'active' && (needsAction(row) || !['flow', 'maintenance'].includes(row.category)))
    .sort((a, b) => b.fireAt - a.fireAt || a.id.localeCompare(b.id));
  const signature = active.map((row) => row.id).sort().join('|');
  const [collapsed, setCollapsed] = useState(false);
  // Keep reminders beneath dialogs by default; the count control lets the user raise them on demand.
  const hasOpenDialog = useHasOpenDialog();
  const [raised, setRaised] = useState(false);
  useEffect(() => {
    if (!hasOpenDialog) setRaised(false);
  }, [hasOpenDialog]);
  const showIndicator = hasOpenDialog && !raised && active.length > 0;
  const [attentionRequest, setAttentionRequest] = useState<number | null>(null);
  useEffect(() => {
    setCollapsed(false);
  }, [signature]);
  useEffect(() => {
    if (!isDesktopApp()) return;
    let disposed = false;
    const registration = listen<{ requestId: number }>('desktop:attention-requested', ({ payload }) => {
      if (!disposed) {
        setCollapsed(false);
        setAttentionRequest(payload.requestId);
      }
    });
    return () => {
      disposed = true;
      void registration.then((stop) => stop()).catch(() => {});
    };
  }, []);

  const centered = !collapsed && (attentionRequest !== null || active.some((row) => row.attention));
  useEffect(() => {
    if (attentionRequest === null || !signature || !centered) return;
    const frame = requestAnimationFrame(() => {
      void invoke('attention_panel_ready', { requestId: attentionRequest }).catch(() => {});
    });
    return () => cancelAnimationFrame(frame);
  }, [signature, attentionRequest, centered]);
  useEffect(() => {
    if (!signature) setAttentionRequest(null);
  }, [signature]);
  if (!active.length) return null;
  const stopAll = () => Promise.all(active.map((row) => acknowledgeAlert(row.id))).catch(() => toast.error('Some alerts could not be stopped. Try again.'));
  const heading = active.length > 1 ? `${active.length} active alarms` : 'Active alarm';
  const minimize = () => {
    setCollapsed(true);
    setAttentionRequest(null);
  };

  if (centered)
    return (
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open) minimize();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="ui-scrim fixed inset-0 z-[11400] bg-black/55" />
          <Dialog.Content
            popupLayout="stage"
            data-snooze-portal-host="true"
            className="ui-dialog app-popup-surface ky-alarm-surface fixed left-1/2 top-1/2 z-[11401] max-h-[calc(100dvh-1.5rem)] w-[min(34rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-visible rounded-[var(--app-radius-panel)] border border-border bg-popover shadow-xl"
          >
            <div className="grid max-h-[calc(100dvh-1.5rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-[var(--app-radius-panel)]">
              <Dialog.Header className="relative flex items-start justify-between gap-2 border-b border-border/60 px-5 py-4 sm:px-6">
                <BrandIcon className="pointer-events-none absolute -right-3 -top-6 size-40 text-primary opacity-[.055]" />
                <div className="relative flex min-w-0 items-center gap-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                    <BrandIcon className="size-5" />
                  </span>
                  <div>
                    <p className="text-[10px] font-semibold tracking-[.16em] text-primary">karmyatra.</p>
                    <Dialog.Title className="font-serif text-lg font-semibold">{heading}</Dialog.Title>
                  </div>
                </div>
                <AlarmClock />
              </Dialog.Header>
              <Dialog.Body className="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-4 sm:p-5">
                {active.map((row) => (
                  <div key={row.id} className="ui-enter-surface">
                    <AlertCard row={row} spotlight onOpen={minimize} />
                  </div>
                ))}
              </Dialog.Body>
              <Dialog.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-5 py-3">
                <Dialog.Description className="text-xs text-muted-foreground">Stopping the alarm keeps the timer running.</Dialog.Description>
                <div className="flex flex-wrap gap-1">
                  {active.length > 1 && (
                    <Button size="sm" variant="outline" onClick={() => void stopAll()}>
                      Stop all
                    </Button>
                  )}
                  <Dialog.Close asChild>
                    <Button size="sm" variant="ghost">
                      Minimize
                    </Button>
                  </Dialog.Close>
                </div>
              </Dialog.Footer>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );

  return (
    <>
      {showIndicator && (
        <button
          type="button"
          onClick={() => setRaised(true)}
          aria-label={`${active.length} active ${active.length === 1 ? 'reminder' : 'reminders'}. Show above this dialog`}
          className="app-popup-surface pointer-events-auto fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] right-3 z-[10070] inline-flex items-center gap-1.5 rounded-full border border-border bg-popover px-2.5 py-1.5 text-xs font-semibold text-foreground shadow-lg ui-control md:bottom-4 sm:right-6"
        >
          <BellRing className="size-3.5 text-primary" aria-hidden="true" />
          <span className="tabular-nums">{active.length}</span>
        </button>
      )}
    <aside
      aria-label="Active reminders"
      className={`ky-alarm-panel app-popup-surface pointer-events-auto fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] right-3 ${raised ? 'z-[10070]' : 'z-[45]'} w-[min(26rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-popover p-3 shadow-lg md:bottom-4 sm:right-6`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          minimize();
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          className="flex min-h-9 items-center gap-2 rounded-lg px-1 text-sm font-semibold"
          onClick={() => setCollapsed((value) => !value)}
        >
          <BellRing className="size-4 text-primary" />
          <span role="status">{active.length === 1 ? active[0].title : `${active.length} reminders`}</span>
          <ChevronDown className={`size-4 transition-transform motion-reduce:transition-none ${collapsed ? 'rotate-180' : ''}`} />
        </button>
        {active.length > 1 && (
          <Button size="sm" variant="outline" onClick={() => void stopAll()}>
            Stop all
          </Button>
        )}
      </div>
      {!collapsed ? (
        <div className="mt-2 max-h-[min(50dvh,23rem)] space-y-2 overflow-y-auto">
          {active.map((row) => (
            <AlertCard key={row.id} row={row} />
          ))}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {active[0].timerContext?.breakDeadline !== undefined && (
            <span className="font-mono text-sm font-semibold">
              <ChillOvertimeClock deadline={active[0].timerContext.breakDeadline} plannedSeconds={active[0].timerContext.breakDurationSeconds} keepRunningDuringImmersion />
            </span>
          )}
          <Button
            size="sm"
            onClick={() => {
              void acknowledgeAlert(active[0].id)?.catch(() => toast.error('Could not stop the alarm.'));
            }}
          >
            Stop {active.length > 1 ? 'first alert' : 'alert'}
          </Button>
          <SnoozeControl
            size="sm"
            onSnooze={(chosenMinutes) => {
              const pending = snoozeAlert(active[0].id, chosenMinutes);
              if (!pending) return;
              return pending.catch(() => {
                toast.error('Could not snooze the alert.');
              });
            }}
          />
        </div>
      )}
    </aside>
    </>
  );
}
