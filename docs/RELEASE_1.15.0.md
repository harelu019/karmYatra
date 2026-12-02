# Karmyatra 1.15.0 Release Notes

## Highlights

- **Day Start / End Lifecycle & Closed-Day Summary Card**: Full user-driven morning start (`StartDayModal`) and evening closing ritual (`EndDayModal`) backed by `dayRecords`, with an inline `ClosedDaySummaryCard` on Today showing expected vs. actual timing, daily schedule, habits, goals, and instant reopening.
- **Shared Grace Window & Built-In Punctuality Habits**: Configurable `dayScheduleGraceMinutes` (default `30` min) plus non-deletable built-in `Start day on time` and `End day on time` habits auto-logged on day start and close.
- **Navigation & Modal Parity**: Fixed `<`/`>` tab-switching keyboard focus traps (`Escape` returns focus cleanly to `#workspace-main`), upgraded focus session editing (`EditSessionModal`) to contextual modal parity with break logs, and made `Matrix` and `Trophies` tabs opt-in (default off).
- **Rich Flashback & Day Drilldown**: Past day comparison (`EntryCompareView`) and `DayDrilldownModal` now include dynamic journal fields, soft-deleted/archived habit states, planned schedule blocks, moved/trashed task histories, and start/end timing.
- **"Absolute Everything" AI Analysis Prompt**: Unfiltered telemetry mode in Analysis Prompt Builder capturing moved/trashed tasks, overrun estimates, abandoned sessions, and day schedule variance alongside complete reflection history.

## Release Preparation, Cleanup & Hardening

- **Bug Fixes**: Restored `compareBlockTaskTime` export and overnight block task sorting in `src/utils/blockTrackingTasks.ts`, and prioritized template identity + deduplicated task suggestions in `src/utils/recurringBlockSuggestions.ts` (136/136 test suites passing).
- **Dependency & Security Hardening**: Upgraded `zod` (`^4.6.7`) and pinned safe transitive versions (`@grpc/grpc-js`, `postcss-selector-parser`, `glob`, `minimatch`), resolving all high and moderate `npm audit` alerts.
- **Bundle & Asset Cleanup**: Removed stale root `index.css`, leftover pasted images in `public/assets/aistudio/` (preventing unnecessary PWA precaching), and 17 obsolete scratch Python patch scripts; organized `PLAN2_ECOSYSTEM_NOTES.md` into `docs/`; and refined Rollup vendor chunking in `vite.config.ts` so all production chunks remain under the 650 kB threshold.
- **Version Sync**: Bumped `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `README.md` to `1.15.0`.
