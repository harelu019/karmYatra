import { isTauri } from "@tauri-apps/api/core";

/** Platform checks stay at the boundary so the web app never assumes native APIs exist. */
export const isDesktopApp = (): boolean => isTauri();
