import { isTauri } from "@tauri-apps/api/core";

/** Platform checks stay at the boundary so the web app never assumes native APIs exist. */
export const isDesktopApp = (): boolean => isTauri();

/**
 * True when running inside the Linux Tauri WebKitGTK runtime so CSS can avoid
 * expensive backdrop readbacks and jittery content-visibility culling on weak iGPUs.
 */
export function isLinuxWebKitRuntime(
  env: { tauri: boolean; userAgent: string; platform: string } = {
    tauri: typeof window !== "undefined" && "__TAURI_INTERNALS__" in window,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    platform: typeof navigator !== "undefined" ? navigator.platform : "",
  },
): boolean {
  if (!env.tauri) return false;
  const ua = env.userAgent;
  const plat = env.platform;
  const isLinux = /\blinux\b|\bx11\b/i.test(plat) || /\blinux\b/i.test(ua);
  if (!isLinux) return false;
  const isWebKit = /applewebkit/i.test(ua) && !/chrome|chromium|edg\//i.test(ua);
  return isWebKit;
}
