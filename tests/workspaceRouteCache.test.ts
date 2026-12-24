// Protect the separate inactive-tab retention setting and its ten-second limit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS } from '../src/lib/settingsRegistry';
import {
  activateWorkspaceRoute, INACTIVE_WORKSPACE_UNMOUNT_MS, isRetainableWorkspaceRoute,
  pruneInactiveWorkspaceRoutes, shouldPreloadWorkspaceRoutes, workspaceRouteKey, workspaceRouteRetentionMs,
} from '../src/lib/workspaceRouteCache';

test('inactive workspace screens keep a ten-second return window, then unmount', () => {
  assert.equal(DEFAULT_SETTINGS.unloadInactiveTabs, true);
  assert.equal(DEFAULT_SETTINGS.performanceMode, true);
  const today = [{ location: '/', inactiveSince: null }];
  const tasks = activateWorkspaceRoute(today, '/', '/tasks', 100);
  assert.deepEqual(tasks, [
    { location: '/', inactiveSince: 100 },
    { location: '/tasks', inactiveSince: null },
  ]);

  assert.equal(pruneInactiveWorkspaceRoutes(tasks, '/tasks', 100 + INACTIVE_WORKSPACE_UNMOUNT_MS - 1).length, 2);
  assert.deepEqual(pruneInactiveWorkspaceRoutes(tasks, '/tasks', 100 + INACTIVE_WORKSPACE_UNMOUNT_MS), [
    { location: '/tasks', inactiveSince: null },
  ]);
});

test('returning before the timeout cancels unloading and restarts the old screen', () => {
  const tasks = activateWorkspaceRoute([{ location: '/', inactiveSince: null }], '/', '/tasks', 100);
  const today = activateWorkspaceRoute(tasks, '/tasks', '/', 500);
  assert.deepEqual(today, [
    { location: '/', inactiveSince: null },
    { location: '/tasks', inactiveSince: 500 },
  ]);
  assert.strictEqual(pruneInactiveWorkspaceRoutes(today, '/', 10_499), today);
  assert.deepEqual(pruneInactiveWorkspaceRoutes(today, '/', 10_500), [
    { location: '/', inactiveSince: null },
  ]);
});

test('query-string navigation reuses the same retained screen and keeps its active route current', () => {
  const allTasks = [{ location: '/tasks?view=all', inactiveSince: null }];
  const todayTasks = activateWorkspaceRoute(allTasks, '/tasks?view=all', '/tasks?view=today', 100);

  assert.equal(workspaceRouteKey('/tasks?view=today#top'), '/tasks');
  assert.deepEqual(todayTasks, [{ location: '/tasks?view=today', inactiveSince: null }]);
  assert.deepEqual(pruneInactiveWorkspaceRoutes(todayTasks, '/tasks?view=today', 60_000), todayTasks);
});

test('low resource mode skips optional route preloading', () => {
  assert.equal(shouldPreloadWorkspaceRoutes(false, false), false);
  assert.equal(shouldPreloadWorkspaceRoutes(true, false), true);
  assert.equal(shouldPreloadWorkspaceRoutes(true, true), false);
});

test('normal mode keeps screens ready, while low resource mode uses the ten-second unload window', () => {
  const route = [{ location: '/', inactiveSince: 100 }];
  assert.equal(workspaceRouteRetentionMs(false), null);
  assert.deepEqual(pruneInactiveWorkspaceRoutes(route, '/tasks', 60_000, undefined, null), route);
  assert.equal(workspaceRouteRetentionMs(true), INACTIVE_WORKSPACE_UNMOUNT_MS);
  assert.equal(workspaceRouteRetentionMs(false), null);
});

test('screen transitions stay lightweight and follow animation and low resource preferences', () => {
  const css = readFileSync('src/index.css', 'utf8');
  assert.match(css, /html:not\(\.performance-mode\):not\(\.reduce-motion\) \.workspace-route-panel/);
  assert.match(css, /transition: opacity 140ms ease, transform 140ms ease/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.workspace-route-panel \{ transition: none !important; \}/);
  assert.match(css, /html\.performance-mode \.workspace-route-panel\[data-route-inactive\] \{ display: none; \}/);
});

test('workspace shell wires retention to timeouts, focus recovery, and shared providers', () => {
  const shell = readFileSync('src/WorkspaceApp.tsx', 'utf8');

  assert.match(shell, /workspaceRouteRetentionMs\(settings\.unloadInactiveTabs\)/);
  assert.match(shell, /shouldPreloadWorkspaceRoutes\(settings\.preloadCommonScreens, settings\.performanceMode\)/);
  assert.match(shell, /window\.setTimeout\(\(\) =>/);
  assert.match(shell, /pruneInactiveWorkspaceRoutes\(/);
  assert.match(shell, /document\.addEventListener\('visibilitychange', pruneExpiredScreens\)/);
  assert.match(shell, /window\.addEventListener\('focus', pruneExpiredScreens\)/);
  assert.match(shell, /data-route-inactive=\{!active \|\| undefined\}/);
  assert.match(shell, /routesByKey\.set\(activeRouteKey, location\)/);
  assert.match(shell, /const renderedLocation = active \? location : route/);
  assert.match(shell, /key=\{routeKey\}/);

  // Shared data and the single focus timer stay outside route panels that the separate setting unloads.
  assert.match(shell, /<AppDataProviders key=\{uid\}>[\s\S]*?<FocusTimerProvider>[\s\S]*?<MainLayout[\s\S]*?<Router \/>[\s\S]*?<\/FocusTimerProvider>[\s\S]*?<\/AppDataProviders>/);
});

test('redirect-only URLs are not held as hidden workspace screens', () => {
  assert.equal(isRetainableWorkspaceRoute('/tasks'), true);
  assert.equal(isRetainableWorkspaceRoute('/inbox'), false);
  assert.equal(isRetainableWorkspaceRoute('/inbox?source=legacy'), false);
  assert.equal(isRetainableWorkspaceRoute('/planner'), false);
  assert.equal(isRetainableWorkspaceRoute('/planner?view=grid'), false);
  assert.equal(isRetainableWorkspaceRoute('/kaalchakra?year=2025'), false);
  assert.equal(isRetainableWorkspaceRoute('/boards', { matrix: false, trophies: true }), false);
  assert.equal(isRetainableWorkspaceRoute('/boards', { matrix: true, trophies: true }), true);
  assert.equal(isRetainableWorkspaceRoute('/trophies', { matrix: true, trophies: false }), false);
});
