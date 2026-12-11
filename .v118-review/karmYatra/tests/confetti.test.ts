import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fireConfettiBurst } from '../src/lib/confetti';

test('rapid bursts share a capped renderer, resize only when needed, sleep, and respect reduced motion', () => {
  const keys = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  let canvases = 0, appended = 0, allocations = 0, draws = 0, reduced = false;
  let frame: FrameRequestCallback | undefined;
  const context = { setTransform() {}, clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
    fillRect() { draws++; }, globalAlpha: 1, fillStyle: '' };
  const canvas = { style: {}, dataset: {}, setAttribute() {}, getContext: () => context,
    set width(value: number) { allocations++; assert.ok(value <= 1800); },
    set height(value: number) { allocations++; assert.ok(value <= 1350); } };
  const listeners = new Map<string, () => void>();
  try {
    Object.assign(globalThis, {
      window: { innerWidth: 1200, innerHeight: 900, devicePixelRatio: 4,
        matchMedia: () => ({ matches: reduced }), addEventListener() {} },
      document: { hidden: false, documentElement: { classList: { contains: () => false } },
        createElement() { canvases++; return canvas; }, body: { appendChild() { appended++; } },
        addEventListener(name: string, callback: () => void) { listeners.set(name, callback); } },
      requestAnimationFrame(callback: FrameRequestCallback) { assert.equal(frame, undefined); frame = callback; return 1; },
      cancelAnimationFrame() { frame = undefined; },
    });
    for (let i = 0; i < 20; i++) fireConfettiBurst({ x: i * 10, y: 200 }, 1000);
    assert.equal(canvases, 1); assert.equal(appended, 1); assert.equal(allocations, 2);
    let now = performance.now();
    const tick = () => { const callback = frame!; frame = undefined; now += 16; callback(now); };
    tick(); assert.equal(draws, 32);
    for (let i = 0; i < 80 && frame; i++) tick();
    assert.equal(frame, undefined);
    reduced = true;
    fireConfettiBurst({ x: 1, y: 1 }); assert.equal(frame, undefined);
    reduced = false;
    fireConfettiBurst({ x: 1, y: 1 }); assert.ok(frame);
    listeners.get('visibilitychange')!(); assert.equal(frame, undefined);
  } finally {
    keys.forEach((key, i) => {
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i]!);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
