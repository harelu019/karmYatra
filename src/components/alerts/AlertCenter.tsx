import { Suspense, lazy, useState } from 'react';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAlertCenter } from '@/lib/alerts/service';
import { needsAction } from './AlertCard';

const LazyAlertCenterPopover = lazy(() =>
  import('./AlertCenterPopover').then((module) => ({ default: module.AlertCenterPopover })),
);

export function AlertCenter() {
  const { rows, error, arming, remoteStale } = useAlertCenter();
  const [open, setOpen] = useState(false);
  const [openedOnce, setOpenedOnce] = useState(false);
  const active = rows.filter((r) => r.status === 'active').sort((a, b) => b.fireAt - a.fireAt);
  const pending = rows.filter((r) => r.status === 'armed').sort((a, b) => a.fireAt - b.fireAt);
  const recent = rows.filter((r) => r.status !== 'armed').sort((a, b) => b.updatedAt - a.updatedAt);
  const missed = recent.filter((row) => row.status === 'expired');
  const count = active.filter(needsAction).length + missed.length;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setOpenedOnce(true);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="touch-target-expand relative size-8 shrink-0 rounded-[9px] border border-border/70 bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:rounded-[10px]"
          aria-label={`Alert center${count ? ', ' + count + ' need attention' : ''}`}
          title="Alert center"
        >
          <Bell className="size-3.5 sm:size-4" />
          {(count > 0 || error) && (
            <span className="absolute -right-0.5 -top-0.5 min-w-3.5 rounded-md bg-primary px-1 text-center text-[8.5px] font-bold leading-3.5 tabular-nums text-primary-foreground shadow-sm sm:right-0.5 sm:top-0.5 sm:text-[9px]">
              {count || '!'}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Alert center"
        className="w-[min(24rem,calc(100vw-1rem))] p-0 sm:w-[min(26rem,calc(100vw-1rem))]"
        scrollClassName="p-3 sm:p-4"
        onInteractOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-snooze-popover]')) event.preventDefault();
        }}
      >
        {(open || openedOnce) && (
          <Suspense fallback={<div className="py-6 text-center text-xs text-muted-foreground">Loading alerts…</div>}>
            <LazyAlertCenterPopover
              rows={rows}
              error={error}
              arming={arming}
              remoteStale={remoteStale}
              active={active}
              pending={pending}
              recent={recent}
              missed={missed}
              onClose={() => setOpen(false)}
            />
          </Suspense>
        )}
      </PopoverContent>
    </Popover>
  );
}
