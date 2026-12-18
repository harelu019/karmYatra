import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

// Run Cargo tests with --locked only when src-tauri/Cargo.lock is checked in,
// allowing clean CI runs on fresh checkouts before a Cargo.lock is committed.
const hasCargoLock = existsSync("src-tauri/Cargo.lock");
const args = [
  "test",
  "--manifest-path",
  "src-tauri/Cargo.toml",
  ...(hasCargoLock ? ["--locked"] : []),
  ...process.argv.slice(2),
];

const result = spawnSync("cargo", args, {
  stdio: "inherit",
  shell: false,
});

if (result.error) throw result.error;
if ((result.status ?? 1) !== 0 && hasCargoLock) {
  try {
    const cargoTomlVersion = readFileSync("src-tauri/Cargo.toml", "utf8").match(/^version = "([^"]+)"/m)?.[1];
    const cargoLockVersion = readFileSync("src-tauri/Cargo.lock", "utf8").match(/^name = "karmyatra"\r?\nversion = "([^"]+)"/m)?.[1];
    if (cargoTomlVersion && cargoLockVersion && cargoTomlVersion !== cargoLockVersion) {
      console.error(
        `\nHint: src-tauri/Cargo.lock (${cargoLockVersion}) does not match src-tauri/Cargo.toml (${cargoTomlVersion}). ` +
          `Run "cargo check --manifest-path src-tauri/Cargo.toml" (or "cargo update -p karmyatra --manifest-path src-tauri/Cargo.toml") and commit src-tauri/Cargo.lock.`,
      );
    }
  } catch {
    // Keep Cargo's original exit status and output if reading manifests fails.
  }
}
process.exit(result.status ?? 1);
