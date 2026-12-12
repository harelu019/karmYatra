import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { getReviewDayBounds } from '@/utils/dayReviewSummary';
import { useWallClock } from '@/hooks/useWallClock';

/**
 * Thin, full-width strip whose fill grows through the day (00:00 -> 100% at 23:59:59).
 * Spans the entire navigation frame, including the sidebar and header.
 */
export function DayProgressBar() {
  const now = new Date(useWallClock());
  const { todayId: clockTodayId, boundaryHour } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const [start, end] = getReviewDayBounds(todayId, boundaryHour);
  const progress = Math.max(0, Math.min(1, (now.getTime() - start) / (end - start)));

  return (
    <div
      className="h-[3px] w-full bg-muted/50"
      role="progressbar"
      aria-label="Progress through the day"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
    >
      <div
        className="h-full w-full origin-left bg-gradient-to-r from-primary to-primary/60 transition-transform duration-500 ease-linear motion-reduce:transition-none"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}
