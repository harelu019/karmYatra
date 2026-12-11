import assert from 'node:assert/strict';
import test from 'node:test';
import { canHandleFocusShortcut } from '../src/hooks/useKeyboardShortcuts';

const immersion = { hasAttribute: (name: string) => name === 'data-break-immersive-overlay' };
const anotherDialog = { hasAttribute: () => false };
const target = (tagName: string, owner: { hasAttribute: (name: string) => boolean } | null = null, control = false) => ({
  tagName,
  closest: (selector: string) => selector.startsWith('[role="dialog"]') ? owner : selector.startsWith('button') && control ? {} : null,
}) as unknown as EventTarget;

const key = (target: EventTarget, code = 'Space') => ({ target, code, defaultPrevented: false, repeat: false, isComposing: false });

test('immersion surface owns Space while explicitly focused controls keep native activation', () => {
  assert.equal(canHandleFocusShortcut(key(target('DIV', immersion)), true), true);
  assert.equal(canHandleFocusShortcut(key(target('BUTTON', immersion, true)), true), false);
  assert.equal(canHandleFocusShortcut(key(target('DIV', anotherDialog)), true), false);
  assert.equal(canHandleFocusShortcut(key(target('DIV')), true), false);
  assert.equal(canHandleFocusShortcut(key(target('DIV', immersion)), false), false);
});

test('timer shortcuts yield to text entry, modal menus, key repeat and handled events', () => {
  assert.equal(canHandleFocusShortcut(key(target('MAIN')), false), true);
  assert.equal(canHandleFocusShortcut(key(target('INPUT'), 'KeyZ'), false), false);
  assert.equal(canHandleFocusShortcut(key(target('DIV', anotherDialog), 'KeyS'), false), false);
  const active = key(target('MAIN'), 'KeyZ');
  assert.equal(canHandleFocusShortcut({ ...active, repeat: true }, false), false);
  assert.equal(canHandleFocusShortcut({ ...active, isComposing: true }, false), false);
  assert.equal(canHandleFocusShortcut({ ...active, defaultPrevented: true }, false), false);
});
