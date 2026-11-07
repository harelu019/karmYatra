import React from "react";
import { AlertCircle, ArrowRight, Check, X } from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { toast } from "@/lib/toast";

interface ForgottenDayBannerProps {
  onOpenEndDay: (dateId: string) => void;
}

export function ForgottenDayBanner({ onOpenEndDay }: ForgottenDayBannerProps) {
  const { openDay, todayId, quickCloseDay } = useDayCycle();

  // Show only if there is an open day and it is before today!
  if (!openDay || openDay.dateId >= todayId) {
    return null;
  }

  const handleQuickClose = async () => {
    try {
      await quickCloseDay(openDay.dateId);
      toast.success(`Closed ${openDay.dateId} with summary saved.`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to close day");
    }
  };

  return (
    <div className="bg-amber-500/10 border-b border-amber-500/25 px-4 py-2.5 text-xs text-foreground flex flex-wrap items-center justify-between gap-3 animate-in slide-in-from-top-2">
      <div className="flex items-center gap-2">
        <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
        <span>
          <strong className="font-semibold text-amber-500">
            Previous day still open:
          </strong>{" "}
          Your day for <span className="font-mono font-medium">{openDay.dateId}</span> was not ended.
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleQuickClose}
          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-500 font-semibold transition text-[11px]"
        >
          Quick Close
        </button>
        <button
          type="button"
          onClick={() => onOpenEndDay(openDay.dateId)}
          className="px-2.5 py-1 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition text-[11px] flex items-center gap-1"
        >
          <span>Review & Close</span>
          <ArrowRight className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
