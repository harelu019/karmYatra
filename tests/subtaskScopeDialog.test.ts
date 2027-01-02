// Real Happy DOM + React 18 interactive tests for SubtaskScopeDialog (full Radix Dialog portal)
// and the complete shouldPromptParentCompletion decision matrix.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { shouldPromptParentCompletion, subtaskCompletionKey } from '../src/utils/subtaskCollapse';
import type { SegmentTask } from '../src/types/tasks';

function makeTask(id: string, overrides: Partial<SegmentTask> = {}): SegmentTask {
  return {
    id,
    title: id,
    dateId: '2026-12-30',
    status: 'pending',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-28T08:00:00Z',
    order: 0,
    ...overrides,
  };
}

test('SubtaskScopeDialog defaults to future, switches scopes, resets on reopen, and respects busy lock', async () => {
  // Bundle the dialog separately and execute in a fresh Node process where Happy DOM
  // is installed BEFORE Radix evaluates its top-level `canUseDOM` constant.
  const outFile = path.resolve('node_modules/.cache/karmyatra-tests/subtaskScopeDialog.component.mjs');
  await build({
    entryPoints: ['src/components/tasks/SubtaskScopeDialog.tsx'],
    outfile: outFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    alias: { '@': path.resolve('src') },
    logLevel: 'warning',
  });

  const driver = `
    import assert from 'node:assert/strict';
    import { Window } from 'happy-dom';

    const win = new Window({ url: 'https://karmyatra.test/' });
    for (const [k, v] of Object.entries({
      window: win,
      document: win.document,
      navigator: win.navigator,
      HTMLElement: win.HTMLElement,
      Element: win.Element,
      Node: win.Node,
      NodeFilter: win.NodeFilter,
      EventTarget: win.EventTarget,
      Event: win.Event,
      CustomEvent: win.CustomEvent,
      MouseEvent: win.MouseEvent,
      KeyboardEvent: win.KeyboardEvent,
      MutationObserver: win.MutationObserver,
      localStorage: win.localStorage,
      sessionStorage: win.sessionStorage,
      getComputedStyle: win.getComputedStyle.bind(win),
      requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
      cancelAnimationFrame: (id) => clearTimeout(id),
      IS_REACT_ACT_ENVIRONMENT: true,
    })) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }

    const React = await import('react');
    const { act } = React;
    const { createRoot } = await import('react-dom/client');
    const { SubtaskScopeDialog } = await import(${JSON.stringify('file://' + outFile)});

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    const confirmed = [];
    let cancels = 0;

    const renderDialog = async ({ open, action = 'edit', busy = false }) => {
      await act(async () => {
        root.render(
          React.createElement(SubtaskScopeDialog, {
            open,
            action,
            subtaskTitle: 'Warm up',
            parentTitle: 'Morning routine',
            dateLabel: 'Dec 30',
            busy,
            onConfirm: (scope) => confirmed.push(scope),
            onCancel: () => { cancels += 1; },
          }),
        );
      });
    };

    const getRadios = () => Array.from(document.body.querySelectorAll('[role="radio"]'));
    const getBtn = (label) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

    await renderDialog({ open: true, action: 'edit' });
    let radios = getRadios();
    assert.equal(radios.length, 3);
    assert.equal(radios[0].getAttribute('aria-checked'), 'false');
    assert.equal(radios[1].getAttribute('aria-checked'), 'true');
    assert.equal(radios[2].getAttribute('aria-checked'), 'false');

    await act(async () => { radios[0].click(); });
    assert.equal(getRadios()[0].getAttribute('aria-checked'), 'true');
    await act(async () => { getBtn('Save changes').click(); });
    assert.deepEqual(confirmed, ['occurrence']);

    await act(async () => { getRadios()[2].click(); });
    await act(async () => { getBtn('Save changes').click(); });
    assert.deepEqual(confirmed, ['occurrence', 'series']);

    // Closing and reopening as delete resets selection back to future and shows destructive copy.
    await renderDialog({ open: false, action: 'edit' });
    await renderDialog({ open: true, action: 'delete' });
    radios = getRadios();
    assert.equal(radios[1].getAttribute('aria-checked'), 'true');
    assert.ok(getBtn('Delete subtask'));

    // Busy state locks all radios and buttons.
    await renderDialog({ open: true, action: 'delete', busy: true });
    assert.ok(getRadios().every((r) => r.disabled));
    assert.equal(getBtn('Cancel').disabled, true);
    assert.equal(getBtn('Applying…').disabled, true);
    assert.equal(cancels, 0);

    // Add and reorder actions render their specific labels.
    await renderDialog({ open: true, action: 'add' });
    assert.ok(getBtn('Add subtask'));
    await renderDialog({ open: true, action: 'reorder' });
    assert.ok(getBtn('Save order'));

    await act(async () => { root.unmount(); });
    win.close();
  `;

  execFileSync(process.execPath, ['--unhandled-rejections=strict', '--input-type=module', '-e', driver], {
    stdio: 'inherit',
  });
});

test('shouldPromptParentCompletion covers mixed linked + checklist items, pending reopens, and non-pending parents', () => {
  const linkedDone = makeTask('l1', { parentTaskId: 'p', status: 'finished' });
  const linkedPending = makeTask('l2', { parentTaskId: 'p', status: 'pending' });
  const linkedDropped = makeTask('l3', { parentTaskId: 'p', status: 'dropped' });
  const checklistDone = { id: 'k1', title: 'Check 1', completed: true };
  const checklistPending = { id: 'k2', title: 'Check 2', completed: false };

  const targetLinked = { kind: 'linked' as const, id: 'l2' };
  const targetChecklist = { kind: 'checklist' as const, id: 'k2' };

  // Still missing checklist item k2 -> do not prompt yet.
  assert.equal(
    shouldPromptParentCompletion(
      'pending',
      { linkedChildren: [linkedDone, linkedPending, linkedDropped], checklistItems: [checklistDone, checklistPending] },
      { type: 'complete', target: targetLinked },
      new Set([subtaskCompletionKey(targetLinked)]),
      new Set(),
    ),
    false,
  );

  // Last checklist item finishes while linked children are done/dropped -> prompt!
  assert.equal(
    shouldPromptParentCompletion(
      'pending',
      { linkedChildren: [linkedDone, linkedPending, linkedDropped], checklistItems: [checklistDone, checklistPending] },
      { type: 'complete', target: targetChecklist },
      new Set([subtaskCompletionKey(targetLinked), subtaskCompletionKey(targetChecklist)]),
      new Set(),
    ),
    true,
  );

  // A pending reopen suppresses the prompt even if completion set looks complete.
  assert.equal(
    shouldPromptParentCompletion(
      'pending',
      { linkedChildren: [linkedDone, linkedPending], checklistItems: [checklistDone] },
      { type: 'complete', target: targetLinked },
      new Set([subtaskCompletionKey(targetLinked)]),
      new Set([subtaskCompletionKey({ kind: 'linked', id: 'l1' })]),
    ),
    false,
  );

  // Non-pending parents never prompt.
  for (const status of ['finished', 'dropped'] as const) {
    assert.equal(
      shouldPromptParentCompletion(
        status,
        { linkedChildren: [linkedDone, linkedPending], checklistItems: [] },
        { type: 'complete', target: targetLinked },
        new Set([subtaskCompletionKey(targetLinked)]),
        new Set(),
      ),
      false,
    );
  }
});
