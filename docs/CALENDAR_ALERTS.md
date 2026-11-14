# Calendar reminders

Manual events, imported ICS calendars and Google Calendar each require a separate opt-in under Audio & Alerts. Choices and event overrides apply to this device and workspace. Enabling a source starts with future reminder deadlines; it does not replay the source's historical reminders. Other calendar apps may still notify for the same event.

Timed events default to ten minutes before their start. The event editor offers source default, a custom number of minutes, or Off for this occurrence. All-day events have no default alarm: choose Custom reminder and an explicit local time. A multi-day event has one reminder, anchored to its first day. The chosen minutes-before offset also applies to that local time.

Reminder controls are outside the read-only imported event details. Saving a Google or ICS reminder changes only Karmyatra's separate local override store; it does not write to Google or change an ICS event. Overrides use source/calendar/series/occurrence identity and survive refreshes, moved recurring exceptions and display-segment replacement. Content-only changes retain the logical alert ID. Changing the start or reminder deadline replaces the old alert revision.

The existing globally mounted calendar provider supplies events to alerts, so visiting Calendar is unnecessary and alerts introduce no additional network polling. Google reminders use this installation's device cache and connection. While offline or after failed sync, the cache can contain obsolete information; remote edits, deletions and cancellations take effect when a successful sync reaches this installation. Removing/disconnecting a calendar removes its projected alerts.

New imports retain original start/end instants, available timezone information, floating civil time and date-only boundaries on every display segment. Floating ICS times follow the installation's local civil timezone; explicitly zoned events retain their original instant. Recurring exceptions retain the identity of their original recurrence slot. Older imports that lack original timing metadata are excluded from alerts and show a reimport/resync explanation. Provider VALARM and Google default reminders are not automatically enabled.

The Open event action selects the event's calendar date and opens the current event editor after cache hydration. If a record has disappeared, the action still selects its date. Alert IDs are bounded, stable digests; raw provider identifiers are retained in the local source key rather than put into native command IDs.

## Automated checks

- [x] Manual/ICS/Google source gates and per-occurrence disabling.
- [x] Multi-day and all-day events produce one occurrence; all-day time is explicit.
- [x] Zoned and floating times behave correctly after timezone travel, including floating recurrence identity across reimport.
- [x] Moved and cancelled recurring exceptions, content-only edits and deadline revision changes.
- [x] Local preferences persist, serialize concurrent writes, notify subscribers and remain isolated by workspace.
- [x] Refresh/offline reimport preserves overrides without duplicate logical occurrences.
- [x] Source opt-in skips historical deadlines; IDs and contextual routes stay bounded.
- [x] Existing Google cancellation/full-refresh/disconnect revision fencing and ICS long-duration regressions.

## Platform and UI verification still required

- [ ] Real browser and packaged desktop delivery while Calendar has never been opened.
- [ ] Open event from OS notification, active alarm and alert history, including a deleted or moved event.
- [ ] Keyboard/screen-reader interaction, narrow layouts, 200% zoom and light/dark themes for the event controls and source opt-ins.
- [ ] Offline import/sync failure followed by reconnect, calendar deletion and source disabling immediately before a deadline.
- [ ] DST gap/fold UI review for explicit all-day local times and floating event times. Local civil-time conversion follows the runtime's Date rules.

These checks do not establish audible output or actual OS banner presentation; those require the platform acceptance matrix in `ALERTS_RELIABILITY_AND_UX_PLAN.md`.
