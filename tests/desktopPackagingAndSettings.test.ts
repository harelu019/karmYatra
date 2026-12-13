// Cover CI workflow platform contracts, Arch PKGBUILD sync, npm audit floors, and desktop-only settings/updates visibility.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SETTINGS_REGISTRY } from '../src/lib/settingsRegistry';

test('CI workflows drop macOS, verify Arch packaging, and guard Windows/Linux native dependencies', () => {
  const verify = readFileSync('.github/workflows/verify-platforms.yml', 'utf8');
  const release = readFileSync('.github/workflows/release.yml', 'utf8');

  assert.doesNotMatch(verify, /macos-/i);
  assert.doesNotMatch(release, /macos-/i);

  assert.match(verify, /ensure-native-deps\.mjs/);
  assert.match(release, /ensure-native-deps\.mjs/);
  assert.match(verify, /arch-pkgbuild\.mjs --check/);
  assert.match(verify, /archlinux:base-devel/);
  assert.match(verify, /useradd -m -s \/bin\/bash builder/);
  assert.doesNotMatch(verify, /\bnobody\b/);
  assert.match(release, /arch-pkgbuild\.mjs/);
  assert.match(release, /gh release upload/);
  assert.match(release, /tauriScript:\s*npx tauri/);
  assert.match(release, /includeUpdaterJson:\s*true/);

  const testNativeScript = readFileSync('scripts/test-native.mjs', 'utf8');
  assert.match(testNativeScript, /src-tauri\/Cargo\.lock/);
  assert.match(testNativeScript, /--locked/);
});

test('Arch PKGBUILD and .SRCINFO stay synchronized with package.json version', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const pkgbuild = readFileSync('packaging/arch/PKGBUILD', 'utf8');
  const srcinfo = readFileSync('packaging/arch/.SRCINFO', 'utf8');

  assert.match(pkgbuild, new RegExp(`pkgver=${pkg.version.replace(/\./g, '\\.')}`));
  assert.match(srcinfo, new RegExp(`pkgver = ${pkg.version.replace(/\./g, '\\.')}`));
  assert.match(pkgbuild, /--appimage-extract/);
});

test('Desktop App & System Tray settings are marked desktopOnly and Settings renders updates in both Desktop and About sections', () => {
  const desktopSectionItems = SETTINGS_REGISTRY.filter(
    (def) => def.section === 'Desktop App & System Tray',
  );
  assert.ok(desktopSectionItems.length >= 5);
  for (const item of desktopSectionItems) {
    assert.equal(item.desktopOnly, true, `${item.id} must be marked desktopOnly`);
  }

  const settingsSource = readFileSync('src/pages/settings.tsx', 'utf8');
  assert.match(settingsSource, /desktop \|\| !d\.desktopOnly/);
  const updateRowUsages = settingsSource.match(/<DesktopUpdatesRow\b/g) ?? [];
  assert.equal(updateRowUsages.length, 2, 'DesktopUpdatesRow should render in both Desktop App and About sections');
});
