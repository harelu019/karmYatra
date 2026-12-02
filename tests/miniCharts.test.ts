import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLineSegments, buildSmoothSvgPath, computeNiceMax, shouldShowAxisLabel } from '../src/components/charts/MiniCharts';

test('computeNiceMax returns clean rounded bounds for zero and positive maxima', () => {
  assert.equal(computeNiceMax(0), 4);
  assert.equal(computeNiceMax(15), 16);
  assert.equal(computeNiceMax(47), 48);
  assert.equal(computeNiceMax(143), 160);
  assert.equal(computeNiceMax(410), 480);
});

test('shouldShowAxisLabel preserves start, end, and clean stride on dense axes', () => {
  assert.equal(shouldShowAxisLabel(0, 24), true);
  assert.equal(shouldShowAxisLabel(23, 24), true);
  const shown = Array.from({ length: 24 }, (_, idx) => shouldShowAxisLabel(idx, 24)).filter(Boolean).length;
  assert.ok(shown <= 10 && shown >= 5, `expected readable label count, got ${shown}`);
});

test('buildLineSegments connects across nulls and buildSmoothSvgPath outputs cubic bezier commands', () => {
  const segments = buildLineSegments([
    { x: 10, y: 100 },
    { x: 30, y: null },
    { x: 50, y: 40 },
    { x: 70, y: 60 },
  ]);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].length, 3);
  const path = buildSmoothSvgPath(segments[0]);
  assert.ok(path.startsWith('M 10.00 100.00'));
  assert.ok(path.includes(' C '));
});
