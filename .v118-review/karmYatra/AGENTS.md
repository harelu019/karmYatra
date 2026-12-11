# Agent and contributor guide

This file is the canonical project guide. Read it before changing code. Keep tool-specific files as short pointers to this document.

## Project overview

karmyatra. is an offline-first personal productivity and reflection workspace for planning, tasks, focus sessions, habits, goals, promises, and day reviews. The same React application runs in a browser/PWA and inside a Tauri 2 desktop shell. The stack is React 18, TypeScript 6, Vite 6, Tailwind CSS 4, Rust, IndexedDB, and optional Firebase Authentication/Firestore synchronization.

## Architecture map

- `src/main.tsx` installs web/PWA startup and update handling, then mounts `src/App.tsx`.
- `src/App.tsx` owns theme, authentication, settings, startup readiness, and the top-level error boundary. It lazy-loads `src/WorkspaceApp.tsx` after authentication.
- `src/WorkspaceApp.tsx` owns the route switch, shared focus timer, persistent data providers, global controls, and retained-screen policy. Screens are lazy-loaded from `src/pages/`.
- `src/components/AppDataProviders.tsx` keeps shared task, focus-session, category, goal, day-cycle, reflection, and calendar subscriptions above page navigation. Feature components should use these providers/hooks instead of opening duplicate subscriptions.
- Domain hooks in `src/hooks/` own shared React state and operations. UI components should call the hook/API rather than reaching around the storage boundary.
- `src/lib/dataStore.ts` is the application data boundary. Device workspaces use IndexedDB-backed local storage; signed-in account workspaces use Firestore with local snapshots, queued/replayed writes, and network recovery. `src/lib/storage/` contains local database and device-state adapters; `src/lib/accountSync.ts` owns account synchronization.
- `src/lib/wallClockStore.ts` backs `useWallClock`. It keeps one shared timer per resolution, and its reads never change state during render. Changing a clock during render caused React error #185 ("Maximum update depth exceeded"). Keep it pure.
- `src/components/ui/responsive-popup.tsx` is the shared popup shell (Radix Dialog). It portals to the body, keeps the header and footer fixed while only the body scrolls, and chooses sheet, full screen, centred dialog, or side drawer from `src/utils/popupLayout.ts`. Use it for new popups. Columns depend on screen width.
- `src/utils/floatingLayer.ts`: floating layers such as the syntax guide render in a portal and carry `data-floating-layer`. Radix dialogs ignore interactions inside them. `FloatingSyntaxGuide` positions itself from its input.
- `src/utils/dayRating.ts` turns a saved day rating into its label. Use it for every day-rating display.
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

Desktop builds need Rust 1.90 or newer and the platform prerequisites listed in `README.md` and `.github/workflows/verify-platforms.yml`. The CI matrix builds Windows, macOS, and Linux; local tests only cover the host platform.

## Conventions

- Keep domain logic in `src/lib/` or focused hooks, and keep rendering in components/pages. Follow the closest existing pattern before adding an abstraction.
- Keep one clear owner for shared timers, subscriptions, and native services. Clean up subscriptions, timers, workers, and event listeners when their owner unmounts.
- Keep local/offline writes durable before reporting success. Account sync must remain scoped to the active user and recover safely from transient network errors.
- Preserve browser and Tauri behavior when changing shared code. Use `src/lib/platform/` or existing runtime adapters for platform-specific behavior.
- Add concise, easy-English comments to new or changed code where intent, lifecycle, edge cases, or a non-obvious decision would otherwise be unclear. Prefer explaining why. Document public APIs with useful parameter, return, and side-effect details.
- Name tests after the behavior they protect. Add policy tests for pure rules and native tests for Rust decoding/commands. A frontend test does not cover Rust code unless it invokes or mirrors the native behavior explicitly.
- Keep formatting and imports consistent with neighboring files. Do not add a dependency to solve a problem already handled by the stack.
- Treat `package-lock.json` and `src-tauri/Cargo.lock` as generated lockfiles. npm is the canonical install and CI package manager; keep the secondary `bun.lock` synchronized only if Bun support is intentionally maintained.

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
- Global `W` navigates directly to `/tasks?view=today`, expands Today's `pending` section if collapsed, and focuses the topmost visible task (`schedule:week` defaults to `Shift+W` in layout version `4`). Do not re-assign bare `W` to a workspace-wide command without resolving this scope.
- `Shift` bulk selection operates identically on Today (`/`) and Tasks List (`/tasks`): a clean `Shift` tap on a focused `[data-task-open]` toggles selection, `Shift+ArrowUp`/`ArrowDown` inverts crossed root rows via `invertTaskSelectionStep` so overshoot reverses back to the anchor, drag reordering and `PowerballActionIsland` pause while `selecting` is active, and page keyboard/selection listeners must ignore inactive cached tabs (`[inert], [data-route-inactive]`).
- Focused `[data-task-open]` rows expand linked/checklist subtasks by default (`TaskRowBody`), open `TaskInspectorDrawer` on clean `ArrowRight` (and close it when `ArrowRight` is pressed again outside text inputs/sub-dialogs, suppressing bare `Enter` to open), and enter shared `ArrowLeft` subtask reassignment mode (`useSubtaskPick` across Today `/` and Tasks `/tasks`, where `↑`/`↓` skip child subtasks and `Esc` or re-pressing `ArrowLeft` cancels) or immediately un-nest focused subtasks via `unnestAndReorderTask`. `Alt+ArrowUp`/`Alt+ArrowDown` reorders root tasks or sibling subtasks (`reorderSubtasks`) with automatic scroll-into-view.
- `EndDayModal` keeps all hooks unconditional above early returns, renders Day Closure sections sequentially in the user's configured `settings.dayReviewSections` order, and places the compact Goal Calendar (`KaalchakraExperience` / `ContinuousCalendar`) and its `GoalOverview` + `Events & reflection` aside side-by-side in two columns on desktop without inline square event labels.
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
- `bun.lock` has no CI or documented install path. npm remains canonical; decide whether Bun is intentionally supported before removing its lockfile.
- Day ratings: `summarySnapshot.rating` is stored on a 0–5 scale and `summarySnapshot.ratingScale` keeps the journal's star count (3 or 5). Always display through `dayRatingLabel`. Snapshots saved before `ratingScale` existed are shown on the 0–5 scale.
- Quick island priority and category edits (`usePowerballTaskActions`) pass the `'occurrence'` scope, so they change only the occurrence on that row, as task details does by default. Series-wide changes stay in task details.
- Daily habit streaks: an unfinished today is still open. It neither ends the current streak nor counts as the last break (`getHabitStreakStats`).
- The alert panel (`AlarmPanel`, `z-[45]`) sits below dialogs (`z-50` and above). While any dialog is open (`useHasOpenDialog`), a small count pill shows the active reminders. Tapping it raises the panel above the dialog until that dialog closes.
- Day navigation is one pair of keys, `day:previous` (←) and `day:next` (→), shared by Schedule, Daily blocks and the Task List, plus `day:today` (T). Keyboard layout version 5 moved old custom keys to these ids. Bump the version for any future id change.
- Day closure (`EndDayModal`) is sequential and row-wise only, in the order the person configured. Do not add column layouts to it. The goal calendar and its aside count as one row-wise block, so they are not separate columns.
- The analytics drawer in `LoopHabitTracker` uses `ResponsivePopup` (drawer layout). Its content is still the Stage 3 redesign target.
- Habit analytics: the pure rules live in `src/utils/habitAnalytics.ts` (completion, weekday strength, 12-week heatmap, numeric totals). `components/habits/HabitAnalyticsPanel.tsx` renders them in the drawer, one column on phones. Add new analytics to the utils file with tests, not to the component.
- Manual habit order: `sortOrder` on each habit (set by drag or Alt+↑/↓ in the tracker, saved by `reorderHabits`). Any normaliser that rebuilds a habit must keep `sortOrder`, or the order is lost. The pure rules are in `src/utils/habitOrder.ts`.
- Also on `ResponsivePopup`: the habit editor, the weekly check-in, the promise editor, the goal editor, the segment editor, the today journal, habit tracking, the badge trophy overlay, `WeeklyReviewModal` (two columns on wide screens, `size="xl"`), and `ReviewHistoryModal`. Every custom popup now uses the shell. Radix dialogs (for example `FocusTaskPicker`, `PINModal`, `CaptureDialog`) are still on their own sizing and are the next candidates.
