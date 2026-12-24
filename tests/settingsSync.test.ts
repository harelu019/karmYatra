import assert from 'node:assert/strict';
import test from 'node:test';
import { accountSettingsPatch } from '../src/lib/settingsSync';
import { localCache } from '../src/lib/localCache';

test('device settings and unchanged arrays do not produce account writes', () => {
  assert.deepEqual(accountSettingsPatch(
    { reduceMotion: false, performanceMode: false, customJournalMethods: [] },
    { reduceMotion: true, performanceMode: true, customJournalMethods: [] },
    () => null,
  ), {});
  assert.deepEqual(accountSettingsPatch(
    { zenBlackoutEnabled: true },
    { zenBlackoutEnabled: false },
    () => null,
  ), {});
  assert.deepEqual(accountSettingsPatch(
    { immersionFullscreen: true },
    { immersionFullscreen: false },
    () => null,
  ), {});
  assert.deepEqual(accountSettingsPatch(
    { unloadInactiveTabs: false },
    { unloadInactiveTabs: true },
    () => null,
  ), {});
});

test('a metadata-only cache refresh leaves the previous serialized cache untouched', () => {
  const values = new Map<string, string>();
  let writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { writes += 1; values.set(key, value); },
  } });
  localCache.set('account', 'focusSettings', { theme: 'dark' });
  const first = values.get('lumina:account:focusSettings');
  localCache.set('account', 'focusSettings', { theme: 'dark' });
  assert.equal(writes, 1);
  assert.equal(values.get('lumina:account:focusSettings'), first);
  localCache.set('account', 'focusSettings', { theme: 'light' });
  assert.equal(writes, 2);
  assert.deepEqual(localCache.get('account', 'focusSettings'), { theme: 'light' });
});

test('changing one shortcut preserves unrelated shortcuts and removes cleared overrides', () => {
  const old = { theme: 'dark', keyboardBindings: { a: 'A', b: 'B' } } as const;
  const next = { ...old, keyboardBindings: { b: 'C' } };
  assert.deepEqual(accountSettingsPatch(old, next, () => 'deleted'), { keyboardBindings: { a: 'deleted', b: 'C' } });
});
