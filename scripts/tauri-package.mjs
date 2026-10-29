import { spawnSync } from "node:child_process";

const environment = { ...process.env };
// Linux CI and containers often have no FUSE device. AppImage's supported
// extraction path produces the same bundle without requiring a privileged mount.
if (process.platform === "linux") environment.APPIMAGE_EXTRACT_AND_RUN ??= "1";

const result = spawnSync(
  "cargo",
  ["tauri", "build", "--config", "src-tauri/tauri.conf.json"],
  {
    stdio: "inherit",
    env: environment,
    shell: process.platform === "win32",
  },
);

if (result.error) throw result.error;
process.exit(result.status ?? 1);
