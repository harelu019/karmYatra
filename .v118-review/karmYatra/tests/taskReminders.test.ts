import test from 'node:test';
import assert from 'node:assert/strict';
import { localNotificationTimestamp, planTaskReminders, quietHoursEnd, taskAlertNotice, taskReminderEnabled } from '../src/utils/taskReminders';
import type { SegmentTask } from '../src/types/tasks';

const settings = { taskRemindersEnabled: true, taskReminderMinutesBefore: 5 as const,
  notificationsEnabled: true, notificationsPaused: false, quietHoursEnabled: false, quietHoursStart: '22:00', quietHoursEnd: '08:00' };
const task: SegmentTask = { createdAt: '2026-11-12T08:00:00Z', id: 'study', title: 'Physics', dateId: '2026-11-12', scheduledTime: '14:00', status: 'pending', segmentId: '', segmentName: '' };
const start = new Date(2026, 10, 12, 14).getTime();

test('timed tasks from capture and drag scheduling inherit reminders; explicit opt-outs are preserved', () => {
  const plans = planTaskReminders([task, { ...task, id: 'on', reminderEnabled: true }, { ...task, id: 'off', reminderEnabled: false }], settings, start - 600_000);
  assert.deepEqual(plans.map(item => item.taskId), ['study', 'on']);
  assert.equal(plans[0].fireAt, start - 300_000);
  assert.equal(plans[0].eventAt, start);
  assert.equal(taskReminderEnabled(task), true);
  assert.equal(taskReminderEnabled({ reminderEnabled: false }), false);
  assert.deepEqual(planTaskReminders([task], { ...settings, taskRemindersEnabled: false }, start - 600_000), []);
});

test('reminders skip deleted, finished, dropped, inbox, untimed and invalid tasks', () => {
  const items: SegmentTask[] = [
    { ...task, deletedAt: 'now' }, { ...task, status: 'finished' }, { ...task, status: 'dropped' },
    { ...task, isInbox: true }, { ...task, scheduledTime: undefined },
    { ...task, scheduledTime: '24:00' }, { ...task, dateId: '2026-02-30' },
  ];
  assert.deepEqual(planTaskReminders(items, settings, start - 600_000), []);
  assert.equal(localNotificationTimestamp(task.dateId, '00:00'), new Date(2026, 10, 12).getTime());
  assert.equal(localNotificationTimestamp(task.dateId, '14:00junk'), null);
});

test('late scheduling and delayed alarms survive the start boundary without replaying old tasks', () => {
  const nearStart = planTaskReminders([task], settings, start - 60_000);
  assert.equal(nearStart[0].fireAt, start - 300_000, 'deliver immediately when scheduling inside the lead window');
  assert.equal(planTaskReminders([task], settings, start + 30_000).length, 1);
  assert.equal(planTaskReminders([task], settings, start + 60_000).length, 0);
  assert.equal(planTaskReminders([{ ...task, reminderMinutesBefore: 15 }], settings, start - 1_000)[0].fireAt, start - 900_000);
});

test('agenda status distinguishes task toggles, pause, OS permission and background-only settings', () => {
  assert.equal(taskAlertNotice(settings, 'granted', start), null);
  assert.match(taskAlertNotice({ ...settings, notificationsEnabled: false }, 'granted', start)!.message, /In-app task reminders remain enabled/);
  assert.match(taskAlertNotice({ ...settings, taskRemindersEnabled: false }, 'granted', start)!.message, /Scheduled task reminders are off/);
  assert.match(taskAlertNotice({ ...settings, notificationsPaused: true }, 'granted', start)!.message, /paused/);
  assert.equal(taskAlertNotice(settings, 'default', start)!.action, 'permission');
  assert.match(taskAlertNotice(settings, 'denied', start)!.message, /blocked/);
  assert.match(taskAlertNotice(settings, 'unsupported', start)!.message, /unavailable/);
  assert.equal(taskAlertNotice(settings, null, start), null, 'do not claim disabled while checking permission');
});

test('quiet hours respect overnight intervals, exact boundaries and disabled/equal hours', () => {
  const at = (hour: number, minute = 0) => new Date(2026, 10, 12, hour, minute).getTime();
  assert.equal(quietHoursEnd(at(23), '22:00', '08:00'), new Date(2026, 10, 13, 8).getTime());
  assert.equal(quietHoursEnd(at(7), '22:00', '08:00'), at(8));
  assert.equal(quietHoursEnd(at(8), '22:00', '08:00'), null);
  assert.equal(quietHoursEnd(at(23), '22:00', '22:00'), null);
  assert.equal(quietHoursEnd(at(23), 'nope', '08:00'), null);
  assert.match(taskAlertNotice({ ...settings, quietHoursEnabled: true }, 'granted', at(23))!.message, /Quiet hours/);
});

test('an explicit snooze stays armed past the task start, but not after task edits or opt-out', () => {
  const original = planTaskReminders([task], settings, start - 600_000)[0];
  const snoozes = [{ id: original.id, status: 'scheduled', snoozedUntil: start + 240_000 }];
  assert.equal(planTaskReminders([task], settings, start + 120_000, snoozes)[0].fireAt, start + 240_000);
  assert.equal(planTaskReminders([task], settings, start + 300_000, snoozes).length, 0);
  assert.equal(planTaskReminders([{ ...task, reminderEnabled: false }], settings, start + 120_000, snoozes).length, 0);
  assert.equal(planTaskReminders([{ ...task, status: 'finished' }], settings, start + 120_000, snoozes).length, 0);
  assert.equal(planTaskReminders([task], settings, start + 120_000, [{ ...snoozes[0], status: 'delivered' }]).length, 0);
  assert.equal(planTaskReminders([{ ...task, scheduledTime: '15:00' }], settings, start + 120_000, snoozes)[0].snoozedUntil, undefined);
});
