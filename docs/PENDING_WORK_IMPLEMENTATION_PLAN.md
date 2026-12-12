# Pending Work Implementation Plan

**Updated:** 12 December 2026  
**Scope:** Complete the active untracked-time, Zen, day-cycle, focus-queue, and code-audit follow-ups. This plan records the user's confirmed behavior and the implementation/verification sequence; it does not authorize broad rewrites.

## Confirmed product behavior

- Keep the existing `T` shortcut unchanged.
- Assigning one untracked interval targets at most one task, time-based habit, or goal. Never split or duplicate that interval.
- Habit assignment records focus time only. It does not tick a checkmark habit or infer a numeric value.
- Goal assignment creates an explicit, queryable goal-linked focus-time record.
- The closed-day summary remains visible until the next day's configured start time. Do not open a future day early, even after confirmation.
- `Start Today` stays disabled until at least one priority is selected. `Skip Priorities` remains the explicit no-priority path. Starting a day requires a confirmation.
- Zen blackout fades in and out only when animation is enabled; operating-system reduced motion, the app's reduced-motion setting, and performance mode suppress the transition.
- In the Focus tab, closing the `Q` focus-queue picker restores the element that had focus before the picker opened. It must not newly focus the “Choose an item to focus” control.
- The Focus queue picker supports keyboard-only list movement and selection: Up/Down moves through the active list, Enter toggles the focused item, Shift+Up/Down extends a task range, and Left/Right changes Task/Habit/Goal tabs. Task date buckets remain independent.
- Preserve mouse/touch behavior, focus queue order, its configured limit, undo-safe timer state, and modal Escape/focus semantics.

## Implementation sequence

### 1. Finish Assign Untracked Time

- Keep the search field and `/` focus shortcut; avoid triggering it while typing or inside another control.
- Add Task/Habit/Goal destinations with one selected target maximum.
- Keep task date buckets separate from entity tabs. Add Up/Down focus movement, Enter/click select/deselect, and Left/Right entity-tab movement.
- Persist Habit time only for `time_based` definitions, without changing habit history state.
- Persist Goal time as focus-session attribution (`goalId` and `goalTitle`) and show recorded minutes from those records.
- Explain in the modal that only the selected target receives the full interval.
- Add focused tests for goal totals and single-target selection/navigation policy.

### 2. Finish day start/closure behavior

- Show a closed record after closure, including across the activity-date rollover, until the configured start time for the next activity day passes.
- At that time, replace the closed summary with the Start Day setup. Do not auto-start and do not open a future date early.
- Require at least one selected priority for Start Today in both inline and modal entry points. Keep Skip Priorities as the explicit no-priority choice.
- Confirm the irreversible day-start action and ensure reopen uses the displayed record's date ID.
- Keep the app's day ID, task date, habit date, timer attribution, and open-day record aligned. If they cannot remain aligned under early-start behavior, do not implement early start.
- Add boundary tests for before/at/after configured start time, same-date closure, activity-date rollover, open-yesterday recovery, and empty/selected priority sets.

### 3. Finish Zen idle transition

- Keep the existing 10-second idle trigger and activity reset behavior.
- Use only opacity for the blackout/return transition; do not add blur, layout animation, or polling work.
- Respect all app and OS motion preferences. Verify pointer/keyboard activity clears the curtain and modal exit does not leave it mounted.

### 4. Fix the Focus queue keyboard workflow

- Capture the active element when `Q` or the queue control opens the picker; restore that element on close when it remains connected. Never force-focus the queue trigger as a fallback.
- Add roving focus for the active Task/Habit/Goal list. Up/Down moves; Enter/Space toggles the focused entry; Left/Right changes entity tabs.
- Support Shift+Up/Down range selection for tasks using the existing queue-order/range helpers and keep the mouse Shift-click path equivalent.
- Preserve the existing reorder chord/drag behavior and prevent list navigation from hijacking text inputs, bucket controls, nested dialogs, or queue-sidecar reorder controls.
- Add tests for focus return, tab traversal, range anchor behavior, deselection, queue limit, and conflicts with reorder.

### 5. Work through the codebase audit backlog

- Treat `docs/CODEBASE_AUDIT_2026-12-12.md` as a prioritized research backlog. Complete concrete P0 findings first, then P1 keyboard/accessibility and sync coverage where a safe, scoped change is clear.
- Do not claim the repo was reviewed semantically line by line unless each file was actually inspected. Update scope, evidence, status, and validation as review proceeds.
- For UI suggestions that need visual proof, label them as hypotheses until checked at 390, 768, 1366, and 1920 px, with motion on/off where applicable.
- Prefer focused policy extraction plus tests over splitting files solely by line count. Update `AGENTS.md` whenever ownership, persisted data, or workflow changes.

## Quality and handoff rules

- Read `AGENTS.md`, this plan, the relevant docs, and nearby code before each new implementation area. Check `git status --short`; retain unrelated and user changes.
- Keep domain logic in hooks/utilities and rendering in components. Use existing durable local/cloud data paths; do not add a second store or infer user activity.
- Explain non-obvious compatibility and lifecycle decisions with concise comments. Do not comment obvious statements.
- Add behavior tests for pure policies and mutations. Do not count TypeScript tests as browser, IndexedDB, native, or visual evidence.
- After source changes, run focused tests, `npm run typecheck`, `npm test`, `git diff --check`, and the production frontend build. Run `npm run tauri:build` last, after all approved edits and verification.
- Report generated installers, relevant warnings, unrun device/browser checks, and exact remaining audit scope. Never claim a check passed unless its command completed successfully.

## Progress

- [x] Product decisions captured, including one-target untracked assignment and no early future-day start.
- [x] Assign Untracked Time behavior and regression coverage. Single target across Task/Habit/Goal; habit writes only timed focus attribution; goals use explicit linked focus records.
- [x] Day start/closure boundary and confirmation behavior. Previous closure stays visible until the configured start time; Start Today is gated, Skip Priorities is explicit, and both paths confirm.
- [x] Zen fade behavior. Blackout uses opacity only and follows app/OS reduced motion plus performance mode.
- [x] Focus queue focus restoration and keyboard workflow. Restores the opener, adds list traversal, Left/Right entity switching, and Shift range add/remove for task selection.
- [x] Audit follow-ups. Habit order can be reset across persisted copies; zero trend bars render as a muted baseline; `npm ci --dry-run` confirms current lockfile consistency.
- [ ] Final Tauri build.

### Verification notes

- `npm run typecheck`: passed.
- `npm test`: passed, 162/162 test files.
- `npm run build`: passed. Vite reported existing Zod annotation and mixed static/dynamic-import warnings; neither stopped the build.
- `npm ci --dry-run --ignore-scripts`: passed; npm reported the lockfile is up to date.
- `git diff --check`: passed; Git reports existing LF-to-CRLF normalization notices for edited files.
- Authenticated workspace screenshots and real-browser keyboard checks are still unavailable: the local browser has no signed-in or device workspace, and I did not seed demo data.
- Run `npm run tauri:build` after this plan update; no application code changes are pending.
