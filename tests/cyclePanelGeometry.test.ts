import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { contextualPanelGeometry } from '../src/utils/contextualPanelGeometry';

const trigger = { left: 850, right: 930, top: 60, bottom: 94, width: 80, height: 34 };
const cycle = { width: 780, height: 520 };
test('the top-edge marker points to the opener after the panel shifts away from the viewport edge', () => {
  const panel = contextualPanelGeometry(trigger, { left: 0, top: 0, width: 960, height: 700 }, cycle);
  assert.equal(panel.side, 'bottom');
  assert.equal(panel.left + panel.marker, 890);
  assert.equal(panel.top, trigger.bottom + 8);
  assert.ok(panel.left + cycle.width < 960);
});

test('a narrow visual viewport keeps the fallback on screen without a spurious marker', () => {
  const viewport = { left: 22, top: 50, width: 250, height: 175 };
  for (const rect of [null, trigger, { ...trigger, left: 75, right: 155 }]) {
    const panel = contextualPanelGeometry(rect, viewport, cycle);
    assert.equal(panel.side, null);
    assert.equal(panel.left, viewport.left + 12);
    assert.ok(panel.top >= viewport.top && panel.top + panel.maxHeight <= viewport.top + viewport.height);
  }
});
