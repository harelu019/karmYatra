import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const rawArgs = process.argv.slice(2);
const releaseUpdaterFlag = rawArgs.includes("--release-updater");
const args = rawArgs.filter(arg => arg !== "--release-updater");
const explicitTarget = args.some(arg => arg === "--no-bundle" || arg === "--bundles" || arg.startsWith("--bundles="));
const noBundle = args.includes("--no-bundle");
const useUpdaterArtifacts = !noBundle && (releaseUpdaterFlag || Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY?.trim()));

const environment = { ...process.env };
// Linux CI and containers often have no FUSE device. AppImage's supported
// extraction path produces the same bundle without requiring a privileged mount.
if (process.platform === "linux") environment.APPIMAGE_EXTRACT_AND_RUN ??= "1";

let fedora = false;
if (process.platform === "linux") {
  try {
    const release = readFileSync("/etc/os-release", "utf8");
    fedora = /^ID=["']?fedora["']?$/m.test(release) || /^ID_LIKE=.*\bfedora\b/m.test(release);
  } catch { /* Use the normal Tauri targets. */ }
}

const configArgs = [
  "--config",
  "src-tauri/tauri.conf.json",
  ...(useUpdaterArtifacts ? ["--config", "src-tauri/tauri.release.conf.json"] : []),
];

const result = spawnSync(
  process.execPath,
  [require.resolve("@tauri-apps/cli/tauri.js"), "build", ...configArgs, ...(fedora && !explicitTarget ? ["--bundles", "rpm"] : []), ...args],
  {
    stdio: "inherit",
    env: environment,
    shell: false,
  },
);

if (result.error) throw result.error;
process.exit(result.status ?? 1);
