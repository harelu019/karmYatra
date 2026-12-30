# Agent and contributor guide

This file is the canonical project guide. Read it before changing code. Keep tool-specific files as short pointers to this document.

## Start here (especially for new contributors and agents)

1. Read this guide, then read the relevant feature page in `docs/` and nearby implementation before editing.
2. Run `git status --short` first. Preserve existing user changes; do not reset, overwrite, or fold unrelated diffs into your task.
3. Trace the behavior to its owner: UI in a page/component, shared behavior in a hook or `src/lib/`, persistence through `dataStore` and its adapters. Avoid adding a second owner for shared state or services.
4. Make the smallest complete change. Explain non-obvious lifecycle, compatibility, or data decisions with short comments; avoid comments that only repeat the code.
5. Update this guide when architecture, data behavior, or a contributor workflow changes. Add or update a behavior-focused test, then run the relevant checks from the Commands section.
6. Report what changed and which checks ran. Clearly identify checks that need a physical device or were not run.

For the longer first-change walkthrough and review checklist, see `docs/CONTRIBUTING.md`.

## Project overview

karmyatra. is an offline-first personal productivity and reflection workspace for planning, tasks, focus sessions, habits, goals, promises, and day reviews. The same React application runs in a browser/PWA and inside a Tauri 2 desktop shell. The stack is React 18, TypeScript 6, Vite 6, Tailwind CSS 4, Rust, IndexedDB, and optional Firebase Authentication/Firestore synchronization.

## Architecture map

- `src/main.tsx` installs web/PWA startup and update handling, then mounts `src/App.tsx`.
- `src/App.tsx` owns theme, authentication, settings, startup readiness, and the top-level error boundary. It lazy-loads `src/WorkspaceApp.tsx` after authentication.
- `src/WorkspaceApp.tsx` owns the route switch, shared focus timer, persistent data providers, global controls, and retained-screen policy. Screens are lazy-loaded from `src/pages/`.
- `src/components/AppDataProviders.tsx` keeps shared task, focus-session, category, goal, day-cycle, reflection, and calendar subscriptions above page navigation. Feature components should use these providers/hooks instead of opening duplicate subscriptions.
- Domain hooks in `src/hooks/` own shared React state and operations. UI components should call the hook/API rather than reaching around the storage boundary.
- `src/lib/dataStore.ts` is the application data boundary. Device workspaces use IndexedDB-backed local storage; signed-in account workspaces use Firestore with local snapshots, queued/replayed writes, and network recovery. `src/lib/storage/` contains local database and device-state adapters; `src/lib/accountSync.ts` owns account synchronization.
- `src/context/SettingsContext.tsx` combines account settings with device-local preferences. Motion, preload, and low-resource policies are applied through settings and small policy modules.
- The web audio implementation and browser M4A assets live under `src/` and `public/audio/ambient/`. Tauri audio is handled by `src-tauri/src/ambient_audio.rs` and embedded Ogg/Vorbis assets in `src-tauri/audio/ambient/`.
- `src-tauri/src/lib.rs` wires Rust services, commands, and desktop lifecycle. Keep native audio and desktop ownership in Rust rather than starting duplicate engines in React windows.
- `src/workers/` contains web workers; `src/sw.js` owns PWA caching and update behavior. Tauri builds disable the PWA service worker.
- `tests/*.test.ts` are built by `scripts/test.mjs` with esbuild and run in isolated Node processes. Rust tests are separate and run with `npm run test:native`.
- `scripts/` contains active build, test, release, and asset-generation helpers. Historical one-off patch scripts with no current callers have been removed.
- `docs/ARCHITECTURE.md` describes the startup, routing, storage, and audio data flows in more detail.
- `docs/RELEASE_VALIDATION.md` lists the hardware and real-memory smoke checks required before publishing desktop installers.

## Commands

Run from the repository root with Node.js 24 and npm:

| Purpose | Command |
| --- | --- |
| Install exactly from the npm lockfile | `npm ci` |
| Web development server | `npm run dev` |
| Tauri development app | `npm run tauri:dev` |
| TypeScript validation | `npm run typecheck` |
| TypeScript + ESLint validation | `npm run lint` |
| Frontend regression tests | `npm test` |
| Rust/Tauri native tests | `npm run test:native` |
| Sync root version across manifests and lockfiles | `npm run version:sync` |
| Check version alignment across manifests and lockfiles | `npm run version:check` |
| Web/PWA production build | `npm run build` |
| Tauri-compatible frontend build | `npm run build:tauri` |
| Desktop bundle for the current OS | `npm run tauri:build` |

Desktop builds need Rust 1.90 or newer and the platform prerequisites listed in `README.md` and `.github/workflows/verify-platforms.yml`. The CI matrix builds Windows and Linux (Debian/AppImage plus Arch `PKGBUILD`/`.SRCINFO` validation); local tests only cover the host platform.

## Conventions

- Keep domain logic in `src/lib/` or focused hooks, and keep rendering in components/pages. Follow the closest existing pattern before adding an abstraction.
- Keep one clear owner for shared timers, subscriptions, and native services. Clean up subscriptions, timers, workers, and event listeners when their owner unmounts.
- Keep local/offline writes durable before reporting success. Account sync must remain scoped to the active user and recover safely from transient network errors.
- Preserve browser and Tauri behavior when changing shared code. Use `src/lib/platform/` or existing runtime adapters for platform-specific behavior.
- Add concise, easy-English comments to new or changed code where intent, lifecycle, edge cases, or a non-obvious decision would otherwise be unclear. Prefer explaining why.
- Name tests after the behavior they protect. Add policy tests for pure rules and native tests for Rust decoding/commands.
- Keep formatting and imports consistent with neighboring files. Do not add a dependency to solve a problem already handled by the stack.
- Treat `package-lock.json` and `src-tauri/Cargo.lock` as generated lockfiles. npm is the canonical install and CI package manager.

## Non-negotiable quality standard

- Ship production-grade, reliable, optimized code that is straightforward to maintain.
- Design mobile-first and verify responsive layouts when UI changes.
- Comment all new or changed code clearly enough for the next maintainer.
- Verify relevant tests, type checks, builds, and runtime behavior before declaring work complete. For native changes, run native tests and build the relevant desktop target.
- Prefer surgical edits over rewrites. Preserve the existing architecture and user data.
- Do not guess about unspecified requirements or delete/rename ambiguous files. Ask the maintainer when a decision could change behavior, data, public API, licensing, or project history.
- Do not claim measured resource savings without comparing the same workload and target platform before and after the change.
- Any structure change, feature addition, or architectural decision must update this `AGENTS.md` (or `docs/AGENTS_DECISIONS.md`) in the same change.

## Core decisions and gotchas (index)

Full feature-by-feature rules, historical decisions, and compatibility aliases live in **[`docs/AGENTS_DECISIONS.md`](docs/AGENTS_DECISIONS.md)**. Key invariants to remember on every change:

- **Audio & desktop safety:** Native ambient loops stay Ogg/Vorbis (browser uses M4A); `EmbeddedLoop` pre-opens a standby decoder off the seam path (`src-tauri/src/ambient_audio.rs`). Saved ambient settings never auto-start on launch. Release panic mode stays `unwind`.
- **ResponsivePopup stage contract:** A `popupLayout="stage"` `Content` is only the full-viewport centering wrapper (`responsive-popup.css`); never place `left/top/translate/w-[..]` classes on it (`tests/popupStageContract.test.ts`).
- **Provider scoping:** `DayCycleProvider` stays above Tasks/Habits/Focus (`activeDayId`). `GoalCalendarProvider` is scoped to `GoalCalendarPanel` and `GoalCalendarDayReview` (not global `AppDataProviders`). `CalendarIntegrationProvider` mounts deferred after core boot so Today stays snappy.
- **Sync, alerts & erase safety:** `accountSync` uses path-scoped non-blocking quarantine; Break sessions share the main outbox (`dataStore`). `eraseAllLocalAppData` terminates Firestore, closes all `AlertWebStore` handles (`closeAllAlertWebStores`), closes local IDB, unregisters service workers, and throws if any DB stays blocked.
- **Pure extracted policies:** `src/lib/alerts/web/wakeSchedule.ts`, `src/utils/trayCountdown.ts`, `src/utils/dayRecordCache.ts`, and `src/lib/platform/tauriGlobals.ts` hold isolated logic and the single optional `window.__TAURI__` boundary.
- **Legacy compatibility:** Keep `/goal-calendar` redirect from `/kaalchakra`, `kaalchakraSelection` cache key, legacy `Smile`/`SmilePlus` icons, and `recurringLegacy` task slice until verified cloud migration allows retirement.
- **Licensing & secrets:** Proprietary **All Rights Reserved** (`"license": "UNLICENSED"`). Never commit secrets or hardcode Firebase fallback credentials (`src/lib/firebase.ts` requires `VITE_FIREBASE_*`). Current version is `1.19.40`.
- **Testing & verification limits:** `npm test` runs Node regression tests (not Rust `npm run test:native` or Firestore emulator tests). `npm run lint` runs `tsc --noEmit && eslint src`. Respect `performanceMode`, `unloadInactiveTabs` (10 s), and `prefers-reduced-motion`.
- **Subtask & capture hierarchy:** `[subtask]` bracket syntax inside SmartCapture creates linked child `SegmentTask`s with inherited date and category. Subtask navigation stack in `TaskInspectorDrawer` preserves parent scroll and trigger focus. Adding subtasks in Task Details creates real linked child tasks rather than isolated checklist strings, matching linked child styling (`min-h-[2.75rem]`, `rounded-xl`, `border-border/50`) and surfacing in Focus Now queue pickers.
- **Snappy row exit transitions:** Delete and Move-to-Tomorrow use `useTaskExitTransition` with `170ms` exponential opacity decay + `150ms` grid slot and padding collapse, restoring focus to adjacent surviving siblings without viewport scroll jumps (`{ preventScroll: true }`).
- **Chrome seam & atomic header collapse:** `<AppHeader>` (`h-[56px] md:h-[64px]`) and `.sidebar-header` (`h-[var(--navigation-header-height)]`) stay locked to one vertical seam via synchronous `useLayoutEffect` + `ResizeObserver` updating `--navigation-header-height` on `.connected-navigation`. `resolveHeaderCollapseLayout` (`src/utils/headerLayoutPolicy.ts`) protects full unshrunk route titles on `>= 400px`, uses centered `32px` desktop controls (`44px+` coarse hit boxes via `.touch-target-expand`), and collapses all inline pinned habits atomically into **Pinned habits** when tight.
- **Portaled syntax palette & untracked reminder:** `FloatingSyntaxGuide` portals its expanded sheet onto `document.body` (`z-[10050]`, `data-floating-layer="true"`) using `computeFloatingSyntaxPosition` (`src/utils/floatingSyntaxPosition.ts`) for auto top/bottom flipping and `8px` viewport clamping. `UntrackedTimeReminder` portals its card onto `document.body` unconditionally at `z-[10020]` (`data-floating-layer="true"`, `pointer-events-auto`) so it remains visible across all routes and above open drawers/dialogs and Immersion (`z-[10010]`), yielding only to `AssignUntrackedModal` (`z-[10030]`/`z-[10031]`). `WorkspaceBackgroundHosts` always mounts `UntrackedTimeReminder` so `Alt+S` manual allocation works even when passive reminders are disabled.
- **Manual-only Desktop CI/CD:** `.github/workflows/discover.yml`, `release.yml`, and `verify-platforms.yml` are gated to `workflow_dispatch` (with `workflow_call` retained on `release.yml`) so pushes never start desktop/Tauri/Rust/Arch/release runs automatically. All jobs use conditional `actions/cache@v4` on `package-lock.json` (avoiding `setup-node` `cache: npm` failures before `ci-install.mjs`), reconcile root-only lockfile drift via `version-sync.mjs --sync-lockfiles`, verify Arch packaging in `release.yml` preflight, and enforce reproducible `npm ci` installs.
- **Auto-Heal CI (`package-lock.json` + conditional `Cargo.lock`):** `.github/workflows/auto-heal.yml` runs on branch pushes (skipping bot commits and `[skip ci]`), installs Rust only when `src-tauri/Cargo.lock` is missing or `Cargo.toml`/`Cargo.lock` changed, runs `scripts/auto-heal.mjs` (passing `--skip-cargo` on web-only pushes) to repair version/Arch/npm/`Cargo.lock` drift without compiling, commits allow-listed files with `[skip ci]` (PR fallback when protected), and emits advisory warnings if `CHANGELOG.md` lacks notes for the current version. `scripts/install-pre-push-hook.mjs` installs an optional local pre-push check.
- **Scrim, backdrop & modal tier invariants:** `src/styles/surfaces.css` defines `--app-scrim-bg` (`rgb(0 0 0 / .30)`), `--app-subtask-fill` (`0.65` standard / `0.35` clear-surface midpoint), and `--app-surface-alpha`-matched `.overdue-tasks-card`. Stage popups (`[data-responsive-popup-layout="stage"]`) and `data-popup-frame` full-viewport dialog wrappers (including the mobile drawer in `AppSidebar.tsx`) stay excluded from opaque dialog fill rules (`tests/popupStageContract.test.ts`). `AssignUntrackedModal` renders unconditionally at `z-[10030]`/`z-[10031]` and `useContextualDialog` passes `{ visibilityProperty: true }` to `checkVisibility` so hidden anchors fall back cleanly to viewport centering.
- **Tasks List quick add & Inbox repeating tasks:** Tasks List replaces its inline capture bar with a compact **Add task** button that opens `GlobalQuickAddModal` seeded to the active view's day (`handleOpenQuickAdd` resets stale `quickAddDateId` on global opens). Standing unscheduled (`inbox`) root tasks preserve `recurrence`, appear in **All → Unscheduled · Plan later** and **Recurring → Waiting for start date**, never project fake overdue dates, and anchor cleanly to their chosen start date when promoted (`tests/inboxRecurrence.test.ts`).
- **Engineering foundations & parallel verification:** Root `.gitattributes` pins LF line endings across packaging, scripts, workflows, and source files, and `scripts/arch-pkgbuild.mjs --check` normalizes CRLF/LF before comparing (naming the exact mismatched file) so Windows checkouts never trigger false version drift. `src/lib/layerRegistry.ts` (`APP_LAYERS`) defines the canonical floating-layer z-index ladder; `src/lib/safeJson.ts` provides non-throwing typed JSON/storage helpers; `src/lib/diagnostics.ts` tracks non-PII legacy path counters (`reportLegacyUsage`) separately from the 50-entry error ring buffer; `src/utils/optimisticRollback.ts` centralizes version-stamped single/family rollbacks (used by `focusSessionRollback.ts`); and `src/WorkspaceApp.tsx` wraps retained route updates in `startTransition` with `shouldPrefetchRoutes` (`src/lib/routePreload.ts`). `scripts/test.mjs` runs isolated Node tests with bounded parallelism and CLI substring filters (`node scripts/test.mjs <filter>`), alongside Happy DOM + React 18 integration tests (`tests/domOverlayAndFloating.test.ts`).




