import assert from 'node:assert/strict';
import test from 'node:test';
import { stepBoardFocus } from '../src/utils/boardKeyboardNav';

test('stepBoardFocus moves vertically inside a zone and hops across zones in single-column layout', () => {
  const counts = [2, 1, 2];

  assert.deepEqual(stepBoardFocus(counts, 1, { zoneIndex: 0, itemIndex: 0 }, 'ArrowDown'), {
    zoneIndex: 0,
    itemIndex: 1,
  });
  assert.deepEqual(stepBoardFocus(counts, 1, { zoneIndex: 0, itemIndex: 1 }, 'ArrowDown'), {
    zoneIndex: 1,
    itemIndex: 0,
  });
  assert.deepEqual(stepBoardFocus(counts, 1, { zoneIndex: 1, itemIndex: 0 }, 'ArrowUp'), {
    zoneIndex: 0,
    itemIndex: 1,
  });
  assert.equal(stepBoardFocus(counts, 1, { zoneIndex: 0, itemIndex: 0 }, 'ArrowUp'), null);
});

test('stepBoardFocus navigates 2D Matrix quadrants horizontally and vertically', () => {
  // 2x2 Eisenhower grid:
  // [0: 3 items] [1: 1 item]
  // [2: 0 items] [3: 2 items]
  const counts = [3, 1, 0, 2];

  // Top-left index 2 -> ArrowRight clamps to index 0 of top-right (1 item)
  assert.deepEqual(stepBoardFocus(counts, 2, { zoneIndex: 0, itemIndex: 2 }, 'ArrowRight'), {
    zoneIndex: 1,
    itemIndex: 0,
  });

  // Top-right -> ArrowDown skips empty bottom-left, moves to bottom-right
  assert.deepEqual(stepBoardFocus(counts, 2, { zoneIndex: 1, itemIndex: 0 }, 'ArrowDown'), {
    zoneIndex: 3,
    itemIndex: 0,
  });

  // Bottom-right index 1 -> ArrowLeft scans left; bottom-left is empty so falls back smoothly to top-right
  assert.deepEqual(stepBoardFocus(counts, 2, { zoneIndex: 3, itemIndex: 1 }, 'ArrowLeft'), {
    zoneIndex: 1,
    itemIndex: 0,
  });

  // When all prior zones are empty, ArrowLeft stops at boundary
  assert.equal(stepBoardFocus([0, 0, 0, 2], 2, { zoneIndex: 3, itemIndex: 1 }, 'ArrowLeft'), null);

  // Top-left index 2 -> ArrowDown at bottom of zone jumps to zone below in same column (2 empty -> stays null)
  assert.equal(stepBoardFocus(counts, 2, { zoneIndex: 0, itemIndex: 2 }, 'ArrowDown'), null);
});

test('stepBoardFocus hops across Kanban columns even when middle column is empty', () => {
  const counts = [2, 0, 3];

  assert.deepEqual(stepBoardFocus(counts, 3, { zoneIndex: 0, itemIndex: 1 }, 'ArrowRight'), {
    zoneIndex: 2,
    itemIndex: 1,
  });
  assert.deepEqual(stepBoardFocus(counts, 3, { zoneIndex: 2, itemIndex: 2 }, 'ArrowLeft'), {
    zoneIndex: 0,
    itemIndex: 1,
  });
  assert.equal(stepBoardFocus(counts, 3, { zoneIndex: 0, itemIndex: 0 }, 'ArrowLeft'), null);
  assert.equal(stepBoardFocus(counts, 3, { zoneIndex: 2, itemIndex: 0 }, 'ArrowRight'), null);
});
