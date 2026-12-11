import test from 'node:test';
import assert from 'node:assert/strict';
import {
  breakInspirationStorageKey,
  hasInspirationContent,
  readBreakInspiration,
  resolveActiveInspirationScope,
} from '../src/utils/breakInspiration';
import { sanitizeSettings } from '../src/lib/settingsRegistry';

test('breakInspirationStorageKey keeps legacy shared key and scopes separate break keys', () => {
  assert.equal(breakInspirationStorageKey('user-42', 'shared'), 'karmyatra:break-inspiration:v1:user-42');
  assert.equal(breakInspirationStorageKey(undefined, 'shared'), 'karmyatra:break-inspiration:v1:signed-out');
  assert.equal(
    breakInspirationStorageKey('user-42', 'cycle-break'),
    'karmyatra:break-inspiration:v1:user-42:cycle-break',
  );
  assert.equal(
    breakInspirationStorageKey('user-42', 'standalone-break'),
    'karmyatra:break-inspiration:v1:user-42:standalone-break',
  );
});

test('resolveActiveInspirationScope routes shared vs separate scopes across break types', () => {
  assert.equal(resolveActiveInspirationScope('shared', 'cycle-break'), 'shared');
  assert.equal(resolveActiveInspirationScope('shared', 'standalone-break'), 'shared');
  assert.equal(resolveActiveInspirationScope(undefined, 'standalone-break'), 'shared');
  assert.equal(resolveActiveInspirationScope('separate', 'cycle-break'), 'cycle-break');
  assert.equal(resolveActiveInspirationScope('separate', 'standalone-break'), 'standalone-break');
});

test('readBreakInspiration handles empty/invalid payloads and hasInspirationContent detects content', () => {
  assert.deepEqual(readBreakInspiration(null), { images: [], quote: '' });
  assert.deepEqual(readBreakInspiration('not-json'), { images: [], quote: '' });
  const quoteOnly = readBreakInspiration(JSON.stringify({ images: [], quote: '  Rest well  ' }));
  assert.equal(hasInspirationContent(quoteOnly), true);
  assert.equal(hasInspirationContent({ images: [], quote: '   ' }), false);
});

test('sanitizeSettings preserves breakInspirationEnabled and validates breakInspirationMode', () => {
  const defaults = sanitizeSettings(undefined);
  assert.equal(defaults.breakInspirationEnabled, true);
  assert.equal(defaults.breakInspirationMode, 'shared');
  assert.equal(defaults.zenBlackoutEnabled, true);

  const customized = sanitizeSettings({
    breakInspirationEnabled: false,
    breakInspirationMode: 'separate',
  });
  assert.equal(customized.breakInspirationEnabled, false);
  assert.equal(customized.breakInspirationMode, 'separate');

  const invalid = sanitizeSettings({
    breakInspirationMode: 'invalid' as 'shared',
  });
  assert.equal(invalid.breakInspirationMode, 'shared');

  const zenDisabled = sanitizeSettings({ zenBlackoutEnabled: false });
  assert.equal(zenDisabled.zenBlackoutEnabled, false);
});
