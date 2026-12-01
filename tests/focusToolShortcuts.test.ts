import assert from 'node:assert/strict';
import test from 'node:test';
import { focusToolOwnsShortcut } from '../src/utils/focusToolShortcuts';
import { REMAPPABLE_SHORTCUTS, canHandleFocusShortcut, shortcutBinding, shortcutMatches } from '../src/hooks/useKeyboardShortcuts';
import { migrateKeyboardBindings, nextWorkspaceTab, shortcutPermitted } from '../src/utils/keyboardPolicy';
import { buildContextualHintsChart } from '../src/utils/shortcutHintsChart';

test('Focus and Break tools handle keys only in their visible page or immersion context', () => {
  assert.equal(focusToolOwnsShortcut({ immersive: false, visible: true, inImmersion: false, overlay: 'none' }), true);
  assert.equal(focusToolOwnsShortcut({ immersive: true, visible: true, inImmersion: true, overlay: 'immersion' }), true);
  for (const context of [
    { immersive: false, visible: false, inImmersion: false, overlay: 'none' },
    { immersive: false, visible: true, inImmersion: false, overlay: 'immersion' },
    { immersive: false, visible: true, inImmersion: false, overlay: 'other' },
    { immersive: true, visible: true, inImmersion: true, overlay: 'other' },
    { immersive: true, visible: true, inImmersion: false, overlay: 'immersion' },
    { immersive: true, visible: false, inImmersion: true, overlay: 'immersion' },
  ] as const) assert.equal(focusToolOwnsShortcut(context), false);
});

test('Focus tool shortcuts support custom, disabled and migrated bindings', () => {
  const defaults = Object.fromEntries(REMAPPABLE_SHORTCUTS.map(item => [item.id, item.key]));
  const bindings = migrateKeyboardBindings(defaults, { __version: '2', 'focus:ambient': 'Alt+U', 'focus:notes': '' });
  const key = { key: 'u', code: 'KeyU', ctrlKey: false, metaKey: false, shiftKey: false, altKey: true } as KeyboardEvent;
  assert.equal(shortcutBinding({}, 'focus:ambient'), 'A');
  assert.equal(shortcutBinding({}, 'focus:notes'), 'Shift+N');
  assert.equal(shortcutBinding({}, 'focus:distraction'), 'Shift+D');
  assert.equal(shortcutMatches(key, shortcutBinding(bindings, 'focus:ambient')), true);
  assert.equal(shortcutBinding(bindings, 'focus:notes'), '');
  assert.equal(shortcutPermitted(shortcutBinding({}, 'focus:ambient'), false), false);
  assert.equal(shortcutPermitted(shortcutBinding({}, 'focus:notes'), false), true);
  assert.equal(shortcutPermitted(shortcutBinding({}, 'focus:distraction'), false), true);
});

test('Focus view shortcuts cycle all four subtabs and hints show the remapped controls', () => {
  const views = ['timer', 'break', 'stats', 'notes'];
  assert.equal(views[nextWorkspaceTab(views.length, -1, 0, -1)!], 'notes');
  assert.equal(views[nextWorkspaceTab(views.length, -1, 3, 1)!], 'timer');
  assert.equal(views[nextWorkspaceTab(views.length, 1, 3, 1)!], 'stats');
  const chart = buildContextualHintsChart({
    route: '/focus', hasFocusedItem: false, enableCharacterShortcuts: true,
    bindings: { 'focus:ambient': 'Alt+U', 'tab:next': 'Ctrl+ArrowRight' },
  });
  const items = chart.find(group => group.id === 'screen')!.items;
  assert.equal(items.find(item => item.id === 'focus:ambient')?.binding, 'Alt+U');
  assert.equal(items.find(item => item.id === 'tab:next')?.binding, 'Ctrl+ArrowRight');
  assert.ok(items.some(item => item.id === 'focus:notes'));
  assert.ok(items.some(item => item.id === 'focus:distraction'));
});


test('Focus shortcut guards yield to typing, native Space controls, nested dialogs and AltGraph', () => {
  const target = ({ owner = null, typing = false, control = false, recorder = false }: {
    owner?: { hasAttribute: (name: string) => boolean } | null;
    typing?: boolean; control?: boolean; recorder?: boolean;
  } = {}) => ({ tagName: typing ? 'TEXTAREA' : 'DIV', closest: (selector: string) => {
    if (selector === '[data-keyboard-recorder]') return recorder ? {} : null;
    if (selector.includes('[role="dialog"]')) return owner;
    if (selector.startsWith('button,')) return control ? {} : null;
    return null;
  } }) as unknown as EventTarget;
  const key = { target: target(), code: 'KeyA', defaultPrevented: false, repeat: false, isComposing: false };
  assert.equal(canHandleFocusShortcut(key, false), true);
  assert.equal(canHandleFocusShortcut(key, true), false);
  const immersion = { hasAttribute: (name: string) => name === 'data-break-immersive-overlay' };
  assert.equal(canHandleFocusShortcut({ ...key, target: target({ owner: immersion }) }, true), true);
  assert.equal(canHandleFocusShortcut({ ...key, target: target({ owner: { hasAttribute: () => false } }) }, true), false);
  assert.equal(canHandleFocusShortcut({ ...key, target: target({ typing: true }) }, false), false);
  assert.equal(canHandleFocusShortcut({ ...key, target: target({ recorder: true }) }, false), false);
  assert.equal(canHandleFocusShortcut({ ...key, code: 'Space', target: target({ control: true }) }, false), false);
  assert.equal(canHandleFocusShortcut({ ...key, getModifierState: name => name === 'AltGraph' }, false), false);
  assert.equal(canHandleFocusShortcut({ ...key, defaultPrevented: true }, false), false);
  assert.equal(canHandleFocusShortcut({ ...key, repeat: true }, false), false);
  assert.equal(canHandleFocusShortcut({ ...key, isComposing: true }, false), false);
});

test('global inspiration hints respect custom, cleared and overlapping bindings', () => {
  const defaults = Object.fromEntries(REMAPPABLE_SHORTCUTS.map(item => [item.id, item.key]));
  const migrated = migrateKeyboardBindings(defaults, { __version: '2', 'focus:ambient': '\\' });
  assert.equal(migrated['focus:ambient'], '\\');
  assert.equal(migrated.inspiration, '');
  assert.equal(shortcutMatches({ key: '\\', code: 'Backslash', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false } as KeyboardEvent, defaults.inspiration), true);
  assert.equal(shortcutMatches({ key: '<', code: 'Comma', ctrlKey: false, metaKey: false, shiftKey: true, altKey: false } as KeyboardEvent, defaults['tab:previous']), true);
  assert.equal(shortcutMatches({ key: '>', code: 'Period', ctrlKey: false, metaKey: false, shiftKey: true, altKey: false } as KeyboardEvent, defaults['tab:next']), true);
  const chart = (binding: string) => buildContextualHintsChart({
    route: '/tasks', hasFocusedItem: false, enableCharacterShortcuts: false, bindings: { inspiration: binding },
  }).find(group => group.id === 'global')!.items;
  assert.equal(chart('Alt+I').find(item => item.id === 'inspiration')?.binding, 'Alt+I');
  assert.equal(chart('').some(item => item.id === 'inspiration'), false);
});
