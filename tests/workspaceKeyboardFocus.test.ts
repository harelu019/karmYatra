import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isOrphanedKeyboardFocus,
  isTrappedKeyboardFocus,
} from '../src/utils/workspaceKeyboardFocus';

test('isOrphanedKeyboardFocus detects disconnected, disabled, and body focus targets', () => {
  const fakeDoc = {
    body: { tagName: 'BODY' },
    documentElement: { tagName: 'HTML' },
  } as unknown as Document;

  assert.equal(isOrphanedKeyboardFocus(null, fakeDoc), true);
  assert.equal(isOrphanedKeyboardFocus(fakeDoc.body as unknown as Element, fakeDoc), true);
  assert.equal(isOrphanedKeyboardFocus(fakeDoc.documentElement as unknown as Element, fakeDoc), true);

  const disconnectedEl = {
    tagName: 'DIV',
    isConnected: false,
    matches: () => false,
    getAttribute: () => null,
    closest: () => null,
  } as unknown as HTMLElement;
  assert.equal(isOrphanedKeyboardFocus(disconnectedEl, fakeDoc), true);

  const disabledEl = {
    tagName: 'BUTTON',
    isConnected: true,
    matches: (sel: string) => sel.includes(':disabled'),
    getAttribute: () => 'true',
    closest: () => null,
  } as unknown as HTMLElement;
  assert.equal(isOrphanedKeyboardFocus(disabledEl, fakeDoc), true);

  const inertEl = {
    tagName: 'BUTTON',
    isConnected: true,
    matches: () => false,
    getAttribute: () => null,
    closest: (sel: string) => (sel.includes('[inert]') ? {} : null),
  } as unknown as HTMLElement;
  assert.equal(isOrphanedKeyboardFocus(inertEl, fakeDoc), true);

  const validEl = {
    tagName: 'BUTTON',
    isConnected: true,
    matches: () => false,
    getAttribute: () => null,
    closest: () => null,
  } as unknown as HTMLElement;
  assert.equal(isOrphanedKeyboardFocus(validEl, fakeDoc), false);
});

test('isTrappedKeyboardFocus identifies interactive controls and input fields', () => {
  const workspaceRoot = { id: 'workspace-main', tagName: 'MAIN' } as unknown as HTMLElement;

  assert.equal(isTrappedKeyboardFocus(null, workspaceRoot), false);
  assert.equal(isTrappedKeyboardFocus(workspaceRoot, workspaceRoot), false);

  const inputEl = {
    tagName: 'INPUT',
    isContentEditable: false,
    closest: () => null,
  } as unknown as HTMLElement;
  assert.equal(isTrappedKeyboardFocus(inputEl, workspaceRoot), true);

  const textareaEl = {
    tagName: 'TEXTAREA',
    isContentEditable: false,
    closest: () => null,
  } as unknown as HTMLElement;
  assert.equal(isTrappedKeyboardFocus(textareaEl, workspaceRoot), true);

  const comboboxEl = {
    tagName: 'DIV',
    isContentEditable: false,
    closest: (sel: string) => (sel.includes('[role="combobox"]') ? {} : null),
  } as unknown as HTMLElement;
  assert.equal(isTrappedKeyboardFocus(comboboxEl, workspaceRoot), true);

  const plainDiv = {
    tagName: 'DIV',
    isContentEditable: false,
    closest: () => null,
  } as unknown as HTMLElement;
  assert.equal(isTrappedKeyboardFocus(plainDiv, workspaceRoot), false);
});

test('resolveFocusTasksTarget keeps Today and Tasks views/dates in place and navigates only from other routes', async () => {
  const {
    consumePendingFocusTodayTasks,
    peekPendingFocusTasksScope,
    requestFocusTodayTasks,
    resolveFocusTasksTarget,
  } = await import('../src/utils/workspaceKeyboardFocus');

  assert.deepEqual(resolveFocusTasksTarget('/'), { scope: 'current', navigateTo: null });
  assert.deepEqual(resolveFocusTasksTarget('/tasks'), { scope: 'current', navigateTo: null });
  assert.deepEqual(resolveFocusTasksTarget('/tasks?view=day&date=2026-12-25'), { scope: 'current', navigateTo: null });
  assert.deepEqual(resolveFocusTasksTarget('/tasks?view=upcoming'), { scope: 'current', navigateTo: null });
  assert.deepEqual(resolveFocusTasksTarget('/schedule'), { scope: 'today-tasks', navigateTo: '/tasks?view=today' });
  assert.deepEqual(resolveFocusTasksTarget('/focus'), { scope: 'today-tasks', navigateTo: '/tasks?view=today' });

  requestFocusTodayTasks('current');
  assert.equal(peekPendingFocusTasksScope(), 'current');
  assert.equal(consumePendingFocusTodayTasks(), true);
  assert.equal(peekPendingFocusTasksScope(), null);
  assert.equal(consumePendingFocusTodayTasks(), false);
});

test('resolveTaskFocusReturnTarget prefers visible opener, matches data-task-id or data-keyboard-item, and skips inert nodes', async () => {
  const { resolveTaskFocusReturnTarget } = await import('../src/utils/workspaceKeyboardFocus');
  const makeEl = (attrs: { connected?: boolean; inert?: boolean; rects?: number } = {}) =>
    ({
      isConnected: attrs.connected ?? true,
      closest: (sel: string) => (attrs.inert && sel.includes('[inert]') ? {} : null),
      getClientRects: () => ({ length: attrs.rects ?? 1 }),
    }) as unknown as HTMLElement;

  const opener = makeEl();
  const byTaskId = makeEl();
  const byKeyboardItem = makeEl();
  const firstVisible = makeEl();
  const fallback = makeEl();
  const root = {
    querySelectorAll: (selector: string) => {
      if (selector.includes('data-task-id="task-1"')) return [byTaskId];
      if (selector.includes('data-keyboard-item="task-1"')) return [byKeyboardItem];
      if (selector === '[data-keyboard-item][data-task-open]') return [firstVisible];
      return [];
    },
  } as unknown as ParentNode;

  assert.equal(resolveTaskFocusReturnTarget({ opener, root, taskId: 'task-1', fallback }), opener);
  assert.equal(
    resolveTaskFocusReturnTarget({ opener: makeEl({ inert: true }), root, taskId: 'task-1', fallback }),
    byTaskId,
  );
  assert.equal(
    resolveTaskFocusReturnTarget({ opener: makeEl({ connected: false }), root, taskId: 'task-1', fallback }),
    byTaskId,
  );
  assert.equal(
    resolveTaskFocusReturnTarget({ opener: null, root, taskId: 'missing', fallback, allowFallback: false }),
    null,
  );
  assert.equal(
    resolveTaskFocusReturnTarget({ opener: null, root, taskId: 'missing', fallback, allowFallback: true }),
    fallback,
  );
  assert.equal(
    resolveTaskFocusReturnTarget({ opener: null, root, taskId: 'missing', fallback: null, allowFallback: true }),
    firstVisible,
  );
});
