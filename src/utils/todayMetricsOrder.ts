export const TODAY_METRIC_IDS = [
  'estimate',
  'timeLeft',
  'focus',
  'break',
  'done',
  'untracked',
  'daySpent',
] as const;

export type TodayMetricId = (typeof TODAY_METRIC_IDS)[number];

export const DEFAULT_TODAY_METRICS_ORDER: readonly TodayMetricId[] = TODAY_METRIC_IDS;

const VALID_ID_SET = new Set<string>(TODAY_METRIC_IDS);

export const TODAY_METRIC_LABELS: Record<TodayMetricId, string> = {
  estimate: 'Estimate',
  timeLeft: 'Time Left',
  focus: 'Focus',
  break: 'Break',
  done: 'Done',
  untracked: 'Untracked',
  daySpent: 'Day Spent',
};

/**
 * Normalizes a persisted Today metrics order by deduplicating valid IDs,
 * dropping unknown entries, and appending any newly added IDs in default order.
 */
export function normalizeTodayMetricsOrder(raw: unknown): TodayMetricId[] {
  const seen = new Set<TodayMetricId>();
  const normalized: TodayMetricId[] = [];
  if (Array.isArray(raw)) {
    for (const value of raw) {
      if (typeof value === 'string' && VALID_ID_SET.has(value)) {
        const id = value as TodayMetricId;
        if (!seen.has(id)) {
          seen.add(id);
          normalized.push(id);
        }
      }
    }
  }
  for (const fallbackId of TODAY_METRIC_IDS) {
    if (!seen.has(fallbackId)) {
      seen.add(fallbackId);
      normalized.push(fallbackId);
    }
  }
  return normalized;
}

/** Moves `fromId` to `toIndex` without mutating the source array. */
export function moveTodayMetric(
  order: readonly TodayMetricId[],
  fromId: TodayMetricId,
  toIndex: number,
): TodayMetricId[] {
  const normalized = normalizeTodayMetricsOrder(order);
  const fromIndex = normalized.indexOf(fromId);
  if (fromIndex === -1) return normalized;
  const clampedIndex = Math.max(0, Math.min(normalized.length - 1, Math.trunc(toIndex)));
  if (clampedIndex === fromIndex) return normalized;
  const next = [...normalized];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedIndex, 0, moved);
  return next;
}

/** Shifts a metric left (-1) or right (+1) for keyboard reordering. */
export function shiftTodayMetric(
  order: readonly TodayMetricId[],
  id: TodayMetricId,
  delta: -1 | 1,
): TodayMetricId[] {
  const normalized = normalizeTodayMetricsOrder(order);
  const index = normalized.indexOf(id);
  if (index === -1) return normalized;
  return moveTodayMetric(normalized, id, index + delta);
}
