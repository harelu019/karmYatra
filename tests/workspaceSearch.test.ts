import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { activityDaySearchTasks, matchesWorkspaceSearch, workspaceSearchTerms } from '../src/utils/workspaceSearch';
import { focusTaskTarget } from '../src/utils/focusQueue';
import {
  createSlashSearchController,
  DOUBLE_SLASH_ESCAPE_DELAY_MS,
  insertTextIntoInput,
  WorkspaceSearchInput,
} from '../src/components/ui/workspace-search-input';
import type { SegmentTask } from '../src/types/tasks';

test('activity-day search combines recurring and saved tasks once, with known status taking precedence', () => {
  const task = (id: string, status: SegmentTask['status']): SegmentTask => ({
    id,
    title: id,
    status,
    dateId: '2026-11-21',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-11-21T00:00:00.000Z',
  });
  const pending = { ...task('Révision', 'pending'), estimatedMinutes: 20 };
  const today = activityDaySearchTasks(
    [task('already done', 'finished'), pending],
    [task('already done', 'pending'), task('repeat', 'pending'), task('dropped', 'dropped')],
  );
  assert.deepEqual(new Set(today.map((item) => item.id)), new Set(['Révision', 'repeat']));
  assert.equal(matchesWorkspaceSearch(workspaceSearchTerms('revision  high'), pending.title, 'high priority'), true);
  assert.equal(focusTaskTarget(pending).targetSeconds, 1200);
});

test('insertTextIntoInput inserts string at cursor, replaces selections, and fires input/change events', () => {
  const events: string[] = [];
  const state = {
    value: 'todo',
    selectionStart: 4,
    selectionEnd: 4,
    setSelectionRange(start: number, end: number) {
      state.selectionStart = start;
      state.selectionEnd = end;
    },
    dispatchEvent(event: Event) {
      events.push(event.type);
      return true;
    },
  };
  const fakeInput = state as unknown as HTMLInputElement;

  insertTextIntoInput(fakeInput, '/');
  assert.equal(state.value, 'todo/');
  assert.equal(state.selectionStart, 5);
  assert.deepEqual(events, ['input', 'change']);

  // Middle insertion
  state.selectionStart = 2;
  state.selectionEnd = 2;
  insertTextIntoInput(fakeInput, '/');
  assert.equal(state.value, 'to/do/');
  assert.equal(state.selectionStart, 3);

  // Selection replacement
  state.selectionStart = 1;
  state.selectionEnd = 4;
  insertTextIntoInput(fakeInput, '/');
  assert.equal(state.value, 't/o/');
  assert.equal(state.selectionStart, 2);
});

test('slash-search controller toggles out on single /, inserts literal / on rapid //, and respects Escape/IME/modifiers', () => {
  let time = 1000;
  let active = true;
  let exits = 0;
  let slashes = 0;
  const timers = new Map<number, () => void>();
  let nextTimerId = 1;

  const controller = createSlashSearchController({
    now: () => time,
    setTimer: (fn) => {
      const id = nextTimerId++;
      timers.set(id, () => {
        timers.delete(id);
        fn();
      });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (id) => {
      timers.delete(id as unknown as number);
    },
    isActive: () => active,
    onExit: () => { exits++; active = false; },
    onInsertSlash: () => { slashes++; },
  });

  const makeKey = (key: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; isComposing: boolean }> = {}) => {
    let prevented = false;
    return {
      event: { key, ...extra, preventDefault: () => { prevented = true; } },
      wasPrevented: () => prevented,
    };
  };

  // 1. Single '/' followed by delay triggers exit if still active
  const single = makeKey('/');
  assert.equal(controller.handleKeyDown(single.event), 'pending-exit');
  assert.equal(single.wasPrevented(), true);
  assert.equal(exits, 0);
  assert.equal(timers.size, 1);
  [...timers.values()][0]();
  assert.equal(exits, 1);
  assert.equal(slashes, 0);

  // 2. Rapid '//' cancels timer, keeps input active, and inserts a single literal '/'
  active = true;
  time = 2000;
  assert.equal(controller.handleKeyDown(makeKey('/').event), 'pending-exit');
  time += DOUBLE_SLASH_ESCAPE_DELAY_MS - 40;
  const second = makeKey('/');
  assert.equal(controller.handleKeyDown(second.event), 'inserted-slash');
  assert.equal(second.wasPrevented(), true);
  assert.equal(timers.size, 0);
  assert.equal(slashes, 1);
  assert.equal(exits, 1);

  // 3. Third '/' immediately after '//' begins a fresh exit window instead of double-inserting
  time += 20;
  assert.equal(controller.handleKeyDown(makeKey('/').event), 'pending-exit');
  assert.equal(timers.size, 1);
  assert.equal(slashes, 1);

  // 4. Escape cancels pending timer and exits immediately
  assert.equal(controller.handleKeyDown(makeKey('Escape').event), 'escaped');
  assert.equal(timers.size, 0);
  assert.equal(exits, 2);

  // 5. Modifiers, IME composing, and disabled state do not hijack '/'
  active = true;
  assert.equal(controller.handleKeyDown(makeKey('/', { ctrlKey: true }).event), 'ignored');
  assert.equal(controller.handleKeyDown(makeKey('/', { altKey: true }).event), 'ignored');
  assert.equal(controller.handleKeyDown(makeKey('/', { metaKey: true }).event), 'ignored');
  assert.equal(controller.handleKeyDown(makeKey('/', { shiftKey: true }).event), 'ignored');
  assert.equal(controller.handleKeyDown(makeKey('/', { isComposing: true }).event), 'ignored');
  controller.setEnabled(false);
  assert.equal(controller.handleKeyDown(makeKey('/').event), 'ignored');
  assert.equal(exits, 2);
});

test('WorkspaceSearchInput renders unified search shell, clear control only when filled, and / hint', () => {
  const emptyHtml = renderToStaticMarkup(createElement(WorkspaceSearchInput, { value: '', placeholder: 'Find items' }));
  assert.match(emptyHtml, /data-keyboard-search/);
  assert.match(emptyHtml, /type="search"/);
  assert.doesNotMatch(emptyHtml, /aria-label="Clear search"/);
  assert.match(emptyHtml, />\/<\/span>/);

  const filledHtml = renderToStaticMarkup(createElement(WorkspaceSearchInput, { value: 'math/2', showSlashHint: true }));
  assert.match(filledHtml, /data-filled="true"/);
  assert.match(filledHtml, /aria-label="Clear search"/);
});
