import test from 'node:test';
import assert from 'node:assert/strict';
import { fireDayCelebration } from '../src/lib/confetti';

test('day celebration uses one bounded canvas, runs four seconds, and cleans up', () => {
  const keys = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const previous = keys.map((key) => Object.getOwnPropertyDescriptor(globalThis, key));
  let callback: ((now: number) => void) | null = null;
  let appended = 0;
  let removed = 0;
  let drawn = 0;
  let peak = 0;
  const ctx = {
    scale() {}, clearRect() { peak = Math.max(peak, drawn); drawn = 0; },
    save() {}, restore() {}, translate() {}, rotate() {}, fillRect() { drawn++; },
  };
  const canvas = { style: { cssText: '' }, width: 0, height: 0, setAttribute() {}, getContext: () => ctx, remove() { removed++; } };
  const values = [
    { innerWidth: 1000, innerHeight: 700, devicePixelRatio: 3, matchMedia: () => ({ matches: false }), setTimeout },
    { documentElement: { classList: { contains: (name: string) => name === 'performance-mode' } }, body: { appendChild() { appended++; } }, createElement: () => canvas },
    (next: (now: number) => void) => { callback = next; return 1; },
    () => { callback = null; },
  ];
  try {
    keys.forEach((key, i) => Object.defineProperty(globalThis, key, { configurable: true, value: values[i] }));
    const started = performance.now();
    fireDayCelebration();
    assert.equal(appended, 1);
    assert.equal(canvas.width, 1000);
    for (let elapsed = 20; elapsed <= 3980; elapsed += 20) {
      assert.equal(typeof callback, 'function');
      (callback as unknown as (time: number) => void)(started + elapsed);
    }
    assert.equal(removed, 0);
    (callback as unknown as (time: number) => void)(started + 4020);
    assert.equal(removed, 1);
    assert.equal(callback, null);
    assert.ok(peak <= 78, `Too many live particles: ${peak}`);
  } finally {
    keys.forEach((key, i) => {
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
