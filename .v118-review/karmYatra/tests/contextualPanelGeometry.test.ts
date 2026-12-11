import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextualPanelGeometry } from '../src/utils/contextualPanelGeometry';

const viewport = { left: 0, top: 0, width: 900, height: 700 };
const panel = { width: 420, height: 260 };
const rect = (left: number, top: number, width = 80, height = 32) =>
  ({ left, top, width, height, right: left + width, bottom: top + height });

test('prefers below and follows the trigger when a viewport edge shifts the panel', () => {
  for (const left of [0, 410, 820]) {
    const trigger = rect(left, 80);
    const result = contextualPanelGeometry(trigger, viewport, panel);
    assert.equal(result.side, 'bottom');
    assert.equal(result.top, trigger.bottom + 8);
    assert.equal(result.left + result.marker, left + 40);
    assert.ok(result.left >= 12 && result.left + panel.width <= 888);
  }
});

test('flips above a low trigger and caps scrollable content to that side', () => {
  const trigger = rect(50, 580);
  const result = contextualPanelGeometry(trigger, viewport, { ...panel, height: 800 });
  assert.equal(result.side, 'top');
  assert.equal(result.top, 12);
  assert.equal(result.top + result.maxHeight, trigger.top - 8);
});

test('centers when the visible viewport contracts around a trigger', () => {
  const offsetViewport = { left: 100, top: 250, width: 300, height: 230 };
  const result = contextualPanelGeometry(rect(190, 350), offsetViewport, panel);
  assert.equal(result.side, null);
  assert.equal(result.left, 112);
  assert.equal(result.top, 262);
  assert.equal(result.maxHeight, 206);
});

test('a missing, hidden or scrolled-away trigger has no attachment edge', () => {
  for (const trigger of [null, rect(30, -80), rect(940, 80), rect(50, 50, 0)]) {
    const result = contextualPanelGeometry(trigger, viewport, panel);
    assert.equal(result.side, null);
    assert.equal(result.left, (viewport.width - panel.width) / 2);
    assert.equal(result.top, (viewport.height - panel.height) / 2);
  }
});

test('clamps a marker away from a corner even when its trigger is partially visible', () => {
  const result = contextualPanelGeometry(rect(-20, 100, 48), viewport, panel);
  assert.equal(result.side, 'bottom');
  assert.equal(result.marker, 24);
});

test('a portrait phone can retain an anchor and scroll a tall panel', () => {
  const phone = { left: 0, top: 0, width: 320, height: 640 };
  const result = contextualPanelGeometry(rect(232, 55), phone, panel);
  assert.equal(result.side, 'bottom');
  assert.equal(result.left, 12);
  assert.equal(result.marker + result.left, 272);
  assert.equal(result.top + result.maxHeight, 628);
});

test('an open keyboard in landscape leaves a centered scrollable panel within the visible area', () => {
  const landscape = { left: 0, top: 68, width: 630, height: 180 };
  const result = contextualPanelGeometry(rect(275, 103), landscape, panel);
  assert.equal(result.side, null);
  assert.equal(result.top, 80);
  assert.equal(result.maxHeight, 156);
});

test('wide, short windows place the panel on an available side and track the opener vertically', () => {
  const viewport = { left: 0, top: 50, width: 940, height: 330 };
  const right = contextualPanelGeometry(rect(70, 190), viewport, panel);
  const left = contextualPanelGeometry(rect(800, 190), viewport, panel);
  assert.equal(right.side, 'right');
  assert.equal(right.left, 158);
  assert.equal(left.side, 'left');
  assert.equal(left.left + panel.width, 792);
  assert.equal(left.top + left.marker, 206);
});
