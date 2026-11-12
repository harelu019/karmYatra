import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalSize, packGoalWall, WALL_COLUMNS, type WallItem } from '../src/utils/goalWall';
import { restoreMotionPreference } from '../src/utils/motionPreference';
import { collapseMotion, fadeMotion, listItemMotion, surfaceMotion } from '../src/lib/uiMotion';

test('reduced motion immediately settles custom surfaces, fades, disclosures and list layout', () => {
  for (const preset of [surfaceMotion(true), fadeMotion(true), collapseMotion(true), listItemMotion(true)]) {
    assert.equal(preset.transition.duration, 0);
  }
  assert.equal(surfaceMotion(true).initial.y, 0);
  assert.equal(surfaceMotion(true).exit.y, 0);
  assert.equal(listItemMotion(true).layout, undefined);
  assert.equal(listItemMotion(true).transition.layout.duration, 0);
  assert.equal(collapseMotion(true).animate.height, 'auto');
});

test('ordinary list changes preserve row proportions and collapse padded rows completely', () => {
  const row = listItemMotion(false);
  assert.equal(row.layout, 'position');
  assert.equal(row.animate.height, 'auto');
  assert.equal(row.exit.height, 0);
  assert.equal(row.exit.paddingTop, 0);
  assert.equal(row.exit.paddingBottom, 0);
  for (const preset of [row, surfaceMotion(false), fadeMotion(false), collapseMotion(false)]) {
    for (const phase of [preset.initial, preset.animate, preset.exit]) {
      assert.ok(!('scale' in phase || 'filter' in phase || 'boxShadow' in phase));
    }
  }
});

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
