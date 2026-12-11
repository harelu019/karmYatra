import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { DEFAULT_SETTINGS } from '../src/lib/settingsRegistry';
import { timerFacts, scheduledFacts, applyAlertPolicy, alertRoute } from '../src/lib/alerts/planner';
import { createPreparedFocusSession } from '../src/utils/activeFocusSession';
import { createTimerAlertSnapshot, readTimerAlertSnapshot } from '../src/utils/timerAlertReplication';
import { AlertWebStore } from '../src/lib/alerts/web/store';
import { quietHoursEnd } from '../src/utils/taskReminders';

const session = { ...createPreparedFocusSession({ now: 1000, sessionId: 'run', durationSeconds: 300,
  subject: '', attributedDayId: '2026-11-14', deviceId: 'origin', deviceLabel: 'Browser' }), status: 'running' as const };
const settings = { ...DEFAULT_SETTINGS, notificationsEnabled: true, alertSystemNotification: true };

test('Focus target keeps counting and duration edits create a distinct occurrence at the revised deadline', () => {
  const first = timerFacts('uid', session, null, settings, 2000);
  const later = timerFacts('uid', session, null, settings, 999_000);
  assert.equal(first[0].fireAt, 301_000);
  assert.equal(first[0].id, later[0].id);
  assert.equal(session.status, 'running');
  const edited = timerFacts('uid', { ...session, targetDurationSeconds: 600 }, null, settings, 2000)[0];
  assert.equal(edited.fireAt, 601_000);
  assert.notEqual(first[0].id, edited.id);
  assert.equal(timerFacts('uid', { ...session, status: 'paused' }, null, settings, 2000).length, 0);
});

test('Flow coalesces sleep/forward jumps and schedules from absolute elapsed origin after rollback', () => {
  const flow = { ...session, mode: 'flow' as const, elapsedSeconds: 600, lastTickAt: 601_000 };
  const facts = timerFacts('uid', flow, null, settings, 7_201_000, 10);
  assert.equal(facts.length, 2);
  assert.deepEqual(facts.map(f => f.fireAt), [7_201_000, 7_801_000]);
  assert.equal(new Set(facts.map(f => f.id)).size, 2);
  const rollback = timerFacts('uid', flow, null, settings, 0, 10);
  assert.deepEqual(rollback.map(f => f.fireAt), [601_000]);
  assert.notEqual(facts[0].id, timerFacts('uid', flow, null, settings, 7_201_000, 20)[0].id);
});

test('cycle warning expires before completion and remains a silent gentle visual alert', () => {
  const cycle = { ...session, phase: 'shortBreak' as const, breakAlertPolicy: { soundMode: 'alarm' as const, attention: true } };
  const facts = timerFacts('uid', cycle, null, { ...settings, breakOneMinuteWarning: true }, 1000);
  const warning = facts.find(f => f.id.includes(':warning:'))!;
  const end = facts.find(f => f.id.includes(':end:'))!;
  assert.equal(warning.fireAt, end.fireAt - 60_000);
  assert.equal(warning.expiresAt, end.fireAt - 1);
  const input = applyAlertPolicy(warning, settings)!;
  assert.equal(input.soundMode, 'silent'); assert.equal(input.attention, false);
  assert.equal(timerFacts('uid', cycle, null, { ...settings, breakOneMinuteWarning: true }, end.fireAt).some(f => f.id.includes(':warning:')), false);
});

test('timer alarm context counts the fired phase and keeps locally linked titles out of remote snapshots', () => {
  const linked = { ...session, completedFocusCycles: 2, completedBreakCycles: 1, taskTitle: 'Read examples' };
  const focus = timerFacts('uid', linked, null, settings, 1000)[0];
  assert.deepEqual(applyAlertPolicy(focus, settings)?.timerContext, { focusCycles: 3, breakCycles: 1, taskTitle: 'Read examples' });
  const breaking = { ...linked, phase: 'shortBreak' as const };
  const wire = createTimerAlertSnapshot({ ownerDeviceId: 'origin', runId: 'run', focus: breaking, chill: null,
    flowAlertIntervalMinutes: 10, now: 2000 });
  const remote = readTimerAlertSnapshot(wire, 'receiver')!;
  const facts = timerFacts('uid', remote.focus, null, { ...settings, breakOneMinuteWarning: true }, 2000);
  assert.deepEqual(facts.find(f => f.id.includes(':end:'))?.timerContext, { focusCycles: 2, breakCycles: 2 });
  assert.deepEqual(facts.find(f => f.id.includes(':warning:'))?.timerContext, { focusCycles: 2, breakCycles: 1 });
  assert.equal(JSON.stringify(wire).includes('Read examples'), false);
});

test('contextual timer overrides survive passive handoff and apply identically on receiving installation', () => {
  const origin = { ...session, focusAlertPolicy: { soundMode: 'alarm' as const, volume: .4, quietException: true },
    breakAlertPolicy: { enabled: false } };
  const chill = { id: 'chill', startedAt: 1000, durationSeconds: 300, mode: 'countdown' as const,
    notes: '', chime: true, notification: false, alertPolicy: { soundMode: 'alarm' as const, banner: true } };
  const wire = createTimerAlertSnapshot({ ownerDeviceId: 'origin', runId: 'run', focus: origin, chill,
    flowAlertIntervalMinutes: 10, now: 2000 });
  const remote = readTimerAlertSnapshot(wire, 'receiver')!;
  assert.deepEqual(remote.focus?.focusAlertPolicy, origin.focusAlertPolicy);
  assert.deepEqual(remote.focus?.breakAlertPolicy, origin.breakAlertPolicy);
  assert.deepEqual(remote.chill?.alertPolicy, chill.alertPolicy);
  const facts = timerFacts('uid', remote.focus, remote.chill, settings, 2000);
  assert.equal(applyAlertPolicy(facts.find(f => f.category === 'focus')!, settings)?.soundMode, 'alarm');
  assert.equal(applyAlertPolicy(facts.find(f => f.category === 'breakCountdown')!, settings)?.systemNotification, true);
});

test('master mute keeps banners independent and quiet hours remain a deadline policy input', () => {
  const fact = timerFacts('uid', session, null, settings, 2000)[0];
  const input = applyAlertPolicy(fact, { ...settings, soundEnabled: false, quietHoursEnabled: true,
    quietHoursStart: '22:00', quietHoursEnd: '07:00' })!;
  assert.equal(input.soundMode, 'silent'); assert.equal(input.systemNotification, true);
  assert.deepEqual(input.quietHours, { start: '22:00', end: '07:00' });
  assert.equal(applyAlertPolicy({ ...fact, override: { enabled: false } }, settings), null);
  assert.equal(applyAlertPolicy({ ...fact, override: { quietException: true } }, { ...settings, quietHoursEnabled: true })?.quietHours, undefined);
});

test('scheduled task occurrence IDs revise when time or lead changes and preserve item policy', () => {
  const now = new Date(2026, 10, 14, 10).getTime();
  const task = { id: 'task', createdAt: '2026-11-14T08:00:00Z', title: 'Study', status: 'pending' as const, dateId: '2026-11-14', scheduledTime: '11:00',
    segmentId: '', segmentName: '', alertPolicy: { soundMode: 'alarm' as const } };
  const config = { ...settings, taskRemindersEnabled: true, routineRemindersEnabled: false, backupReminderEnabled: false, weeklyReviewEnabled: false };
  const plan = (patch = {}) => scheduledFacts([{ ...task, ...patch }], config, now, 'uid', now).filter(f => f.category === 'task');
  const first = plan()[0];
  assert.equal(applyAlertPolicy(first, config)?.soundMode, 'alarm');
  assert.notEqual(first.id, plan({ scheduledTime: '12:00' })[0].id);
  assert.notEqual(first.id, plan({ reminderMinutesBefore: 13 })[0].id);
  assert.equal(plan({ status: 'completed' }).length, 0);
  assert.equal(plan({ reminderEnabled: false }).length, 0);
});

test('routine civil times follow spring and fall DST while quiet hours end on the next local morning', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const config = { ...settings, routineRemindersEnabled: true, dailyStartReminderTime: '09:00', backupReminderEnabled: false, weeklyReviewEnabled: false };
    const firstTwo = (now: number) => scheduledFacts([], config, now, 'uid', now).filter(f => f.id.startsWith('routine:start-day:')).slice(1, 3);
    const spring = firstTwo(new Date(2026, 2, 7, 12).getTime());
    const fall = firstTwo(new Date(2026, 9, 31, 12).getTime());
    assert.equal(spring[1].fireAt - spring[0].fireAt, 23 * 60 * 60_000);
    assert.equal(fall[1].fireAt - fall[0].fireAt, 25 * 60 * 60_000);
    assert.equal(new Date(spring[1].fireAt).getHours(), 9);
    assert.equal(new Date(fall[1].fireAt).getHours(), 9);
    const end = quietHoursEnd(new Date(2026, 2, 7, 23).getTime(), '22:00', '07:00')!;
    assert.equal(new Date(end).getDate(), 8); assert.equal(new Date(end).getHours(), 7);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('routes stay inside the application and encode task IDs', () => {
  assert.equal(alertRoute('/tasks', 'task&a=/settings'), '/tasks?taskId=task%26a%3D%2Fsettings');
  for (const bad of ['https://evil.example', '//evil.example', '/tasks/../../settings', '/focus#evil', '/schedule?x=\\evil', '/settings?category=unknown']) assert.equal(alertRoute(bad), null);
  for (const good of ['/', '/focus', '/focus?tab=break', '/schedule?eventId=event', '/settings?category=notificationsSound']) assert.equal(alertRoute(good), good);
});

test('planner handoff keeps local Stop terminal without mutating the running remote timer', async () => {
  const journal = new AlertWebStore('handoff', new IDBFactory());
  try {
    const source = createTimerAlertSnapshot({ ownerDeviceId: 'origin', runId: 'run', focus: session, chill: null,
      flowAlertIntervalMinutes: 10, now: 2000 });
    const remote = readTimerAlertSnapshot(source, 'receiver')!;
    const fact = timerFacts('uid', remote.focus, remote.chill, settings, 2000)[0];
    const input = applyAlertPolicy(fact, settings)!;
    await journal.reconcile('uid', [input], 2000);
    await journal.acknowledge('uid', input.id, 3000);
    await journal.reconcile('uid', [input], 4000);
    assert.equal((await journal.get('uid', input.id))?.status, 'acknowledged');
    assert.equal(remote.focus?.status, 'running'); assert.equal(source.focus?.status, 'running');
    assert.equal((await journal.list('other-account')).length, 0);
  } finally { await journal.close(); }
});


test('midnight reconciliation retains yesterday routine for grace and missed classification', () => {
  const now = new Date(2026, 10, 15, 0, 1).getTime();
  const config = { ...settings, routineRemindersEnabled: true, dailyReflectionReminderTime: '23:59' };
  const previous = scheduledFacts([], config, now, 'uid', now).find(f => f.id === 'routine:reflection:2026-11-14')!;
  assert.ok(previous);
  assert.equal(now - previous.fireAt, 2 * 60_000);
  assert.ok(applyAlertPolicy(previous, config)!.expiresAt > now);
});

test('long imported task names cannot make a native alert batch fail validation', () => {
  const fact = timerFacts('uid', session, null, settings, 2000)[0];
  const input = applyAlertPolicy({ ...fact, title: '📚'.repeat(300), body: 'A'.repeat(2100) }, settings)!;
  assert.equal(Array.from(input.title).length, 256);
  assert.equal(input.body.length, 2048);
  assert.equal(input.title.endsWith('📚'), true);
  assert.equal(applyAlertPolicy({ ...fact, title: '   ' }, settings)?.title, 'karmyatra. reminder');
});
