import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parseCargoTomlVersion, reconcileCargoLockRootVersion } from "./version-sync-core.mjs";

// Run Cargo tests with --locked only when src-tauri/Cargo.lock is checked in,
// allowing clean CI runs on fresh checkouts before a Cargo.lock is committed.
const hasCargoLock = existsSync("src-tauri/Cargo.lock");
if (hasCargoLock && existsSync("src-tauri/Cargo.toml")) {
  try {
    const cargoTomlVersion = parseCargoTomlVersion(readFileSync("src-tauri/Cargo.toml", "utf8"));
    if (cargoTomlVersion) {
      const cargoLockText = readFileSync("src-tauri/Cargo.lock", "utf8");
      const reconciled = reconcileCargoLockRootVersion(cargoLockText, cargoTomlVersion, "karmyatra");
      if (reconciled.changed) {
        writeFileSync("src-tauri/Cargo.lock", reconciled.nextText, "utf8");
        console.warn(
          `Note: Reconciled src-tauri/Cargo.lock root karmyatra version (${reconciled.previousVersion} -> ${cargoTomlVersion}) before running cargo test --locked.`,
        );
      }
    }
  } catch (err) {
    console.warn(`Note: Skipped automatic Cargo.lock root version sync: ${err instanceof Error ? err.message : String(err)}`);
  }
}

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
    const cargoTomlVersion = parseCargoTomlVersion(readFileSync("src-tauri/Cargo.toml", "utf8"));
    const cargoLockVersion = readFileSync("src-tauri/Cargo.lock", "utf8").match(/^name = "karmyatra"\r?\nversion = "([^"]+)"/m)?.[1];
    if (cargoTomlVersion && cargoLockVersion && cargoTomlVersion !== cargoLockVersion) {
      console.error(
        `\nHint: src-tauri/Cargo.lock (${cargoLockVersion}) does not match src-tauri/Cargo.toml (${cargoTomlVersion}). ` +
          `Run "npm run version:sync" (or "cargo check --manifest-path src-tauri/Cargo.toml") and commit src-tauri/Cargo.lock.`,
      );
    }
  } catch {
    // Keep Cargo's original exit status and output if reading manifests fails.
  }
}
process.exit(result.status ?? 1);
