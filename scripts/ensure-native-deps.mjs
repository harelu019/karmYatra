import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

// Work around npm/cli#4828 where lockfiles generated on one OS omit platform-specific
// optional native binaries (such as @rollup/rollup-win32-x64-msvc on Windows CI).
const require = createRequire(import.meta.url);

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function isMuslLinux() {
  if (process.platform !== "linux") return false;
  try {
    const report = process.report?.getReport?.();
    return !report?.header?.glibcVersionRuntime;
  } catch {
    return false;
  }
}

function resolveCandidatePackages() {
  const { platform, arch } = process;
  if (platform === "win32") {
    const abi = arch === "ia32" ? "ia32-msvc" : arch === "arm64" ? "arm64-msvc" : "x64-msvc";
    return [
      { parent: "rollup", target: `@rollup/rollup-win32-${abi}` },
      { parent: "@tailwindcss/oxide", target: `@tailwindcss/oxide-win32-${abi}` },
      { parent: "lightningcss", target: `lightningcss-win32-${abi}` },
      { parent: "esbuild", target: `@esbuild/win32-${arch}` },
    ];
  }
  if (platform === "linux") {
    const libc = isMuslLinux() ? "musl" : "gnu";
    const oxideSuffix = arch === "arm64" ? `arm64-${libc}` : `${arch}-${libc}`;
    return [
      { parent: "rollup", target: `@rollup/rollup-linux-${oxideSuffix}` },
      { parent: "@tailwindcss/oxide", target: `@tailwindcss/oxide-linux-${oxideSuffix}` },
      { parent: "lightningcss", target: `lightningcss-linux-${oxideSuffix}` },
      { parent: "esbuild", target: `@esbuild/linux-${arch}` },
    ];
  }
  return [];
}

const missingSpecs = [];
for (const { parent, target } of resolveCandidatePackages()) {
  const pkgPath = `node_modules/${parent}/package.json`;
  if (!existsSync(pkgPath)) continue;
  const parentPkg = readJson(pkgPath);
  const declaredVersion = parentPkg?.optionalDependencies?.[target];
  if (!declaredVersion) continue;
  try {
    require.resolve(`${target}/package.json`);
  } catch {
    missingSpecs.push(`${target}@${declaredVersion}`);
  }
}

if (missingSpecs.length > 0) {
  console.log(`[ensure-native-deps] Installing missing platform binaries: ${missingSpecs.join(", ")}`);
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(
    npmCmd,
    ["install", "--no-save", "--no-package-lock", "--ignore-scripts", ...missingSpecs],
    {
      stdio: "inherit",
      shell: process.platform === "win32",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
