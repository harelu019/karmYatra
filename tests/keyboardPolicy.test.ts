import assert from 'node:assert/strict';
import test from 'node:test';
import { bindingsConflict, migrateKeyboardBindings, nextWorkspaceTab, parseShortcutChord, shortcutPermitted, shortcutScopesOverlap } from '../src/utils/keyboardPolicy';
import { REMAPPABLE_SHORTCUTS, shortcutBinding, shortcutMatches } from '../src/hooks/useKeyboardShortcuts';

const defaults = Object.fromEntries(REMAPPABLE_SHORTCUTS.map(item => [item.id, item.key]));

test('migration applies redesigned defaults once and preserves custom and cleared bindings', () => {
  const migrated = migrateKeyboardBindings(defaults, {
    'focus:queue': 'T', 'sidebar:expand': ']', quickAdd: 'Shift+Q', help: '',
    'nav:n': 'G then n', 'nav:s': 'Ctrl+G then S',
  });
  assert.equal(migrated['focus:queue'], 'Q');
  assert.equal(migrated['sidebar:expand'], 'Alt+]');
  assert.equal(migrated.quickAdd, 'Shift+Q');
  assert.equal(migrated.help, '');
  assert.equal(migrated['nav:n'], 'G then A');
  assert.equal(migrated['nav:,'], 'Ctrl+G then S');
  assert.equal(migrateKeyboardBindings(defaults, { ...migrated, 'focus:queue': 'T' })['focus:queue'], 'T');
  assert.equal(migrateKeyboardBindings(defaults, { __version: '2', 'nav:list': 'G then L' })['nav:list'], 'W');
  assert.equal(migrateKeyboardBindings(defaults, { __version: '2', 'nav:list': 'Ctrl+L' })['nav:list'], 'Ctrl+L');
  const v3 = migrateKeyboardBindings(defaults, {
    __version: '2',
    inspiration: 'Shift+I',
    'tab:previous': 'Alt+PageUp',
    'tab:next': 'Alt+PageDown',
  });
  assert.equal(v3.inspiration, '\\');
  assert.equal(v3['tab:previous'], '<');
  assert.equal(v3['tab:next'], '>');
  assert.equal(v3.__version, '5');
  const v3Custom = migrateKeyboardBindings(defaults, {
    __version: '2',
    inspiration: 'Alt+I',
    'tab:previous': 'Alt+Left',
    'tab:next': 'Alt+Right',
  });
  assert.equal(v3Custom.inspiration, 'Alt+I');
  assert.equal(v3Custom['tab:previous'], 'Alt+Left');
  assert.equal(v3Custom['tab:next'], 'Alt+Right');

  const v4 = migrateKeyboardBindings(defaults, {
    __version: '3',
    'nav:list': 'W',
    'schedule:week': 'W',
  });
  assert.equal(v4.__version, '5');
  assert.equal(v4['nav:list'], 'W');
  assert.equal(v4['schedule:week'], 'Shift+W');
  const v4Custom = migrateKeyboardBindings(defaults, {
    __version: '3',
    'nav:list': 'W',
    'schedule:week': 'Alt+W',
  });
  assert.equal(v4Custom['schedule:week'], 'Alt+W');
});

test('layout version 5 unifies day navigation and keeps custom bindings from older ids', () => {
  const migrated = migrateKeyboardBindings(defaults, {
    __version: '4',
    'schedule:previousDay': 'J',
    'schedule:nextDay': 'K',
    'schedule:today': 'Y',
    'day:today': 'ArrowLeft',
    'day:tomorrow': 'ArrowRight',
  });
  assert.equal(migrated['day:previous'], 'J');
  assert.equal(migrated['day:next'], 'K');
  assert.equal(migrated['day:today'], 'Y');
  assert.equal(migrated.__version, '5');

  const customTodayWins = migrateKeyboardBindings(defaults, {
    __version: '4',
    'schedule:today': 'Y',
    'day:today': 'Z',
  });
  assert.equal(customTodayWins['day:today'], 'Z');
});

test('a custom shortcut wins if a new default consumes the same input', () => {
  const migrated = migrateKeyboardBindings(defaults, { quickAdd: 'Q', __version: '2' });
  assert.equal(migrated.quickAdd, 'Q');
  assert.equal(migrated['focus:queue'], '');
  assert.equal(shortcutBinding(migrated, 'focus:queue'), '');
});

test('conflict validation recognizes equivalent modifiers, shared prefixes and distinct page scopes', () => {
  assert.equal(bindingsConflict('Mod+K', 'Ctrl+K'), true);
  assert.equal(bindingsConflict('Mod+K', 'Meta+K'), true);
  assert.equal(bindingsConflict('Alt+Shift+Q', 'Shift+Alt+Q'), true);
  assert.equal(bindingsConflict('Shift+?', '?'), true);
  assert.equal(bindingsConflict('G', 'G then C'), true);
  assert.equal(bindingsConflict('G then C', 'G then E'), false);
  assert.equal(shortcutScopesOverlap('focus:toggle', 'tasks:search'), false);
  assert.equal(shortcutScopesOverlap('focus:toggle', 'quickAdd'), true);
  assert.equal(shortcutScopesOverlap('nav:list', 'schedule:week'), true);
  assert.equal(shortcutScopesOverlap('nav:list', 'quickAdd'), true);
  assert.equal(shortcutScopesOverlap('view:new', 'schedule:next'), false);
  assert.equal(shortcutScopesOverlap('view:new', 'quickAdd'), true);
  assert.equal(shortcutScopesOverlap('view:search', 'tasks:search'), false);
  assert.equal(shortcutScopesOverlap('view:search', 'archive:search'), false);
  assert.equal(shortcutScopesOverlap('view:search', 'quickAdd'), true);
  assert.equal(shortcutScopesOverlap('tasks:filter', 'quickAdd'), true);
});

test('default chords have no conflicts between commands that can be active together', () => {
  for (let index = 0; index < REMAPPABLE_SHORTCUTS.length; index++) {
    const action = REMAPPABLE_SHORTCUTS[index];
    for (const other of REMAPPABLE_SHORTCUTS.slice(index + 1)) {
      if (shortcutScopesOverlap(action.id, other.id)) {
        assert.equal(bindingsConflict(action.key, other.key), false, `${action.id} overlaps ${other.id}`);
      }
    }
  }
});

test('character shortcuts can be disabled while keeping arrows, modifier chords and remapped sequences', () => {
  assert.equal(shortcutPermitted('G then L', false), false);
  assert.equal(shortcutPermitted('?', false), false);
  assert.equal(shortcutPermitted('Mod+G then L', false), true);
  assert.equal(shortcutPermitted('ArrowUp', false), true);
  assert.equal(shortcutPermitted('', true), false);
  assert.deepEqual(parseShortcutChord('Ctrl+Shift++'), { key: '+', modifiers: ['ctrl', 'shift'] });
  const chord = { key: '+', ctrlKey: true, shiftKey: true, code: 'Equal' } as KeyboardEvent;
  assert.equal(shortcutMatches(chord, 'Ctrl+Shift++'), true);
});

test('sub-tab navigation wraps and prefers the focused group’s item over its selected item', () => {
  assert.equal(nextWorkspaceTab(4, -1, 3, 1), 0);
  assert.equal(nextWorkspaceTab(4, 0, 2, -1), 3);
  assert.equal(nextWorkspaceTab(4, -1, -1, 1), 0);
  assert.equal(nextWorkspaceTab(0, -1, -1, 1), undefined);
});

test('focus:saveQueue defaults to Alt+S, matches Alt+S, and respects custom overrides', () => {
  assert.equal(shortcutBinding(defaults, 'focus:saveQueue'), 'Alt+S');
  assert.equal(
    shortcutMatches({ key: 's', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyS' } as KeyboardEvent, 'Alt+S'),
    true,
  );
  assert.equal(
    shortcutMatches({ key: 's', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyS' } as KeyboardEvent, 'Alt+S'),
    false,
  );
  const migrated = migrateKeyboardBindings(defaults, { __version: '5', 'focus:saveQueue': 'Alt+Enter' });
  assert.equal(migrated['focus:saveQueue'], 'Alt+Enter');
});

test('list:assignUntracked defaults to Alt+S and does not conflict with focus:saveQueue', () => {
  assert.equal(shortcutBinding(defaults, 'list:assignUntracked'), 'Alt+S');
  assert.equal(shortcutScopesOverlap('list:assignUntracked', 'focus:saveQueue'), false);
  assert.equal(
    shortcutMatches({ key: 's', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyS' } as KeyboardEvent, 'Alt+S'),
    true,
  );
});
