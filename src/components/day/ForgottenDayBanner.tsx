import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, ArrowRight } from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { useSettings } from "@/context/SettingsContext";
import { bannerMotion } from "@/lib/uiMotion";
import { toast } from "@/lib/toast";

interface ForgottenDayBannerProps {
  onOpenEndDay: (dateId: string) => void;
}

export function ForgottenDayBanner({ onOpenEndDay }: ForgottenDayBannerProps) {
  const { openDay, todayId, quickCloseDay } = useDayCycle();
  const { settings } = useSettings();
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = Boolean(settings.reduceMotion || systemReducedMotion);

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
    <AnimatePresence initial={false}>
      {visible && openDay && (
        <motion.div
          key="forgotten-day-banner"
          {...bannerMotion(reducedMotion)}
          className="bg-amber-500/10 border-b border-amber-500/25 text-xs text-foreground"
        >
          <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
              <span>
                <strong className="font-semibold text-amber-600 dark:text-amber-400">
                  Yesterday&apos;s track ({openDay.dateId}) is still open:
                </strong>{" "}
                Close it to wrap up carried tasks and transition into Today (<span className="font-mono font-medium">{todayId}</span>).
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleQuickClose}
                className="min-h-9 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 font-semibold transition text-[11px]"
              >
                Quick Close
              </button>
              <button
                type="button"
                onClick={() => onOpenEndDay(openDay.dateId)}
                className="min-h-9 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition text-[11px] flex items-center gap-1"
              >
                <span>Review &amp; Close</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

