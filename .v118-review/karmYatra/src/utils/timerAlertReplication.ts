import { sanitizeAlertPolicies } from '../lib/alerts/policy';
import type { ActiveFocusSession } from '../types/focus';
import type { ActiveChill } from '../types/chill';
import { readActiveSession } from './activeFocusSession';
import { readActiveChill } from './chillTime';
import { taskTargetAlarm } from './taskFocusProgress';

/** Read-only alert facts. Receiving this never grants timer ownership or records time. */
export interface TimerAlertSnapshot {
  version: 1;
  ownerDeviceId: string;
  ownerRuntime: 'web' | 'desktop';
  runId: string;
  revision: string;
  updatedAt: number;
  focus: ActiveFocusSession | null;
  chill: ActiveChill | null;
  completedFocus: ActiveFocusSession | null;
  taskTarget: ReturnType<typeof taskTargetAlarm>;
  flowAlertIntervalMinutes: number;
}
export interface RemoteTimerAlerts {
  snapshot: TimerAlertSnapshot | null;
  connection: 'live' | 'stale' | 'unavailable';
  updatedAt: number | null;
  /** Once observed, a server removal cannot be undone by an older cached snapshot. */
  serverConfirmed?: boolean;
}
export const TIMER_ALERT_RETENTION_MS = 5 * 60_000;

function safeFocus(session: ActiveFocusSession | null): ActiveFocusSession | null {
  if (!session) return null;
  // No notes, distractions, task history, attribution, or queue is needed remotely.
  return {
    schemaVersion: 1, sessionId: session.sessionId, mode: session.mode, phase: session.phase,
    status: session.status, startedAt: session.startedAt, phaseStartedAt: session.phaseStartedAt,
    focusAlertPolicy: sanitizeAlertPolicies({ focus: session.focusAlertPolicy }).focus,
    breakAlertPolicy: sanitizeAlertPolicies({ cycleBreak: session.breakAlertPolicy }).cycleBreak,
    targetDurationSeconds: session.targetDurationSeconds, elapsedSeconds: session.elapsedSeconds,
    lastTickAt: session.lastTickAt, round: session.round, completedFocusCycles: session.completedFocusCycles,
    completedBreakCycles: typeof session.completedBreakCycles === 'number' && Number.isInteger(session.completedBreakCycles) &&
      session.completedBreakCycles >= 0 && session.completedBreakCycles < 0xffffffff ? session.completedBreakCycles : undefined,
    breakDurationOverrideSeconds: session.breakDurationOverrideSeconds,
    deviceId: session.deviceId, deviceLabel: session.deviceLabel,
    lastHeartbeat: session.lastHeartbeat, notes: '', distractions: [],
  };
}
function safeChill(chill: ActiveChill | null): ActiveChill | null {
  if (!chill) return null;
  return { id: chill.id, mode: chill.mode, startedAt: chill.startedAt, durationSeconds: chill.durationSeconds,
    reminderSeconds: chill.reminderSeconds, reminderAt: chill.reminderAt,
    chime: chill.chime, notification: chill.notification, alertPolicy: sanitizeAlertPolicies({ breakCountdown: chill.alertPolicy }).breakCountdown, notes: '' };
}
export function focusAlertDeadline(focus: ActiveFocusSession): number {
  return focus.lastTickAt + Math.max(0, focus.targetDurationSeconds - focus.elapsedSeconds) * 1000;
}
export function retainedTimerAlert(focus: ActiveFocusSession | null, now: number): ActiveFocusSession | null {
  if (!focus || focus.status !== 'running' || focus.mode === 'flow' || focus.phase === 'focus') return null;
  const due = focusAlertDeadline(focus);
  return due <= now && due >= now - TIMER_ALERT_RETENTION_MS ? safeFocus(focus) : null;
}
export function createTimerAlertSnapshot(options: {
  ownerDeviceId: string; ownerRuntime?: 'web' | 'desktop'; runId: string; focus: ActiveFocusSession | null; chill: ActiveChill | null;
  completedFocus?: ActiveFocusSession | null; flowAlertIntervalMinutes: number; now: number;
}): TimerAlertSnapshot {
  const { ownerDeviceId, runId, now } = options;
  const ownerRuntime = options.ownerRuntime ?? 'web';
  const focus = safeFocus(options.focus);
  const chill = safeChill(options.chill);
  const completedFocus = retainedTimerAlert(options.completedFocus ?? null, now);
  const flowAlertIntervalMinutes = Math.max(0, options.flowAlertIntervalMinutes || 0);
  const taskTarget = taskTargetAlarm(options.focus);
  // Heartbeats do not revise an unchanged occurrence; actual timer/policy edits do.
  const revision = JSON.stringify([ownerDeviceId, ownerRuntime, runId, focus && { ...focus, lastHeartbeat: 0 }, chill,
    completedFocus && { ...completedFocus, lastHeartbeat: 0 }, taskTarget, flowAlertIntervalMinutes]);
  return JSON.parse(JSON.stringify({ version: 1, ownerDeviceId, ownerRuntime, runId, revision, updatedAt: now,
    focus, chill, completedFocus, taskTarget, flowAlertIntervalMinutes }));
}

/** Reject cross-account/malformed/version-incompatible data before the planner sees it. */
export function readTimerAlertSnapshot(raw: unknown, localDeviceId: string, localRuntime: 'web' | 'desktop' = 'web'): TimerAlertSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as TimerAlertSnapshot;
  if (value.version !== 1 || typeof value.ownerDeviceId !== 'string' || !value.ownerDeviceId ||
      !['web', 'desktop'].includes(value.ownerRuntime) ||
      (value.ownerDeviceId === localDeviceId && value.ownerRuntime === localRuntime) || typeof value.runId !== 'string' || !value.runId ||
      typeof value.revision !== 'string' || value.revision.length > 32_000 ||
      !Number.isFinite(value.updatedAt) || value.updatedAt < 0 ||
      !Number.isFinite(value.flowAlertIntervalMinutes) || value.flowAlertIntervalMinutes < 0) return null;
  const focus = value.focus == null ? null : readActiveSession(JSON.stringify(value.focus));
  const chill = value.chill == null ? null : readActiveChill(JSON.stringify(value.chill));
  const completedFocus = value.completedFocus == null ? null : readActiveSession(JSON.stringify(value.completedFocus));
  if ((value.focus != null && !focus) || (value.chill != null && !chill) ||
      (value.completedFocus != null && !completedFocus) ||
      (focus && focus.deviceId !== value.ownerDeviceId) ||
      (completedFocus && completedFocus.deviceId !== value.ownerDeviceId)) return null;
  const target = value.taskTarget;
  if (target != null && (typeof target.id !== 'string' || typeof target.taskId !== 'string' ||
      typeof target.title !== 'string' || !Number.isFinite(target.targetSeconds) || target.targetSeconds <= 0 ||
      !Number.isFinite(target.fireAt) || target.fireAt < 0)) return null;
  // Re-sanitize received records too; a client may publish unexpected private fields.
  return { version: 1, ownerDeviceId: value.ownerDeviceId, ownerRuntime: value.ownerRuntime, runId: value.runId,
    revision: value.revision, updatedAt: value.updatedAt, focus: safeFocus(focus), chill: safeChill(chill),
    completedFocus: safeFocus(completedFocus), taskTarget: target ? { id: target.id, taskId: target.taskId,
      title: target.title, targetSeconds: target.targetSeconds, fireAt: target.fireAt } : null,
    flowAlertIntervalMinutes: value.flowAlertIntervalMinutes };
}

/** Cache misses do not prove remote cancellation; a server-confirmed removal does. */
export function receiveRemoteTimerAlerts(current: RemoteTimerAlerts, options: {
  raw: unknown; localDeviceId: string; localRuntime?: 'web' | 'desktop'; hasDocument: boolean; documentStatus?: string; fromCache: boolean; online: boolean; heartbeatFresh: boolean;
}): RemoteTimerAlerts {
  const received = readTimerAlertSnapshot(options.raw, options.localDeviceId, options.localRuntime);
  // Older releases published completed standalone countdowns in idle documents.
  // The idle snapshot can still carry a cycle alert, but it owns no Break timer.
  const snapshot = received && options.documentStatus === 'idle' && received.chill
    ? { ...received, chill: null } : received;
  const waitingForServer = options.fromCache && (!options.hasDocument || current.serverConfirmed === true);
  return {
    snapshot: waitingForServer ? current.snapshot : snapshot,
    connection: options.fromCache || !options.online || !options.heartbeatFresh ? 'stale' : 'live',
    updatedAt: waitingForServer ? current.updatedAt : snapshot?.updatedAt ?? null,
    serverConfirmed: !options.fromCache || current.serverConfirmed === true,
  };
}
