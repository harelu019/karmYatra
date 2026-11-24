import { ownsCloudTimer } from './focusTimerRules';

// Three renewal opportunities fit inside the existing 90-second running lease.
// Phase changes bypass this cadence and publish immediately.
export const TIMER_LEASE_HEARTBEAT_MS = 30_000;
export const TIMER_LEASE_IDLE_RETENTION_MS = 5 * 60_000;
type Lease = Record<string, any>;
export type TimerLeaseDecision = { kind: 'none' | 'delete' } | { kind: 'set' | 'update'; data: Lease } | { kind: 'conflict'; owner: Lease };

export function decideTimerLease(options: {
  existing?: Lease; desired: Lease | null; idle: Lease | null; previousRun: string | null;
  deviceId: string; force: boolean; now: number;
}): TimerLeaseDecision {
  const { existing, desired, idle, previousRun, deviceId, now } = options;
  if (desired) {
    if (existing?.deviceId && existing.deviceId !== deviceId && ownsCloudTimer(existing, now) &&
        !(options.force && existing.timerKind !== 'chill' && desired.timerKind !== 'chill')) return { kind: 'conflict', owner: existing };
    if (existing?.deviceId === deviceId && existing.timerRunId === desired.timerRunId &&
        existing.syncRevision === desired.syncRevision && existing.status === desired.status) {
      return desired.status === 'running' && now - (existing.lastHeartbeat ?? 0) >= TIMER_LEASE_HEARTBEAT_MS
        ? { kind: 'update', data: { lastHeartbeat: now } } : { kind: 'none' };
    }
    return { kind: 'set', data: { ...desired, deviceId, lastHeartbeat: now } };
  }
  if (!existing || existing.deviceId !== deviceId) return { kind: 'none' };
  const existingRun = existing.timerRunId ?? `${existing.sessionId}:${existing.startedAt}`;
  if (previousRun && existingRun !== previousRun) return { kind: 'none' };
  if (existing.status === 'idle') return existing.alertSnapshot?.updatedAt < now - TIMER_LEASE_IDLE_RETENTION_MS ? { kind: 'delete' } : { kind: 'none' };
  if (existing.status !== 'running' && existing.status !== 'paused') return { kind: 'none' };
  return idle ? { kind: 'set', data: { ...idle, timerRunId: existingRun, deviceId, lastHeartbeat: now } } : { kind: 'delete' };
}
