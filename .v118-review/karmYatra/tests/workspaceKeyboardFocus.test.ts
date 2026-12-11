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
