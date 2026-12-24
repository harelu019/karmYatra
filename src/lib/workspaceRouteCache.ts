/** Route retention rules used by WorkspaceApp. The separate tab setting releases inactive page state after ten seconds while shared providers stay mounted. */
export const INACTIVE_WORKSPACE_UNMOUNT_MS = 10_000;

/** Return the fixed grace period only when inactive-tab unloading is enabled. */
export function workspaceRouteRetentionMs(unloadInactiveTabs: boolean): number | null {
  return unloadInactiveTabs ? INACTIVE_WORKSPACE_UNMOUNT_MS : null;
}

export interface RetainedWorkspaceRoute {
  location: string;
  inactiveSince: number | null;
}

/** Use one retained screen per path while allowing its query string to change. */
export function workspaceRouteKey(location: string): string {
  return new URL(location, 'https://karmyatra.local').pathname;
}

/** Mark the visited screen active and start the unload clock for the old one. */
export function activateWorkspaceRoute(
  routes: RetainedWorkspaceRoute[],
  previousLocation: string,
  nextLocation: string,
  now: number,
  canRetain: (location: string) => boolean = isRetainableWorkspaceRoute,
): RetainedWorkspaceRoute[] {
  const known = new Map(routes.filter(route => canRetain(route.location)).map(route => [workspaceRouteKey(route.location), route]));
  const previousKey = workspaceRouteKey(previousLocation);
  const nextKey = workspaceRouteKey(nextLocation);
  if (previousKey !== nextKey && canRetain(previousLocation) && known.has(previousKey)) {
    const previous = known.get(previousKey)!;
    known.set(previousKey, { ...previous, inactiveSince: previous.inactiveSince ?? now });
  }
  if (canRetain(nextLocation)) {
    const next = known.get(nextKey);
    known.set(nextKey, next
      ? { ...next, location: nextLocation, inactiveSince: null }
      : { location: nextLocation, inactiveSince: null });
  }
  return [...known.values()];
}

/** Remove only screens that have stayed inactive for the full grace period. */
export function pruneInactiveWorkspaceRoutes(
  routes: RetainedWorkspaceRoute[],
  activeLocation: string,
  now: number,
  canRetain: (location: string) => boolean = isRetainableWorkspaceRoute,
  retentionMs: number | null = INACTIVE_WORKSPACE_UNMOUNT_MS,
): RetainedWorkspaceRoute[] {
  const activeKey = workspaceRouteKey(activeLocation);
  const next = routes.filter(route =>
    canRetain(route.location) && (workspaceRouteKey(route.location) === activeKey ||
    retentionMs === null ||
    route.inactiveSince === null ||
    now - route.inactiveSince < retentionMs)
  );
  // Keep referential equality when nothing expired so focus/visibility listeners avoid empty re-renders.
  return next.length === routes.length ? routes : next;
}

/** Redirect-only URLs should never leave a hidden redirect mounted in the app. */
export function isRetainableWorkspaceRoute(
  location: string,
  visibleTabs?: { matrix: boolean; trophies: boolean },
): boolean {
  const routeKey = workspaceRouteKey(location);
  if (['/inbox', '/planner', '/habits', '/habit-templates', '/kaalchakra'].includes(routeKey)) return false;
  if (routeKey === '/boards' && visibleTabs?.matrix === false) return false;
  if (routeKey === '/trophies' && visibleTabs?.trophies === false) return false;
  return true;
}

/** Idle loading is useful only when the user has not chosen low resource mode. */
export function shouldPreloadWorkspaceRoutes(preloadEnabled: boolean, performanceMode: boolean): boolean {
  return preloadEnabled && !performanceMode;
}
