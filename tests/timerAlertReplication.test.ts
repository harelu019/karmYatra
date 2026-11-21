import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPreparedFocusSession } from '../src/utils/activeFocusSession';
import { createTimerAlertSnapshot, readTimerAlertSnapshot, retainedTimerAlert, receiveRemoteTimerAlerts } from '../src/utils/timerAlertReplication';

const focus = { ...createPreparedFocusSession({ now: 1000, sessionId: 'run', durationSeconds: 60,
  subject: 'private subject', attributedDayId: '2026-11-14', deviceId: 'origin', deviceLabel: 'Browser' }),
  status: 'running' as const, notes: 'private notes', distractions: ['private thought'],
  focusQueue: [{ taskId: 'task', taskTitle: 'Current task', targetSeconds: 30 }], taskId: 'task' };
const create = (patch = {}) => createTimerAlertSnapshot({ ownerDeviceId: 'origin', runId: 'run:1000', focus,
  chill: null, flowAlertIntervalMinutes: 10, now: 2000, ...patch });

test('remote timer alert snapshot preserves stable owner deadlines without private timer content', () => {
  const snapshot = create();
  const remote = readTimerAlertSnapshot(snapshot, 'receiver')!;
  assert.equal(remote.focus?.lastTickAt, 1000);
  assert.equal(remote.focus?.targetDurationSeconds, 60);
  assert.equal(remote.taskTarget?.fireAt, 31_000);
  assert.equal(remote.flowAlertIntervalMinutes, 10);
  assert.equal(remote.focus?.notes, '');
  assert.deepEqual(remote.focus?.distractions, []);
  assert.equal(remote.focus?.focusQueue, undefined);
  assert.equal(remote.focus?.subject, undefined);
  assert.equal(remote.focus?.taskWork, undefined);
  assert.equal(snapshot.revision.includes('private'), false);
  assert.equal(readTimerAlertSnapshot(snapshot, 'origin'), null);
});

test('heartbeat does not revise an occurrence; timer edits and phase changes do', () => {
  const initial = create();
  const heartbeat = create({ now: 3000, focus: { ...focus, lastHeartbeat: 3000 } });
  assert.equal(initial.revision, heartbeat.revision);
  assert.notEqual(initial.revision, create({ focus: { ...focus, targetDurationSeconds: 90 } }).revision);
  assert.notEqual(initial.revision, create({ flowAlertIntervalMinutes: 5 }).revision);
  assert.notEqual(initial.revision, create({ focus: { ...focus, phase: 'shortBreak' } }).revision);
});

test('cycle Break completion retention is independent of a standalone Break still running', () => {
  const cycle = { ...focus, phase: 'shortBreak' as const };
  assert.equal(retainedTimerAlert(cycle, 60_000), null);
  assert.equal(retainedTimerAlert(cycle, 61_000)?.sessionId, 'run');
  assert.equal(retainedTimerAlert(cycle, 362_000), null);
  assert.equal(retainedTimerAlert(focus, 61_000), null);
  const chill = { id: 'break', mode: 'countdown' as const, startedAt: 1000, durationSeconds: 60,
    notes: 'private', chime: true, notification: true };
  const remote = readTimerAlertSnapshot(create({ focus: null, chill, completedFocus: cycle, now: 61_000 }), 'receiver')!;
  assert.equal(remote.chill?.notes, '');
  assert.equal(remote.completedFocus?.phase, 'shortBreak');
});

test('incompatible, malformed and mismatched owner schedules are rejected', () => {
  const snapshot = create();
  for (const patch of [{ version: 2 }, { updatedAt: Infinity }, { flowAlertIntervalMinutes: -1 },
    { focus: { ...snapshot.focus, targetDurationSeconds: NaN } }, { ownerDeviceId: 'impostor' },
    { taskTarget: { ...snapshot.taskTarget, fireAt: Infinity } }]) {
    assert.equal(readTimerAlertSnapshot({ ...snapshot, ...patch }, 'receiver'), null);
  }
  assert.equal(readTimerAlertSnapshot(null, 'receiver'), null);
});

test('local alert acknowledgements cannot mutate received domain state', () => {
  const source = create();
  const remote = readTimerAlertSnapshot(source, 'receiver')!;
  remote.focus!.status = 'paused';
  remote.chill = null;
  assert.equal(source.focus?.status, 'running');
  assert.equal(focus.status, 'running');
});


test('offline and expired leases keep passive delivery; confirmed cancellation clears it', () => {
  const snapshot = create();
  const live = receiveRemoteTimerAlerts({ snapshot: null, connection: 'stale', updatedAt: null }, {
    raw: snapshot, localDeviceId: 'receiver', hasDocument: true, fromCache: false, online: true, heartbeatFresh: true,
  });
  assert.equal(live.connection, 'live');
  assert.equal(live.snapshot?.runId, snapshot.runId);
  const stale = receiveRemoteTimerAlerts(live, { raw: snapshot, localDeviceId: 'receiver', hasDocument: true,
    fromCache: false, online: true, heartbeatFresh: false });
  assert.equal(stale.connection, 'stale');
  assert.equal(stale.snapshot?.taskTarget?.fireAt, 31_000);
  const cacheMiss = receiveRemoteTimerAlerts(stale, { raw: null, localDeviceId: 'receiver', hasDocument: false,
    fromCache: true, online: false, heartbeatFresh: false });
  assert.equal(cacheMiss.snapshot?.runId, snapshot.runId);
  const cancelled = receiveRemoteTimerAlerts(stale, { raw: null, localDeviceId: 'receiver', hasDocument: false,
    fromCache: false, online: true, heartbeatFresh: true });
  assert.equal(cancelled.snapshot, null);
});

test('browser tabs share an installation; desktop remains independently eligible', () => {
  const browser = create();
  assert.equal(readTimerAlertSnapshot(browser, 'origin', 'web'), null);
  assert.equal(readTimerAlertSnapshot(browser, 'origin', 'desktop')?.ownerRuntime, 'web');
  const desktop = create({ ownerRuntime: 'desktop' });
  assert.equal(readTimerAlertSnapshot(desktop, 'origin', 'desktop'), null);
  assert.equal(readTimerAlertSnapshot(desktop, 'origin', 'web')?.ownerRuntime, 'desktop');
});

test('cached updates cannot resurrect server-confirmed cancellation after reconnect', () => {
  const snapshot = create();
  const cancelled = receiveRemoteTimerAlerts({ snapshot: null, connection: 'live', updatedAt: null }, {
    raw: null, localDeviceId: 'receiver', hasDocument: false, fromCache: false, online: true, heartbeatFresh: true,
  });
  const oldCache = receiveRemoteTimerAlerts(cancelled, { raw: snapshot, localDeviceId: 'receiver', hasDocument: true,
    fromCache: true, online: false, heartbeatFresh: false });
  assert.equal(oldCache.snapshot, null);
  assert.equal(oldCache.serverConfirmed, true);
  const nextSource = receiveRemoteTimerAlerts(oldCache, { raw: snapshot, localDeviceId: 'receiver', hasDocument: true,
    fromCache: false, online: true, heartbeatFresh: true });
  assert.equal(nextSource.snapshot?.runId, snapshot.runId);
});

test('remote legacy completion drops the standalone alert source even if its deadline has already passed', () => {
  const chill = { id: 'ended', mode: 'countdown' as const, startedAt: 1000, durationSeconds: 60,
    notes: '', chime: true, notification: false };
  const raw = create({ focus: null, chill, now: 61_001 });
  const options = { raw, localDeviceId: 'receiver', hasDocument: true, fromCache: false, online: true, heartbeatFresh: true };
  const active = receiveRemoteTimerAlerts({ snapshot: null, connection: 'stale', updatedAt: null }, {
    ...options, documentStatus: 'running',
  });
  assert.equal(active.snapshot?.chill?.id, chill.id);
  const ended = receiveRemoteTimerAlerts(active, { ...options, documentStatus: 'idle' });
  assert.equal(ended.snapshot?.chill, null);
  assert.equal(receiveRemoteTimerAlerts(ended, { ...options, fromCache: true }).snapshot?.chill, null);
});
