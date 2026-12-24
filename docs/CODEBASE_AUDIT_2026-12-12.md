# Codebase improvement audit

**Reviewed:** 12 December 2026  
**Purpose:** Capture follow-up opportunities found while merging the v1.18 work, improving contributor guidance, and reviewing implementation patterns. This is a research backlog, not approval to change product behavior.

## Review scope and confidence

The inventory covered 561 TypeScript/TSX/Rust source files and the repository's test files, docs, npm scripts, and release checklist. I read the architecture and release guidance, the largest workflow modules, and inspected focused implementation areas for keyboard navigation, habit analytics/reordering, popup presentation, day ratings, external clock subscriptions, task/date navigation, and the v1.18 plan items.

This first pass is broad but not a literal semantic review of every line in all 719 inventoried source and test files. Items marked **needs reproduction** are leads from static inspection, not confirmed user-visible bugs. Add findings here as the file-by-file review continues; do not treat an unchecked area as cleared.

## Priority follow-ups

### P0 — Finish the agreed merge and reliability backlog

The supplied implementation plan remains the best ordered checklist. The merge work has already added the stable wall clock, normalized day-rating presentation, shared date shortcuts, colored habit icons, habit analytics/order, and responsive popup primitives. Still verify or complete these plan items:

- Reproduce whether either Schedule Reusable Plans entry point fails (the toolbar button and overflow-menu item), then fix only the demonstrated failure.
- Verify Powerball priority/category actions apply to the dragged occurrence and preserve series data; add a regression test first.
- Check full-screen popup sizing inside transformed page wrappers and move clipped capture syntax guides to the floating layer.
- Migrate remaining popup forms to the shared shell where doing so improves phone reachability, fixed actions, and scrolling. The new primitives alone do not ensure all existing popups use them.
- Assign Untracked Time now has `/` search focus, Task/Habit/Goal destinations, and single-target selection. Verify the complete dialog keyboard path and browser focus behavior at supported viewport widths.
- A Reset order action now clears the manual habit order back to the day-plan default; verify on a real habit workspace and with offline sync.
- Zero-value habit trend bars now use a thin muted baseline instead of a minimum 3% filled bar, so no activity no longer reads as small positive activity.
- The open-today streak bug has now been fixed and regression-tested. The reminder count/raise behavior has also been restored; verify its stacking in a real browser and check any remaining rating-scale display paths.
- Resolve the lockfile/install mismatch reported by the supplied plan without losing the pre-existing `package-lock.json` edits. Confirm a clean `npm ci` in a disposable checkout.

### P1 — Keyboard workflow consistency

Keyboard handling is spread across global shortcut definitions, route effects, and individual components. The merged shared day-navigation actions reduce one conflict, but new route-level bindings still need conflict checks against dialogs, text inputs, cached/inert screens, custom user bindings, and each other.

Recommended work:

- Build a keyboard action inventory from `useKeyboardShortcuts`, page listeners, and component handlers. Record action, scope, default binding, input exclusions, and active overlay behavior in one generated or testable registry.
- Add conflict tests for custom bindings and key chords, including keyboard layout migration from v1–v4 and duplicated old bindings.
- Complete a keyboard-only journey for Today → Tasks → Schedule → habit editing → day closure, including opening/closing nested popups and returning focus to the opener.
- Make shortcut hints derive from the same action registry as handlers so labels do not drift.

### P1 — Responsive popup adoption and accessibility

`ResponsivePopup` and the floating-layer policy now define reusable behavior, while the habit analytics drawer has a separate portal implementation. Inventory all dialogs, sheets, popovers, and menus; align them on safe-area padding, scroll ownership, focus return, Escape behavior, fixed action areas, and reduced-motion transitions. Verify at 390, 768, 1366, and 1920 px and with a software keyboard open.

Give custom SVG charts accessible names and useful text summaries or data-table alternatives; verify color is not the only way to read status. Check touch reorder affordances and screen-reader instructions alongside the existing Alt+Arrow alternative.

One concrete chart detail to review: the habit completion bars use a minimum height of 3% (`src/components/habits/HabitAnalyticsPanel.tsx`). That keeps zero-value days visible, but can make no activity look like a small amount of activity. Consider a baseline/track treatment that distinguishes zero from non-zero without hiding the date, and cover zero, partial, and complete values in a rendering or policy test.

### P1 — Data and sync edge-case coverage

The project has separate local IndexedDB and Firestore-backed paths, plus offline queues and replay. Extend focused tests around account switching during pending writes, duplicate/replayed intents, malformed/older backups, partial listener failure, and concurrent edits while offline. For each user-facing mutation, verify local durability precedes success feedback and that retries are idempotent.

The app has browser and native behavior but the npm test runner executes each TypeScript test file in Node with browser doubles. Add a small UI/browser smoke suite for route rendering, dialog keyboard/focus behavior, mobile overflow, and a real IndexedDB path; retain native Rust tests for Rust-owned behavior. Avoid treating unit tests as proof of physical audio or WebView behavior.

### P2 — Maintainability hotspots

The largest modules include `src/pages/schedule.tsx`, `src/pages/home.tsx`, `src/hooks/useFocusTimer.ts`, `src/components/LoopHabitTracker.tsx`, `src/hooks/useHabits.ts`, `src/pages/tasks.tsx`, `src/components/AnalysisReports.tsx`, `src/pages/settings.tsx`, and `src/hooks/useTasks.ts` (roughly 1,000–1,700 lines each at review time).

Do not split by line count alone. When changing a hotspot, extract a cohesive policy, data adapter, or view section with a clear owner and tests. Good candidates are keyboard scope policy, day-navigation actions, focus timer recovery/ownership, and page-specific popup bodies. Avoid broad rewrites that duplicate subscriptions or move domain logic back into rendering code.

### P2 — Contributor and release readiness

- `npm ci --dry-run --ignore-scripts` now passes and reports the lockfile up to date. A true clean-checkout `npm ci` remains a CI/release gate. The supplied plan's earlier lockfile drift does not reproduce in this checkout.
- Add a pull request checklist that names the relevant frontend/native checks and responsive/motion checks. `npm run lint` is only a TypeScript check, not a separate lint rule set.
- The README now reports v1.19.0 and links the contributor guide. Select a license before presenting the project as open source; do not infer a license from dependencies or a GitHub repository being public.
- The v1.18 ZIP's `docs/KAALCHAKRA.md` describes the old route and fields. Do not restore it over `docs/GOAL_CALENDAR.md`; if retained as history, label it clearly as superseded.

## Checks already observed in this work session

- `npm run typecheck`: passed before this audit document and the latest comment-only edits.
- `npm run build`: passed; Vite emitted existing dependency annotation and mixed import warnings.
- `npm run tauri:build`: completed successfully for Windows x64 and produced NSIS and MSI bundles.
- `npm test`: passed, 162/162 test files after current feature and audit changes.
- `npm run typecheck`: passed after current source changes.
- `npm run build`: passed after current source changes; the existing Vite/Zod annotation and mixed import warnings remain.
- `npm ci --dry-run --ignore-scripts`: passed with lockfile up to date.
- `git diff --check`: passed after documentation and comment edits.
- Authenticated browser interaction and reduced-motion screenshots could not be checked because the local browser has no workspace. The newer `npm test` result covers frontend test files; native Rust tests have not been rerun in this follow-up.
- A final `npm run tauri:build` is being run after this audit update; record its result and generated artifact paths when complete.

## Remediation update (v1.19.32)

The following improvements were completed while keeping version `1.19.32`:

- **Performance & memory:** Removed the `keepAlive` sentinel polling loop from `src/lib/storage/localDatabase.ts` (and added missing `onerror` handlers); added `registerOpenDialog()` in `src/hooks/useOpenDialog.ts` wired from `ResponsivePopup.Content` with a narrowed direct-child `MutationObserver`; made `pruneInactiveWorkspaceRoutes` return the original array when unchanged; coalesced overlapping `useTasks` snapshot updates via `queueMicrotask`; avoided full-document cloning in `dataStore.ts` `get(field)`; memoized `CalendarIntegrationContext`, `GoalCalendarContext`, and `AuthContext` provider values; cleared lazy route activity refs and coalesced expired route pruning in `WorkspaceApp.tsx`; fixed `DesktopBridge` paused-timer tray tooltip elapsed calculation; reused `useDayCycle` records inside `EndDayModal`; short-circuited `GlobalShortcuts` MutationObserver checks when hidden or queued; replaced the lifetime `dailyHabits` `onSnapshot` in `useHistoricalHabits.ts` with a single cached account-scoped `getDocs` read.
- **Sync & history windowing:** Unified Break session saves/deletes in `useChillSessions.tsx` onto `dataStore` (`accountSync` outbox) with one-time draining of legacy `deviceStateStorage` entries and bounded the live query to `HOT_DATA_WINDOW_DAYS` with on-demand `loadFullHistory()`. Added path-scoped non-blocking outbox quarantine and single-pass snapshot normalization in `src/lib/accountSync.ts`.
- **Security, config & CI:** Added versioned `firestore.rules` (default-deny, owner-scoped, explicit allowlist including `calendarConnections`) and `firebase.json`. Removed hardcoded fallback Firebase credentials in `src/lib/firebase.ts` and exposed `isFirebaseConfigured` so the on-device workspace stays usable without env config. Hardened `src/lib/resetLocalAppData.ts` to terminate Firestore, unregister service workers, and report blocked IndexedDB deletions instead of silently reloading. Added security headers in `vercel.json`, added a 3-second overall header-read deadline in `src-tauri/src/google_oauth.rs`, and switched `.github/workflows/verify-platforms.yml` to strict `npm ci` and `npm run version:check`.
- **Tooling & dependencies:** Replaced single-use `zod` in `src/lib/taskCaptureStorage.ts` with a lightweight strict runtime validator, pruned unused `@hookform/resolvers`, `next-themes`, and `zod` from `package.json` (and removed the `vendor-zod` chunk in `vite.config.ts`), and added `eslint.config.mjs` wired into `npm run lint` (`tsc --noEmit && eslint src`).
- **Remaining external checks:** Rust native tests (`npm run test:native`), live authenticated Firebase emulator rules validation, clean-checkout `npm ci` after lockfile refresh, and real-browser/mobile visual verification require environments with Rust/Java/networked browser access.
