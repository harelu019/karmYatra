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

test('Focus sub-tabs tailor Alt-hold HUD hints to Focus, Break, Stats, and Notes', () => {
  const build = (subTab: string) =>
    buildContextualHintsChart({
      route: '/focus',
      subTab,
      hasFocusedItem: false,
      bindings: {},
      enableCharacterShortcuts: true,
    });

  const focusChart = build('Focus');
  assert.equal(focusChart[0].title, 'Focus · Focus');
  assert.ok(focusChart[0].items.some(i => i.id === 'focus:toggle'));
  assert.ok(focusChart[0].items.some(i => i.id === 'focus:queue'));
  assert.ok(focusChart[0].items.some(i => i.id === 'focus:saveQueue' && i.binding === 'Alt+S'));
  assert.ok(focusChart[0].items.some(i => i.id === 'tabs:arrows'));

  const breakChart = build('Break');
  assert.equal(breakChart[0].title, 'Focus · Break');
  assert.ok(breakChart[0].items.some(i => i.id === 'focus:toggle'));
  assert.ok(breakChart[0].items.some(i => i.id === 'focus:zen'));
  assert.ok(breakChart[0].items.some(i => i.id === 'list:delete'));
  assert.equal(breakChart[0].items.some(i => i.id === 'focus:queue'), false);
  assert.equal(breakChart[0].items.some(i => i.id === 'focus:mode'), false);

  const statsChart = build('Stats');
  assert.equal(statsChart[0].title, 'Focus · Stats');
  assert.ok(statsChart[0].items.some(i => i.id === 'view:search'));
  assert.ok(statsChart[0].items.some(i => i.id === 'list:delete'));
  assert.equal(statsChart[0].items.some(i => i.id === 'focus:toggle'), false);

  const notesChart = build('Notes');
  assert.equal(notesChart[0].title, 'Focus · Notes');
  assert.ok(notesChart[0].items.some(i => i.id === 'view:search'));
  assert.ok(statsChart[0].items.some(i => i.id === 'nav:list'));
});

test('Goals and Promises expose delete, new, list focus, and sub-tab arrow hints', () => {
  for (const route of ['/goals', '/promises']) {
    const groups = buildContextualHintsChart({
      route,
      hasFocusedItem: false,
      bindings: {},
      enableCharacterShortcuts: true,
    });
    const ids = new Set(groups[0].items.map(i => i.id));
    assert.ok(ids.has('view:new'), `${route} has view:new`);
    assert.ok(ids.has('nav:list'), `${route} has nav:list`);
    assert.ok(ids.has('list:delete'), `${route} has list:delete`);
    assert.ok(ids.has('tabs:arrows'), `${route} has tabs:arrows`);
  }
});
