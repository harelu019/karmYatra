import test from 'node:test';
import assert from 'node:assert/strict';
import { goalSize, packGoalWall, WALL_COLUMNS, type WallItem } from '../src/utils/goalWall';

const goal = (id: string, overrides: Partial<WallItem> = {}): WallItem => ({ id, title: id, description: '', images: [], status: 'active', type: 'committed', health: 'on-track', ...overrides });

test('wall packing is deterministic, bounded and non-overlapping across diverse goals', () => {
  const items = Array.from({ length: 90 }, (_, index) => goal(`goal-${index}`, {
    term: index % 3 === 0 ? 'long' : 'short', status: index % 5 === 0 ? 'completed' : 'active',
    ...(index % 4 === 0 ? { wallColumn: index - 30 } : {}),
  }));
  const result = packGoalWall(items);
  assert.deepEqual(packGoalWall(items), result);
  assert.equal(result.blocks.length, items.length);
  for (const [index, a] of result.blocks.entries()) {
    assert.ok(a.x >= 0 && a.x + a.width <= WALL_COLUMNS && a.y >= 0 && a.y + a.height <= result.rows);
    for (const b of result.blocks.slice(index + 1)) {
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.id} overlaps ${b.id}`);
    }
  }
});

test('explicit placements are clamped and image-backed sizes remain stable', () => {
  const item = goal('a', { term: 'long', images: [{ id: 'image', src: 'data:image/png;base64,AA==', alt: 'Goal' }] });
  const before = structuredClone(item);
  assert.deepEqual(goalSize({...item,title:'Rewritten title',health:'at-risk'}), goalSize(item));
  const { blocks } = packGoalWall([item], { id: item.id, column: 999 });
  assert.equal(blocks[0].x + blocks[0].width, WALL_COLUMNS);
  assert.ok(blocks[0].height >= 5);
  assert.deepEqual(item,before);
});
