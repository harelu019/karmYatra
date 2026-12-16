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

Run from the repository root with Node.js 22 and npm:

| Purpose | Command |
| --- | --- |
| Install exactly from the npm lockfile | `npm ci` |
| Web development server | `npm run dev` |
| Tauri development app | `npm run tauri:dev` |
| TypeScript validation | `npm run typecheck` |
| Compatibility lint command (currently TypeScript validation only) | `npm run lint` |
| Frontend regression tests | `npm test` |
| Rust/Tauri native tests | `npm run test:native` |
| Web/PWA production build | `npm run build` |
| Tauri-compatible frontend build | `npm run build:tauri` |
| Desktop bundle for the current OS | `npm run tauri:build` |

Desktop builds need Rust 1.90 or newer and the platform prerequisites listed in `README.md` and `.github/workflows/verify-platforms.yml`. The CI matrix builds Windows and Linux (Debian/AppImage plus Arch `PKGBUILD`/`.SRCINFO` validation); local tests only cover the host platform.

## Conventions

- Keep domain logic in `src/lib/` or focused hooks, and keep rendering in components/pages. Follow the closest existing pattern before adding an abstraction.
- Keep one clear owner for shared timers, subscriptions, and native services. Clean up subscriptions, timers, workers, and event listeners when their owner unmounts.
- Keep local/offline writes durable before reporting success. Account sync must remain scoped to the active user and recover safely from transient network errors.
- Preserve browser and Tauri behavior when changing shared code. Use `src/lib/platform/` or existing runtime adapters for platform-specific behavior.
- Add concise, easy-English comments to new or changed code where intent, lifecycle, edge cases, or a non-obvious decision would otherwise be unclear. Prefer explaining why. Document public APIs with useful parameter, return, and side-effect details.
- Name tests after the behavior they protect. Add policy tests for pure rules and native tests for Rust decoding/commands. A frontend test does not cover Rust code unless it invokes or mirrors the native behavior explicitly.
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
- Any structure change, feature addition, or architectural decision must update this `AGENTS.md` in the same change.

## Decisions and gotchas

- Native ambient loops must remain Ogg/Vorbis because the Tauri Rodio build enables the `vorbis` decoder. Browser playback uses the M4A files. `tests/ambientAudio.test.ts` checks that these platform assets and decoder features stay aligned.
- Saved ambient sound settings must not start audio during app launch. Playback requires a user action in the current run; this prevents a persisted mix from recreating a launch crash loop.
- Today and Tasks share `TaskRowBody`; pass `todayPriority` from the Today item so both top-of-day cues and assigned P1/P2/P3 badges remain visible in their respective views.
- The All tasks quick filters include one toggle for any explicitly assigned P1/P2/P3 priority. Keep this distinct from the day-specific top-priority marker.
- Settings use a 7-tab taxonomy (`appearance`, `dayRhythm`, `focusSound`, `tasksPlanner`, `notifications`, `controlsIntegrations`, `accountData`). Category deletion permanently removes a category while safely reassigning orphaned references to uncategorized.
- Focus Stats is read-only analytics and export; Schedule owns adding, editing, deleting focus/break logs, manual logging during any hours (including sleep hours), and clicking waking-hour/deleted-session untracked segments (`RecordedTimeLane` / `RecordedUntrackedRail`).
- Night-before next-day priorities save onto tomorrow's `DayRecord.topPriorities` (`setTopPrioritiesForDate`), are always surfaced in `ClosedDaySummaryCard`, and can be toggled/ordered inside `EndDayModal` via `DAY_REVIEW_SECTIONS.tomorrowPriorities`; both `StartDayCard` and `StartDayModal` pre-fill from them and `settings.prioritizeTopTasksOnTop` (`true` by default) performs a one-time promotion to the top via `planPriorityPromotionOrder` when a task is marked as priority so subsequent manual drags remain unrestricted.
- Tasks bulk editing uses the full-width bottom dock (`TaskBulkDrawer`, portaled into `.lumina-app-frame` and toggled with `tasks:bulkEdit`, default `B`). Tasks primary sub-tabs show `All`, `Today`, and `Grid` directly alongside a 4th `MoreVertical` (`⋮`) overflow menu (`Tomorrow`, `Upcoming`, `Overdue`, `Recurring`, `History`, `Trash`) marked `data-keyboard-tab-skip` so `tab:next`/`tab:previous` cycles only the 3 visible tabs. Smart Tasks search (`src/utils/taskSearchQuery.ts`) combines priority (`high`/`med`/`low`, `priority`/`top`, `!1`..`!3`), combined or scoped duration vs logged focus (`~50m>`, `~50m~>`, `~50m.>`), `#category`, `@overdue`/`@timed`/`@untimed`, shared `parseDateToken` `@date` shorthands (`@today`, `@tmrw`, `@yesterday`, `@mon`, `@25dec`, `@dd-mm-yy`, `@YYYY-MM-DD`, `@later`/`@someday`/`@backlog`), and `FloatingSyntaxGuide` palettes on both search and capture inputs (hiding once input length exceeds 5 characters).
- Unified XY Powerball drag (`useTaskReorderGesture` `mode: 'powerball'` + `taskPowerballDrag.ts` + bottom-floating `PowerballActionIsland`) operates across Today and Tasks tabs with a center-expanding seam drop line (`data-powerball-gap` without shifting rows), lossless `parentTaskId` subtask nesting/slide-out (`nestTaskAsSubtask` / `unnestAndReorderTask` + `TaskRowBody` expandable Subtasks drawer), `Alt` keyboard reorder auto-scrolling (`pendingKeyboardScroll`), and atomic `Mod+Z`/`Mod+Shift+Z` undo/redo parity (`TaskUndoSideEffect` syncing `DayRecord.topPriorities`). `PowerballActionIsland` orders `Priority`, `Category` (left, with `1150ms` close linger), `Tomorrow` (center), `Drop`, and `Focus` (right, reflecting active focus `Pause`/`Resume` state).
- Before Start Day (`isNotStartedView`), `HomePage` hides `YesterdayReflectionBanner` and the active task workspace in favor of the interactive `StartDayCard` (keeping the metrics bar and right sidebar), which includes a collapsible last-brief preview and expands into `PastJournalsModal` via `useReflections()`. `TodayJournalModal` auto-saves via debouncing and flushes on close/pagehide without a manual save button, while historical drilldown (`DayDrilldownModal`) keeps explicit edit/save controls.
- The AI Coaching Prompt Studio adds selected day-start priorities to item-level task exports. Keep the saved closure completion count separate from current task state, and label estimates, manually entered actuals, and Focus-attributed time distinctly; do not infer unrecorded work.
- Global `W` navigates directly to `/tasks?view=today`, expands Today's `pending` section if collapsed, and focuses the topmost visible task (`schedule:week` defaults to `Shift+W` in layout version `5`). Do not re-assign bare `W` to a workspace-wide command without resolving this scope.
- `day:previous`, `day:next`, and `day:today` are shared date-navigation actions for Schedule and Daily Blocks; the Tasks date view also uses previous/next. Keyboard layout version `5` migrates the former Schedule and Daily Blocks bindings while preserving custom keys.
- `useWallClock` snapshots are bucketed in `src/lib/wallClockStore.ts`; reads within the same time bucket must return the same value and must not update shared state during render.
- Assign Untracked Time records the interval to one target at a time. Time-based habits receive focus-time attribution only; explicit goal time is persisted on focus sessions as `goalId`/`goalTitle`, and goal totals count only those linked focus-phase sessions.
- The Focus queue picker should restore the exact pre-open focus target on close. Its Task/Habit/Goal list supports roving arrow navigation, Enter/Space selection, Shift+Arrow range selection for tasks, and Left/Right entity switching; task date buckets stay independent.
- Before Start Day, keep a prior closed-day summary visible until the next activity day's configured start time. Start Today requires at least one priority; Skip Priorities is the explicit empty-priority path, and day start is confirmed.
- Day closure snapshots store ratings normalized to 0–5 and preserve the original journal scale in `ratingScale`. Use `dayRatingLabel` for snapshot labels and keep legacy snapshots without a scale on their original 0–5 display.
- Habit Tracker manual `sortOrder` overrides the day-plan ordering; keep it through normalization and persistence. `resetHabitOrder` must clear manual order from the library, current-day copies, and templates in one persisted update. Habit analytics use only recorded data; zero-value trend bars must stay visibly distinct from non-zero data. Legacy `Smile` / `SmilePlus` icon names map to the refined colored picker icons.
- Daily habit streaks treat an unfinished current day as still open: it must not reset the current streak or become `lastBrokenDate` until that day has passed. Weekly-frequency streaks use the same open-week rule.
- `ResponsivePopup.Content` supports mobile sheets, full-screen details, centered desktop dialogs, and full-height desktop drawers through `popupLayout`; requested `popupColumns` are reduced to fit the viewport. A `stage` content element is the full-viewport centering wrapper, so place its bounded visual panel in a child instead of centering the stage itself. Floating layers marked `data-floating-layer` must not dismiss a dialog when focused or clicked.
- A `popupLayout="stage"` `Content` is only the full-viewport centering wrapper (`responsive-popup.css`). Never put `left/top/translate/w-[..]` classes on it (Tailwind v4 `translate` is not reset by the stage rule, which pushed the Focus queue picker off-screen); size the visual panel in a child. `tests/popupStageContract.test.ts` enforces this.
- Active reminders stay below modal dialogs by default. `AlarmPanel` shows a count control while a dialog is open; only an explicit click raises the reminder panel, and it returns below the dialog when the modal closes.
- `Shift` bulk selection operates identically on Today (`/`) and Tasks List (`/tasks`): a clean `Shift` tap on a focused `[data-task-open]` toggles selection, `Shift+ArrowUp`/`ArrowDown` inverts crossed root rows via `invertTaskSelectionStep` so overshoot reverses back to the anchor, drag reordering and `PowerballActionIsland` pause while `selecting` is active, and page keyboard/selection listeners must ignore inactive cached tabs (`[inert], [data-route-inactive]`).
- Focused `[data-task-open]` rows expand linked/checklist subtasks by default (`TaskRowBody`), open `TaskInspectorDrawer` on clean `ArrowRight` (and close it when `ArrowRight` is pressed again outside text inputs/sub-dialogs, suppressing bare `Enter` to open), and enter shared `ArrowLeft` subtask reassignment mode (`useSubtaskPick` across Today `/` and Tasks `/tasks`, where `↑`/`↓` skip child subtasks and `Esc` or re-pressing `ArrowLeft` cancels) or immediately un-nest focused subtasks via `unnestAndReorderTask`. `Alt+ArrowUp`/`Alt+ArrowDown` reorders root tasks or sibling subtasks (`reorderSubtasks`) with automatic scroll-into-view.
- `EndDayModal` keeps all hooks unconditional above early returns, renders Day Closure sections sequentially in the user's configured `settings.dayReviewSections` order, and places the compact Goal Calendar (`GoalCalendarExperience` / `ContinuousCalendar`) and its `GoalOverview` + `Events & reflection` aside side-by-side in two columns on desktop without inline square event labels. The `/goal-calendar` route redirects the former `/kaalchakra` bookmark; retain legacy goal metadata fields, ritual discriminator, cache key, and shortcut binding as compatibility aliases when evolving this feature. All 11 `DayReviewSection` cards default to collapsed with live header summaries (`src/utils/dayClosurePresentation.ts`), Sky/Amber/Rose/Emerald triage washes, `useSmoothCompletion` + `useFlipList` reflow, and translucent glass (`html[data-translucent-popups]`) + Neumorphic hooks.
- `EndDayModal`, `TodayJournalModal`, `home.tsx` preview, and `DayDrilldownModal` share unified live journal state and safety guards (`useUnifiedJournal` + `src/lib/journalSafety.ts` + `JournalRecoveryToolbar`): rapid edits coalesce cleanly, large/full clears hold automatic saves behind a recovery prompt until restored (`Undo`/`Redo` or persistent `lumina:${uid}:journal-history:${dateId}` snapshot ring buffer) or explicitly confirmed, and `endDayDraft:${dateId}` stores task triage decisions only so Day Closure and Today's Journal stay synchronized without conflicts.
- Native audio starts on its worker thread and must report recoverable decoder/device failures to the UI. Release panic mode is `unwind` so the worker can catch and recover from a panic; do not switch it to `abort` without redesigning recovery.
- `performanceMode` means visual low-resource mode and defaults to on. It is per-device and controls visual effects and optional idle preloading.
- `unloadInactiveTabs` is a separate per-device setting, on by default. It unmounts inactive workspace routes after exactly 10 seconds; shared providers remain mounted, but state held only inside the unloaded page is reset. Do not silently change this retention interval or promise preservation of page-local drafts.
- Motion must respect the app setting and operating-system reduced-motion preference; keep transitions limited to cheap opacity/transform changes.
- `npm test` does not execute Rust tests. CI must keep `npm run test:native` on the desktop matrix so decoder and native lifecycle regressions are exercised on supported operating systems.
- Automated tests validate the audio decoder and route-retention policy, but CI has no physical audio device and does not measure user-visible RAM savings. Follow `docs/RELEASE_VALIDATION.md` on target systems before making release claims.
- `npm run lint` currently aliases `tsc --noEmit`; there is no separate ESLint command configured.
- The previous resource optimization playbook contains historical measurements and proposed plans. Treat current source and `docs/ARCHITECTURE.md` as authoritative.
- The repository has no selected license yet. Do not add an MIT badge or infer a license; the maintainer must choose one before public reuse is authorized.
- `.env.example` contains blank Firebase web configuration fields. `VITE_` values are client-visible configuration, not server secrets. Never commit service account files, private keys, OAuth client-secret JSON, or production `.env` files.
- `.pwa-config-11148.ts` was an unused tracked copy of a temporary config created by `tests/pwaManifest.test.ts`; it is removed as stale test output. The test itself creates and cleans a process-specific temporary file.
- `metadata.json` is not referenced by the Vite app or CI. It appears to describe a separate AI Studio host integration; confirm that host's needs before deleting it.
- `bun.lock` was removed because its presence caused GitHub Actions (`tauri-apps/tauri-action`) to falsely auto-detect Bun and execute `bun tauri build` on runners without Bun. npm is the sole canonical package manager, and `release.yml` explicitly sets `tauriScript: npx tauri`.
- `settings.allowUnlinkedFocus` defaults to `false` under Focus & Sound → Goals & Session Controls. When `false`, starting/resuming focus requires a linked task, habit, or goal, and completing/dropping/removing the last queued task pauses the timer and prompts the Focus queue picker (`planActiveTaskUnavailable` / `pauseUnlinkedFocusIfDisallowed`). When `true`, unattached focus runs and attributes strictly under Uncategorized (`categoryId: null`, `subject: null`) without inheriting `defaultSubject`.
- Signed Tauri v2 desktop updates (`DesktopUpdaterContext` + `DesktopUpdateModal` + `.github/workflows/release.yml` + `src-tauri/tauri.release.conf.json`) check GitHub Releases `latest.json`, pause any running focus timer and flush `saveDesktopWorkspaceSnapshot` before install/relaunch, and skip plugin initialization in unsigned dev/PR builds when neither `TAURI_UPDATER_PUBKEY` nor `plugins.updater.pubkey` is configured. `src-tauri/build.rs` emits `cargo:rerun-if-env-changed=TAURI_UPDATER_PUBKEY`, and `release.yml` preflight runs `scripts/verify-release-signing.mjs` (`scripts/releaseSigningCheck.mjs`) to verify the private key, password, and public key ID match before creating a release or building installers.
- `DayCycleProvider` stays mounted above Tasks, Habits, and Focus in `AppDataProviders.tsx`, exposing sticky `activeDayId` (`selectActiveOpenDay` / `resolveStickyActiveDayId` in `src/utils/dayLifecycle.ts`) so unclosed open days stay active across Today, Tasks, Habits, and Focus even past midnight or `dayBoundaryHour` until closed. `resolveHomeDayPresentation` pins `displayDateId` across metrics, `ClosedDaySummaryCard`, `DayDrilldownModal`, `TodayChallengesPanel`, `TodayJournalModal`, and block habits: closed summaries are read-only with `Reopen Day` and an overnight `Start New Day Early` unlock, while pre-start days allow planning Challenges and Journal notes while locking challenge outcomes and block habit checkoffs.
- `clampFloatingPosition` (`src/utils/viewportPosition.ts`) clamps bottom-right anchored offsets (`fixed bottom-5 right-5`) in negative X/Y viewport space (`[-maxX, maxX]`, `[-maxY, maxY]`) rather than forcing `y >= 0`. `GlobalFloatingTimer` measures container dimensions, defers `setPointerCapture` until past click threshold, supports dragging anywhere non-interactive on `FocusTimerPill`, and re-clamps on resize/collapse/expand. Both `GlobalFloatingTimer` and the standalone `public/focus-overlay.html` desktop micro-window share a compact single-row capsule + hamburger popover UX; the desktop overlay calls `set_focus_overlay_expanded` to expand/collapse the transparent window vertically while keeping the resting capsule coordinates anchored.
- `SettingDefinition.desktopOnly` (`src/types/settings.ts` + `src/lib/settingsRegistry.ts`) marks the `Desktop App & System Tray` settings so `src/pages/settings.tsx` omits them completely (in both tabs and search) on Web/PWA builds. When running inside Tauri (`isDesktopApp()`), `DesktopUpdatesRow` renders live check, download, install, and restart controls in both **Controls & Integrations → Desktop App & System Tray** and **Account, Data & About**.
- `scripts/ensure-native-deps.mjs` repairs missing platform-specific optional native binaries (such as `@rollup/rollup-win32-x64-msvc` when `npm ci` runs on Windows against a Linux-generated lockfile), `scripts/test-native.mjs` passes `--locked` to `cargo test` only when `src-tauri/Cargo.lock` exists, and `scripts/arch-pkgbuild.mjs` keeps `packaging/arch/PKGBUILD` and `.SRCINFO` synchronized with `package.json`.


