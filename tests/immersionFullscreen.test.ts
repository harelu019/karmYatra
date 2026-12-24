// Cover Immersion auto-fullscreen ownership, manual-fullscreen preservation, fallback, and async races.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createImmersionFullscreenController, type FullscreenAdapter } from '../src/utils/immersionFullscreen';

function createMockAdapter(overrides: Partial<FullscreenAdapter> = {}) {
  const state = {
    nativeFs: false,
    docFs: false,
    nativeSetCalls: [] as boolean[],
    docRequestCount: 0,
    docExitCount: 0,
  };

  const adapter: FullscreenAdapter = {
    hasTauri: () => false,
    isNativeFullscreen: async () => state.nativeFs,
    setNativeFullscreen: async (next: boolean) => {
      state.nativeSetCalls.push(next);
      state.nativeFs = next;
    },
    hasDocumentFullscreen: () => true,
    isDocumentFullscreen: () => state.docFs,
    requestDocumentFullscreen: async () => {
      state.docRequestCount += 1;
      state.docFs = true;
    },
    exitDocumentFullscreen: async () => {
      state.docExitCount += 1;
      state.docFs = false;
    },
    ...overrides,
  };

  return { state, adapter };
}

test('enters and exits Web fullscreen only when Immersion owns it', async () => {
  const { state, adapter } = createMockAdapter();
  const ctrl = createImmersionFullscreenController(adapter);

  assert.equal(await ctrl.enter(), 'document');
  assert.equal(state.docFs, true);
  assert.equal(ctrl.getOwner(), 'document');

  await ctrl.exit();
  assert.equal(state.docFs, false);
  assert.equal(state.docExitCount, 1);
  assert.equal(ctrl.getOwner(), null);
});

test('never exits fullscreen that the user already enabled manually', async () => {
  const { state, adapter } = createMockAdapter();
  state.docFs = true;
  const ctrl = createImmersionFullscreenController(adapter);

  assert.equal(await ctrl.enter(), 'already');
  assert.equal(state.docRequestCount, 0);
  assert.equal(ctrl.getOwner(), null);

  await ctrl.exit();
  assert.equal(state.docFs, true);
  assert.equal(state.docExitCount, 0);
});

test('prefers Tauri native fullscreen and falls back to document fullscreen on failure', async () => {
  const tauri = createMockAdapter({ hasTauri: () => true });
  const tauriCtrl = createImmersionFullscreenController(tauri.adapter);
  assert.equal(await tauriCtrl.enter(), 'tauri');
  assert.deepEqual(tauri.state.nativeSetCalls, [true]);
  await tauriCtrl.exit();
  assert.deepEqual(tauri.state.nativeSetCalls, [true, false]);

  const fallback = createMockAdapter({
    hasTauri: () => true,
    setNativeFullscreen: async () => { throw new Error('WM refused'); },
  });
  const fallbackCtrl = createImmersionFullscreenController(fallback.adapter);
  assert.equal(await fallbackCtrl.enter(), 'document');
  assert.equal(fallback.state.docFs, true);
  await fallbackCtrl.exit();
  assert.equal(fallback.state.docFs, false);
});

test('releases ownership when the user exits fullscreen externally and handles enter/exit race', async () => {
  const { state, adapter } = createMockAdapter();
  const ctrl = createImmersionFullscreenController(adapter);
  await ctrl.enter();
  state.docFs = false;
  ctrl.syncDocumentFullscreenChange();
  assert.equal(ctrl.getOwner(), null);
  await ctrl.exit();
  assert.equal(state.docExitCount, 0);

  let finishRequest: () => void = () => {};
  const race = createMockAdapter({
    requestDocumentFullscreen: () => new Promise<void>((resolve) => {
      finishRequest = () => {
        race.state.docFs = true;
        resolve();
      };
    }),
  });
  const raceCtrl = createImmersionFullscreenController(race.adapter);
  const pending = raceCtrl.enter();
  await raceCtrl.exit();
  finishRequest();
  assert.equal(await pending, 'none');
  assert.equal(race.state.docFs, false);
  assert.equal(race.state.docExitCount, 1);
});

test('UntrackedTimeReminder and AssignUntrackedModal stack cleanly above Immersion and blackout', () => {
  const immersion = readFileSync('src/components/focus/ImmersionDialog.tsx', 'utf8');
  const reminder = readFileSync('src/components/today/UntrackedTimeReminder.tsx', 'utf8');
  const assignModal = readFileSync('src/components/today/AssignUntrackedModal.tsx', 'utf8');
  const caps = readFileSync('src-tauri/capabilities/main.json', 'utf8');

  assert.match(immersion, /z-\[10010\]/);
  assert.match(reminder, /data-floating-layer="true"/);
  assert.match(reminder, /pointer-events-auto/);
  assert.match(reminder, /immersiveActive \? "z-\[10020\]"/);
  assert.match(assignModal, /immersiveActive \? "z-\[10030\] bg-black\/55"/);
  assert.match(assignModal, /immersiveActive \? "z-\[10031\]"/);
  assert.match(assignModal, /data-floating-layer="true"/);
  assert.match(caps, /core:window:allow-set-fullscreen/);
  assert.match(caps, /core:window:allow-is-fullscreen/);
});
