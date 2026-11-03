# Karmyatra 1.4.0

## Saved reviews and accurate history

Evening reviews persist a versioned recovery intent in IndexedDB before their closing transition and celebration. Triage, reflection, and the day record commit in one transaction. Pending saves resume on startup or reconnection for their original workspace. A day marker makes replay idempotent; changed records or repeat policies require reviewing the latest data rather than overwriting it. Drafts and conflicts remain available through the saved-review panel.

Historical summaries use the reviewed date's habits and priorities. Focus excludes breaks and uses the configured local study-day boundary. Sessions crossing a boundary are apportioned by elapsed overlap: existing session records do not contain pause timestamps, so precise pause placement cannot be reconstructed.

## Task recovery and repeats

Task deletion is recoverable through Trash and preserves focus history and goal links. Status, move, drop, delete, restore, and bulk changes provide session undo. Undo checks the mutation identity and refuses to overwrite a later edit or day closure. Large bulk actions are limited to 450 tasks so each action stays atomic.

The task inspector offers repeat-edit scopes: this occurrence, this and future occurrences, or the entire series. Canonical rule changes are versioned by effective date, retaining individual exceptions and completed history. Missing occurrences are created only after transactional absence and series-policy checks. Calendar previews are cached by task snapshot and visible dates; calculating a far-future occurrence takes at most six weekday checks rather than walking years of dates.

Cloud transactions need a connection for recurring preview materialization, repeat-rule editing, and undo. Existing stored-task edits still use Firestore's offline writes; day reviews retain their durable intent until they can commit. Device-workspace transactions run entirely offline. A review supports up to 498 unfinished tasks, reserving writes for its journal and day record.

## Planning feedback

Tasks, Planner, and the selected calendar day show estimated remaining work against the lesser of the remaining daily focus goal and available waking time. Configured sleep is excluded, unknown estimates are called out, and recorded task focus reduces remaining estimates. Completed work shows planned versus recorded time; a planning-buffer suggestion appears only with at least three tracked completions. Today task rows derive their recorded minutes from focus sessions, with a shared cache.

## Maintenance and verification

No new dependencies or app identity changes. New fields are additive; existing records remain readable without a destructive migration. Queue serialization, transaction routing, recurrence policies, task recovery, and planning calculations have separate typed modules and focused tests. Browser testing is intentionally left to the user.
