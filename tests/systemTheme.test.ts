import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  normalizeSystemTheme,
  resolveThemePreference,
  subscribeMatchMediaTheme,
  type MediaQueryListLike,
} from '../src/lib/systemTheme';

test('normalizeSystemTheme accepts only dark or light strings', () => {
  assert.equal(normalizeSystemTheme('dark'), 'dark');
  assert.equal(normalizeSystemTheme(' DARK '), 'dark');
  assert.equal(normalizeSystemTheme('light'), 'light');
  assert.equal(normalizeSystemTheme('Light'), 'light');
  assert.equal(normalizeSystemTheme('system'), null);
  assert.equal(normalizeSystemTheme(''), null);
  assert.equal(normalizeSystemTheme(null), null);
});

test('resolveThemePreference honors explicit palettes and falls back to OS theme for system', () => {
  assert.equal(resolveThemePreference('system', 'dark'), 'dark');
  assert.equal(resolveThemePreference('system', 'light'), 'light');
  assert.equal(resolveThemePreference(undefined, 'dark'), 'dark');
  assert.equal(resolveThemePreference('unknown' as never, 'dark'), 'dark');
  assert.equal(resolveThemePreference('light', 'dark'), 'light');
  assert.equal(resolveThemePreference('dark', 'light'), 'dark');
});

test('subscribeMatchMediaTheme prefers addEventListener and falls back to legacy addListener', () => {
  const seen: string[] = [];
  const modernListeners: Array<(event: { matches: boolean }) => void> = [];
  let removedModern = false;
  const modernMedia: MediaQueryListLike = {
    matches: false,
    addEventListener(type, listener) {
      assert.equal(type, 'change');
      modernListeners.push(listener);
    },
    removeEventListener(type, listener) {
      assert.equal(type, 'change');
      if (modernListeners.includes(listener)) removedModern = true;
    },
  };
  const stopModern = subscribeMatchMediaTheme(theme => seen.push(theme), modernMedia);
  modernListeners[0]?.({ matches: true });
  modernListeners[0]?.({ matches: false });
  stopModern();
  assert.deepEqual(seen, ['dark', 'light']);
  assert.equal(removedModern, true);

  const legacySeen: string[] = [];
  const legacyListeners: Array<(event: { matches: boolean }) => void> = [];
  let removedLegacy = false;
  const legacyMedia: MediaQueryListLike = {
    matches: false,
    addListener(listener) {
      legacyListeners.push(listener);
    },
    removeListener(listener) {
      if (legacyListeners.includes(listener)) removedLegacy = true;
    },
  };
  const stopLegacy = subscribeMatchMediaTheme(theme => legacySeen.push(theme), legacyMedia);
  legacyListeners[0]?.({ matches: true });
  stopLegacy();
  assert.deepEqual(legacySeen, ['dark']);
  assert.equal(removedLegacy, true);
});

test('SettingsProvider is the single theme owner across Web and Tauri desktop', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  const settings = readFileSync('src/context/SettingsContext.tsx', 'utf8');
  const bridge = readFileSync('src/components/desktop/DesktopBridge.tsx', 'utf8');
  const lifecycle = readFileSync('src-tauri/src/desktop_lifecycle.rs', 'utf8');
  const buildRs = readFileSync('src-tauri/build.rs', 'utf8');
  const mainCap = readFileSync('src-tauri/capabilities/main.json', 'utf8');
  const libRs = readFileSync('src-tauri/src/lib.rs', 'utf8');
  const overlayJs = readFileSync('public/focus-overlay.js', 'utf8');

  assert.equal(app.includes('next-themes'), false);
  assert.equal(settings.includes('useSystemTheme'), true);
  assert.equal(settings.includes("localStorage.setItem('theme', settings.theme || 'system')"), true);
  assert.equal(bridge.includes('resolvedTheme'), true);
  assert.equal(lifecycle.includes('pub async fn get_system_theme'), true);
  assert.equal(lifecycle.includes('WindowEvent::ThemeChanged'), true);
  assert.equal(lifecycle.includes('desktop:system-theme-changed'), true);
  assert.equal(buildRs.includes('"get_system_theme"'), true);
  assert.equal(mainCap.includes('"allow-get-system-theme"'), true);
  assert.equal(libRs.includes('desktop_lifecycle::get_system_theme'), true);
  assert.equal(overlayJs.includes('document.documentElement.dataset.theme = "";'), true);
});
