import { webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mockIPC } from '@tauri-apps/api/mocks';
import { NativeAlertExecutor, revokeNativeWorkspace } from '../src/lib/alerts/nativeExecutor';
import type { AlertInput } from '../src/lib/alerts/model';

Object.defineProperty(globalThis, 'window', { value: { crypto: webcrypto }, configurable: true });

const alarm: AlertInput = {
  id: 'focus:end:1', category: 'focus', title: 'Focus ended', body: 'Review your focus session.',
  fireAt: 1000, expiresAt: 301000, route: '/focus', chimePreset: 'school_bell',
  soundMode: 'alarm', soundVolume: 0.5, rampSeconds: 20, systemNotification: true, attention: true,
  fullscreen: false, privateBanner: true,
};

test('native desktop IPC preserves pending policy and serializes reconcile, snooze, and acknowledgement', async () => {
  const calls: { command: string; payload: any }[] = [];
  mockIPC((command, payload) => {
    if (command.startsWith('plugin:event|')) return 1;
    calls.push({ command, payload });
    if (command === 'get_native_alert_epoch') return 7;
    if (command === 'bind_native_alert_namespace') return 8;
    if (command === 'get_native_alert_state') return { revision: 21, pending: [], active: [], recent: [] };
    if (command === 'reconcile_native_alerts') return { revision: (payload as { revision: number }).revision };
    return null;
  });
  const executor = new NativeAlertExecutor('desktop-a', () => {}, error => { throw error; }, input => input.category !== 'calendar');
  try {
    await Promise.all([
      executor.reconcile([alarm, { ...alarm, id: 'cancelled-calendar', category: 'calendar' }]),
      executor.snooze(alarm.id, 5),
      executor.acknowledge(alarm.id),
      executor.reconcile([{ ...alarm, soundMode: 'silent', soundVolume: 0 }]),
    ]);
    assert.deepEqual(calls.map(call => call.command), [
      'get_native_alert_epoch', 'bind_native_alert_namespace', 'get_native_alert_state',
      'reconcile_native_alerts', 'snooze_native_alert', 'acknowledge_native_alert', 'reconcile_native_alerts',
    ]);
    const first = calls[3].payload;
    assert.deepEqual(first, { namespace: 'desktop-a', epoch: 8, revision: 22,
      alarms: [{ ...alarm, taskId: '', highPriority: true, alarmSound: true }],
    });
    assert.deepEqual(calls[4].payload, { namespace: 'desktop-a', epoch: 8, id: alarm.id, minutes: 5 });
    assert.equal(calls[6].payload.alarms[0].alarmSound, false);
    assert.equal(calls[6].payload.alarms[0].highPriority, false);
  } finally { executor.dispose(); }
});

test('native recovery checks ownership before sending a pre-hydration action or logout', async () => {
  let namespace = 'desktop-other';
  const writes: string[] = [];
  mockIPC((command, payload) => {
    if (command.startsWith('plugin:event|')) return 1;
    if (command === 'get_native_alert_epoch') return 19;
    if (command === 'get_native_alert_namespace') return namespace;
    writes.push(command);
    assert.equal((payload as { epoch: number }).epoch, 19);
    return null;
  });
  const executor = new NativeAlertExecutor('desktop-a', () => {}, error => { throw error; });
  try {
    assert.deepEqual(await executor.read(), []);
    await assert.rejects(executor.acknowledge('old-alarm'), /another workspace/);
    await revokeNativeWorkspace('desktop-a');
    assert.deepEqual(writes, []);
    namespace = 'desktop-a';
    await executor.acknowledge('recovered-alarm');
    await revokeNativeWorkspace('desktop-a');
    assert.deepEqual(writes, ['acknowledge_native_alert', 'revoke_native_alerts']);
  } finally { executor.dispose(); }
});
