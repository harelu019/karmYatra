import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalSize, packGoalWall, WALL_COLUMNS, type WallItem } from '../src/utils/goalWall';
import { restoreMotionPreference } from '../src/utils/motionPreference';

test('promise cards occupy an intermediate footprint and pack without overlaps', () => {
  const items: WallItem[] = Array.from({ length: 30 }, (_, index) => ({ id: `promise-${index}`, title: 'Promise', type: 'committed', health: 'on-track', status: index % 3 ? 'active' : 'completed' }));
  for (const item of items) {
    const promise = goalSize(item, 'promise');
    assert.ok(promise.width >= 4 && promise.height >= 3);
    assert.ok(promise.width * promise.height < 16);
  }
  const layout = packGoalWall(items, undefined, 'promise');
  for (const a of layout.blocks) {
    assert.ok(a.x >= 0 && a.x + a.width <= WALL_COLUMNS && a.y >= 0 && a.y + a.height <= layout.rows);
    for (const b of layout.blocks) if (a.id !== b.id) assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
  }
});
test('restoring motion keeps other device settings and respects later animation choices', () => {
  const values = new Map<string, string>([['karmyatra:device-settings:v1:user-a', JSON.stringify({ reduceMotion: true, performanceMode: true, showSystemTray: false })]]);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  assert.equal(restoreMotionPreference(storage, 'user-a'), false);
  assert.deepEqual(JSON.parse(storage.getItem('karmyatra:device-settings:v1:user-a')!), { reduceMotion: false, performanceMode: true, showSystemTray: false });
  storage.setItem('karmyatra:device-settings:v1:user-a', JSON.stringify({ reduceMotion: true }));
  assert.equal(restoreMotionPreference(storage, 'user-a'), undefined);
  assert.equal(JSON.parse(storage.getItem('karmyatra:device-settings:v1:user-a')!).reduceMotion, true);
  assert.equal(restoreMotionPreference(storage, 'user-b'), false);
});
