import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampSidebarWidth, projectSidebarDrag, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from '../src/utils/sidebarGeometry';

test('sidebar widths stay usable and are capped at 150% of the original width', () => {
  assert.equal(SIDEBAR_MAX_WIDTH, SIDEBAR_DEFAULT_WIDTH * 1.5);
  assert.equal(clampSidebarWidth(100), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(10000), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(NaN), SIDEBAR_DEFAULT_WIDTH);
  assert.equal(clampSidebarWidth(276), 276);
});
test('expanded sidebar snaps before its contents become too narrow', () => {
  assert.deepEqual(projectSidebarDrag(232, false, -24), { collapsed: false, width: 208 });
  assert.deepEqual(projectSidebarDrag(232, false, -25), { collapsed: true, width: 80 });
  assert.deepEqual(projectSidebarDrag(232, false, 500), { collapsed: false, width: 348 });
});
test('dragging out of the collapsed rail opens without oscillating at the snap', () => {
  assert.deepEqual(projectSidebarDrag(80, true, 20), { collapsed: true, width: 80 });
  for (const delta of [32, 33, 34, 80, 127]) {
    assert.deepEqual(projectSidebarDrag(80, true, delta), { collapsed: false, width: 208 });
  }
  assert.deepEqual(projectSidebarDrag(80, true, 180), { collapsed: false, width: 260 });
  assert.deepEqual(projectSidebarDrag(80, true, 0), { collapsed: true, width: 80 });
});
