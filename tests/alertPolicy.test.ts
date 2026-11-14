import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/lib/settingsRegistry';
import { resolveAlertPolicy, sanitizeAlertPolicies } from '../src/lib/alerts/policy';

const evening = new Date(2026, 10, 12, 23, 0).getTime();
test('migration preserves legacy alert choices and does not enable continuous sound', () => {
  const migrated = sanitizeSettings({ ...DEFAULT_SETTINGS, alertChime: false, soundEnabled: true, soundVolume: 30 });
  assert.equal(resolveAlertPolicy(migrated, 'focus', evening).soundMode, 'silent');
  assert.equal(resolveAlertPolicy({ ...migrated, alertChime: true }, 'focus', evening).soundMode, 'chime');
  assert.equal(resolveAlertPolicy({ ...migrated, alertChime: true }, 'task', evening).soundMode, 'silent');
});
test('quiet hours and pause apply regardless of foreground, with per-category exceptions', () => {
  const settings = { ...DEFAULT_SETTINGS, quietHoursEnabled: true, notificationsPaused: true, alertCategoryPolicies: { focus: { quietException: true }, task: { quietException: true } } };
  assert.equal(resolveAlertPolicy(settings, 'focus', evening).soundMode, 'chime');
  assert.equal(resolveAlertPolicy(settings, 'cycleBreak', evening).reason, 'quiet-hours');
  assert.equal(resolveAlertPolicy(settings, 'task', evening).reason, 'paused');
});
test('validated overrides survive settings import and master mute wins', () => {
  const policies = sanitizeAlertPolicies({ focus: { soundMode: 'alarm', volume: 4, rampSeconds: 20, quietException: true }, task: { soundMode: 'invalid', enabled: 'yes' }, unknown: { enabled: false } });
  assert.deepEqual(policies, { focus: { soundMode: 'alarm', volume: 1, rampSeconds: 20, quietException: true } });
  const settings = sanitizeSettings({ ...DEFAULT_SETTINGS, alertCategoryPolicies: policies });
  assert.equal(resolveAlertPolicy(settings, 'focus', evening).soundMode, 'alarm');
  assert.equal(resolveAlertPolicy({ ...settings, soundEnabled: false }, 'focus', evening).soundMode, 'silent');
  assert.equal(resolveAlertPolicy(settings, 'focus', evening, { enabled: false }).reason, 'disabled');
});


test('task overrides survive task editing and planning without changing category defaults', async () => {
  const { taskEditFields } = await import('../src/utils/taskCommandRules');
  const { planTaskReminders } = await import('../src/utils/taskReminders');
  const policy = { soundMode: 'alarm' as const, quietException: true };
  const patch = taskEditFields({ alertPolicy: policy }, false);
  const task = { createdAt: '2026-11-12T08:00:00Z', id: 't', title: 'Study', dateId: '2026-11-12', scheduledTime: '23:10', status: 'pending' as const, segmentId: '', segmentName: '', ...patch };
  const settings = { ...DEFAULT_SETTINGS, taskRemindersEnabled: true };
  const planned = planTaskReminders([task], settings, evening);
  assert.deepEqual(planned[0].alertPolicy, policy);
  assert.equal(resolveAlertPolicy(settings, 'task', evening, planned[0].alertPolicy).soundMode, 'alarm');
  assert.equal(resolveAlertPolicy(settings, 'task', evening).soundMode, 'silent');
});
