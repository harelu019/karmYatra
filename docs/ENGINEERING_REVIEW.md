# Karma Yatra refinement — 28 October 2026

## Architecture and scope

The application uses React 18, TypeScript strict mode, Vite, Wouter, Tailwind,
Framer Motion, and Firebase Auth/Firestore. Route modules are lazy loaded.
Cloud accounts use Firestore snapshots and its persistent multi-tab IndexedDB
cache. The optional on-device workspace stores documents in an isolated,
transactional IndexedDB database through `src/lib/dataStore.ts`; it makes no
cloud writes and needs no network after the app shell is available. `dataStore`
remains the storage boundary for local and cloud records. A Tauri v2 desktop
shell now wraps the same frontend, with native file dialogs, notifications, and
an on-device workspace as its startup mode.

## Implemented priorities

- Critical: one focus timer engine shared by the header, floating controls and
  workspace. Account-scoped clock storage, guarded legacy migration, validated
  clock restoration, wall-time countdown, new timestamps per phase, queued
  ratings and deterministic focus record IDs for safe save retries.
- Critical: full backups include all 15 known user subcollections, including
  habits, preferences and reviews. Exports reject incomplete offline snapshots.
  Imports validate every document ID before writes, preserve IDs, split large
  collections into 400-write batches, and report partial failures honestly.
- High: journal drafts flush on navigation, key changes, page hiding and exit.
  The debounce is 500ms; failed storage writes display a recovery message.
- High: task edits/completions/reordering rely on Firestore latency compensation
  rather than maintaining a second optimistic copy that survives failed writes.
  Completed subtasks are now persisted, rather than changed only in memory.
  Task creation preserves goal links; bulk changes/reordering use bounded writes.
- High: web updates prompt before restarting. Development does not register a
  new worker; native hosts do not register the web update mechanism.
- Performance: remove full localStorage scans on every cache write; memoize a
  bounded number of parsed snapshots while recognizing writes from other tabs.
  Halve timer polling, stop paused heartbeats, and load three common routes one
  at a time during idle periods, avoiding hidden pages/data-saving connections.
- Performance: focus charts load only when analytics is opened. In the first
  build during this review, the focus route was 485.23 kB / 128.82 kB gzip. After
  splitting it was 53.72 kB / 12.84 kB gzip; charts remain a separate 432.42 kB
  chunk. This is a transfer-size observation, not a measured interaction latency.
- Offline and desktop foundation: added a separate on-device workspace that is
  restored on later launches, IndexedDB atomic writes and same-origin tab
  notifications, shared collection providers, local fonts, and an app-owned
  data access boundary. Existing cloud accounts retain Firestore behavior.
- Motion: animation controls default to off, respect the operating system's
  reduced-motion preference, and allow users to opt in from Appearance settings.
- Polish/security: shared emblem across landing/sidebar/loading states, matching
  landing wordmark, CSS reduced-motion support, CSV quoting/Unicode preservation
  and neutralization of user-entered spreadsheet formulas.

## Validation

- `npm run typecheck` and `npm run lint` (both run TypeScript; no independent
  ESLint rules exist in this project).
- `npm test`: sixteen Node regression tests covering local IndexedDB
  persistence/atomicity/listeners/query behavior, restored clock validation,
  suspended/paused/rolled-back clocks, backup preflight, 1,201-item chunking,
  cross-user/cross-tab cache behavior, floating timer position recovery,
  recurrence ID stability and atomic retry behavior, and CSV safety. The test
  harness bundles TypeScript test modules with esbuild.
- Production build including generated offline worker succeeds.
- `git diff --check` passes.
- Browser smoke check: the on-device workspace opened, task creation rendered,
  and the animation preference toggled in settings. This used a disposable local
  workspace, not an existing cloud account.

## Release gates and remaining risks

This is a meaningful hardening pass, not a complete production certification.

1. Run authenticated end-to-end tests against a staging Firebase project:
   recurrence under concurrent completion, subtasks edited on multiple devices,
   offline writes/reconnect, rejected writes, multi-tab rating queues, account
   switching, long-running/suspended timers and restoration of a real backup.
2. Recurrence completion and next-occurrence creation now use one batch with a
   stable occurrence ID. A stale cloud cache can still race with edits to that
   occurrence. Subtask arrays are still updated from a hook snapshot. Verify
   concurrent edits with staging accounts on multiple devices.
3. Different tabs still own their own browser timer runtime. Shared same-document
   state fixes duplicate engines within a window; explicit cross-tab ownership
   and atomic rating-queue coordination remain work. Stable record IDs prevent
   duplicate saved rows for the same generated record, not every race.
4. Multi-batch restores and bulk task updates are intentionally not globally
   atomic. Failures propagate; completed batches remain applied. Preserve backups
   and retry. JSON document structure/IDs are validated, but collection-specific
   application schemas still need full versioned validation/migration coverage.
5. Local drafts and pending ratings are separate device-local records, not part
   of the cloud collection backup. Sudden process termination before a draft
   debounce/flush can still lose the last fraction of a second of typing.
6. Firebase vendor code remains about 790 kB minified and triggers Vite's size
   warning. The app worker precaches about 3.5 MB of built assets to keep all
   lazy routes available offline after installation; measure install cost on
   constrained connections before changing that completeness tradeoff. Profile
   realistic large datasets before adding virtualization. No unnecessary
   package removals were attempted without a complete consumer inventory
   (including the reusable UI library).
7. Verify deployed Firestore security rules, indexes, Firebase auth domains and
   hosting headers. These deployment resources are absent from this repository;
   their security was not established by frontend type checks.
8. Test Windows WebView2 and Linux WebKitGTK after packaging: OAuth, notification
   permissions, IndexedDB, audio, suspend/resume, native file dialogs, external
   provider links, and install/upgrade. The Tauri Rust crate was not compiled in
   this environment because the notification and opener crates were not cached
   and crates.io could not be resolved.
9. Verify an upgrade from an already-installed PWA: its old worker can still use
   the former auto-update behavior until the new worker takes over. Test multiple
   open windows and offline startup with previously cached chunks.
10. Validate local workspace exports/recovery UX and IndexedDB quota/eviction on
    target browsers. Browser storage is durable for normal use but can be cleared
    by users or evicted by the operating system; it is not a substitute for
    exportable backups.
