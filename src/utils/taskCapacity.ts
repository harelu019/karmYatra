import type { SegmentTask } from '../types/tasks';

/** Anything with a start/end "HH:mm" time — matches both TimeSegment and SegmentTemplate. */
export interface TimeRange {
  startTime: string;
  endTime: string;
}

/** Total minutes a time range spans. Handles overnight ranges (endTime <= startTime means
 *  it wraps past midnight) the same way SegmentCard's existing formatDuration already does. */
export function getRangeDurationMinutes(range: TimeRange): number {
  const [startHour, startMinute] = range.startTime.split(':').map(Number);
  const [endHour, endMinute] = range.endTime.split(':').map(Number);
  let total = (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
  if (total <= 0) total += 24 * 60;
  return total;
}

/** Sum of estimatedMinutes across every task given, pending + finished alike.
 *  Tasks with no estimate contribute 0. */
export function getAllocatedMinutes(tasks: SegmentTask[]): number {
  return tasks.reduce((sum, task) => sum + (task.estimatedMinutes ?? 0), 0);
}

export interface SegmentCapacity {
  rangeMinutes: number;
  allocatedMinutes: number;
  /** Uncapped — can exceed 100. Display layers are responsible for clamping width to 100%. */
  fillPercent: number;
  isOverbooked: boolean;
  /** Positive = minutes still free. Negative = minutes over. */
  differenceMinutes: number;
  /** 0 when not overbooked. Otherwise (allocated - capacity) / capacity, e.g. 0.5 = 50% over. */
  overageRatio: number;
  /** True only if at least one task in the list has a positive estimatedMinutes.
   *  Callers should skip rendering the fill/label entirely when this is false. */
  hasEstimates: boolean;
}

export function getSegmentCapacity(range: TimeRange, tasks: SegmentTask[]): SegmentCapacity {
  const rangeMinutes = getRangeDurationMinutes(range);
  const hasEstimates = tasks.some((task) => (task.estimatedMinutes ?? 0) > 0);
  const allocatedMinutes = getAllocatedMinutes(tasks);
  const fillPercent = rangeMinutes > 0 ? (allocatedMinutes / rangeMinutes) * 100 : 0;
  const isOverbooked = allocatedMinutes > rangeMinutes;
  const differenceMinutes = rangeMinutes - allocatedMinutes;
  const overageRatio = isOverbooked && rangeMinutes > 0 ? (allocatedMinutes - rangeMinutes) / rangeMinutes : 0;
  return { rangeMinutes, allocatedMinutes, fillPercent, isOverbooked, differenceMinutes, overageRatio, hasEstimates };
}

/**
 * Returns an hsl() color string that smoothly shifts from the app's amber-500 tone (mild overage)
 * toward its rose-500 tone (severe overage) as overageRatio grows from 0 to maxRatio (default 1,
 * i.e. "100% over capacity" is treated as the most severe color; anything beyond just stays at
 * the most severe color — don't let the interpolation invert or wrap past that point).
 *
 * amber-500 ≈ hsl(38, 92%, 50%)   rose-500 ≈ hsl(347, 77%, 50%)
 * Interpolate hue the "short way" (38 → -13/347) so it passes through orange/red, not backward
 * through yellow-green.
 */
export function getOverageColor(overageRatio: number, maxRatio = 1): string {
  const t = Math.max(0, Math.min(1, overageRatio / maxRatio));
  const startHue = 38;
  const endHue = -13; // i.e. 347 on the wheel, taking the short path down through red
  const hue = startHue + (endHue - startHue) * t;
  const saturation = 92 - (92 - 77) * t;
  const lightness = 50;
  return `hsl(${((hue % 360) + 360) % 360}, ${saturation}%, ${lightness}%)`;
}

/** Human-readable capacity label, e.g. "40% free · 24m left" or "18% over · 11m over".
 *  Returns null when there's nothing meaningful to show (no estimates on this segment). */
export function getCapacityLabel(capacity: SegmentCapacity): string | null {
  if (!capacity.hasEstimates || capacity.rangeMinutes <= 0) return null;
  if (capacity.isOverbooked) {
    const overPercent = Math.round(capacity.overageRatio * 100);
    const overMinutes = Math.abs(capacity.differenceMinutes);
    return `${overPercent}% over · ${overMinutes}m over`;
  }
  const freePercent = Math.round(100 - capacity.fillPercent);
  return `${freePercent}% free · ${capacity.differenceMinutes}m left`;
}
