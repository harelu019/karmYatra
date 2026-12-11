# Loading behavior trace and end-to-end plan

**Status:** Implemented in the shared Web and Tauri React app. The trace below documents the pre-change baseline; the implementation notes record what is now in place and what remains a follow-up.

## Summary

Before this implementation, the full-screen screen was only a session/workspace gate, not a loading-work coordinator. It was shown while `AuthContext.loading` was true. That state covered Firebase session restoration or opening the on-device IndexedDB database, but did not aggregate data-provider readiness, route chunk loading, or background synchronization.

The app already performs meaningful work during startup: it restores cached preferences/data, starts Firestore listeners, opens local IndexedDB for the device workspace, loads the initial lazy route, and starts global services. That work is split across contexts and hooks with separate loading flags, so the splash cannot describe it. Some of it can begin behind the splash; some waits until the identity is resolved. Web and Tauri use the same React boot path and data layer, with different static-asset/PWA and native-shell behavior.

The recommended design has two visible layers:

1. A short startup screen with a real, approximate **0–100% startup-readiness estimate**, named steps, and clear offline/error fallback. It ends when the current workspace and first useful screen are interactive.
2. A small in-app activity center for work that continues after the screen is usable: cloud refresh, imports, calendar sync, and route loading. Background sync must not keep the full-screen screen open.

The startup percentage means **“how close this launch is to a usable screen”**, not “what percentage of all remote data has synchronized.” A Firestore listener can stay open indefinitely and later return changes, so that is not a bounded startup task.

## Implementation status

- Added a lightweight HTML first-paint fallback and a weighted startup coordinator for runtime, identity, storage, core data, route code, and the first interactive frame. It reports integer milestones and explicitly labels the percentage approximate.
- The account UI stays covered until Firebase resolves identity. Session restoration has a 15-second fallback to sign-in; the startup progress screen offers the device workspace during a slow account restore. A slow device open offers retry and account sign-in.
- Core app data hydrates in parallel. Startup can continue with usable cached/local data; server freshness remains visible separately through cloud-read and cloud-write activity. Optional settings refresh and calendar loading do not hold the splash open.
- The header activity center shows cloud refresh, device reads, pending writes, settings refresh, calendar loading, route changes, and slow idle preloads. Work is scoped to the startup workspace; a still-running task from a previous workspace is identified as such. Failed activity remains visible until dismissed.
- Backup validation and iCalendar recurrence parsing use Web Workers, with bounded main-thread fallbacks for smaller files on unsupported/broken worker environments. Backup restore shows actual validated/restored record counts; calendar writes show completed batch record counts, and offline saves are labelled as queued rather than cloud-confirmed.
- Initial and subsequent lazy route imports are tracked. A stalled route chunk times out into the existing reload recovery boundary. Idle route preloads start only after startup and are skipped on constrained connections.
- The first-launch Tauri workspace behavior now matches `AuthContext`: a saved device choice opens locally; otherwise Firebase restores an account session or the app opens sign-in. The desktop documentation has been reconciled.
- A fresh browser session opens sign-in immediately while Firebase checks persistence. The authenticated workspace now loads as a separate code chunk, so its providers, navigation, and page code do not delay the public screen. The first interactive milestone is reported after the initial page commits and paints; a failed workspace chunk reveals the recovery boundary.
- The HTML fallback now contains the same star mark as the React screen, and the browser tab uses the SVG favicon with ICO fallback.

Remaining constraints: startup milestone weights are a reasoned approximation and need real cold/warm launch measurements before tuning. Dynamic import progress is completion-based rather than byte-based, and backup JSON validation is indeterminate while the worker parses. Snapshot activity reports stream counts, not user data or per-collection names. No timing telemetry was added because the repository has no established privacy-reviewed telemetry path. The six core providers still expose their existing loading flags rather than a single shared provider-state type; page-specific local reads are surfaced by the storage boundary, while page-level UI remains responsible for its own content fallback.

Validation performed: TypeScript typecheck and production asset builds for both Web/PWA and Tauri passed. The test suite and live WebView/browser behavior matrix were not run in this implementation turn.

## Baseline startup flow (before implementation)

### Shared React path

1. `index.html` contains an empty `#root` and loads `src/main.tsx`. There is no static HTML loading state before React runs, so a delayed script or first paint can look blank.
2. `main.tsx` renders the React tree and, for production web builds only, registers the PWA service worker. The service worker handles static asset caching and prompts for updates; it does not hydrate user data or hold the React splash open.
3. Firebase Auth and Firestore are initialized at module import. Firestore is configured with persistent multi-tab IndexedDB cache.
4. `AuthProvider` starts in `loading=true`. In account mode it waits for `onAuthStateChanged`. In device-workspace mode it opens `karmyatra-workspace` IndexedDB, then resolves the local user.
5. `AppShell` always displays `KarmyatraSplash` while auth/workspace loading is true. The splash has a pulsing emblem, a looping spinner, a changing auth/device label, and a 300 ms fade on exit. It does not show work steps, percentage, timeout, or data status.
6. The account app tree is mounted when `user` exists **or** a cached UID exists. With a cached UID, that tree can mount under the splash before Firebase has returned the actual user. Providers initially see an empty UID until auth resolves, then switch to the resolved account. In device mode, the local user is set from the saved mode immediately and the local database opens in parallel with the rest of the React tree.
7. After identity is available, `AppDataProviders` starts the shared data contexts. The six established providers cover tasks/templates, focus sessions, categories, goals, day records, and reflections. The current working tree also adds `CalendarIntegrationProvider` at this boundary, which starts calendar event/connection listeners and owns Google Calendar sync state at app startup. These subscriptions run in parallel and use separate loading state; there is no app-level aggregate. `SettingsProvider` is separate and also starts its own settings listener.
8. `FocusTimerProvider`, `NotificationScheduler`, desktop bridge, shortcuts, floating timer, capture UI, layout, and the router mount as part of the same authenticated workspace tree. Some of these wait for their own data/settings flags; none reports progress to the splash.
9. The initial route is lazy-loaded with React `lazy`/`Suspense`. Its fallback is a small “Loading” spinner inside the page area. Route changes use a 200 ms motion transition (or zero when reduced motion is enabled); the full-screen splash fades out but is not sequenced with the route transition.
10. Once the router is mounted, it starts idle preloads for Tasks, Focus, and Schedule. The sidebar also preloads route modules on hover/focus. These preloads load code only, not the data used by those pages.

### Data readiness and synchronization

- Account data uses Firestore `onSnapshot` listeners, backed by Firestore's persistent local cache. Most providers also seed React state from `localCache` (localStorage) before attaching the listener. First display can therefore use the app cache or Firestore's local snapshot while Firestore continues to reconcile with the server.
- The local device workspace routes reads and writes through `dataStore.ts` to a separate transactional IndexedDB database. Its `onSnapshot` adapter asynchronously reads local documents and broadcasts changes between tabs/windows; it does not contact Firestore.
- The data boundary already tracks some cloud **writes** with `CloudWriteHealth`. This is not a general startup or read/sync tracker, and the status is currently surfaced in Settings' Offline and data health panel rather than as a global activity indicator.
- Provider loading flags are inconsistent. Examples: tasks, focus sessions, goals, categories, day records, and reports expose `loading`; reflections use `isLoaded`/`isFetching`; templates can have a separate or absent initial loading state. Most listeners stop “loading” on their first snapshot without distinguishing cached data from server-confirmed data.
- `SettingsProvider` displays cached settings early, but sets `loading=true` while attaching the account listener. The app shell does not wait for that setting flag; the desktop bridge and notification scheduler do. This can leave native setup or notification planning pending after the splash is gone.
- Only providers mounted at the app boundary are started on every workspace launch. The current working tree mounts calendar event/connection listeners globally through `CalendarIntegrationProvider`; habits, promises, analysis reports, and other datasets remain page/component scoped. The app does not fetch every collection at startup, and it should not need to.
- The current working tree moves Google Calendar integration state into `CalendarIntegrationProvider`. The connection document is therefore read at workspace startup even though controls live under Settings → Plugins. Periodic Google refresh requires the short-lived access token held in memory after a connect/reconnect action; that token is not persisted across restarts. Full-backup restore and iCalendar import are user actions, not automatic startup work.

### Web and Tauri differences

| Area | Web / installed PWA | Tauri desktop |
|---|---|---|
| React app | Same React app and startup contexts | Same React app inside a local WebView |
| Assets | Root-relative paths; production PWA worker precaches the app and prompts before applying an update | Relative asset paths; PWA worker disabled |
| Cloud workspace | Firebase Auth and Firestore, including persistent Firestore local cache | Same Firebase Auth/Firestore code when signed into an account; its WebView owns a separate browser storage context |
| On-device workspace | Explicit device workspace backed by IndexedDB | Same `dataStore`/IndexedDB device workspace; no native database warm-up command exists |
| Native work | None | Rust starts Tauri plugins/tray/shortcut support; no Rust command reports frontend data-load progress. Native bridge configuration waits for settings |
| After app exit | Browser/PWA runtime stops | Desktop process stops; the desktop notes say notifications/timers do not continue after closing the app |

There is a product/documentation mismatch to settle before implementation: the current `AuthContext` comments and mode selection make the **account workspace the desktop default** unless a device-workspace preference was explicitly saved. `docs/TAURI_DESKTOP.md` says the first desktop launch opens the on-device workspace. No build script setting the desktop mode was found. The loading experience should follow the intended first-launch workspace behavior, and that behavior and documentation should be reconciled in the same implementation phase.

## Gaps found in the baseline

1. **No useful progress model:** the splash knows only `AuthContext.loading`; the percentage requested by the user cannot be derived from current state.
2. **No early visible shell:** before React mounts, the root is empty. During the splash, users cannot see which task is pending or whether offline fallback is available.
3. **Readiness and freshness are conflated:** cached content can be usable while a server refresh remains active. Some empty cache snapshots can also look like authoritative empty data.
4. **No single loading contract:** auth, settings, data providers, route chunks, and page-local hooks report state differently.
5. **Imports are opaque:** full restore validates everything first and writes in 400-document batches, but exposes no batch progress; calendar parsing may expand up to 15,000 event entries and is synchronous, while its button only shows a generic importing label. The current UI reports completion/failure, not the active stage or count.
6. **Background tasks are fragmented:** Google Calendar has a local syncing status, and some cloud writes are tracked, but there is no global list of active work or consistent errors/completion history.
7. **Potential unsafe “empty” initialization:** the categories listener seeds defaults when the first snapshot is empty without checking whether that snapshot is cache-only. The settings listener already avoids seeding defaults until the server confirms absence. Startup work should not create defaults based on an unconfirmed empty cache.

## Proposed user experience and implementation reference

### Startup screen

- Add a static, lightweight first-paint fallback in `index.html` so the browser/WebView shows the brand and an indeterminate shimmer before React is ready. Do not claim a numeric percentage until the app can observe its own milestones.
- After React starts, show a branded screen with a progress bar, integer percent, current step, and one short supporting status (for example, “Restoring your workspace”, “Preparing Today”, or “Showing saved data while reconnecting”). Keep the current compact visual identity and animate the transition into the app shell.
- Keep the screen only until the requested workspace is resolved and the requested route is usable. Do not wait for every Firestore listener to receive a server update, for all route chunks to preload, or for optional integrations.
- Preserve an offline/device-workspace path during auth delay. Show actionable retry or fallback when a required operation fails. Do not silently label a failed cloud refresh as fully synced.
- Keep the account content covered until Firebase identity is confirmed; the cached UID can select the right cache but should not by itself unlock account data.

### In-app background activity

- Once the shell is usable, move remaining work into a compact header activity indicator and an expandable activity panel. Keep normal navigation and editing available.
- Display meaningful activities such as “Refreshing saved tasks”, “Restoring backup — 800 of 2,400 records”, “Importing calendar — parsing file”, “Writing calendar — batch 2 of 6”, and “Google Calendar sync”.
- Group ongoing snapshot subscriptions as a workspace refresh rather than listing every collection forever. Stop showing a read task after its first usable snapshot; later listener updates are synchronization events, not a permanent loading state.
- Show offline/queued, completed, and failed outcomes with a clear distinction between “saved on this device” and “confirmed by cloud”. Reuse the existing offline/write-health information where possible.

## Progress semantics

Use an approximate weighted milestone calculation for startup, with weights refined after measuring cold and warm launches. Starting weights:

| Startup milestone | Weight | Completion signal |
|---|---:|---|
| Frontend runtime initialized | 5% | React entry and startup coordinator are running |
| Workspace/session resolved | 20% | Auth observer returned, or the user explicitly chose device workspace |
| Required storage available | 10% | Firestore client is usable, or local IndexedDB opened for device mode |
| Initial route data usable | 30% | Cache/local snapshot exists, first usable snapshot arrived, or a visible fallback/error state was selected |
| Initial route code loaded | 20% | The current route's lazy import resolved; no byte-level percentage is claimed for a dynamic import |
| First interactive frame committed | 15% | App shell and requested page have rendered and the next animation frame completed |

Weights are milestones, not a stopwatch. Parallel work contributes as its observed signals arrive. If a task has no measurable internal progress, keep the displayed percent steady and update its label; do not animate a fake percentage upward. Clamp at the last completed milestone rather than suggesting progress that has not happened.

Normalize away inapplicable steps (for example, route data for the login screen), and clamp/round to an integer from 0 to 100. Mark startup complete at 100 only when the visible screen is usable. Remote freshness is reported separately. A timeout/error may still end startup at 100 once the app has chosen and rendered a truthful fallback such as “Showing this device's saved copy; cloud refresh needs attention.”

For work with a known count, use real progress: imported documents / total documents, committed batches / total batches, or parsed events / accepted events. For unknown-length network work, show an indeterminate activity with elapsed time and current stage. Do not blend these unrelated operation percentages into the startup percentage.

## Implementation plan

### Phase 1 — Define the contract and reconcile platform behavior

1. Confirm from the existing code and product docs whether first-run Tauri should open the account or device workspace; make code and `docs/TAURI_DESKTOP.md` agree.
2. Define the startup terminal condition: identity/workspace resolved, storage available, current route loaded, and first usable frame shown. Define a bounded wait for cold/no-cache data, after which the app renders an honest offline/error fallback.
3. Define the state distinction shared by all providers: `not-started`, `loading`, `ready-from-cache`, `ready-local`, `ready-from-server`, `stale/offline`, `failed`; keep content readiness separate from sync freshness.
4. Agree that startup covers only the current route's required data. Other routes load on demand; optional calendar/notification integrations never block launch. If calendar listeners stay at the app boundary, they must be explicitly non-blocking and should be measured against launch cost.

### Phase 2 — Add startup coordinator and static fallback

1. Add a small startup coordinator above auth/settings/app contexts. It should own run ID, workspace ID, startup milestone/task registration, approximate progress, phase text, timeout/fallback, and completion.
2. Expose typed reporting methods such as `beginStartupTask`, `reportMilestone`, `completeTask`, `failTask`, and `markUsable`. Ignore late reports from a previous workspace or launch.
3. Add minimal static HTML/CSS loading content and replace it when React takes ownership. Avoid a second flash by matching the React view's dimensions, colors, and accessible status text.
4. Replace `AuthContext.loading` as the sole visibility condition with coordinator state. Keep auth errors/retry and device-workspace fallback explicit. Avoid mounting account providers with an unresolved/empty UID simply because a cached UID exists.

### Phase 3 — Instrument storage, settings, and core data hydration

1. Report account session restoration, local IndexedDB open, and settings cache/listener state to the coordinator.
2. Standardize the app-level providers (including calendar if its global placement is retained) and settings around cache-first hydration. Let cached/local content render immediately when present, then report server reconciliation as background refresh.
3. Where there is no cached data, distinguish cache-only snapshots from server-confirmed snapshots. Do not show a false “empty” state while the remote first read is still pending; after a timeout or listener error, render an explicit retry/offline state so launch cannot hang indefinitely.
4. Correct default-seeding paths such as categories so an empty cache-only snapshot cannot enqueue default remote writes. Preserve the settings provider's server-confirmation guard.
5. Keep provider subscriptions parallel. The coordinator should observe the current route's required data set, not serialize every collection before rendering.
6. Add a shared provider load/freshness type or helper so page-level loading UI and the startup coordinator use the same meanings.

### Phase 4 — Make route loading and transition observable

1. Track the current route's lazy import as one startup task, and as an in-page activity on subsequent navigation. Dynamic import exposes completion, not network bytes, so label it without inventing sub-percent values.
2. Replace the generic route fallback with route-aware skeletons or page labels, preserving the layout and navigation during route changes.
3. Report first useful render/frame and fade the startup view into the shell once the current page can be used. Respect reduced-motion preferences and use no arbitrary minimum display duration.
4. Defer optional route preloads until after the first usable frame; preserve the current save-data/2G checks and idle scheduling. Show preloading only if it is long enough to matter, and never keep startup below 100 for speculative work.

### Phase 5 — Add the shared activity center and progress to long work

1. Add a small activity registry with operation ID, title, stage text, source, state, optional determinate fraction/count, timestamps, and failure/retry detail. Keep startup tasks and post-startup operations distinct.
2. Surface active operations in the header and an expandable panel. Provide concise screen-reader announcements and do not steal focus or block edits.
3. Instrument full-backup restore at validation, collection, batch, and completion/failure boundaries. It already uses 400-record batches and reports partial failure count; expose total and completed counts while keeping the partial-restore warning.
4. Instrument iCalendar import at file selection, parse, and batch-write stages. Move expensive parsing/recurrence expansion to a Web Worker if profiling shows it blocks the UI; keep Web and Tauri on the same worker path. Report accepted/skipped event counts and offline queued status.
5. Connect Google Calendar's existing status to the registry while its owner is mounted. Keep its token/reconnect status visible and do not imply the app will refresh it after the process/page is closed.
6. Extend cloud-write health only where it can report reliable facts. Keep “queued locally”, “awaiting server”, “synced”, and “failed” separate; do not claim that all read data is current from a pending-write counter.

### Phase 6 — Recovery states, telemetry, and polish

1. Add phase-specific timeout/error messages: auth/session restore, local storage blocked/unavailable, initial data unavailable, route chunk failed, and optional sync failed. Offer the action appropriate to each.
2. Add retry paths that do not discard local edits or duplicate imports. Ensure changing workspace resets startup state and prevents stale progress from an old account from resurfacing.
3. Record non-sensitive timings for milestones (cold/warm, web/Tauri, cache/server/offline source, route) to tune weights and timeouts. Do not log journal content or personal records.
4. Verify light/dark, narrow viewport, reduced motion, keyboard/screen-reader status, slow network, offline launch, rejected cloud reads/writes, blocked IndexedDB, cache miss, route-chunk failure, multi-tab refresh, and large import/partial restore scenarios in both hosts.

## Architecture sketch

```mermaid
flowchart TD
  HTML[Static first-paint fallback] --> Runtime[React runtime + startup coordinator]
  Runtime --> Identity[Resolve account or device workspace]
  Identity --> Store[Open required storage]
  Store --> Parallel[Parallel cache hydration + current route import]
  Parallel --> Ready{Current screen usable?}
  Ready -->|Yes| Shell[Reveal app shell at 100%]
  Ready -->|Waiting| Startup[Show step + approximate progress]
  Startup --> Ready
  Shell --> Activity[Activity center for refresh, import, sync, route changes]
  Parallel --> Activity
```

## Source map

- React shell, splash, lazy routes, page fallback, route preloads: `src/App.tsx`.
- React entry and web PWA registration: `src/main.tsx`, `index.html`, `vite.config.ts`, `src/lib/routePreload.ts`.
- Session/device workspace selection: `src/context/AuthContext.tsx` and `src/lib/storage/localDatabase.ts`.
- Settings hydration and native setup dependency: `src/context/SettingsContext.tsx`, `src/components/desktop/DesktopBridge.tsx`.
- App-level provider list: `src/components/AppDataProviders.tsx` and `src/context/CalendarIntegrationContext.tsx`; representative cache-first subscriptions: `src/hooks/useTasks.ts`, `src/hooks/useFocusSessions.ts`, `src/hooks/useCategories.ts`, `src/hooks/useGoals.ts`, `src/hooks/useDayCycle.ts`, and `src/hooks/useReflections.ts`.
- Cloud/local storage boundary and write status: `src/lib/firebase.ts`, `src/lib/dataStore.ts`, `src/lib/localCache.ts`, `src/lib/storage/localDatabase.ts`.
- Import/sync work: `src/utils/backupRestore.ts`, `src/utils/backupValidation.ts`, `src/utils/icsImport.ts`, `src/hooks/useCalendarEvents.ts`, `src/hooks/useGoogleCalendarSync.ts`, and current Settings → Plugins UI in `src/components/settings/PluginsSettings.tsx`.
- Desktop host behavior: `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, and `docs/TAURI_DESKTOP.md`.

