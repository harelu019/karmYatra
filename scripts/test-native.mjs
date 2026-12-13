import { existsSync } from "node:fs";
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
process.exit(result.status ?? 1);
