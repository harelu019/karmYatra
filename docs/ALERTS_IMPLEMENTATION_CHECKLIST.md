# Alerts implementation handoff

Working tree baseline: v1.10.0, 14 November 2026. The acceptance contract is in [the implementation plan](ALERTS_RELIABILITY_AND_UX_PLAN.md). Existing Focus, Break and sidebar edits were present before this work. Preserve them. Live browser testing is deferred at the user's request.

## Progress journal

| Workstream | Current checkpoint | Remaining verification |
| --- | --- | --- |
| Model and policy | Shared model, planner, category and item policy integrated. | Deadline, quiet-hour, pause and legacy-default tests run in Node. |
| Browser | IndexedDB journal, audio bus, deadline executor and local actions integrated. | Fake IndexedDB and audio tests cover ownership and cancellation. Physical audio, freeze and permissions remain open. |
| Desktop | Native journal, recovery, attention window, tray and namespace-fenced IPC integrated. | Native unit tests run separately. The platform matrix below remains open. |
| Sources | Local and remote timers, tasks, calendar, routine and maintenance use the shared planner. | Integration tests include task timing, calendar recurrence and passive timer handoff. |
| UI | Header bell, grouped actions, category/item controls and real-adapter test integrated. | Keyboard, zoom, motion and assistive technology checks await permission for live testing. |
| Regression expansion | Added stricter cases for tasks, habits, goals, promises, challenges, Focus, Break and analysis. | Final commands, suite counts and any environment failures are recorded below. |

## Integration checklist

- [x] Replace the legacy scheduler, retaining navigation and workspace status notices.
- [x] Route timer, task, calendar, routine and maintenance facts through shared policy.
- [x] Persist occurrences and distinct snoozes and read legacy delivery identities.
- [x] Wire workspace revocation, grouped controls, header bell and redacted diagnostics.
- [x] Integrate category and contextual settings, user gesture activation and actual-adapter testing.
- [x] Implement native journal recovery, attention controls and background lifecycle.
- [x] Complete stricter domain, cross-feature and delivery regression passes.
- [x] Record final build and test commands and any outstanding platform limits.
- [ ] Verify the live browser and desktop matrix when the user requests that testing.

## Resuming work

Inspect `git status --short` (new files can be untracked) and read the most recent journal entry here. Contracts live in the shared model and policy modules. Never enable both old and new playback owners for a source. Stop and Snooze must affect only the local occurrence. A timer must continue counting after its alert is acknowledged. Keep browser and desktop installations independent.

Use `npm test`, `npm run typecheck`, `npm run build` and `cargo test --manifest-path src-tauri/Cargo.toml` to check the integrated work. Native library/toolchain failures and deferred physical checks belong in this document alongside passing results.

### Browser executor checkpoint

The web journal now uses IndexedDB transactions for installation leases, claims, reconciliation, acknowledgements and distinct snoozes. It waits for source reconciliation before delivery, uses deadline wakeups with a worker and a health fallback, and stores banner and audio results separately. A dedicated activated Web Audio bus supplies finite chimes and looping alarms with ramp and teardown. Automated fake IndexedDB coverage checks competing claims, stop fencing, migration and reconciliation; a fake AudioContext checks normalized gain and finite chime scheduling. These tests do not establish audible output or verify browser freeze, tab leadership, notification presentation or real-device behavior. Browser ownership preference, recovery under suspension, active policy changes and retry paths need integration testing; delivery remains subject to browser lifecycle restrictions.

### Desktop lifecycle checkpoint

`desktop_lifecycle.rs` supplies native-persisted background-close behavior before
settings hydration, a taskbar fallback when tray access is uncertain, and a
single-instance Open-only loopback handshake before scheduler startup. Existing
tray actions gain local Stop all, and Quit stops sound before exiting. The
isolated `public/attention.*` surface reads and acts on the native active queue
through callbacks; it does not maintain another active-alert store or mount the
main application. A focused main receives the shared panel event; other cases
request one activation of a newly created alarm window. Explicit app-command
ACLs limit that window to native active reads and validated Stop/Snooze actions.

- [ ] Verify second-launch Open and one scheduler owner on Windows and Linux.
- [ ] Verify close-before-hydration and native preference recovery across restart.
- [ ] Verify tray creation failure and GNOME without shell tray support retain
  accessible taskbar/window-list controls.
- [ ] Verify Stop/Snooze/Stop all from attention and tray while the main renderer
  is deliberately unresponsive; distinct snoozes must remain in the native queue.
- [ ] Verify cancellation/logout refreshes the native attention view without
  leaving stale active cards or restarting stopped sound.
- [ ] Verify current-workspace behavior and denied activation separately on
  Windows, GNOME Wayland, KDE Wayland, and X11; presentation is best effort.
- [ ] Verify closing/collapsing the view does not acknowledge sound, and that main
  drafts, geometry, fullscreen and pinned state remain unchanged.
- [ ] Verify alarm-window OAuth/filesystem/schedule-replacement IPC is denied.
- [ ] Verify keyboard access, 200% zoom, high contrast, light/dark themes and
  screen-reader announcements on the native surface.

`node --check public/attention.js` passes. Native build results are recorded by
the native workstream. No physical desktop/browser checks have been performed.

## Settings and contextual controls verification

- Added validated category policies with legacy defaults, import/export sanitation, category reset, distinct alert volume and all-alert sound pause. Continuous sound remains opt-in.
- Focus sessions and standalone Break records carry contextual overrides through local state and passive timer snapshots; task overrides travel through task editing and reminder planning. Existing Break sound/banner choices remain available.
- Added category editor, calendar source opt-ins and actual-executor immediate/background test with separate user-reported sound and banner results.
- Policy regression tests exercise migration, quiet exceptions, pause, validation, master mute and task edit-to-planner propagation. Full `npm test` and `npm run typecheck` passed after these changes. Actual OS audio, background behavior, keyboard and visual accessibility require platform testing; no live browser was used.


## Passive timer replication implementation checkpoint

The account timer document (`users/{uid}/focusActive/current`) now carries an additive, versioned `alertSnapshot`. The existing lease fields remain compatible with previous clients. The snapshot contains only alert clock/phase facts, the origin's Flow interval, an immutable task-target deadline, and per-Break channel choices. Notes, distractions, subject, task history, attribution, and queues are omitted. `useFocusTimer().remoteTimerAlerts` exposes the read-only projection and `live`/`stale`/`unavailable` status. Receipt never adopts the remote timer, advances a phase, or saves time.

Alert identity includes the origin device and web/desktop runtime. Tabs in one browser installation exclude their own source, while browser and desktop are independently eligible even if their base device IDs happen to match. Normal browser storage and the Tauri WebView already persist separate device IDs. The legacy ownership lease still uses its existing device ID to preserve ownership compatibility.

Publishing uses the existing account transaction and heartbeat. Timer edits reconcile immediately; retry callbacks recheck the current run and disposal state. A stopped/paused local timer reconciles a surviving same-device lease on startup. An elapsed cycle Break or standalone countdown remains available for five minutes after timer removal; an early cancellation removes its schedule. Local alert Stop/Snooze never writes this account document. A remote domain Stop/Pause/phase change updates or removes the source once synchronization succeeds.

A missing heartbeat marks the source stale but does not cancel its deadline. Offline receivers can ring a previously received schedule and cannot know about remote cancellation until reconnected. A cache miss does not prove deletion; an authoritative server deletion clears the source. After server reconciliation, older cached updates cannot resurrect a removed schedule. Listener disposal and a render-time account guard prevent previous-account sources from appearing in the next account. Legacy clients without `alertSnapshot` retain conflict/lease behavior but do not originate passive alerts until updated. Device-only workspaces do not publish account snapshots.

Verification completed at the pure source/receiver boundary:

- [x] Stable origin deadlines and revisions; changed targets/phases revise occurrences.
- [x] Private timer content excluded from passive snapshots.
- [x] Natural Break completion retained; early cancellation and expired retention excluded.
- [x] Malformed/version-incompatible and mismatched-owner records rejected.
- [x] Local acknowledgement has no domain mutation path.
- [x] Stale lease/offline cache keeps a known schedule; server cancellation clears it.
- [x] Browser-tab exclusion and independent desktop eligibility.
- [x] A stale cache cannot resurrect a server-confirmed cancellation.
- [ ] Live two-device Firestore propagation, Stop-local/Snooze-local and remote domain cancellation exercised on connected accounts.
- [ ] Packaged desktop plus browser audio, offline/reconnect and account-switch delivery verified on actual runtimes.

The checked cases are automated source tests, not evidence of OS presentation or audible playback. Planner/executor integration and device acceptance remain separate release gates.


### Source, planner and timer-domain regression checkpoint

Automated source/receiver and planner tests now cover origin deadlines, stable heartbeats, changed duration/lead/Flow identities, browser-versus-desktop eligibility, offline cache ordering, server cancellation, contextual overrides, local acknowledgement, route restrictions, spring/fall DST, backward/forward clock movement, and midnight routine recovery. The planner includes the previous local day so a routine due just before midnight can still receive grace or missed classification after resume.

Strict domain fixtures cover running/paused clock restoration, duplicate checkpoints, study-day boundaries, paused gaps, cycle Break target caps and idempotent ledger merging, completed countdown recovery, saved/pending/live calendar deduplication, and conservation between analysis totals and daily series. Confirmed fixes normalize duplicate/overlapping focus intervals before attribution and cycle Break recovery; corrupt restored interval metadata no longer poisons the clock. An explicitly configured silent Break keeps its visual occurrence even when both legacy channels are off.

The targeted run passed **115 tests in 24 files**, including 8 passive source tests, 10 planner tests and 8 strict timer-domain tests. This is utility/journal verification; actual browser/desktop sound, Firestore propagation, renderer failure and OS presentation remain untested. No live browser was used. Executor/scheduler review findings about stale-state publishing, snooze ancestry and horizon retention were passed to their integration owners for correction and separate verification.

### Handoff after the coverage expansion

| Area | Regression scenarios and production entry points |
| --- | --- |
| Delivery | `alertWebExecutor`, `alertWebStore`, `alertWebAudio`, `alertHandoff` cover two owners, failure backoff, Stop during submission, pre-playback owner crash, namespace fencing, migration and missed dismissals. |
| Tasks and goals | `taskCommands` drives persisted offline commands through planning and the journal. It checks reschedule after snooze, completion, and goal deletion with surviving children, tasks and other linked calendar goals. |
| Habits | `habitDomain` covers the unfinished current day, earlier review dates, skipped numeric values, rest dates, streaks, weekly opportunities, baseline debt, invalid restored values and a DST transition. |
| Promises and challenges | `promiseHealing` exercises transaction retries, healing limits and archive restoration. `dayChallenges` covers invalid recovered data, an open challenge moving and a resolved challenge repeating over a year boundary. |
| Focus, Break and analysis | `timerDomainInvariants`, `timerAlertReplication` and `alertPlanner` check restart and clock changes, interval merging, study-day attribution, total conservation, quiet hours, passive cancellations and visual-only Break reminders. |
| Desktop | Native tests cover fencing, channel independence, restart/corruption, OS lock release, fragmented Open replies and outdated panel acknowledgements. `desktopCapabilities` checks the alarm window's command allowlist. |

The main scheduler preserves the persisted root of a snooze while its source is loading. It keeps active rolling Flow/routine occurrences across the planning horizon and retires them on confirmed removal or disablement. The native adapter uses the persisted workspace fence for actions during hydration. Browser journal queries use a namespace index, upgraded in place. The legacy ledger receives handled occurrences and pending snoozes for downgrade compatibility.

The desktop implementation uses a synced, atomically replaced JSON journal in the app-data directory (`alerts-v1.json`). This choice kept the offline build within its available dependencies. It rewrites a snapshot on durable changes. Large-queue cost and target-device latency still need measurement. The single-instance file lock releases on process exit and is independent of the Open IPC listener.

`npm run typecheck` now includes every TypeScript test file. `npm test` runs each file in an isolated process with strict unhandled-rejection handling, a 90-second timeout per file and a combined failure summary. The test runner compiles the same source aliases used in the app. Keep individual integration assertions on persisted records and independent channel results when extending the suite.


### Verification results, 14 November 2026

| Check | Observed outcome |
| --- | --- |
| `TZ=Asia/Kolkata npm test` | 389 passed across 82 files. No failed, skipped or cancelled tests. |
| Timezone reruns | 85 timing-sensitive tests in nine files passed in UTC and again in America/Los_Angeles. Includes Focus, Break, task recurrence, calendar, habits, challenges, analysis and executor cases. |
| `npm run typecheck` | Passed for the application and all TypeScript tests. |
| `npm run build` and `npm run build:tauri` | Both production frontend builds passed. Vite reported chunks over its 650 kB warning threshold. Web build generated the service worker and precache. |
| `cargo build --offline --release --manifest-path src-tauri/Cargo.toml` | Optimized Linux desktop executable built successfully after the desktop frontend build. No installer or release was produced. |
| `cargo test --offline --manifest-path src-tauri/Cargo.toml --lib` | 15 passed. The single-instance loopback and OAuth callback integration tests both failed at TCP bind with EPERM in the sandbox. OS file lock exclusion/release, fragmented response decoding, OAuth state/PKCE, native alarm recovery and generation tests passed. |
| `node --check public/attention.js` and `git diff --check` | Passed. |

**Next steps for device verification.** Run the full Rust suite on a host permitting loopback sockets. Follow the platform checklist above when live testing is authorized. Verify actual audible output and OS banners separately, including mute, device changes, suspension, simultaneous reminders, relaunch and an unresponsive renderer. Check the simulated downgrade using a disposable workspace, latest journal read, and a pending snooze. Record observed Stop and start latency, accessibility checks, and multi-device results here before publishing a release.
