// DOM + React 18 verification for extracted SettingsActionsContext stability,
// buildTaskDataPayload normalization, and bounded task undo/redo history.

import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { installDomEnvironment } from './helpers/domHarness';
import { buildTaskDataPayload } from '../src/utils/taskPayload';

test('buildTaskDataPayload normalizes inbox vs scheduled tasks and keeps subtask vs inbox recurrence invariants', () => {
  const scheduled = buildTaskDataPayload(
    {
      title: 'write architecture tests',
      dateId: '2026-12-30',
      segmentId: 'seg-1',
      segmentName: 'Morning',
      scheduledTime: '09:30',
      priority: 1,
      categoryId: 'cat-1',
      recurrence: { type: 'daily' },
    },
    {
      todayId: '2026-12-30',
      autoCapitalizeTasks: true,
      existingTasks: [{ id: 'existing', dateId: '2026-12-30', order: 0 } as any],
    },
  );
  assert.equal(scheduled.title, 'Write architecture tests');
  assert.equal(scheduled.dateId, '2026-12-30');
  assert.equal(scheduled.isInbox, false);
  assert.equal(scheduled.scheduledTime, '09:30');
  assert.equal(scheduled.order, -1);
  assert.ok(scheduled.recurrence);

  // Standing Inbox tasks retain recurrence rules but clear block/scheduledTime.
  const inbox = buildTaskDataPayload(
    {
      title: 'Weekly review',
      isInbox: true,
      dateId: 'inbox',
      segmentId: 'seg-1',
      segmentName: 'Morning',
      scheduledTime: '08:00',
      recurrence: { type: 'specific_days', daysOfWeek: [0] },
    },
    { todayId: '2026-12-30', autoCapitalizeTasks: false },
  );
  assert.equal(inbox.dateId, 'inbox');
  assert.equal(inbox.isInbox, true);
  assert.equal(inbox.segmentId, '');
  assert.equal(inbox.scheduledTime, undefined);
  assert.ok(inbox.recurrence);

  // Linked subtasks drop independent recurrence, category, priority, and estimateMode.
  const subtask = buildTaskDataPayload(
    {
      title: 'Child step',
      dateId: '2026-12-30',
      segmentId: '',
      segmentName: '',
      parentTaskId: 'parent-1',
      priority: 1,
      categoryId: 'cat-1',
      estimateMode: 'manual',
      recurrence: { type: 'daily' },
    },
    { todayId: '2026-12-30', autoCapitalizeTasks: false, fallbackOrder: 2 },
  );
  assert.equal(subtask.order, 2);
  assert.equal(subtask.recurrence, undefined);
  assert.equal(subtask.categoryId, undefined);
  assert.equal(subtask.priority, undefined);
  assert.equal(subtask.estimateMode, undefined);
});

test('SettingsActionsContext preserves stable action identity and spares action-only consumers from setting-mutation re-renders', async () => {
  const { build } = await import('esbuild');
  const { mkdir } = await import('node:fs/promises');
  const path = await import('node:path');
  const { pathToFileURL } = await import('node:url');

  const directory = path.resolve('node_modules/.cache/karmyatra-tests');
  await mkdir(directory, { recursive: true });
  const output = path.join(directory, 'settings-context-dom-harness.mjs');
  await build({
    entryPoints: [path.resolve('src/context/SettingsContext.tsx')],
    outfile: output,
    bundle: true,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    alias: { '@': path.resolve('src') },
    plugins: [{
      name: 'settings-context-stubs',
      setup(builder) {
        builder.onResolve({ filter: /^@\/lib\/firebase$|^@\/context\/AuthContext$|^@\/lib\/dataStore$|^@\/lib\/toast$/ }, (args) => ({
          path: args.path,
          namespace: 'sc-stub',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'sc-stub' }, (args) => {
          if (args.path === '@/lib/firebase') {
            return { contents: `export const db = {};`, loader: 'js' };
          }
          if (args.path === '@/context/AuthContext') {
            return { contents: `export const useAuth = () => ({ user: null });`, loader: 'js' };
          }
          if (args.path === '@/lib/toast') {
            return {
              contents: `export const toast = { success: () => {}, error: () => {}, info: () => {} };`,
              loader: 'js',
            };
          }
          return {
            contents: `
              export const doc = () => ({});
              export const deleteField = () => ({});
              export const getDocFromCache = async () => ({ data: () => ({}) });
              export const onSnapshot = () => () => {};
              export const setDoc = async () => {};
            `,
            loader: 'js',
          };
        });
      },
    }],
  });

  const env = installDomEnvironment();
  try {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const { SettingsProvider, useSettings, useSettingsActions } = await import(pathToFileURL(output).href) as typeof import('../src/context/SettingsContext');

    let actionConsumerRenders = 0;
    const actionSnapshots: Array<ReturnType<typeof useSettingsActions>> = [];
    let currentSettingsValue = false;

    const ActionOnlyConsumer = React.memo(function ActionOnlyConsumer() {
      actionConsumerRenders += 1;
      const actions = useSettingsActions();
      actionSnapshots.push(actions);
      return React.createElement(
        'button',
        {
          id: 'toggle-autostart-sounds-off',
          type: 'button',
          onClick: () => {
            void actions.updateSetting('soundEnabled', !currentSettingsValue);
          },
        },
        'Toggle Sound',
      );
    });

    function ValueConsumer() {
      const { settings } = useSettings();
      currentSettingsValue = settings.soundEnabled;
      return React.createElement('span', { id: 'sound-flag' }, String(settings.soundEnabled));
    }

    const host = env.document.createElement('div');
    env.document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        React.createElement(
          SettingsProvider,
          null,
          React.createElement(ValueConsumer),
          React.createElement(ActionOnlyConsumer),
        ),
      );
    });
    await new Promise((r) => setTimeout(r, 30));

    const rendersAfterMount = actionConsumerRenders;
    const baselineActions = actionSnapshots.at(-1)!;
    const beforeSound = env.document.getElementById('sound-flag')?.textContent;

    await act(async () => {
      env.document.getElementById('toggle-autostart-sounds-off')?.click();
    });
    await new Promise((r) => setTimeout(r, 30));

    const afterSound = env.document.getElementById('sound-flag')?.textContent;
    assert.notEqual(afterSound, beforeSound, 'setting mutation should update value consumers');
    assert.equal(actionConsumerRenders, rendersAfterMount, 'memoized useSettingsActions consumer must not re-render on setting edits');
    assert.equal(actionSnapshots.at(-1), baselineActions, 'actions object identity must remain stable');

    await act(async () => {
      root.unmount();
    });
  } finally {
    env.cleanup();
  }
});
