# Architecture overview

This document is a current map of the application. For commands and change rules, see the root [AGENTS.md](../AGENTS.md). Historical design notes are kept in `docs/` but should not override the current code.

## Startup and ownership

1. `src/main.tsx` installs startup reporting, deployment recovery for web builds, and the web service-worker update flow. It mounts `src/App.tsx`.
2. `src/App.tsx` provides theme, authentication, and settings. The shell waits for authentication and lazy-loads `src/WorkspaceApp.tsx` for a signed-in workspace.
3. `src/WorkspaceApp.tsx` owns workspace navigation, a single focus timer provider, shared data providers, global shortcuts, notifications, and desktop integration. Pages are loaded lazily from `src/pages/`.
4. `src/components/AppDataProviders.tsx` keeps core subscriptions above page navigation. A screen can be unmounted without starting another copy of the tasks, focus sessions, goals, reflections, or day-cycle listeners.

The small entry point and the application shell have different responsibilities: the entry point handles platform boot/update wiring, while the shell owns authenticated workspace lifetime.

## Routes and low-resource behavior

`src/WorkspaceApp.tsx` retains visited, eligible routes according to `src/lib/workspaceRouteCache.ts`:

- The separate **Unload inactive tabs** setting is on by default and stored per device. **Low resource mode** controls visual effects and optional preloading independently.
- The active route stays mounted. A route left inactive for ten seconds is removed from the retained route set and unmounted.
- Core providers above the route switch continue running. Local component state inside an unloaded page is released and resets when that page is opened again.
- Disabled feature routes and redirects are not retained. Idle preloading is paused while low-resource mode is on.
- With inactive-tab unloading off, previously visited routes stay mounted for the current workspace session. Optional preload settings can load common routes during idle time when visual low-resource mode is off.
- Route transitions use short opacity/transform motion only when low-resource mode is off and reduced motion is not requested. These properties avoid per-frame layout measurement.

Browser tabs and Tauri WebViews run the same policy code. Timer and browser background throttling can delay a JavaScript timeout, so `WorkspaceApp` also prunes inactive routes after visibility/focus changes. The fixed delay is a retention policy, not a guarantee of a specific operating-system RAM reduction. Measure resident and renderer memory on target devices before claiming savings.

## Data flow and persistence

Feature screens call shared domain hooks in `src/hooks/`. Hooks expose the workspace data and route operations through `src/lib/dataStore.ts`, which is the boundary between app logic and storage:

- A local/device workspace reads and writes through the IndexedDB-backed adapters in `src/lib/storage/`.
- A signed-in account uses Firestore (protected by versioned `firestore.rules` and `firebase.json`, configured via `VITE_FIREBASE_*` environment variables). Local snapshots and queued mutations support responsive offline behavior; account sync (`src/lib/accountSync.ts`) reconciles queued writes through a path-scoped outbox (including Break sessions) so a conflicted record does not stall unrelated writes.
- High-volume live subscriptions (`segmentTasks`, `focusSessions`, `reflections`, `chillSessions`) stay bounded to `HOT_DATA_WINDOW_DAYS`, loading older history on demand.
- `src/lib/localCache.ts` and `src/lib/storage/deviceState.ts` provide caches and device preferences. Avoid making large synchronous collections the source of truth in Web Storage.
- `src/context/SettingsContext.tsx` combines account-level settings with device-specific settings. Visual low-resource mode, reduced motion, inactive-tab unloading, and route preloading are device-specific preferences.
- Keep subscription ownership in shared providers/hooks and close listeners when owners change. This avoids duplicate Firestore and native subscriptions during route changes.

## Audio and native boundary

The browser uses Web Audio with browser assets in `public/audio/ambient/` (M4A loops). Tauri sends mix controls to a Rust worker in `src-tauri/src/ambient_audio.rs`, which embeds compact Ogg/Vorbis files from `src-tauri/audio/ambient/`. These formats are intentionally different because their decoders and WebView support differ. The frontend must not start a saved mix before a user initiates playback in the current run.

The Rust crate in `src-tauri/` also owns desktop lifecycle, native notifications and alarms, OAuth callbacks, filesystem dialogs, and desktop snapshots. `src/lib/platform/` is the frontend adapter for browser versus desktop capability. Keep desktop-only capabilities behind existing platform checks and Tauri command permissions.

## Web/PWA and desktop build paths

- `vite.config.ts` builds the web/PWA frontend and defines shared aliases and bundle chunks. `src/sw.js` controls offline shell caching and web update behavior.
- `npm run build:tauri` sets `TAURI_BUILD=1`, so Vite emits relative asset paths and disables PWA service-worker generation.
- `npm run tauri:build` invokes the Tauri CLI for the current host OS and produces that platform's bundle.
- `.github/workflows/verify-platforms.yml` runs frontend checks (`npm ci`, version check, typecheck, lint, tests, build) and build-artifact checks, then runs native tests and desktop bundle builds on Linux and Windows.

## Useful source areas

| Area | Location |
| --- | --- |
| Route shell and workspace lifecycle | `src/WorkspaceApp.tsx`, `src/lib/workspaceRouteCache.ts` |
| App boot and providers | `src/main.tsx`, `src/App.tsx`, `src/components/AppDataProviders.tsx` |
| Local/cloud data boundary | `src/lib/dataStore.ts`, `src/lib/storage/`, `src/lib/accountSync.ts` |
| User settings and motion policy | `src/context/SettingsContext.tsx`, `src/lib/settingsRegistry.ts`, `src/lib/motionPolicy.ts` |
| Browser/native audio | `src/lib/ambientSounds.ts`, `public/audio/ambient/`, `src-tauri/src/ambient_audio.rs`, `src-tauri/audio/ambient/` |
| Native desktop services | `src-tauri/src/lib.rs`, `src-tauri/src/desktop_lifecycle.rs` |
| Regression checks | `tests/`, `scripts/test.mjs`, `src-tauri/src/` Rust unit tests |
