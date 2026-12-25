import type { WebAlertRecord } from './store';

export interface WakeScheduleInput {
  rows: readonly WebAlertRecord[];
  now: number;
  yieldUntil: number;
  isPlaying: boolean;
  hasBroadcastChannel: boolean;
  accepts: (input: NonNullable<WebAlertRecord['input']>) => boolean;
}

export interface WakeSchedulePlan {
  pendingAlarmInputs: Array<{ id: string; fireAt: number }>;
  shouldScheduleTimer: boolean;
  delayMs: number;
}

/**
 * Pure wake-scheduling math for WebAlertExecutor so alarm timing, banner retry
 * backoffs, tab-yield windows, and idle-timer suppression can be unit tested.
 */
export function computeNextWakePlan({
  rows,
  now,
  yieldUntil,
  isPlaying,
  hasBroadcastChannel,
  accepts,
}: WakeScheduleInput): WakeSchedulePlan {
  const pending = rows.filter(
    (row) => (row.status === 'armed' || row.status === 'planned') && Boolean(row.input) && accepts(row.input!),
  );
  const pendingAlarmInputs = pending
    .filter((row) => row.dueAt > now)
    .map((row) => ({ id: row.id, fireAt: row.dueAt }));

  const nextCandidates = [
    ...pending.map((row) => (row.dueAt > now ? row.dueAt : now + 8000)),
    ...rows.flatMap((row) =>
      row.status === 'active' && row.nextBannerAt ? [Math.max(row.nextBannerAt, now + 50)] : [],
    ),
  ];
  const next = nextCandidates.length > 0 ? Math.min(...nextCandidates) : Number.POSITIVE_INFINITY;
  const recoverable = rows.some(
    (row) =>
      row.status === 'active'
      && (row.audio === 'blocked' || row.input?.soundMode === 'alarm' || Boolean(row.nextBannerAt)),
  );

  if (!pending.length && !recoverable && hasBroadcastChannel) {
    return { pendingAlarmInputs, shouldScheduleTimer: false, delayMs: 0 };
  }

  const healthMs = isPlaying ? 4000 : 20000;
  const targetOffset =
    yieldUntil > now && Number.isFinite(yieldUntil)
      ? yieldUntil - now
      : Number.isFinite(next)
        ? next - now
        : healthMs;
  const delayMs = Math.max(50, Math.min(healthMs, targetOffset));

  return { pendingAlarmInputs, shouldScheduleTimer: true, delayMs };
}
