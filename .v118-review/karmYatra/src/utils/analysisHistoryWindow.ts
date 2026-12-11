import { format, subDays } from 'date-fns';

/** Shared provider window so report history decisions match the live data caches. */
export const HOT_DATA_WINDOW_DAYS = 90;

/**
 * Analysis compares the selected period with an equally sized prior period.
 * Load lifetime archives only when that full comparison span reaches outside
 * the data already kept live by the providers.
 */
export function analysisWindowNeedsFullHistory(baselineStartDateId: string): boolean {
  const hotWindowStartDateId = format(subDays(new Date(), HOT_DATA_WINDOW_DAYS), 'yyyy-MM-dd');
  return baselineStartDateId < hotWindowStartDateId;
}
