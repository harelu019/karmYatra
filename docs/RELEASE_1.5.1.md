# Karmyatra 1.5.1

Google Calendar is now a device-only cache. Events, connection metadata, frequency and sync checkpoints no longer generate Firestore storage/read/write usage on sync. Manual and .ics events retain workspace sync. Each device reconnects independently.

Existing Google copies migrate to IndexedDB before their cloud copies are deleted. Cleanup requires an authoritative online read; failure preserves recoverable local/cloud data and retries later. The filtered live listener excludes Google records even while cleanup is pending. Old backups cannot repopulate Firestore with Google event copies.

The cache commits events and checkpoints atomically, handles updated/deleted/multi-day occurrences, and rejects stale responses after newer syncs or disconnects. Schedule and Focus share the existing calendar provider to avoid duplicate subscriptions. Access tokens remain in memory.

Owner check: reopen online once for migration, reconnect Calendar, confirm events in Schedule, change an event in Google and sync, then check offline viewing. Disconnect during a slow sync should leave no connection/events. Confirm manual and .ics events still display/edit as before. Check that subsequent Google syncs do not create/update Firestore calendarEvents or calendarConnections/google documents. Live UI checks remain with the project owner.


## Focus and motion corrections

The focus route now passes a definite viewport height through its grid and route panel. The timer no longer uses CSS size containment; a ResizeObserver selects its compact layout from its actual allocated height. This fixes the collapsed timer area while keeping the page within the viewport. The ambient menu uses a collision-aware portal so it stays clear of the header and viewport edges.

Subtle UI motion is restored by default, with a one-time per-device restoration for existing settings in this update. Later changes to the Animations setting remain respected, and the operating system reduced-motion preference still takes precedence. Goal and promise cards share entrance and expand/collapse animation, including the return to the original wall block. Promises have an intermediate footprint (4–5 columns by 3 rows before image space), smaller than long goals.

All attached goal/promise images use full-image fitting with transparent spare space. Immersion has smaller branding at the top, hover/press feedback on controls, and an explicit “No task linked” title when no task is selected. The service-worker manifest conflict remains deferred at the user's request.
