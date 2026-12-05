import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { AlertRow } from '@/lib/alerts/model';
import { acknowledgeAlert, retryAlertService } from '@/lib/alerts/service';
import { saveTextFile } from '@/lib/platform/files';
import { isDesktopApp } from '@/lib/platform/runtime';
import { toast } from '@/lib/toast';
import { AlertCard } from './AlertCard';

async function exportDiagnostics(rows: AlertRow[]) {
  // IDs can contain workspace, task and provider identifiers. Use ordinal references for support exports.
  const entries = rows
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 250)
    .map((r, i) => ({
      occurrence: i + 1,
      category: r.category,
      scheduledAt: r.fireAt,
      updatedAt: r.updatedAt,
      status: r.status,
      audio: r.audio,
      banner: r.banner,
      mode: r.soundMode,
    }));
  await saveTextFile(
    'karmyatra-alert-diagnostics.json',
    JSON.stringify({ version: 1, platform: isDesktopApp() ? 'desktop' : 'web', exportedAt: Date.now(), entries }, null, 2),
    { name: 'Alert diagnostics', extensions: ['json'] },
  );
}

export function AlertCenterPopover({
  rows,
  error,
  arming,
  remoteStale,
  active,
  pending,
  recent,
  missed,
  onClose,
}: {
  rows: AlertRow[];
  error: string | null;
  arming: boolean;
  remoteStale: boolean;
  active: AlertRow[];
  pending: AlertRow[];
  recent: AlertRow[];
  missed: AlertRow[];
  onClose: () => void;
}) {
  const [reviewMissed, setReviewMissed] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const dismissMissed = async () => {
    setDismissing(true);
    try {
      await Promise.all(missed.map((row) => acknowledgeAlert(row.id)));
      setReviewMissed(false);
    } catch {
      toast.error('Some missed alerts could not be dismissed. Try again.');
    } finally {
      setDismissing(false);
    }
  };

  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-xl">Alert center</h2>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Export redacted alert diagnostics"
          title="Export redacted diagnostics"
          onClick={() => {
            void exportDiagnostics(rows).catch(() => toast.error('Could not export alert diagnostics.'));
          }}
        >
          <Download />
        </Button>
      </div>
      {arming && (
        <p role="status" className="text-xs text-muted-foreground">
          Arming reminders…
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-muted p-2 text-xs">
          Reminders need attention. {error}{' '}
          <button className="underline" onClick={retryAlertService}>
            Retry
          </button>
        </p>
      )}
      {remoteStale && <p className="text-xs text-muted-foreground">Using the last timer update from your other device.</p>}
      {!!missed.length && (
        <section aria-label="Missed reminders" className="my-2 rounded-lg bg-muted p-2 text-sm">
          <p>
            {missed.length} {missed.length === 1 ? 'reminder passed' : 'reminders passed'} the delivery window.
          </p>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" aria-expanded={reviewMissed} onClick={() => setReviewMissed((value) => !value)}>
              {reviewMissed ? 'Hide missed' : 'Open missed'}
            </Button>
            <Button size="sm" variant="ghost" disabled={dismissing} onClick={() => void dismissMissed()}>
              Dismiss missed
            </Button>
          </div>
          {reviewMissed && (
            <div className="max-h-[25dvh] space-y-1 overflow-y-auto">
              {missed.slice(0, 100).map((row) => (
                <AlertCard key={row.id} row={row} onOpen={onClose} />
              ))}
            </div>
          )}
        </section>
      )}
      <Tabs defaultValue={active.length ? 'active' : pending.length ? 'upcoming' : 'recent'} className="mt-2">
        <TabsList className="w-full">
          {['Active', 'Upcoming', 'Recent'].map((tab) => (
            <TabsTrigger className="flex-1" key={tab} value={tab.toLowerCase()}>
              {tab}
            </TabsTrigger>
          ))}
        </TabsList>
        {(
          [
            ['active', active, 'No active alerts.'],
            ['upcoming', pending, 'No upcoming reminders.'],
            ['recent', recent, 'No recent alerts.'],
          ] as const
        ).map(([key, items, empty]) => (
          <TabsContent key={key} value={key} className="max-h-[min(60dvh,32rem)] space-y-2 overflow-y-auto p-0.5">
            {items.slice(0, 100).map((row) => (
              <AlertCard key={row.id} row={row} onOpen={onClose} />
            ))}
            {!items.length && <p className="py-5 text-center text-sm text-muted-foreground">{empty}</p>}
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}
