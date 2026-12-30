import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { checkNpmLockManifestSync } from './version-sync-core.mjs';

const pkgPath = 'package.json';
const lockPath = 'package-lock.json';
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (!existsSync(lockPath)) {
  console.error('Missing package-lock.json (required for reproducible npm ci installs).');
  console.error('Fix: run "node scripts/auto-heal.mjs" or "npm install --package-lock-only" and commit package-lock.json.');
  process.exit(1);
}

// Fail fast with an explicit diff when manifest dependencies drift from package-lock.json
// instead of dumping npm ci's verbose usage screen.
const driftIssues = checkNpmLockManifestSync(
  readFileSync(pkgPath, 'utf8'),
  readFileSync(lockPath, 'utf8'),
);

if (driftIssues.length > 0) {
  console.error('package.json and package-lock.json are out of sync (npm ci would fail with EUSAGE):');
  for (const issue of driftIssues) {
    console.error(`  - ${issue}`);
  }
  console.error('Fix: run "npm install --package-lock-only" locally and commit the updated package-lock.json.');
  process.exit(1);
}

const TRANSIENT_RE = /\b(ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|ECONNREFUSED|socket hang up|5\d{2}\b)/i;
const MAX_ATTEMPTS = 3;

for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
  const result = spawnSync(npmCmd, ['ci', '--no-audit', '--no-fund'], {
    stdio: 'pipe',
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status === 0) {
    process.exit(0);
  }
  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const isTransient = TRANSIENT_RE.test(combined);
  if (!isTransient || attempt === MAX_ATTEMPTS) {
    if (/EUSAGE/i.test(combined)) {
      console.error('\nDetected npm ci EUSAGE. Verify package-lock.json was generated cleanly with matching Node/npm versions ("rm -f package-lock.json && npm install --package-lock-only").');
    }
    process.exit(result.status ?? 1);
  }
  const delayMs = attempt * 3000;
  console.warn(`Transient npm ci error on attempt ${attempt}/${MAX_ATTEMPTS}. Retrying in ${delayMs / 1000}s...`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
}
