import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOrderedIdsForGap,
  resolvePowerballHover,
  type PowerballRowBox,
} from '../src/utils/taskPowerballDrag';

const ROWS: PowerballRowBox[] = [
  { id: 'rec_rule_2026-12-24', index: 0, top: 0, bottom: 60, height: 60, nestAllowed: false },
  { id: 'plain-task-1', index: 1, top: 60, bottom: 120, height: 60, nestAllowed: true },
  { id: 'plain-task-2', index: 2, top: 120, bottom: 180, height: 60, nestAllowed: true },
];

test('resolvePowerballHover prevents nesting onto occurrence rows where nestAllowed is false', () => {
  const hover = resolvePowerballHover({
    x: 100,
    y: 30,
    listLeft: 0,
    listRight: 320,
    rows: ROWS,
    draggedId: 'plain-task-1',
    draggedIndex: 1,
    isSubtaskDrag: false,
    allowGapReorder: true,
    allowNesting: true,
    agendaTargetActive: false,
    islandZone: null,
  });
  assert.notEqual(hover.resolution.kind, 'nest');
  assert.equal(hover.nestParentId, null);
});

test('resolvePowerballHover prioritizes island actions over gap/nest when hovering PowerballActionIsland', () => {
  const hover = resolvePowerballHover({
    x: 100,
    y: 90,
    listLeft: 0,
    listRight: 320,
    rows: ROWS,
    draggedId: 'rec_rule_2026-12-24',
    draggedIndex: 0,
    isSubtaskDrag: false,
    allowGapReorder: true,
    allowNesting: true,
    agendaTargetActive: false,
    islandZone: { zone: 'priority', level: 1 },
  });
  assert.deepEqual(hover.resolution, { zone: 'priority', level: 1 }.zone === 'priority'
    ? { kind: 'island', action: { zone: 'priority', level: 1 } }
    : { kind: 'cancel' });
  assert.equal(hover.gapIndex, null);
  assert.equal(hover.nestParentId, null);
});

test('buildOrderedIdsForGap reorders occurrence rows without dropping or duplicating IDs', () => {
  const reordered = buildOrderedIdsForGap(
    ROWS.map((r) => r.id),
    'rec_rule_2026-12-24',
    0,
    3,
  );
  assert.deepEqual(reordered, ['plain-task-1', 'plain-task-2', 'rec_rule_2026-12-24']);
});
