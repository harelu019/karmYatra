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

/** Mark the visited screen active and start the unload clock for the old one. */
export function activateWorkspaceRoute(
  routes: RetainedWorkspaceRoute[],
  previousLocation: string,
  nextLocation: string,
  now: number,
  canRetain: (location: string) => boolean = isRetainableWorkspaceRoute,
): RetainedWorkspaceRoute[] {
  const known = new Map(routes.filter(route => canRetain(route.location)).map(route => [route.location, route]));
  if (previousLocation !== nextLocation && canRetain(previousLocation) && known.has(previousLocation)) {
    const previous = known.get(previousLocation)!;
    known.set(previousLocation, { ...previous, inactiveSince: previous.inactiveSince ?? now });
  }
  if (canRetain(nextLocation)) {
    const next = known.get(nextLocation);
    known.set(nextLocation, next
      ? { ...next, inactiveSince: null }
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
  return routes.filter(route =>
    canRetain(route.location) && (route.location === activeLocation ||
    retentionMs === null ||
    route.inactiveSince === null ||
    now - route.inactiveSince < retentionMs)
  );
}

/** Redirect-only URLs should never leave a hidden redirect mounted in the app. */
export function isRetainableWorkspaceRoute(
  location: string,
  visibleTabs?: { matrix: boolean; trophies: boolean },
): boolean {
  if (['/inbox', '/planner', '/habits', '/habit-templates'].includes(location)) return false;
  if (location === '/boards' && visibleTabs?.matrix === false) return false;
  if (location === '/trophies' && visibleTabs?.trophies === false) return false;
  return true;
}

/** Idle loading is useful only when the user has not chosen low resource mode. */
export function shouldPreloadWorkspaceRoutes(preloadEnabled: boolean, performanceMode: boolean): boolean {
  return preloadEnabled && !performanceMode;
}
