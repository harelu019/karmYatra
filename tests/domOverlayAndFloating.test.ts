// Real DOM + React 18 integration tests for portal isolation, outside-click guards,
// and open-dialog MutationObserver state transitions (no source-text regex checks).

import assert from 'node:assert/strict';
import test from 'node:test';
import { installDomEnvironment } from './helpers/domHarness';

async function flushObservers(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
}

test('useOpenDialog detects retained dialogs switching data-state, hidden, and inert cleanly', async () => {
  const env = installDomEnvironment();
  try {
    const openDialog = await import('../src/hooks/useOpenDialog');
    const events: boolean[] = [];
    const unsubscribe = openDialog.subscribeOpenDialog(() => {
      events.push(openDialog.hasOpenDialogSnapshot());
    });

    assert.equal(openDialog.hasOpenDialogSnapshot(), false);

    // Mount a retained Radix-style dialog in a nested portal wrapper.
    const wrapper = env.document.createElement('div');
    const dialog = env.document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-state', 'open');
    wrapper.appendChild(dialog);
    env.document.body.appendChild(wrapper);
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), true, 'open dialog should flip snapshot true');

    // Switching data-state to closed on a retained DOM node must clear snapshot immediately.
    dialog.setAttribute('data-state', 'closed');
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), false, 'closed retained dialog must clear snapshot');

    // Re-open, then hide via `hidden` and `inert`.
    dialog.setAttribute('data-state', 'open');
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), true);

    dialog.setAttribute('hidden', '');
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), false, 'hidden dialog must clear snapshot');

    dialog.removeAttribute('hidden');
    dialog.setAttribute('inert', '');
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), false, 'inert dialog must clear snapshot');

    dialog.removeAttribute('inert');
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), true);

    // Removing the wrapper clears state cleanly.
    wrapper.remove();
    await flushObservers();
    assert.equal(openDialog.hasOpenDialogSnapshot(), false);
    assert.ok(events.length >= 2, 'subscribers should have been notified of transitions');

    unsubscribe();
  } finally {
    env.cleanup();
  }
});

test('registerOpenDialog reference-counts nested dialogs without premature clearing', async () => {
  const env = installDomEnvironment();
  try {
    const { registerOpenDialog, hasOpenDialogSnapshot } = await import('../src/hooks/useOpenDialog');
    assert.equal(hasOpenDialogSnapshot(), false);

    const releaseA = registerOpenDialog();
    assert.equal(hasOpenDialogSnapshot(), true);

    const releaseB = registerOpenDialog();
    assert.equal(hasOpenDialogSnapshot(), true);

    releaseA();
    assert.equal(hasOpenDialogSnapshot(), true, 'closing first dialog must keep snapshot true while second is open');

    releaseA(); // idempotent duplicate cleanup
    assert.equal(hasOpenDialogSnapshot(), true);

    releaseB();
    assert.equal(hasOpenDialogSnapshot(), false);
  } finally {
    env.cleanup();
  }
});

test('keepFloatingLayersInside protects portaled floating layers while allowing normal outside clicks to dismiss', async () => {
  const env = installDomEnvironment();
  try {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { createPortal } = await import('react-dom');
    const { act } = await import('react');
    const { keepFloatingLayersInside, FLOATING_LAYER_ATTRIBUTE } = await import('../src/utils/floatingLayer');

    const host = env.document.createElement('div');
    env.document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        React.createElement(
          'div',
          { id: 'app-root' },
          React.createElement('button', { id: 'outside-btn', type: 'button' }, 'Outside'),
          createPortal(
            React.createElement(
              'section',
              { [FLOATING_LAYER_ATTRIBUTE]: 'true', id: 'reminder-portal' },
              React.createElement('button', { id: 'assign-btn', type: 'button' }, 'Assign time'),
            ),
            env.document.body,
          ),
        ),
      );
    });

    const assignBtn = env.document.getElementById('assign-btn');
    const outsideBtn = env.document.getElementById('outside-btn');
    assert.ok(assignBtn && env.document.body.contains(assignBtn));
    assert.ok(outsideBtn);

    // Simulate Radix's CustomEvent wrapper around pointerdown inside the portaled reminder.
    const insideEvent = new env.window.CustomEvent('radix.pointerDownOutside', {
      cancelable: true,
      detail: { originalEvent: { target: assignBtn } },
    }) as unknown as Event;
    keepFloatingLayersInside(insideEvent);
    assert.equal(insideEvent.defaultPrevented, true, 'clicks inside floating layer must not dismiss parent dialogs');

    // Simulate clicking normal page chrome outside both dialog and floating layer.
    const outsideEvent = new env.window.CustomEvent('radix.pointerDownOutside', {
      cancelable: true,
      detail: { originalEvent: { target: outsideBtn } },
    }) as unknown as Event;
    keepFloatingLayersInside(outsideEvent);
    assert.equal(outsideEvent.defaultPrevented, false, 'normal outside clicks should still dismiss dialogs');

    await act(async () => {
      root.unmount();
    });
  } finally {
    env.cleanup();
  }
});
