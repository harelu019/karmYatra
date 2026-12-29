import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  checkNpmLockManifestSync,
  isValidSemver,
  parseCargoLockPackageVersion,
  parseCargoTomlVersion,
  reconcileCargoLockRootVersion,
  reconcileCargoTomlVersion,
  reconcileJsonManifestVersion,
  reconcileNpmLockRootVersion,
} from './version-sync-core.mjs';

function parseFlagValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

const checkOnly = process.argv.includes('--check');
const syncLockfilesOnly = process.argv.includes('--sync-lockfiles');
const explicitVersion = parseFlagValue('--version')?.trim() ?? null;

const pkgPath = 'package.json';
const npmLockPath = 'package-lock.json';
const tauriConfPath = 'src-tauri/tauri.conf.json';
const cargoTomlPath = 'src-tauri/Cargo.toml';
const cargoLockPath = 'src-tauri/Cargo.lock';
const pkgbuildPath = 'packaging/arch/PKGBUILD';
const srcinfoPath = 'packaging/arch/.SRCINFO';

const pkgText = readFileSync(pkgPath, 'utf8');
const pkg = JSON.parse(pkgText);
const targetVersion = explicitVersion || String(pkg.version).trim();

if (!isValidSemver(targetVersion)) {
  console.error(`Invalid version "${targetVersion}". Expected semver format X.Y.Z.`);
  process.exit(1);
}

const updated = [];
const drifted = [];

function checkOrWrite(path, result, label = path) {
  if (!result.changed) return;
  if (checkOnly) {
    drifted.push(`${label} (${result.previousVersion ?? 'missing'} -> ${targetVersion})`);
    return;
  }
  writeFileSync(path, result.nextText, 'utf8');
  updated.push(`${label} (${result.previousVersion ?? 'missing'} -> ${targetVersion})`);
}

if (!syncLockfilesOnly) {
  if (explicitVersion) {
    checkOrWrite(pkgPath, reconcileJsonManifestVersion(pkgText, targetVersion));
  }
  if (existsSync(tauriConfPath)) {
    checkOrWrite(tauriConfPath, reconcileJsonManifestVersion(readFileSync(tauriConfPath, 'utf8'), targetVersion));
  }
  if (existsSync(cargoTomlPath)) {
    checkOrWrite(cargoTomlPath, reconcileCargoTomlVersion(readFileSync(cargoTomlPath, 'utf8'), targetVersion));
  }
}

if (existsSync(npmLockPath)) {
  const npmLockText = readFileSync(npmLockPath, 'utf8');
  const npmLockResult = reconcileNpmLockRootVersion(npmLockText, targetVersion);
  checkOrWrite(npmLockPath, npmLockResult, npmLockPath);
  if (checkOnly) {
    const depDrift = checkNpmLockManifestSync(pkgText, npmLockText);
    for (const issue of depDrift) {
      drifted.push(`package-lock.json dependency drift: ${issue}`);
    }
  }
}

if (existsSync(cargoLockPath)) {
  // In lockfiles-only CI mode, align Cargo.lock to Cargo.toml's own version so we never mask a Cargo.toml mismatch.
  const cargoTarget = syncLockfilesOnly && existsSync(cargoTomlPath)
    ? (parseCargoTomlVersion(readFileSync(cargoTomlPath, 'utf8')) ?? targetVersion)
    : targetVersion;
  const cargoLockText = readFileSync(cargoLockPath, 'utf8');
  const currentCargoLock = parseCargoLockPackageVersion(cargoLockText, 'karmyatra');
  if (currentCargoLock !== cargoTarget) {
    const cargoLockResult = reconcileCargoLockRootVersion(cargoLockText, cargoTarget, 'karmyatra');
    if (checkOnly) {
      drifted.push(`${cargoLockPath} (${currentCargoLock ?? 'missing'} -> ${cargoTarget})`);
    } else if (cargoLockResult.changed) {
      writeFileSync(cargoLockPath, cargoLockResult.nextText, 'utf8');
      updated.push(`${cargoLockPath} (${currentCargoLock ?? 'missing'} -> ${cargoTarget})`);
    }
  }
} else if (!checkOnly) {
  console.log('Note: src-tauri/Cargo.lock is not present in this workspace; skipping Cargo.lock sync.');
}

if (!syncLockfilesOnly && existsSync(pkgbuildPath) && existsSync(srcinfoPath)) {
  const archCheck = spawnSync(process.execPath, ['scripts/arch-pkgbuild.mjs', '--check'], {
    stdio: 'pipe',
    encoding: 'utf8',
    shell: false,
  });
  if (archCheck.status !== 0) {
    if (checkOnly) {
      drifted.push('packaging/arch/PKGBUILD & .SRCINFO');
    } else {
      const gen = spawnSync(process.execPath, ['scripts/arch-pkgbuild.mjs'], {
        stdio: 'inherit',
        shell: false,
      });
      if (gen.status !== 0) process.exit(gen.status ?? 1);
      updated.push(`packaging/arch/PKGBUILD & .SRCINFO (-> ${targetVersion})`);
    }
  }
}

if (checkOnly) {
  if (drifted.length > 0) {
    console.error(`Version drift detected relative to v${targetVersion}:`);
    for (const item of drifted) console.error(`  - ${item}`);
    console.error('Run "npm run version:sync" to align all manifests and lockfiles.');
    process.exit(1);
  }
  console.log(`All manifests and lockfiles match v${targetVersion}.`);
} else if (updated.length > 0) {
  const prefix = syncLockfilesOnly ? 'Reconciled root lockfile version drift:' : `Synchronized versions to v${targetVersion}:`;
  console.log(prefix);
  for (const item of updated) console.log(`  - ${item}`);
} else {
  console.log(`All checked versions already match v${targetVersion}.`);
}
