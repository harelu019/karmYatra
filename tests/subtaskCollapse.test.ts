import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  shouldCollapseSubtaskDrawer,
  subtaskCompletionKey,
  type SubtaskCollapseSnapshot,
  type SubtaskCompletionTarget,
} from '../src/utils/subtaskCollapse';

const linked = (id: string, status: 'pending' | 'finished' | 'dropped' = 'pending') => ({ id, status });
const checklist = (id: string, completed = false) => ({ id, completed });
const complete = (target: SubtaskCompletionTarget) => ({ type: 'complete' as const, target });
const keySet = (...targets: SubtaskCompletionTarget[]) => new Set(targets.map(subtaskCompletionKey));

test('collapses after linked and checklist subtasks are all completed', () => {
  const snapshot: SubtaskCollapseSnapshot = {
    linkedChildren: [linked('linked', 'finished')],
    checklistItems: [checklist('check', true)],
  };
  assert.equal(shouldCollapseSubtaskDrawer(snapshot, complete({ kind: 'checklist', id: 'check' }), keySet(
    { kind: 'linked', id: 'linked' },
    { kind: 'checklist', id: 'check' },
  )), true);
  assert.equal(shouldCollapseSubtaskDrawer({
    linkedChildren: [linked('linked', 'finished')],
    checklistItems: [checklist('check')],
  }, complete({ kind: 'linked', id: 'linked' }), keySet({ kind: 'linked', id: 'linked' })), false);
});

test('does not collapse while any linked or checklist item remains pending', () => {
  assert.equal(shouldCollapseSubtaskDrawer({
    linkedChildren: [linked('first', 'finished'), linked('last')],
    checklistItems: [checklist('done', true)],
  }, complete({ kind: 'linked', id: 'first' }), keySet({ kind: 'linked', id: 'first' })), false);
});

test('reopening, removing, and empty parents never trigger automatic collapse', () => {
  const snapshot: SubtaskCollapseSnapshot = {
    linkedChildren: [linked('linked', 'finished')],
    checklistItems: [checklist('check', true)],
  };
  const completed = keySet({ kind: 'linked', id: 'linked' }, { kind: 'checklist', id: 'check' });
  assert.equal(shouldCollapseSubtaskDrawer(snapshot, { type: 'reopen' }, completed), false);
  assert.equal(shouldCollapseSubtaskDrawer(snapshot, { type: 'remove' }, completed), false);
  assert.equal(shouldCollapseSubtaskDrawer(snapshot, complete({ kind: 'linked', id: 'linked' }), completed,
    new Set(['checklist:check'])), false);
  assert.equal(shouldCollapseSubtaskDrawer({ linkedChildren: [], checklistItems: [] },
    complete({ kind: 'checklist', id: 'removed' }), completed), false);
});

test('waits for all rapid completion actions to succeed regardless of update order', () => {
  const snapshot: SubtaskCollapseSnapshot = {
    linkedChildren: [linked('linked')],
    checklistItems: [checklist('check')],
  };
  const linkedTarget = { kind: 'linked', id: 'linked' } as const;
  const checklistTarget = { kind: 'checklist', id: 'check' } as const;
  const successful = keySet(checklistTarget);
  assert.equal(shouldCollapseSubtaskDrawer(snapshot, complete(checklistTarget), successful), false);
  successful.add(subtaskCompletionKey(linkedTarget));
  assert.equal(shouldCollapseSubtaskDrawer(snapshot, complete(linkedTarget), successful), true);
});

test('native subtask checkbox buttons share pointer and keyboard click handling', () => {
  const source = readFileSync('src/components/tasks/TaskRowBody.tsx', 'utf8');
  const controls = readFileSync('src/components/ui/CompletionControls.tsx', 'utf8');
  assert.match(controls, /<button\s+type="button"\s+role="checkbox"/);

  const getCheckboxSource = (marker: string) => {
    const markerIndex = source.indexOf(marker);
    assert.notEqual(markerIndex, -1);
    const start = source.lastIndexOf('<CompletionCheckbox', markerIndex);
    const end = source.indexOf('/>', markerIndex);
    assert.ok(start >= 0 && end > markerIndex);
    return source.slice(start, end);
  };
  const linkedControl = getCheckboxSource('label={`${childDone || childDropped');
  const checklistControl = getCheckboxSource('label={`${item.completed ?');
  for (const [control, kind] of [[linkedControl, 'linked'], [checklistControl, 'checklist']]) {
    assert.doesNotMatch(control, /\basSpan\b/);
    assert.match(control, /onClick=\{\(event\) => \{/);
    assert.match(control, new RegExp(`toggleSubtask\\(\\{ kind: '${kind}'`));
  }
});
