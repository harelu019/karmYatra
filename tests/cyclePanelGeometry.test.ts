import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { cyclePanelGeometry } from '../src/utils/cyclePanelGeometry';

const trigger = { left: 850, right: 930, top: 60, bottom: 94, width: 80, height: 34 };
test('the top-edge marker points to the opener after the panel shifts away from the viewport edge', () => {
  const panel = cyclePanelGeometry(trigger, { left: 0, top: 0, width: 960, height: 700 });
  assert.equal(panel.anchored, true);
  assert.equal(panel.left + panel.originX, 890);
  assert.equal(panel.top, trigger.bottom + 8);
  assert.ok(panel.left + panel.width < 960);
});

test('a narrow visual viewport keeps the fallback on screen without a spurious marker', () => {
  const viewport = { left: 22, top: 50, width: 250, height: 175 };
  for (const rect of [null, trigger, { ...trigger, left: 75, right: 155 }]) {
    const panel = cyclePanelGeometry(rect, viewport);
    assert.equal(panel.anchored, false);
    assert.ok(panel.left >= viewport.left && panel.left + panel.width <= viewport.left + viewport.width);
    assert.ok(panel.top >= viewport.top && panel.top + panel.maxHeight <= viewport.top + viewport.height);
  }
});
