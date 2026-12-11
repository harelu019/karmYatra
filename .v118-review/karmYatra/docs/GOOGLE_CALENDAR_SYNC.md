# Google Calendar connection

Karmyatra reads the connected Google account's primary calendar with the `calendar.events.owned.readonly` scope. It does not create, edit, or delete events in Google Calendar.

## Storage and quota

Google event copies, connected-account metadata, sync frequency and Google's incremental sync checkpoint are stored in IndexedDB on the current device, isolated by Karmyatra workspace UID. They are not written to Firestore, and routine Google sync does not perform Firestore reads or writes. OAuth access tokens remain in memory. Each device/browser profile connects separately; reconnect after restarting the app or after token expiry.

The live Firestore calendar query selects only `manual` and `ics` sources. Focus, Schedule and Settings share the same calendar provider rather than opening separate subscriptions. Manual events and explicitly imported .ics calendars retain their existing workspace storage and backup behavior.

## Existing data

A one-time migration per device/workspace reads the old calendar collection and connection record. It writes a durable device copy before deleting derived Google documents and the old connection from workspace storage. Legacy manual events gain an explicit `manual` source so they remain in the filtered live query. The migration marker is saved locally only after cleanup succeeds. If cleanup fails, the device copy remains available and migration can retry on the next startup or online transition. Offline cached results can be copied for viewing, but cannot authorize cloud deletions. The old checkpoint is discarded so reconnecting fetches a fresh Google snapshot.

This migration has a one-time read/delete cost. It replaces the ongoing Firestore usage from calendar polling. Older app versions can still upload Google data; use the current version on connected devices.

Google-derived event copies are excluded from full backup exports, and restoring an older backup filters them out before writes. Reconnect to repopulate the device cache from Google. Manual/ICS events in old backups remain restorable; missing source fields become `manual`.

## Sync reliability

- Google changes and their checkpoint commit atomically to the device cache.
- Updated occurrences replace their old day segments before new segments are inserted, so updating an event cannot delete its replacement.
- Full refreshes and account switches replace the appropriate snapshot. Cancellation tombstones remove occurrences/series locally.
- Revision checks reject a response made stale by another sync, an account change, or a disconnect. Disconnect aborts the active request and clears only this device's cache/connection.
- Local subscriptions and BroadcastChannel refresh open windows. Focusing a window refreshes the device cache when cross-window messaging is unavailable.
- The selected sync frequency applies while Karmyatra is open, online and has a valid token. Manual-only mode is supported. Automatic sync does not require a Firestore listener for the Google connection.

## Google setup

Enable Google Calendar API, configure OAuth consent for the read-only scope, and enable Google sign-in in Firebase Authentication. Authorize each web origin. Desktop uses the client described in `TAURI_DESKTOP.md`; the Calendar OAuth identity is separate from the main workspace account. Connecting Calendar never links or replaces the Karmyatra login.

Disconnect removes the local cache, not the Google calendar. Google Account settings can revoke the Calendar grant. Background updates after the app process closes would require a different architecture; this implementation uses local polling and has no push-notification server.
