# Offline workspace and cloud sync

Workspace records are committed to the `karmyatra-workspace` IndexedDB database. Account edits write both the local document and their replay journal in a single transaction. Device-workspace writes never enter the account outbox. The localStorage cache provides early rendering and compatibility with older versions.

On the first account launch after upgrading, migration seeds missing documents from the legacy UI cache and the existing Firebase SDK cache. The migration marker is stored with the seeded documents. Existing IndexedDB records and pending deletes take precedence. Previously committed cloud records are reconciled when the account reconnects.

Active timers, unsaved drafts, inspiration and device-specific settings are stored separately from synchronized documents. A short-lived device-state recovery marker covers an interruption between a synchronous UI edit and its IndexedDB commit. Confirmed durable edits clear this marker. Older runtime copies cannot resurrect completed timers.

Cloud replay requires the selected account, the matching Firebase identity and an available connection. Ordinary account writes use a ten-second quiet window. Replay groups edits and checks document/field baselines before committing. Earlier pending records and the final document value are acknowledged together; edits saved during a cloud request remain queued. A changed remote field or guarded dependency can require a review in the sync panel. Local edits remain stored until the user resolves the conflict.

Task operations and ordinary day reviews use local atomic transactions. Commands with server-dependent invariants, such as category migration and cloud PIN reset, retain server validation. Pending transactional intents are persisted and replayed, and their optimistic promise, challenge and check-in projections remain visible while offline. Focus ownership leases use live server transactions and periodic timestamp-only renewals.

The browser service worker precaches the application shell and local assets. Installation of a new shell does not force other tabs to reload. A first-time browser visit, or a visit after browser storage has been cleared, requires connectivity to obtain the application. Google authentication, Google Calendar refresh and synchronization with other devices require connectivity.

Existing Firestore document schemas remain readable and queryable. Batching, no-op suppression, selective field patches and local-only runtime records reduce write volume while keeping data compatible with existing installations. Commitment images are compressed using the existing image preparation path.

Device-local storage is subject to browser storage policy. The data health panel can request persistent storage where supported. Native desktop snapshots capture the account/device documents, outbox, offline intents and migration metadata together. The existing JSON backup export includes pending visible edits and marks exports with unconfirmed records as cached.

## Deferred release verification

Before releasing a build, exercise both the browser and Windows Tauri runtime with a previously authenticated account. Disconnect the network, edit journal entries, tasks, challenges, promises and settings, close and reopen the app, then reconnect and verify all edits sync. Test conflicts from a second device, offline day closure, workspace switching, timer restoration and service-worker updates with another tab open. Verify Google sign-in using the configuration described in `TAURI_DESKTOP.md`. Run the native Rust suite and profile the Windows WebView2 and native process during idle, active timers and alerts.
