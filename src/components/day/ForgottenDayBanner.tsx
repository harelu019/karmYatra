import { CssPresence } from "@/components/ui/css-motion";
import { AlertCircle, ArrowRight } from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { toast } from "@/lib/toast";

interface ForgottenDayBannerProps {
  onOpenEndDay: (dateId: string) => void;
}

export function ForgottenDayBanner({ onOpenEndDay }: ForgottenDayBannerProps) {
  const { openDay, todayId, quickCloseDay } = useDayCycle();

  const visible = Boolean(openDay && openDay.dateId < todayId);

  const handleQuickClose = async () => {
    if (!openDay) return;
    try {
      await quickCloseDay(openDay.dateId);
      toast.success(`Closed ${openDay.dateId} with summary saved.`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to close day");
    }
  };

  return (
    <CssPresence open={Boolean(visible && openDay)}>
      {(state) => openDay && (
        <div
          key="forgotten-day-banner"
          data-state={state}
          className="ui-presence-surface rounded-xl border border-amber-500/30 bg-amber-500/10 text-[11.5px] leading-snug text-foreground shadow-sm sm:rounded-2xl sm:text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-4 sm:py-3">
            <div className="flex min-w-0 items-start gap-2 sm:items-center">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500 sm:mt-0 sm:h-4 sm:w-4" />
              <span className="min-w-0">
                <strong className="font-semibold text-amber-600 dark:text-amber-400">
                  Yesterday&apos;s track ({openDay.dateId}) is still open:
                </strong>{" "}
                Close it to wrap up carried tasks and transition into Today (<span className="whitespace-nowrap font-mono font-medium">{todayId}</span>).
              </span>
            </div>

            <div className="flex w-full items-center gap-1.5 shrink-0 sm:w-auto sm:gap-2">
              <button
                type="button"
                onClick={handleQuickClose}
                className="min-h-8 flex-1 rounded-lg bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-500/30 dark:text-amber-300 sm:min-h-9 sm:flex-initial sm:px-3 sm:py-1.5"
              >
                Quick Close
              </button>
              <button
                type="button"
                onClick={() => onOpenEndDay(openDay.dateId)}
                className="flex min-h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground transition hover:bg-primary/90 sm:min-h-9 sm:flex-initial sm:px-3 sm:py-1.5"
              >
                <span className="whitespace-nowrap">Review &amp; Close</span>
                <ArrowRight className="h-3 w-3 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}
    </CssPresence>
  );
}

