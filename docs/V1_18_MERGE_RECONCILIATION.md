# v1.18 to v1.19 merge reconciliation

**Date:** 12 December 2026  
**Source:** the supplied `karmYatra-updated.zip` (v1.18.0) compared with the local v1.19.0 project.  
**Rule:** preserve v1.19 behavior and data; carry forward completed v1.18 improvements when they are not already present or superseded.

## Reconciled completed improvements

| v1.18 improvement | v1.19 disposition |
| --- | --- |
| Stable wall-clock snapshots for `useWallClock` | Ported through `src/lib/wallClockStore.ts` and `src/hooks/useWallClock.ts`; covered by `tests/wallClockStore.test.ts`. |
| Day closure ratings shown in the journal's original scale | Ported through `src/utils/dayRating.ts`, the day-summary snapshot scale, and the Start/Closed Day cards. Legacy snapshots without `ratingScale` retain their 0–5 interpretation. |
| Shared date navigation and old shortcut migration | Ported in keyboard definitions and route handlers. Layout version 5 maps old Schedule/Daily Blocks keys and preserves custom bindings; `tests/keyboardPolicy.test.ts` covers the migration. |
| Habit analytics, manual ordering, and refined colored icons | Ported in the analytics panel, pure analytics/order utilities, `sortOrder` normalization/persistence, and the icon picker. The old `Smile` and `SmilePlus` saved names have compatibility aliases. A visible drag grip and keyboard hint were added after review showed the original gesture was too hard to discover. |
| Responsive popup layout and floating syntax layers | Adapted to v1.19's composable `ResponsivePopup` API rather than replacing it with the ZIP's separate wrapper. Shared breakpoints, sheets/dialogs/drawers, column policy, and outside-focus protection are in current popup utilities/CSS. Existing composable callers remain intact. |
| Daily habit streak ignores an unfinished current day | The ZIP's fix was missing in the first merge and is now ported into `getHabitStreakStats`. The current day is neither a streak break nor `lastBrokenDate` until it has elapsed. Regression coverage is in `tests/habitStreakOpenToday.test.ts`. |
| Active reminders coexist with open dialogs | Restored the ZIP's `useHasOpenDialog` external-store hook and the count-to-raise interaction in `AlarmPanel`. Reminders stay below dialogs by default and can be raised intentionally; the raised state resets after dialogs close. |

## v1.18-only paths and why they are not copied verbatim

- The ZIP's `src/components/kaalchakra/`, `src/context/KaalchakraContext.tsx`, `src/hooks/useKaalchakraMonth.ts`, `src/pages/kaalchakra.tsx`, and `src/utils/kaalchakra.ts` are the earlier Goal Calendar implementation. v1.19 has the renamed `goal-calendar` feature. Its route redirect, legacy metadata, saved ritual discriminator, cache key, and shortcut aliases remain for backward compatibility. The ZIP's `tests/kaalchakra.test.ts` is represented by current Goal Calendar and day-review tests.
- The ZIP's `src/components/ui/responsive-popup.tsx` is a monolithic wrapper. v1.19 already uses a composable primitive API in `src/components/ui/ResponsivePopup.tsx`; the responsive policy was merged into that API and reused by current callers.
- The ZIP's `src/hooks/useOpenDialog.ts` was used by its `AlarmPanel`. v1.19 had removed both the helper and the count-to-raise interaction; both are now restored. This was a second missed regression in the initial merge.
- The ZIP's `docs/KAALCHAKRA.md` is superseded by `docs/GOAL_CALENDAR.md`, which documents the current route and compatibility behavior. Do not overwrite it with the older guide.
- Other v1.18-only release history and generated/host-specific files were not overlaid onto v1.19. The ZIP is not used as a whole-repository replacement.

## Plan items that are proposals, not completed ZIP features

The supplied implementation plan was written against v1.18 and contains proposed work. These items are not silently classified as lost ZIP code: occurrence-scoped Powerball edits, the `/` shortcut in Assign Untracked Time, full migration of every popup, syntax-guide clipping, browser verification of restored reminder layering, the reported Reusable Plans failure, and the npm lockfile/install mismatch need their own implementation or reproduction work. The streak fix above was an implemented ZIP behavior and therefore did belong in the merge.

## Verification recorded for this reconciliation

- `npm test`: 159/159 test files passed after the streak fix, keyboard migration case-sensitivity fix, and reminder/dialog restoration.
- `npm run typecheck`: passed after the reminder/dialog restoration.
- Windows `npm run tauri:build`: completed successfully after these changes. Produced the v1.19.0 x64 NSIS and MSI installers.
- Interactive responsive browser checks remain separate from source/build verification.
