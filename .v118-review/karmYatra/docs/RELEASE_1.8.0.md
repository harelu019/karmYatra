# 1.8.0 — Promise healing and consistent interactions

## Promise healing

Settings → Promises → Heals allowed per promise defaults to 2. Zero disables healing for new promises. The setting accepts nonnegative safe integers, syncs with account preferences, and participates in settings reset/import/export/undo. Each new promise captures its own immutable `healLimit`. Changing Settings affects only promises created afterward; existing promises retain their allowance and lifetime counts. Legacy records without a saved allowance use 2.

Only broken promises can heal. Promise status transitions, healing, and archive restore use storage transactions. Cloud status changes require server confirmation; device-workspace transactions work offline. Healing reads the saved allowance in the same transaction as the promise. Editing metadata and ordinary health check-ins retain their existing offline path. Completing via a check-in changes status and requires confirmation in cloud workspaces.

`healCount` and `breakCount` are lifetime counters. `healedAt` retains the latest 32 timestamps to bound document growth. Legacy promises infer a minimum break count from healing history and an unresolved break. Repeatedly saving broken state does not add a break; archiving/restoring preserves it. Ordinary edits cannot reopen or complete a broken promise.

Promise cards render floor(1.5 × breaks) cracks: 1, 3, 4, 6, 7… An SVG pattern keeps DOM size constant rather than adding one element per crack. Cracks remain after healing and apply to the final unhealed break too.

## Navigation and task order

The desktop sidebar uses an edge handle, remembered expanded width, and a hover/focus arrow shortcut. The visible arrow button is 70% of its original height and width. Expanded width ranges from 208–348 px (the original width was 232 px); collapse uses an 80 px icon rail. Dragging out reopens it. Pointer updates are batched with animation frames; preferences persist at gesture completion. Keyboard arrows resize, Enter/Space toggle, Home collapses, End maximizes, and Escape cancels a drag. Mobile navigation keeps its full labels.

Both Today task lists retain the optimistic dropped order through storage confirmation. Current task objects remain authoritative during the save, so edits/deletions/completions are not hidden by stale copies. Failed writes restore the saved order. Further drags are blocked during persistence.

## Shared UI vocabulary

`src/lib/uiMotion.ts` supplies surface, disclosure, and list-presence presets. `src/styles/ui-system.css` supplies matching CSS timing/easing and status feedback. Everyday feedback takes 140 ms, standard presence/layout takes 200 ms, and disclosures take 220 ms. Reusable controls, menus, popovers, tooltips, dialogs, sheets, accordions, task/habit panels, navigation, and ordinary page entrances consume this vocabulary.

Use opacity/transform/color feedback; measured height and sidebar width are exceptions for actual layout changes. Avoid animated shadows, filters, blur, continuous decorative effects, and permanent layer promotion. The focus immersion scene retains its intentional custom choreography. Existing reduced-motion preferences remain authoritative.

Corners use semantic tokens: small 8 px, controls 12 px, items/popups 16 px, panels/dialogs 24 px. Pills and tiny status controls retain their appropriate shapes.

## Weekly planner

The planner now uses seven vertical day columns with compact task cards and independent task scrolling. Wide workspaces show the entire week; smaller workspaces have readable horizontal day lanes, with mobile day shortcuts. Week navigation, date jumping, cross-day drag, completion, task inspection, planning feedback, and quick add remain available. Selected-day scrolling stays inside the board and respects reduced motion.

## Untracked time

The reminder displays small tabular seconds beside the minutes in the same text color. Its user-scoped idle baseline persists across refreshes. Dismissing starts a fresh waiting period; assigning consumes the captured interval. Focus lifecycle boundaries prevent already tracked time from being offered again. The existing shared one-second wall clock stops polling while the window is hidden.

## Verification

Automated regression checks cover promise lifecycle/concurrency/budgets, reorder, sidebar geometry, reduced motion, and idle persistence. Type checking and static CSS parsing are part of verification. Live browser verification and the final production/native build are pending the user's explicit instruction; no performance measurements are claimed.
