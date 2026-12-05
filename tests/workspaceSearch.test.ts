import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityDaySearchTasks, matchesWorkspaceSearch, workspaceSearchTerms } from '../src/utils/workspaceSearch';
import { focusTaskTarget } from '../src/utils/focusQueue';
import { insertTextIntoInput } from '../src/components/ui/workspace-search-input';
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

test('insertTextIntoInput inserts string at cursor and updates value correctly', () => {
  const state = {
    value: 'todo',
    selectionStart: 4,
    selectionEnd: 4,
    setSelectionRange(start: number, end: number) {
      state.selectionStart = start;
      state.selectionEnd = end;
    },
    dispatchEvent() {
      return true;
    },
  };
  const fakeInput = state as unknown as HTMLInputElement;

  insertTextIntoInput(fakeInput, '/');
  assert.equal(state.value, 'todo/');
  assert.equal(state.selectionStart, 5);

  state.selectionStart = 2;
  state.selectionEnd = 2;
  insertTextIntoInput(fakeInput, '/');
  assert.equal(state.value, 'to/do/');
  assert.equal(state.selectionStart, 3);
});
