# Changelog

All notable changes to **karmyatra.** are recorded in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and uses [Semantic Versioning](https://semver.org/).

Desktop releases automatically pull the matching version section from this file into GitHub Releases and the in-app update dialog.

## [Unreleased]

## [1.19.43] - 2027-01-02

### Added
- **Repeating subtask template inheritance & scoped editing**: linked subtasks now inherit their parent's repeat schedule live, mirror active template subtasks onto future and saved occurrences, promote active direct children when converting a parent to repeat or anchoring an Inbox repeating task, and prompt **This day only / This and future / All occurrences** when adding, editing, reordering, or deleting repeating subtasks (`SubtaskScopeDialog`).
- **Modular completion controls (`CompletionControls`)**: extracted reusable `<CompletionCheckbox />` and `<CompletionTitle />` components shared across Today, Tasks List, Subtasks, Boards (Eisenhower & Kanban), Schedule, Current Block habits, and Habit Tracking modals so completion and hover interactions remain consistent and maintainable.
- **Strict repeating-subtask regression suites**: added transactional `fake-indexeddb` command tests (`tests/repeatingSubtaskCommands.test.ts`), lifecycle tests (`tests/repeatingSubtaskLifecycle.test.ts`), inheritance tests (`tests/repeatingSubtaskInheritance.test.ts`), and isolated Happy DOM dialog tests (`tests/subtaskScopeDialog.test.ts`), plus updated UI contract checks (`tests/workspaceUiContracts.test.ts`).

### Changed
- **Soothing continuous completion motion**: checkboxes smoothly fill emerald with a drawn SVG tick alongside confetti and chime, titles sweep a left-to-right center strike over `560ms` with no instant `line-through` snap, rows fade via GPU-cheap `opacity` (removing `filter: opacity()`), and completed tasks pause gently (`COMPLETION_SETTLE_MS = 1600`) before moving down to the bottom completed section.
- **Wider Today main column (`72:28`)**: adjusted Today's desktop split from `65:35` (`minmax(320px,35fr)`) to `72:28` (`minmax(280px,28fr)`) so the task workspace breathes naturally without Current Block, Journal, or Focus Notes crowding the layout.

### Fixed
- **Unified parent & subtask hover underline**: both parent tasks and subtasks now smoothly tint purplish (`hsl(var(--primary))`) and draw a left-to-right bottom underline wipe on hover/focus-visible using dual CSS gradients, removing the inconsistent dark instant underline on parent tasks.
- **Repeating subtask transactional & split bugs**: fixed reads-after-writes ordering in `commitRepeatingSubtaskAdd` and `commitRepeatingSubtaskReorder`, prevented duplicate `recsub_*` projections during future-scope template splits in `commitRepeatingSubtaskEdit`, materialized parent occurrences before occurrence-scope reorders, and guarded legacy non-template children during mirroring.

## [1.19.42] - 2026-12-31

### Added
- **Unconditional Day Closure revert manifest**: closing a day now records a chunked `closureRevert` manifest (task field snapshots, introduced keys, materialized occurrences, and pre-closure tomorrow priorities) so **Reopen Day** restores the exact pre-closure workspace state (`src/lib/dayClosureRevert.ts`).
- **Drag-and-reorder Today summary metrics**: all 7 summary metric cards (`Estimate`, `Time Left`, `Focus`, `Break`, `Done`, `Untracked`, `Day Spent`) now support smooth pointer dragging (with 6px mouse threshold, 220ms touch press-and-hold, edge auto-scroll, FLIP sibling transitions, and `Alt+ArrowLeft`/`Alt+ArrowRight` keyboard reordering) with automatic local/cloud persistence (`todayMetricsOrder`).
- **Collapsible sidebar `Work` and `Progress` groups**: matched the `Review` subgroup's smooth `<CssCollapse>` expand/collapse pattern for both `Work` and `Progress` with independent persisted state, `aria-expanded`/`aria-controls` wiring, collapsed active indicator dots, and collapse-aware active marker hiding.

### Fixed
- **Day Closure recurring subtask duplication**: replacing a recurring parent (`Use carried task`) now suppresses tomorrow's recurring child occurrences (including completed-today siblings) so they never appear as orphaned standalone cards, while preserving **Keep both** families and standalone single-child carries.
- **Day Closure bento layout & 12h/24h best hour**: switched `.day-review-bento` from unbalanced CSS multi-column masonry to responsive CSS Grid where parent cards with subtasks span the full row with an internal 1/2-column subtask grid, and formatted peak-sprint best focus hour according to `settings.timeFormat`.
- **Untracked time reminder in Immersion / Zen**: kept the reminder clock ticking during Immersion/Zen mode and rendered a compact single-row reminder card above the dimmed layer so elapsed time remains live and actionable.
- **Time Left midnight rollover & DST safety**: replaced raw `86_400_000` ms midnight rollover in `src/utils/dayWindow.ts` with calendar-day `date.setDate(date.getDate() + 1)` and clarified **Time Left** until day end vs. reset boundary.
- **Tasks List `Tomorrow` navigation**: promoted **Tomorrow** directly after **Today** inside the primary Tasks List navigation bar instead of hiding it inside the overflow menu.
- **`AssignUntrackedModal` initial focus**: prevented Radix autofocus from jumping into the `<input type="time">` box in `existing` mode so modal keyboard shortcuts work immediately.
- **Today's focus notes & desktop column split**: clamped focus session note and reflection previews to 2 lines with ellipsis, kept the session count badge on one line, and switched the Today desktop layout to a proportional `~65/35` split (`xl:grid-cols-[minmax(0,65fr)_minmax(320px,35fr)]`).

## [1.19.40] - 2026-12-30

### Added
- **Standing unscheduled (Inbox) repeating tasks**: root Inbox tasks now preserve their repeat rule instead of silently stripping it, stay out of overdue queues and calendar projections until anchored to a start date, appear in both **All → Unscheduled · Plan later** and **Recurring → Waiting for start date**, and promote cleanly to dated recurring series with one tap.
- **GitHub version & lockfile auto-healing bot**: added `.github/workflows/auto-heal.yml`, `scripts/auto-heal.mjs`, and optional `scripts/install-pre-push-hook.mjs` to detect and deterministically repair version/packaging drift, missing or drifted `package-lock.json`, and (when `Cargo.lock` is missing or `Cargo.toml` changed) `src-tauri/Cargo.lock` without compiling, plus advisory `CHANGELOG.md` release-notes checks, loop guards (`[skip ci]` / bot actor), allow-listed staging, and PR fallback on protected branches.
- **Regression & contract tests**: added tests covering Inbox repeating task persistence and promotion (`tests/inboxRecurrence.test.ts`), repeating subtask nesting and detached occurrence hierarchy (`tests/subtaskRecurrenceHierarchy.test.ts`), stage/full-viewport dialog transparency (`tests/popupStageContract.test.ts`), auto-heal workflow, conditional npm caching, `Cargo.lock` healing, and missing-lockfile guards (`tests/versionSync.test.ts`), global floating-layer stacking, contextual anchor visibility, and dialog/sheet outside-click guards (`tests/contextualDialogVisibility.test.ts`), open-dialog attribute observation (`tests/openDialogStore.test.ts`), Windows CRLF packaging check tolerance (`tests/desktopPackagingAndSettings.test.ts`), layer registry and safe JSON/legacy telemetry (`tests/layerRegistryAndSafeJson.test.ts`), unified optimistic rollback & preload policy (`tests/optimisticRollbackAndPrefetch.test.ts`), Happy DOM + React 18 overlay/portal/observer integration (`tests/domOverlayAndFloating.test.ts`), and surface/scrim/Tasks List quick-add contracts (`tests/workspaceUiContracts.test.ts`).
- **Engineering foundations & shared primitives**: added repository-wide `.gitattributes` pinning LF line endings, canonical stacking registry `src/lib/layerRegistry.ts` (`APP_LAYERS`), non-throwing typed JSON/storage helpers `src/lib/safeJson.ts`, separate non-PII legacy path counters (`reportLegacyUsage`) in `src/lib/diagnostics.ts` (wired to `recurringLegacy` and `/kaalchakra` without removing aliases), and generalized version-stamped rollback helpers `src/utils/optimisticRollback.ts` (reused by `focusSessionRollback.ts`).

### Changed
- **Unified header & sidebar seam (`64px` desktop / `56px` mobile)**: synchronized `.navigation-frame-header`, curved frame corner cutouts, `.sidebar-header`, and `<AppHeader>` to one exact vertical coordinate with live `ResizeObserver` tracking so zoomed displays never leave a dead band above `#workspace-main`.
- **Title-first header rhythm & atomic pinned habits collapse**: protected the active route title from shrinking into fragments (`"T..."`), standardized desktop header controls (`Pinned goals`, `Pinned habits`, inline habit chips, `AlertCenter`, `LateNightNotice`, `PWAInstallButton`, `TodayAgenda`) to sleek centered `32px` targets (`44px+` touch hit boxes via `.touch-target-expand`), compacted mobile `PWAInstallButton` to icon-only below `sm`, and collapsed all inline pinned habits atomically into **Pinned habits** when horizontal room tightens.
- **Manual-only desktop CI & release workflows**: gated `.github/workflows/discover.yml`, `.github/workflows/release.yml`, and `.github/workflows/verify-platforms.yml` to `workflow_dispatch` (keeping `workflow_call` on `release.yml`) so pushes never start desktop/Tauri/Rust/Arch/release runs automatically.
- **Tasks List compact Add task button**: replaced the inline capture bar inside Tasks List with a compact **Add task** button that opens **Quick Task Capture** pre-scheduled to the active view's day (and resets stale dates when opened from global triggers).
- **Subtle 30% scrim & cohesive transparency hierarchy**: introduced shared `--app-scrim-bg` (`rgb(0 0 0 / .30)`) across modals and drawers, added midpoint `--app-subtask-fill` (`0.65` standard / `0.35` transparent mode) for subtasks, and aligned `.overdue-tasks-card` to `--app-surface-alpha`.
- **Parallel filtered test runner & smoother route transitions**: upgraded `scripts/test.mjs` with bounded parallel worker execution and CLI filename filters for much faster isolated test loops; wrapped retained route activation/pruning in React `startTransition` inside `WorkspaceApp.tsx`; and extracted pure `shouldPrefetchRoutes` policy guards in `src/lib/routePreload.ts`.

### Fixed
- **Transparent backdrops on Today's Journal, mobile navigation drawer & stage modals**: excluded `[data-responsive-popup-layout="stage"]` from the global opaque `[role="dialog"]` / `[role="alertdialog"]` fill rule in `src/styles/surfaces.css` and marked the mobile navigation drawer wrapper with `data-popup-frame="true"` so the underlying workspace remains softly visible behind the scrim.
- **Assign Untracked Time modal visibility**: elevated `AssignUntrackedModal` unconditionally to `z-[10030]`/`z-[10031]` above workspace chrome and Immersion mode, passed `{ visibilityProperty: true }` to `checkVisibility` in `useContextualDialog` so hidden reminder anchors fall back cleanly to viewport centering, and added safe CSS fallback values for contextual dimensions.
- **Friendly missing-lockfile guard**: updated `scripts/ci-install.mjs` to print actionable recovery instructions when `package-lock.json` is missing instead of crashing with `ENOENT`.
- **Unclipped capture & search syntax palettes**: portaled `FloatingSyntaxGuide` onto `document.body` (`z-[10050]`, `data-floating-layer="true"`) with auto top/bottom collision flipping, `8px` viewport clamping, RAF scroll/resize tracking, selection-preserving token inserts, capture-phase `Escape` handling, and extra top clearance inside **Quick Task Capture**.
- **Windows `desktop (windows-2022, nsis)` `version:check` false failure**: normalized CRLF/LF line endings in `scripts/arch-pkgbuild.mjs --check` (reporting exact differing file names) and added `.gitattributes` pinning LF so Windows `core.autocrlf` checkouts no longer falsely fail on `PKGBUILD` / `.SRCINFO`.
- **Always-visible floating Untracked Time Reminder & overlay interaction safety**: portaled `UntrackedTimeReminder` unconditionally onto `document.body` at `z-[10020]` (above every page, drawer, modal, and Immersion mode) and removed the `!hasOpenDialog` gate so it stays visible whenever untracked time qualifies; mounted it unconditionally in `WorkspaceBackgroundHosts` so `Alt+S` remains available even with passive reminders disabled; observed `subtree` and state attributes in `useOpenDialog` so retained closed dialogs cannot stick open; added `data-floating-layer="true"` outside-click guards to `Dialog` and `Sheet` so tapping **Assign time** or **Dismiss** never closes underlying overlays; and fixed frame-0 contextual dialog centering (`--contextual-translate`).
- **Silent error & hook hygiene**: replaced empty catch blocks, unguarded JSON reads, and raw listener warnings in `useUntrackedTime`, `useChillTimer`, and `useTasks` templates listener with `safeJson` and `reportNonFatal`, and cleaned up the `dayTasks` `useMemo` dependency array in `src/pages/tasks.tsx`.
- **Recurring subtask nesting hierarchy**: fixed nested repeating occurrences staying top-level in Today while appearing nested inside Task Details by materializing unsaved projected `rec_` parents before linking, atomically purging the child's source slot date on nest, ignoring detached/nested series roots in `taskRecurrence`, and preventing preview rows from shadowing saved or trashed tasks.
- **Tasks List crash (`formatLocalDateId`)**: replaced the nonexistent `formatLocalDateId` import in `RecurringTaskList.tsx` with `toLocalDateId` from `@/utils/localDate`.
- **Keyboard polish & quieter diagnostics**: removed unconditional asymmetric `scrollbar-gutter: stable` from `.responsive-popup-body`, ensured `Escape` exits an open numeric editor inside **Pinned habits** before dismissing the popover, and routed background domain-hook listener/history errors through `reportNonFatal` (`src/lib/diagnostics.ts`).
- **Tests**: added pure unit tests for `headerLayoutPolicy` and `floatingSyntaxPosition`, aligned header button contract assertions in `tests/workspaceUiContracts.test.ts`, and expanded `tests/responsiveness.test.ts` across mobile navigation, Today banners, Tasks capture, Task Details, Focus landscape/Stats/Notes/Break, and workspace page spacing.
- **Mobile-first compactness & landscape phone polish**: made the mobile bottom navigation bar solid opaque (`bg-card`), eliminated doubled vertical gaps on Today (`YesterdayReflectionBanner`, `ForgottenDayBanner`, `TodayChallenges`), widened Tasks inline `SmartCapture` to `100%` below `sm` so syntax chips never overlap controls, compacted `TaskInspectorDrawer` tiles/inputs/rows/footer for small screens, gated `/focus` `overflow-hidden` behind `min-height: 560px` so landscape phones scroll cleanly across Timer, Break, Stats, and Notes, compacted `UntrackedTimeReminder` into a single horizontal bar below `540px` height, prevented `FocusStatsView` KPI cards from crushing/clipping vertically, and tightened mobile-first base spacing across workspace pages while preserving `sm+` desktop layouts.
- **Opaque Overdue/popups, Schedule mobile lane toggle & compact Focus popovers**: defaulted `--app-popup-alpha` to `1` when transparency is off, added a mobile `Planned` / `Recorded` exclusive timeline toggle in Schedule with an unclipped single-row action bar, and compacted Focus/Break alert, ambient mixer (solid `bg-popover`), and notes popovers on small screens with untruncated stacked alert tabs.
- **Compact mobile header pins, Challenges, journals, task rows & Day Closure**: shrank mobile header bell/`...` triggers and Pinned goals/habits rows, tightened `TodayChallengesPanel` and `ChallengeOutcome` controls, scaled `.journal-answer` and Today/Past Journal modals for small screens, reduced mobile task row height/text on Today and Tasks List, and overhauled `EndDayModal` plus all expanded Day Closure sections (`DayReviewSection`, `DayReviewItem`, subtasks, habits, commitments, `TomorrowPrioritiesPicker`, and Goal Calendar spotlight) with no orphan header separators, inline durations, a 2-column bulk triage grid, and compact footer buttons while preserving `sm+` desktop layouts.
- **No reserved sidebar cutout in hamburger mode**: aligned `.connected-navigation` and `#today-agenda` breakpoints to `@media (min-width: 48rem)` matching Tailwind's `md:` rule (preventing font-size/zoom mismatches between `768px` and `48rem`), and had `AppSidebar` sync `data-sidebar-docked` on resize so a hidden sidebar never paints `.navigation-frame-sidebar`, rounded frame corners, or a `232px` left seam.

## [1.19.39] - 2026-12-29

### Added
- **Unified 1-level task/subtask hierarchy**: automatic transactional migration of legacy inline checklists into linked child tasks, live priority/category inheritance, additive `Own + Subtasks sum` estimate mode, and `+ subs` quick-queueing in Focus.
- **Task Details parity & polish**: orphaned subtask `Move out` detach banner, sorted linked subtasks, roving keyboard navigation on estimate mode, `0m` buffer estimate support, `Jump to parent`, child Focus Play/Pause controls, and rolled-up subtask focus history.
- **Ref-counted history leases & diagnostics**: automatic history lease re-acquisition across `useDayCycle` and `useAnalysisReports`, plus privacy-safe non-fatal diagnostics reporting for retry failures.

### Changed
- **Compact Focus & Break utility rows**: merged **Focus alert** and **Break ends** into a single tabbed **Alerts** button/popover, and added container-query responsiveness across Focus, Break, and immersive views so secondary status labels and pill text collapse cleanly to accessible icon-only buttons when horizontal space is tight.
- **Calm unlimited priorities**: removed all `>3` warnings, red styling, banners, toasts, and `/3` denominators across Start Day, Day Closure, and summaries while grouping parent/subtask families consistently.
- **Aligned open-day tracking**: Focus, Break, Day Spent, and Untracked metrics share the actual day start lower bound, keep accruing past expected day-end while a day remains open, and lock permanently once closed.
- **Subtask rows & bulk edits**: dropped subtasks are excluded from active progress denominators, redundant inherited badges inside parent rows are removed, `TaskRowBody` reorder handles are accessible, and `PowerballActionIsland` sub-drawers animate cleanly on exit.

### Fixed
- **CI lockfile drift & preflight reliability**: added offline `package.json` vs `package-lock.json` dependency/override verification inside `version-sync` and a cross-platform `scripts/ci-install.mjs` runner with transient registry retry handling across `verify-platforms.yml` and `release.yml` while keeping deterministic `npm ci` installs.
- **Responsive header, inset warning banner & clean `W`-key focus**: aligned header frame heights (`56px` mobile / `64px` desktop), expanded title-to-controls gutters, moved badges inside safe top offsets, raised compact touch buttons to `40px`, inset the unclosed-day banner as a rounded card, scoped subtask hover underlines strictly to inline text, and removed the extra rectangular focus box around task titles during keyboard navigation.
- **Day Closure focus auto-save & Focus handoff**: allowed running or paused focus sessions to stay active inside Day Closure, auto-saving tracked time atomically on close before clearing the live timer and navigating smoothly to **Focus** with editable Session Notes and Quick Reflection.
- **Strict parent-mirrored subtask recurrence & no spurious `daily` repeats**: mirrored linked child subtasks across projected and materialized recurring parent occurrences, stripped standalone recurrence metadata when nesting, removed read-only-violating subtask repeat editors, isolated `schedule-modal` capture drafts, required explicit cadence units in shorthand tokens (ignoring bare `^1` and subtask `^repeat` tags), and removed implicit `'daily'` fallbacks from series edit dialogs.
- **Data & lifecycle safety**: prevented duplicate or partial checklist migration, excluded dropped tasks from `TodayCockpit` completion denominators, fixed stale state reads in `nestTaskAsSubtask`/`unnestAndReorderTask`/`useFocusSessions.editSession`, added clock-skew clamping to Today duration totals, kept `GlobalShortcuts` observer idle cleanup working, preserved `GettingStartedCard` across Steps 1–3, and prevented wide-span range queries on sparse `useScheduleSegments` requests.
- **Desktop release readiness**: synchronized version `1.19.39` across `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and Arch packaging manifests with verified changelog extraction for desktop releases and the in-app updater.

## [1.19.35] - 2026-12-25

### Added
- **Inline `[subtask]` bracket syntax** in Quick Capture and Smart Capture: create parent tasks and multiple child subtasks in a single flow, inheriting planned date and category with real-time recognized chips and atomic undo.
- **Subtask navigation stack & inspector drilldown**: click any subtask in Task Details to inspect and edit its properties, retaining an exact scroll position and trigger focus when navigating back to the parent task.
- **Automated Discover & Release GitHub Actions workflow** (`discover.yml`): automatically detects newer version bumps on `main`, checks for existing GitHub releases, prevents duplicate builds, and triggers the desktop release workflow seamlessly.
- **Subtask creation in Task Details**: adding subtasks in the task details inspector now creates first-class linked child tasks accessible across Focus task queues and scheduling views.

### Changed
- **Unified subtask row styling**: standardized height, rounded corners, borders, and drag handles across both linked child tasks and checklist items for a cohesive visual structure.
- **Untracked time allocation navigation**: promoted **Break** to a first-class parent navigation tab alongside Task, Habit, and Goal; excluded wishlist goals from active time allocation.
- **Focus task picker subtask visibility**: subtasks now display parent task badges and titles inside the Focus Now queue selector.
- **Desktop Release workflow**: added `workflow_call` support so Discover delegates cleanly to the existing release pipeline while keeping reproducible `npm ci` installs.

### Fixed
- **Snappy Delete & Move-to-Tomorrow row exit animations**: replaced abrupt DOM rebuilds and page scroll jumps with smooth exponential-out opacity decay and slot collapse transitions that preserve viewport scroll position and keyboard focus.
- **Recurring schedule clearing reliability**: resetting a repeating task to "Never" now defaults to converting the entire series to a standard one-time task, preventing phantom reoccurrences.
- **Parent task trash hierarchy**: deleting a parent task with linked children now prompts the user with an explicit cascade-vs-orphan choice, safeguarding subtasks.

## [1.19.32] - 2026-12-24

### Added
- **Enter fullscreen in Zen** per-device setting under **Settings → Focus & Sound → Zen & Break Inspiration** (enabled by default). Zen automatically switches to fullscreen using native desktop fullscreen first (with Web Fullscreen API fallback) and only exits fullscreen when Zen itself turned it on.
- **`Alt+S` (`list:assignUntracked`)** keyboard shortcut to allocate live untracked time directly to the focused task.
- Node-based **`npm run version:sync`** and **`npm run version:check`** utilities to keep manifest and root lockfile versions aligned across platforms.

### Changed
- Upgraded GitHub CI and Desktop Release workflows to **Node.js 24** (`actions/checkout@v6`, `actions/setup-node@v6`) with automatic root-only lockfile drift reconciliation so `cargo test --locked` and npm installs stay reliable across platforms.
- Refined the **Goal Challenge** modal with a more compact, mobile-first layout and softer glassy surfaces.
- Day Closure now saves a snapshot of the focus queue and temporarily clears the live queue (restoring on Reopen Day); starting a new day permanently clears stale previous-day queues.

### Fixed
- Raised the **Untracked time reminder** and **Assign untracked time** modal above Zen / Immersion and the blackout curtain so paused-focus reminders stay visible and interactive, hiding the passive card cleanly while the modal is open and keeping Zen lit behind it.
- Completing an active task now pauses ongoing focus everywhere and pre-selects the next queued task paused for easy resume.
- Closing `TaskInspectorDrawer` with `ArrowRight` preserves both DOM focus and the visible keyboard-focused row highlight on Today and Tasks.
- Improved half-width window hit-testing and layout stability on Linux/Hyprland (WebKitGTK).
- Fixed CI and desktop release failures caused by root `Cargo.lock` and `package-lock.json` version drift.

## [1.19.31] - 2026-12-22

### Added
- **Keep All on Today** bulk action alongside **Carry All to Tomorrow** in Day Closure (`EndDayModal`), preserving recurring `carry-both` resolutions during bulk triage.
- Shared `/` slash-aware `WorkspaceSearchInput` across all priority pickers (`TomorrowPrioritiesPicker`, `StartDayCard`, `StartDayModal`) and both search bars in `AssignUntrackedModal`, supporting title and category filtering without dismissing enclosing modals on `Escape`.

### Changed
- Converted the Day Closure bento grid into adaptive 1/2/3-column CSS masonry with compositor-only hover and collapse-in transitions that honor reduced-motion and performance-mode settings.
- Unified `HabitIcon` defaults onto the active theme primary color (`text-primary`) with clean semantic overrides for completed states and header controls.
- Made the global `W` shortcut context-aware so it focuses the first visible task in place on Today or on the currently open Tasks view/date, with unmistakable focus rings and row washes (`data-keyboard-focused`).
- Removed redundant pending triage badges and duplicate commitment status text in Day Closure cards.

### Fixed
- Fixed `TodayJournalModal` scrolling by pinning the header and footer, enabling smooth internal scroll containment on method/write views, and resetting scroll position when switching views.
- Fixed Day Closure task titles squeezing into narrow columns and updated `StartDayModal` to list only pending, non-deleted tasks inside a `max-h-[90dvh]` container.

## [1.19.21] - 2026-12-18

### Added
- Configurable **Save focus tasks queue** keyboard shortcut (`focus:saveQueue`, defaulting to `Alt+S`) inside the Focus queue modal, with a live `<Kbd>` hint on the Save button and an entry in the shortcut hints chart and practice catalog.
- Native OS system theme detection for desktop (`get_system_theme` + `desktop:system-theme-changed`), probing XDG Desktop Portal, `gsettings`, `GTK_THEME`, and GTK `settings.ini` on Linux with bounded timeouts before falling back to the window theme.
- Wayland global Quick Capture launch support (`karmyatra --quick-capture` via single-instance IPC and `consume_pending_quick_capture`) with a one-click copy command in Settings.
- Proprietary All Rights Reserved `LICENSE`, root `CHANGELOG.md`, automated GitHub Release notes extraction (`scripts/release-notes.mjs`), and an in-app **What's New** viewer in Settings.
- **Erase All Data & Start Fresh** action in **Settings → Account, Data & About → Danger Zone** (requires typing `ERASE`), wiping local storage, caches, IndexedDB databases, desktop snapshots, and pending native alarms without deleting cloud accounts.

### Changed
- Replaced `next-themes` with a single theme owner in `SettingsProvider` (`src/lib/systemTheme.ts`) using modern `prefers-color-scheme` listeners with legacy fallback, keeping the `localStorage` preference untouched when set to `system`.
- Updated `DesktopBridge` and `focus-overlay.js` so live OS theme changes propagate immediately to the desktop focus pill.
- Refined Linux WebKitGTK rendering via `html[data-engine="webkitgtk"]` (reducing expensive backdrop blur readbacks and disabling jittery `content-visibility` culling on task rows), restricted `__NV_DISABLE_EXPLICIT_SYNC=1` to NVIDIA + Wayland, and added opt-in `KARMYATRA_SOFTWARE_RENDER=1`.
- Improved desktop updater error classification so private/unreleased repositories and missing or malformed `latest.json` manifests show clear, actionable guidance, and added a post-upload manifest check in CI.

### Fixed
- Linux close-to-tray now verifies a live `org.kde.StatusNotifierWatcher` host before hiding the window so the app never disappears into an unreachable background process.
- Linux Wayland focus overlay skips unsupported client-side repositioning and accurately reflects always-on-top support instead of showing misleading controls.
- Wayland startup no longer raises noisy X11 global-shortcut registration error toasts.

## [1.19.2] - 2026-12-17

### Added
- Arch Linux `PKGBUILD` / `.SRCINFO` generator (`scripts/arch-pkgbuild.mjs`) and release signing verification script (`scripts/verify-release-signing.mjs`).
- Desktop-only settings gating so desktop app & system tray controls only appear in Tauri builds, alongside live desktop update controls in Settings.

### Changed
- Improved compact single-row capsule UX and vertical anchoring for both the in-app floating focus timer and the desktop focus overlay.

## [1.15.0]

See full historical release notes in [`docs/RELEASE_1.15.0.md`](docs/RELEASE_1.15.0.md). Earlier milestone notes (`1.3.0`–`1.8.0`) are preserved under `docs/`.
