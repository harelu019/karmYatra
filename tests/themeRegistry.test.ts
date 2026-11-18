import assert from 'node:assert/strict';
import { THEME_REGISTRY, THEME_IDS, THEME_CLASS_NAMES, THEME_OPTIONS, oppositeTheme, themeFamily } from '../src/lib/themes';
import { DEFAULT_SETTINGS, SETTINGS_REGISTRY, sanitizeSettings } from '../src/lib/settingsRegistry';

assert.equal(new Set(THEME_IDS).size, THEME_IDS.length, 'theme ids must be unique');
assert.equal(DEFAULT_SETTINGS.theme, 'system');
assert.deepEqual(SETTINGS_REGISTRY.find(def => def.id === 'theme')?.options, THEME_OPTIONS);
for (const theme of THEME_REGISTRY) {
  assert.equal(sanitizeSettings({ theme: theme.id }).theme, theme.id);
  assert.equal(THEME_CLASS_NAMES[theme.id], theme.family);
  assert.ok(theme.family === 'light' || theme.family === 'dark');
  assert.equal(themeFamily(theme.id), theme.family);
  assert.notEqual(themeFamily(oppositeTheme(theme.id)), theme.family);
}
assert.equal(sanitizeSettings({ theme: 'unknown' as never }).theme, 'system');
assert.equal(sanitizeSettings({}).theme, 'system');
assert.equal(themeFamily('system', 'dark'), 'dark');
assert.equal(oppositeTheme('system', 'dark'), 'light');
assert.equal(oppositeTheme('system', 'light'), 'dark');
assert.equal(DEFAULT_SETTINGS.neumorphism, false);
assert.equal(sanitizeSettings({}).neumorphism, false);
assert.equal(sanitizeSettings({ neumorphism: true, performanceMode: true }).neumorphism, true);
console.log('Theme registry invariants and appearance preference checks passed.');

// Execute the actual prepaint script with a future palette and unavailable storage.
const { readFileSync } = await import('node:fs');
const { runInNewContext } = await import('node:vm');
const { injectThemeRegistry } = await import('../src/lib/themeBootstrap');
const { isNeumorphismEnabled } = await import('../src/lib/appearancePolicy');
THEME_CLASS_NAMES['future-night'] = 'dark';
const html = injectThemeRegistry(readFileSync('index.html', 'utf8'));
delete THEME_CLASS_NAMES['future-night'];
assert.ok(!html.includes('/* THEME_REGISTRY */'));
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);
function restore(preference: string | null, systemDark: boolean, storageFails = false) {
  const classes = new Set<string>();
  const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string>, classList: {
    toggle(name: string, enabled: boolean) { if (enabled) classes.add(name); else classes.delete(name); },
    remove(name: string) { classes.delete(name); },
  } };
  runInNewContext(script!, { document: { documentElement: root },
    localStorage: { getItem(key: string) { if (storageFails) throw new Error('unavailable'); return key === 'theme' ? preference : null; } },
    matchMedia(query: string) { return { matches: query.includes('color-scheme') && systemDark }; },
  });
  return { root, classes };
}
for (const [preference, dark, expected] of [['future-night', false, 'future-night'], ['system', true, 'dark'], ['light', true, 'light'], ['unknown', false, 'light']] as const) {
  const { root, classes } = restore(preference, dark);
  assert.equal(root.dataset.theme, expected);
  const family = expected === 'light' ? 'light' : 'dark';
  assert.ok(classes.has(family));
  assert.equal(root.style.colorScheme, family);
}
assert.equal(restore(null, true, true).root.dataset.theme, 'dark');
for (const neumorphism of [false, true]) for (const performanceMode of [false, true]) {
  const saved = sanitizeSettings(JSON.parse(JSON.stringify({ ...DEFAULT_SETTINGS, neumorphism, performanceMode })));
  assert.equal(saved.neumorphism, neumorphism);
  assert.equal(isNeumorphismEnabled(saved), neumorphism && !performanceMode);
  assert.equal(isNeumorphismEnabled({ ...saved, performanceMode: false }), neumorphism);
}
console.log('Prepaint registry, native color scheme, system/storage fallbacks and persisted preference gating passed.');
