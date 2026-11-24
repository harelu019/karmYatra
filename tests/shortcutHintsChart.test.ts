import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContextualHintsChart, routeHintTitle } from '../src/utils/shortcutHintsChart';

test('routeHintTitle resolves known workspace routes and falls back gracefully', () => {
  assert.equal(routeHintTitle('/'), 'Today');
  assert.equal(routeHintTitle('/tasks?view=today'), 'Tasks');
  assert.equal(routeHintTitle('/boards'), 'Matrix & Boards');
  assert.equal(routeHintTitle('/habit-tracker'), 'Habit Tracker');
  assert.equal(routeHintTitle('/unknown-page'), 'This screen');
});

test('buildContextualHintsChart tailors screen shortcuts and respects focused item state', () => {
  const withoutItem = buildContextualHintsChart({
    route: '/',
    hasFocusedItem: false,
    bindings: {},
    enableCharacterShortcuts: true,
    includeTaskBoards: true,
  });

  assert.deepEqual(withoutItem.map(group => group.id), ['screen', 'global']);
  assert.ok(withoutItem[0].items.some(item => item.id === 'tasks:filter' && item.binding === 'F'));
  assert.ok(withoutItem[0].items.some(item => item.id === 'view:clearFilters' && item.binding === 'Alt+Backspace'));
  assert.ok(withoutItem[0].items.some(item => item.id === 'nav:list' && item.binding === 'W'));

  const withItem = buildContextualHintsChart({
    route: '/tasks?view=overdue',
    hasFocusedItem: true,
    bindings: {},
    enableCharacterShortcuts: true,
    includeTaskBoards: true,
  });

  assert.deepEqual(withItem.map(group => group.id), ['screen', 'focused', 'global']);
  assert.ok(withItem[1].items.some(item => item.id === 'list:complete'));
  assert.ok(withItem[1].items.some(item => item.id === 'list:startFocus'));
  assert.ok(withItem[1].items.some(item => item.id === 'list:moveUp'));
});

test('buildContextualHintsChart hides single-character shortcuts when disabled while keeping modifier chords and custom bindings', () => {
  const groups = buildContextualHintsChart({
    route: '/habit-tracker',
    hasFocusedItem: false,
    bindings: {
      'view:search': 'Ctrl+/',
      'view:new': '',
    },
    enableCharacterShortcuts: false,
    includeTaskBoards: false,
  });

  const screen = groups.find(group => group.id === 'screen');
  const global = groups.find(group => group.id === 'global');

  assert.ok(screen);
  assert.ok(screen.items.some(item => item.id === 'view:search' && item.binding === 'Ctrl+/'));
  assert.ok(screen.items.some(item => item.id === 'view:clearFilters' && item.binding === 'Alt+Backspace'));
  assert.equal(screen.items.some(item => item.id === 'tasks:filter'), false);
  assert.equal(screen.items.some(item => item.id === 'view:new'), false);

  assert.ok(global);
  assert.ok(global.items.some(item => item.id === 'commandPalette'));
  assert.equal(global.items.some(item => item.id === 'nav:t'), false);
});

test('buildContextualHintsChart omits focus actions that do not apply to boards and exposes board arrows', () => {
  const groups = buildContextualHintsChart({
    route: '/boards',
    hasFocusedItem: true,
    bindings: {},
    enableCharacterShortcuts: true,
    includeTaskBoards: true,
  });

  const screen = groups.find(group => group.id === 'screen');
  const focused = groups.find(group => group.id === 'focused');
  assert.ok(screen?.items.some(item => item.id === 'boards:arrows'));
  assert.equal(focused?.items.some(item => item.id === 'list:moveUp'), false);
  assert.ok(focused?.items.some(item => item.id === 'list:complete'));
  assert.ok(focused?.items.some(item => item.id === 'list:startFocus'));
});

test('Schedule exposes the remappable universal search for its day-task panel', () => {
  const chart = (binding: string, characterShortcuts: boolean) => buildContextualHintsChart({
    route: '/schedule', hasFocusedItem: false, bindings: { 'view:search': binding },
    enableCharacterShortcuts: characterShortcuts,
  });
  assert.ok(chart('/', true)[0].items.some(item => item.id === 'view:search' && item.binding === '/'));
  assert.ok(chart('Ctrl+/', false)[0].items.some(item => item.id === 'view:search' && item.binding === 'Ctrl+/'));
  assert.ok(!chart('/', false)[0].items.some(item => item.id === 'view:search'));
});
