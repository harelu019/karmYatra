/**
 * Optional local Git pre-push hook installer.
 * Runs `node scripts/auto-heal.mjs --check` before pushes so version or lockfile
 * drift is caught immediately on the developer machine.
 *
 * Usage: node scripts/install-pre-push-hook.mjs
 */
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const gitDir = path.join(process.cwd(), '.git');
if (!existsSync(gitDir)) {
  console.error('No .git directory found in this workspace. Run this inside a cloned Git repository.');
  process.exit(1);
}

const hooksDir = path.join(gitDir, 'hooks');
mkdirSync(hooksDir, { recursive: true });
const hookPath = path.join(hooksDir, 'pre-push');

const hookScript = `#!/usr/bin/env sh
set -eu
echo "[pre-push] Checking version and lockfile alignment..."
node scripts/auto-heal.mjs --check || {
  echo "[pre-push] Drift detected. Run 'node scripts/auto-heal.mjs' and commit the updated files before pushing."
  exit 1
}
`;

writeFileSync(hookPath, hookScript, 'utf8');
try {
  chmodSync(hookPath, 0o755);
} catch {
  // Windows filesystems ignore POSIX executable bits.
}
console.log(`Installed pre-push check hook at ${hookPath}`);
