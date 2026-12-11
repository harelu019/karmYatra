// Protect floating layers: a click on the syntax guide must not close the dialog it belongs to.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFloatingLayerTarget, keepFloatingLayersInside, outsideEventTarget } from '../src/utils/floatingLayer';

// A stand-in for a DOM element. `closest` matches only the marked layer.
function fakeElement(insideLayer: boolean) {
  return { closest: (selector: string) => (insideLayer && selector === '[data-floating-layer]' ? {} : null) };
}

test('a target inside a marked floating layer is recognised', () => {
  assert.equal(isFloatingLayerTarget(fakeElement(true)), true);
  assert.equal(isFloatingLayerTarget(fakeElement(false)), false);
  assert.equal(isFloatingLayerTarget(null), false);
});

test('outside events are judged by the original browser event target when Radix provides one', () => {
  const inside = fakeElement(true);
  const event = { target: null, detail: { originalEvent: { target: inside } } } as unknown as Event;
  assert.equal(outsideEventTarget(event), inside);
});

test('dismissal is cancelled for floating-layer interactions and kept for everything else', () => {
  let cancelled = 0;
  const make = (inside: boolean) => ({
    target: null,
    detail: { originalEvent: { target: fakeElement(inside) } },
    preventDefault: () => { cancelled += 1; },
  }) as unknown as Event;
  keepFloatingLayersInside(make(true));
  assert.equal(cancelled, 1);
  keepFloatingLayersInside(make(false));
  assert.equal(cancelled, 1, 'a click on the dialog backdrop must still close the dialog');
});
