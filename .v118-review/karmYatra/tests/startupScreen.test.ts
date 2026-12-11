import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStartupScreenController, startupTimers } from '../src/lib/startupScreen';

class ElementStub {
  hidden = false;
  inert = false;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  textContent: string | null = null;
  attributes: Record<string, string> = {};
  listeners = new Map<string, (event: { target: ElementStub }) => void>();
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener(name: string, callback: (event: { target: ElementStub }) => void) { this.listeners.set(name, callback); }
  removeEventListener(name: string) { this.listeners.delete(name); }
  emit(name: string, target = this) { this.listeners.get(name)?.({ target }); }
}
function fixture() {
  const names = ['root', 'startup-screen', 'startup-screen-status', 'startup-screen-percent', 'startup-screen-fill', 'startup-screen-detail', 'startup-screen-progress'];
  const elements = Object.fromEntries(names.map(name => [name, new ElementStub()]));
  let nextId = 0;
  const tasks = new Map<number, () => void>();
  const timers = {
    setTimeout: (fn: () => void) => { const id = ++nextId; tasks.set(id, fn); return id; },
    clearTimeout: (id: number) => { tasks.delete(id); },
  };
  const flush = () => { const pending = [...tasks.values()]; tasks.clear(); pending.forEach(fn => fn()); };
  const controller = createStartupScreenController({ getElementById: (id: string) => elements[id] ?? null } as unknown as Document, timers as unknown as { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout });
  return { controller, elements, flush };
}

test('progress updates the existing shell with real accessible values', () => {
  const { controller, elements } = fixture();
  controller.show();
  controller.update({ percent: 35, currentLabel: 'Loading data', currentDetail: 'Reading saved data' });
  assert.equal(elements.root.inert, true);
  assert.equal(elements['startup-screen'].dataset.state, 'loading');
  assert.equal(elements['startup-screen-status'].textContent, 'Loading data');
  assert.equal(elements['startup-screen-percent'].textContent, '35%');
  assert.equal(elements['startup-screen-fill'].style.transform, 'scaleX(0.35)');
  assert.equal(elements['startup-screen-fill'].dataset.determinate, 'true');
  assert.equal(elements['startup-screen-progress'].attributes['aria-valuenow'], '35');
});

test('strict cleanup and interrupted exit reuse the shell without hiding or losing progress', () => {
  const { controller, elements, flush } = fixture();
  controller.show();
  controller.update({ percent: 60, currentLabel: 'Loading' });
  controller.requestHide();
  controller.show();
  flush();
  assert.equal(elements['startup-screen'].hidden, false);
  assert.equal(elements['startup-screen'].dataset.state, 'loading');
  controller.requestHide();
  flush();
  assert.equal(elements['startup-screen'].dataset.state, 'leaving');
  controller.show();
  flush();
  assert.equal(elements['startup-screen'].hidden, false);
  assert.equal(elements['startup-screen-percent'].textContent, '60%');
  assert.equal(elements.root.inert, true);
});

test('exit waits for the shell transition or fallback and restores interaction', () => {
  const { controller, elements, flush } = fixture();
  controller.show();
  controller.requestHide();
  flush();
  elements['startup-screen'].emit('transitionend', elements['startup-screen-fill']);
  assert.equal(elements['startup-screen'].hidden, false);
  elements['startup-screen'].emit('transitionend');
  assert.equal(elements['startup-screen'].hidden, true);
  assert.equal(elements.root.inert, false);
  controller.show();
  controller.requestHide();
  flush();
  flush();
  assert.equal(elements['startup-screen'].hidden, true);
  assert.equal(elements.root.inert, false);
});


test('ready progress dismisses the shell without depending on React unmount and repeated requests do not delay exit', () => {
  const { controller, elements, flush } = fixture();
  controller.show();
  controller.update({ status: 'ready', percent: 100, currentLabel: 'Workspace ready' });
  flush();
  assert.equal(elements['startup-screen'].dataset.state, 'leaving');
  controller.requestHide();
  controller.update({ status: 'ready', percent: 100, currentLabel: 'Workspace ready' });
  flush();
  assert.equal(elements['startup-screen'].hidden, true);
  assert.equal(elements.root.inert, false);
});


test('native timer adapter preserves the global receiver instead of binding the adapter object', () => {
  const originalSet = globalThis.setTimeout;
  const originalClear = globalThis.clearTimeout;
  const calls: string[] = [];
  try {
    globalThis.setTimeout = function(this: unknown, _callback: unknown, _delay: unknown) {
      assert.equal(this, globalThis);
      calls.push('set');
      return 7;
    } as unknown as typeof setTimeout;
    globalThis.clearTimeout = function(this: unknown, _id: unknown) {
      assert.equal(this, globalThis);
      calls.push('clear');
    } as typeof clearTimeout;
    const id = startupTimers.setTimeout(() => {}, 0);
    startupTimers.clearTimeout(id);
    assert.deepEqual(calls, ['set', 'clear']);
  } finally {
    globalThis.setTimeout = originalSet;
    globalThis.clearTimeout = originalClear;
  }
});
