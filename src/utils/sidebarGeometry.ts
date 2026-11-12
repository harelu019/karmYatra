export const SIDEBAR_COLLAPSED_WIDTH = 80;
export const SIDEBAR_DEFAULT_WIDTH = 232;
export const SIDEBAR_MIN_WIDTH = 208;
export const SIDEBAR_MAX_WIDTH = SIDEBAR_DEFAULT_WIDTH * 1.5;

export function clampSidebarWidth(width: number): number {
  return Number.isFinite(width)
    ? Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width))
    : SIDEBAR_DEFAULT_WIDTH;
}

/** Keep a gesture's threshold fixed so the snap cannot flicker on subsequent moves. */
export function projectSidebarDrag(startWidth: number, startedCollapsed: boolean, delta: number) {
  const rawWidth = startWidth + delta;
  const collapsed = rawWidth < (startedCollapsed ? SIDEBAR_COLLAPSED_WIDTH + 32 : SIDEBAR_MIN_WIDTH);
  return { collapsed, width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : clampSidebarWidth(rawWidth) };
}
