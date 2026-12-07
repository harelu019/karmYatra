import { useSettings } from '@/context/SettingsContext';
import { activityDateId, normalizeDayBoundary } from '@/utils/activityDay';
import { toLocalDateId } from '@/utils/localDate';
import { useWallClock } from './useWallClock';

export function useActivityDay() {
  const { settings } = useSettings();
  const now = new Date(useWallClock(60_000, true, 0, true));
  const boundaryHour = normalizeDayBoundary(settings.dayBoundaryHour);
  const todayId = activityDateId(now, boundaryHour);
  const calendarId = toLocalDateId(now);
  return { todayId, calendarId, boundaryHour, isLateNight: todayId !== calendarId };
}
