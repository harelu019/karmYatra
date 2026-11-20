import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSnoozePlacement } from '../src/utils/snoozeGeometry';

const makeRect = (left: number, top: number, width = 88, height = 32) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

const viewport = { width: 1280, height: 800 };
const panelSize = { width: 204, height: 44 };

test('expands to the right by default when ample space exists', () => {
  const trigger = makeRect(200, 300);
  const result = resolveSnoozePlacement(trigger, viewport, panelSize);
  assert.equal(result.direction, 'right');
  assert.equal(result.left, trigger.right + 8);
  assert.equal(result.transformOrigin, 'left center');
  assert.ok(result.top >= 10 && result.top + panelSize.height <= viewport.height - 10);
});

test('auto-flips to the left when trigger is near the right edge', () => {
  const trigger = makeRect(1160, 520);
  const result = resolveSnoozePlacement(trigger, viewport, panelSize);
  assert.equal(result.direction, 'left');
  assert.equal(result.left, trigger.left - 8 - panelSize.width);
  assert.equal(result.transformOrigin, 'right center');
});

test('falls back vertically when neither left nor right can fit on narrow viewports', () => {
  const narrow = { width: 320, height: 640 };
  const trigger = makeRect(110, 260, 100, 32);
  const result = resolveSnoozePlacement(trigger, narrow, panelSize);
  assert.equal(result.direction, 'bottom');
  assert.equal(result.top, trigger.bottom + 8);
  assert.ok(result.left >= 10 && result.left + panelSize.width <= narrow.width - 10);
});

test('switches to top fallback when close to bottom edge on narrow screens', () => {
  const narrow = { width: 320, height: 640 };
  const trigger = makeRect(110, 590, 100, 32);
  const result = resolveSnoozePlacement(trigger, narrow, panelSize);
  assert.equal(result.direction, 'top');
  assert.equal(result.top, trigger.top - 8 - panelSize.height);
});

test('subtracts host offset when portaled inside a transformed dialog container', () => {
  const trigger = makeRect(500, 420);
  const hostOffset = { left: 340, top: 180 };
  const result = resolveSnoozePlacement(trigger, viewport, panelSize, hostOffset);
  assert.equal(result.direction, 'right');
  assert.equal(result.left, trigger.right + 8 - hostOffset.left);
  assert.equal(result.top, Math.round(trigger.top + (trigger.height - panelSize.height) / 2 - hostOffset.top));
});
