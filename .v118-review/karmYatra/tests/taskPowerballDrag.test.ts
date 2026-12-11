import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderedIdsForGap,
  computeGapOffsets,
  mergeUnnestedOrder,
  resolvePowerballHover,
  type PowerballRowBox,
} from '../src/utils/taskPowerballDrag';

const sampleRows: PowerballRowBox[] = [
  { id: 't1', index: 0, top: 100, bottom: 160, height: 60 },
  { id: 't2', index: 1, top: 160, bottom: 220, height: 60 },
  { id: 't3', index: 2, top: 220, bottom: 280, height: 60 },
];

test('computeGapOffsets shifts rows symmetrically by 30% height to open a 60% interior void and 30% outer ends', () => {
  assert.deepEqual(computeGapOffsets(sampleRows, null), [0, 0, 0]);
  // Interior gap between t1 and t2: shift = round(60 * 0.3) = 18 -> 36px total void (60% of 60px).
  assert.deepEqual(computeGapOffsets(sampleRows, 1), [-18, 18, 18]);
  // Top end gap: all rows shift down +18px (30% of 60px).
  assert.deepEqual(computeGapOffsets(sampleRows, 0), [18, 18, 18]);
  // Bottom end gap: all rows shift up -18px (30% of 60px).
  assert.deepEqual(computeGapOffsets(sampleRows, 3), [-18, -18, -18]);
});

test('buildOrderedIdsForGap and mergeUnnestedOrder place both root tasks and un-nested subtasks accurately', () => {
  assert.deepEqual(buildOrderedIdsForGap(['t1', 't2', 't3'], 't1', 0, 3), ['t2', 't3', 't1']);
  assert.deepEqual(buildOrderedIdsForGap(['t1', 't2', 't3'], 't3', 2, 0), ['t3', 't1', 't2']);
  // Subtask un-nest drag (`draggedIndex === -1`) inserts cleanly into gap 1.
  assert.deepEqual(buildOrderedIdsForGap(['t1', 't2', 't3'], 'sub1', -1, 1), ['t1', 'sub1', 't2', 't3']);

  // Preserves hidden filtered sibling tasks in their original slots around the placed item.
  assert.deepEqual(
    mergeUnnestedOrder(['t1', 'hidden-a', 't2', 't3'], ['t1', 'sub1', 't2', 't3'], 'sub1'),
    ['t1', 'sub1', 'hidden-a', 't2', 't3'],
  );
  assert.deepEqual(
    mergeUnnestedOrder(['hidden-first', 't2', 't3'], ['sub1', 't2', 't3'], 'sub1'),
    ['hidden-first', 'sub1', 't2', 't3'],
  );
});

test('resolvePowerballHover arbitrates gaps, center nesting, Action Island zones, non-manual subtask un-nesting, and outside cancel', () => {
  const base = {
    listLeft: 40,
    listRight: 440,
    rows: sampleRows,
    draggedId: 't1',
    draggedIndex: 0,
    isSubtaskDrag: false,
    allowGapReorder: true,
    allowNesting: true,
    agendaTargetActive: false,
    islandZone: null,
  };

  // Bottom edge of t2 -> gap 2 (between t2 and t3)
  const intoGap = resolvePowerballHover({ ...base, x: 200, y: 215 });
  assert.deepEqual(intoGap, { resolution: { kind: 'gap', gapIndex: 2 }, gapIndex: 2, nestParentId: null });

  // Self adjacent edge (gap 0 or gap 1 when dragging t1 at index 0) -> cancel no-op
  const selfNoOp = resolvePowerballHover({ ...base, x: 200, y: 155 });
  assert.deepEqual(selfNoOp, { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null });

  // Center of t2 -> nest t1 inside t2 and close gaps
  const nest = resolvePowerballHover({ ...base, x: 200, y: 190 });
  assert.deepEqual(nest, { resolution: { kind: 'nest', parentId: 't2' }, gapIndex: null, nestParentId: 't2' });

  // Over Action Island overrides list hover cleanly
  const island = resolvePowerballHover({ ...base, x: 200, y: 190, islandZone: { zone: 'tomorrow' } });
  assert.deepEqual(island, { resolution: { kind: 'island', action: { zone: 'tomorrow' } }, gapIndex: null, nestParentId: null });

  // Outside list horizontal slop -> cancel (unintended drag release safety)
  const outside = resolvePowerballHover({ ...base, x: 540, y: 190 });
  assert.deepEqual(outside, { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null });

  // Subtask drag cannot re-nest onto its own parent, and CAN drop into gaps even when root reordering is disabled
  const subtaskOnOwnParent = resolvePowerballHover({
    ...base,
    draggedId: 'sub-1',
    draggedIndex: -1,
    isSubtaskDrag: true,
    draggedParentId: 't2',
    allowGapReorder: false,
    x: 200,
    y: 190,
  });
  assert.deepEqual(subtaskOnOwnParent, { resolution: { kind: 'cancel' }, gapIndex: null, nestParentId: null });

  const subtaskUnnestEdge = resolvePowerballHover({
    ...base,
    draggedId: 'sub-1',
    draggedIndex: -1,
    isSubtaskDrag: true,
    draggedParentId: 't1',
    allowGapReorder: false,
    x: 200,
    y: 104,
  });
  assert.deepEqual(subtaskUnnestEdge, { resolution: { kind: 'gap', gapIndex: 0 }, gapIndex: 0, nestParentId: null });
});
