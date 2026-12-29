function minutesOfDay(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function timeOnDay(date: Date, dayOffset: number, minutes: number): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset,
    Math.floor(minutes / 60), minutes % 60).getTime();
}

/** Keep the offer and the time it can assign inside the current waking window. */
export function untrackedWorkInterval(
  now: number,
  idleSince: number,
  wakeTime: string,
  bedtime: string,
  actualStartTime?: number | null,
  actualEndTime?: number | null,
  isDayOpen?: boolean,
) {
  const wake = minutesOfDay(wakeTime);
  const bed = minutesOfDay(bedtime);
  if (wake === null || bed === null || wake === bed || !Number.isFinite(now) || !Number.isFinite(idleSince)) return null;

  const date = new Date(now);
  const dayOffset = now < timeOnDay(date, 0, wake) ? -1 : 0;
  const hasActualStart = actualStartTime !== undefined && actualStartTime !== null && Number.isFinite(actualStartTime);
  const hasActualEnd = actualEndTime !== undefined && actualEndTime !== null && Number.isFinite(actualEndTime);
  const wakeAt = hasActualStart
    ? actualStartTime
    : timeOnDay(date, dayOffset, wake);
  const bedAt = hasActualEnd
    ? actualEndTime
    : timeOnDay(date, dayOffset + Number(bed < wake), bed);
  if (now < wakeAt) return null;
  // Once Day Closure sets actualEndTime, lock strictly to it. While the day stays open,
  // keep accruing untracked time past the expected bedtime until the user closes the day.
  if (hasActualEnd) {
    if (now >= bedAt) return null;
  } else if (!isDayOpen && now >= bedAt) {
    return null;
  }
  return { startedAt: Math.min(now, Math.max(wakeAt, idleSince)), endedAt: now };
}

