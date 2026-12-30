// Cover CI workflow platform contracts, Arch PKGBUILD sync, npm audit floors, and desktop-only settings/updates visibility.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SETTINGS_REGISTRY } from '../src/lib/settingsRegistry';
import { isLinuxWebKitRuntime } from '../src/lib/platform/runtime';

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

test('Arch PKGBUILD, .SRCINFO, and package-lock.json stay synchronized with package.json version', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  if (existsSync('package-lock.json')) {
    const npmLock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as {
      version?: string;
      packages?: Record<string, { version?: string }>;
    };
    assert.equal(npmLock.version, pkg.version);
    assert.equal(npmLock.packages?.['']?.version, pkg.version);
  }
  const pkgbuild = readFileSync('packaging/arch/PKGBUILD', 'utf8');
  const srcinfo = readFileSync('packaging/arch/.SRCINFO', 'utf8');

  assert.match(pkgbuild, new RegExp(`pkgver=${pkg.version.replace(/\./g, '\\.')}`));
  assert.match(srcinfo, new RegExp(`pkgver = ${pkg.version.replace(/\./g, '\\.')}`));
  assert.match(pkgbuild, /--appimage-extract/);
});

test('arch-pkgbuild --check passes on Windows CRLF checkouts, catches real drift by filename, and .gitattributes pins LF', async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const gitattributes = readFileSync('.gitattributes', 'utf8');
  assert.match(gitattributes, /packaging\/arch\/PKGBUILD\s+text\s+eol=lf/);
  assert.match(gitattributes, /packaging\/arch\/\.SRCINFO\s+text\s+eol=lf/);

  const tempDir = mkdtempSync(join(tmpdir(), 'ky-arch-eol-'));
  try {
    const pkgbuild = readFileSync('packaging/arch/PKGBUILD', 'utf8').replace(/\r?\n/g, '\r\n');
    const srcinfo = readFileSync('packaging/arch/.SRCINFO', 'utf8').replace(/\r?\n/g, '\r\n');
    writeFileSync(join(tempDir, 'PKGBUILD'), pkgbuild, 'utf8');
    writeFileSync(join(tempDir, '.SRCINFO'), srcinfo, 'utf8');

    const crlfResult = spawnSync(process.execPath, ['scripts/arch-pkgbuild.mjs', '--check', '--out-dir', tempDir], {
      encoding: 'utf8',
      shell: false,
    });
    assert.equal(crlfResult.status, 0, `CRLF check should pass: ${crlfResult.stderr}`);

    writeFileSync(join(tempDir, '.SRCINFO'), srcinfo.replace(/pkgver = .+/, 'pkgver = 0.0.1'), 'utf8');
    const driftResult = spawnSync(process.execPath, ['scripts/arch-pkgbuild.mjs', '--check', '--out-dir', tempDir], {
      encoding: 'utf8',
      shell: false,
    });
    assert.notEqual(driftResult.status, 0);
    assert.match(driftResult.stderr, /\.SRCINFO/);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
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

test('Linux WebKitGTK runtime detection and native Wayland/tray parity guards stay aligned', () => {
  assert.equal(
    isLinuxWebKitRuntime({
      tauri: true,
      platform: 'Linux x86_64',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)',
    }),
    true,
  );
  assert.equal(
    isLinuxWebKitRuntime({
      tauri: true,
      platform: 'Win32',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Edg/120.0.0.0',
    }),
    false,
  );
  assert.equal(
    isLinuxWebKitRuntime({
      tauri: false,
      platform: 'Linux x86_64',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15',
    }),
    false,
  );

  const mainRs = readFileSync('src-tauri/src/main.rs', 'utf8');
  assert.match(mainRs, /__NV_DISABLE_EXPLICIT_SYNC/);
  assert.match(mainRs, /KARMYATRA_SOFTWARE_RENDER/);
  assert.doesNotMatch(mainRs, /set_var\("WEBKIT_DISABLE_DMABUF_RENDERER", "1"\);\s*karmyatra_lib/);

  const lifecycleRs = readFileSync('src-tauri/src/desktop_lifecycle.rs', 'utf8');
  assert.match(lifecycleRs, /tray_host_available/);
  assert.match(lifecycleRs, /KARMYATRA-QUICK-CAPTURE-V1/);
  assert.match(lifecycleRs, /consume_pending_quick_capture/);

  const surfacesCss = readFileSync('src/styles/surfaces.css', 'utf8');
  assert.match(surfacesCss, /html\[data-engine="webkitgtk"\]/);
  assert.match(surfacesCss, /html\[data-engine="webkitgtk"\] \.tasks-rows > li/);

  const tauriConf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as {
    app: { windows: Array<{ minWidth?: number; minHeight?: number }> };
  };
  const mainWin = tauriConf.app.windows[0];
  assert.ok((mainWin.minWidth ?? 9999) <= 640, 'minWidth must allow half-width tiling without GTK min-size desync');
  assert.ok((mainWin.minHeight ?? 9999) <= 640, 'minHeight must allow split tiling without GTK min-size desync');
});
