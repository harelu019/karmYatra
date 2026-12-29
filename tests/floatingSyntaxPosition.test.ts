import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFloatingSyntaxPosition } from '../src/utils/floatingSyntaxPosition';

test('places syntax palette below anchor when bottom space is ample', () => {
  const pos = computeFloatingSyntaxPosition({
    anchorRect: { top: 120, bottom: 164, left: 200, right: 620, width: 420, height: 44 },
    triggerRect: { top: 92, bottom: 114, left: 520, right: 620, width: 100, height: 22 },
    panelWidth: 416,
    panelHeight: 360,
    viewportWidth: 1280,
    viewportHeight: 800,
    align: 'right',
  });
  assert.equal(pos.placement, 'bottom');
  assert.equal(pos.top, 172); // 164 + 8 gap
  assert.equal(pos.left, 204); // 620 - 416
  assert.equal(pos.width, 416);
  assert.equal(pos.maxHeight, 360);
});

test('flips above anchor and clears the floating trigger badge when lower viewport is tight', () => {
  const pos = computeFloatingSyntaxPosition({
    anchorRect: { top: 520, bottom: 564, left: 200, right: 620, width: 420, height: 44 },
    triggerRect: { top: 492, bottom: 514, left: 520, right: 620, width: 100, height: 22 },
    panelWidth: 416,
    panelHeight: 360,
    viewportWidth: 1280,
    viewportHeight: 620,
    align: 'right',
  });
  assert.equal(pos.placement, 'top');
  assert.ok(pos.top + Math.min(360, pos.maxHeight) <= 492 - 8, 'flipped panel must clear trigger top edge');
  assert.ok(pos.top >= 8, 'flipped panel must respect top viewport margin');
});

test('clamps panel width and horizontal left position inside narrow mobile viewports', () => {
  const pos = computeFloatingSyntaxPosition({
    anchorRect: { top: 100, bottom: 144, left: 10, right: 200, width: 190, height: 44 },
    panelWidth: 416,
    panelHeight: 320,
    viewportWidth: 320,
    viewportHeight: 640,
    align: 'right',
  });
  assert.equal(pos.width, 304); // 320 - 8*2
  assert.equal(pos.left, 8);
});
