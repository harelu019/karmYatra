/**
 * Deterministic version and lockfile auto-healer.
 *
 * Usage:
 *   node scripts/auto-heal.mjs                 # Repair version/packaging/lockfile drift and verify
 *   node scripts/auto-heal.mjs --check         # Dry-run check only (exits non-zero if healing is needed)
 *   node scripts/auto-heal.mjs --skip-cargo    # Skip Cargo.lock resolution even when cargo is installed
 *
 * Uses `package.json` version as the single canonical source of truth.
 * Never modifies unrelated source files, third-party specs, or desktop workflow triggers.
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { checkNpmLockManifestSync } from './version-sync-core.mjs';

const checkOnly = process.argv.includes('--check');
const skipCargo = process.argv.includes('--skip-cargo');
const pkgPath = 'package.json';
const npmLockPath = 'package-lock.json';
const cargoTomlPath = 'src-tauri/Cargo.toml';
const cargoLockPath = 'src-tauri/Cargo.lock';
const archPkgbuildPath = 'packaging/arch/PKGBUILD';
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runStep(cmd, args, label) {
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32' && cmd === npmCmd,
    env: process.env,
  });
  if (result.status !== 0) {
    console.error(`[auto-heal] ${label} failed (exit ${result.status ?? 1}).`);
    process.exit(result.status ?? 1);
  }
}

function hasCargo() {
  const probe = spawnSync('cargo', ['--version'], {
    stdio: 'ignore',
    shell: false,
  });
  return !probe.error && probe.status === 0;
}

function getLockfileStatus() {
  if (!existsSync(npmLockPath)) {
    return { missing: true, depDrift: ['package-lock.json is missing'] };
  }
  const depDrift = checkNpmLockManifestSync(
    readFileSync(pkgPath, 'utf8'),
    readFileSync(npmLockPath, 'utf8'),
  );
  return { missing: false, depDrift };
}

function healCargoLockIfAvailable() {
  if (skipCargo || !existsSync(cargoTomlPath)) return;
  if (!hasCargo()) {
    console.log('[auto-heal] cargo is not installed in this environment; skipping Cargo.lock resolution.');
    return;
  }
  if (!existsSync(cargoLockPath)) {
    console.log('[auto-heal] src-tauri/Cargo.lock is missing. Generating lockfile without compiling…');
    runStep('cargo', ['generate-lockfile', '--manifest-path', cargoTomlPath], 'Cargo.lock generation');
    return;
  }
  // Probe with --locked first so healthy lockfiles stay completely untouched.
  const probe = spawnSync(
    'cargo',
    ['metadata', '--locked', '--format-version', '1', '--manifest-path', cargoTomlPath],
    { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', shell: false },
  );
  if (probe.status === 0) {
    console.log('[auto-heal] src-tauri/Cargo.lock matches src-tauri/Cargo.toml.');
    return;
  }
  console.log('[auto-heal] src-tauri/Cargo.lock is out of sync with Cargo.toml. Updating lockfile without compiling…');
  const repair = spawnSync(
    'cargo',
    ['metadata', '--format-version', '1', '--manifest-path', cargoTomlPath],
    { stdio: ['ignore', 'ignore', 'inherit'], shell: false },
  );
  if (repair.status !== 0) {
    console.error(`[auto-heal] Cargo.lock update failed (exit ${repair.status ?? 1}).`);
    process.exit(repair.status ?? 1);
  }
}

if (checkOnly) {
  const lockStatus = getLockfileStatus();
  if (lockStatus.missing) {
    console.error('[auto-heal] package-lock.json is missing.');
    process.exit(1);
  }
  runStep(process.execPath, ['scripts/version-sync.mjs', '--check'], 'version check');
  if (existsSync(archPkgbuildPath)) {
    runStep(process.execPath, ['scripts/arch-pkgbuild.mjs', '--check'], 'Arch packaging check');
  }
  console.log('[auto-heal] Everything is already aligned and healthy.');
  process.exit(0);
}

const initialLock = getLockfileStatus();

if (initialLock.missing || initialLock.depDrift.length > 0) {
  const reason = initialLock.missing
    ? 'package-lock.json is missing'
    : `dependency drift detected (${initialLock.depDrift.length} issue${initialLock.depDrift.length === 1 ? '' : 's'})`;
  console.log(`[auto-heal] ${reason}. Regenerating lockfile only…`);
  runStep(
    npmCmd,
    ['install', '--package-lock-only', '--no-audit', '--no-fund'],
    'npm lockfile regeneration',
  );
} else {
  console.log('[auto-heal] package-lock.json dependencies match package.json.');
}

// Reconcile manifest versions (Tauri, Cargo.toml, Cargo.lock root if present, Arch PKGBUILD/.SRCINFO,
// and package-lock.json root version fields) deterministically from package.json before checking Cargo.lock.
runStep(process.execPath, ['scripts/version-sync.mjs'], 'version synchronization');
healCargoLockIfAvailable();
// Re-sync once after Cargo.lock generation/update so root package version fields stay aligned.
runStep(process.execPath, ['scripts/version-sync.mjs'], 'post-cargo version synchronization');

// Final verification gate: never leave broken or mismatched state behind.
const finalLock = getLockfileStatus();
if (finalLock.missing || finalLock.depDrift.length > 0) {
  console.error('[auto-heal] Lockfile is still out of sync after regeneration:');
  for (const issue of finalLock.depDrift) console.error(`  - ${issue}`);
  process.exit(1);
}
runStep(process.execPath, ['scripts/version-sync.mjs', '--check'], 'post-heal verification');
if (existsSync(archPkgbuildPath)) {
  runStep(process.execPath, ['scripts/arch-pkgbuild.mjs', '--check'], 'Arch packaging verification');
}
console.log('[auto-heal] Repair and verification completed cleanly.');
