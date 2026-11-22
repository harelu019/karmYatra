import { spawnSync } from "node:child_process";

const result = spawnSync("npm", ["run", "build", "--", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, TAURI_BUILD: "1" },
  shell: process.platform === "win32",
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);
