# Karmyatra alerts: reliability and unified experience

Status: implementation plan, not an implemented fix. Audited 14 November 2026 against Karmyatra `9a5176a` (v1.10.0) and the local Super Productivity clone `3650a66477`.

## 1. Decisions confirmed with the user

| Topic | Required behavior |
|---|---|
| Desktop attention | Bring the alarm forward on the user's **current OS workspace**, without intentionally switching them to the app's old workspace. Normal window presentation; fullscreen is optional. |
| Closing desktop window | Keep reminders running in the background; provide an accessible Open and Quit path. |
| Quiet hours | User chooses exceptions per alert category. |
| Sleep/resume | Ring recent overdue alarms within a configurable grace period; older alarms enter a missed-alert summary. |
| Calendar coverage | Manual, ICS, and Google events, with opt-in controls. |
| Multiple devices | Ring every enabled installation, including concurrent browser and desktop runtimes. |
| Stop action | Stop only on this device/runtime, not other devices. |
| Alarm mode | Optional continuous ringing until manually stopped, with optional gradual volume increase. No vibrations work. |
| Product quality | Unified settings and polished contextual controls matching the existing site, not just backend changes. |

Browser tabs sharing one installation should coordinate one playback owner; this prevents accidental tab duplicates without suppressing the user's requested browser-plus-desktop or cross-device alerts. Stopping a timer is a domain action; stopping its alarm is a separate, local acknowledgement.

Proposed numeric defaults below are tuning recommendations, not user-approved immutable requirements. Preserve existing choices during migration. Ask before expanding scope into push infrastructure, autostart, sleep prevention, compositor extensions, or OS-scheduled launch.

## 2. Audit: what exists and what fails

Evidence is distinguished from inference. The audit traced all scheduling/audio entry points found by repository-wide searches, their callers, lifecycle, settings, native code, service worker, and relevant tests. It did not reproduce every reported failure on physical Windows/Linux/browser installations.

| Finding | Evidence in current code | Consequence and priority |
|---|---|---|
| Foreground desktop chimes use Web Audio | `src/utils/focusSound.ts:350` calls `initContext()` and schedules oscillators. It neither invokes native alarm playback nor resumes suspended audio. Native queue deliberately skips sound when main window is focused (`src-tauri/src/lib.rs:673`). | **P0:** foreground desktop sound depends on WebView audio state despite native audio support. |
| Focus audio activation depends on ambient selection | `src/hooks/useFocusTimer.ts:597` returns before audio activation when ambient sound should not start. Default ambient is `none`. Desktop `resumeFromUserGesture()` returns true without checking the Web Audio context. | **P0:** a fresh session can reach its alarm with audio unprepared. Isolated stub check confirmed readiness=true, zero resume calls, and oscillator scheduling on a suspended context; actual audibility remains a platform test. |
| A delivery attempt is treated as completion | `NotificationScheduler.tsx:504` marks delivered after dispatch; `playChime()` returns no result. Failed system submission changes delivery to `muted`, leaving terminal status. Native result combines banner and sound loosely. | **P0:** failures become terminal and disappear without useful recovery or explanation. OS submission is not proof of display or hearing. |
| Completion sound has more than one owner | Timer hook plays a completion chime at `useFocusTimer.ts:574`; scheduler and native queue have their own paths. | **P0:** policy and deduplication are bypassed; break completion can sound from multiple tabs or vary by foreground state. |
| Native queue cannot persist across process restart | `NotificationQueueState` stores alarms/fired records in memory. `replace_scheduled_notifications()` clears/replaces the entire pending map. | **P0:** restart requires renderer reconstruction; no durable claim, retry, or active-alarm recovery. Persistence alone will not run the app after Quit. |
| Native scheduling has no revision fence | `NotificationScheduler.tsx:614` submits asynchronous replacements without a native generation check; Rust removes due work before performing effects. | **P0 risk:** stale replacement or cancellation racing an in-flight dispatch may re-arm or emit obsolete work. Needs deterministic race tests. |
| Native snooze reuses an already-fired ID | JS snoozes the same ID; Rust refuses IDs in its `fired` map. | **P0:** native rearming is rejected; any later alert relies on renderer recovery rather than native ownership. Use a distinct snooze occurrence. |
| Quiet-hour and pause rules differ by path | `deliverDue()` exempts some visible timer alerts; native scheduling filters them earlier; direct timer chime bypasses scheduler policy. | **P0:** identical preferences produce different foreground/background behavior. |
| Automatic native window path is inactive | `DesktopBridge.tsx:68` explicitly clears the immersion alarm. The older fullscreen code still exists in Rust. | **P1:** documentation describes automatic presentation that this bridge no longer schedules. Replace through the unified attention policy, not by reactivating a stale second scheduler. |
| Notification listener cleanup is incorrectly typed | `notifications.ts:101` expects a returned function; pinned notification plugin returns `PluginListener` with `remove()`. `tauri-global.d.ts` masks this mismatch. | **P0:** isolated check reproduced `unlisten is not a function`. Use official types or a verified native adapter. |
| Foreground detection is inconsistent | Rust checks main-window focus; JS sometimes checks visibility alone and sometimes visibility plus focus. | **P1:** a visible but unfocused window can be treated as adequately notifying the user. Presentation state must not decide whether audio is eligible. |
| Ambient controls can alter native alarm volume | Rust `NativeAudioEngine::set_volume()` updates ambient and alarm sinks. JS ambient fades call the same volume command. | **P0/P1:** an ambient fade can fade an unrelated alarm; new native chimes also replace the prior sink. Separate buses and explicit arbitration. |
| Calendar event reminders do not exist yet | `CalendarEvent` has no reminder fields; `EventEditor` has no reminder editor; `buildPlan()` consumes tasks and timers, not calendar events. | **P1:** this is missing coverage, not merely failed delivery. Include manual and imported occurrences. |
| No actionable alert history or complete test flow | `NotificationPermissionStatus` tests notification submission only. | **P1:** users cannot distinguish sound blocked, muted, quiet hours, expired, or scheduling failed. |
| Master sound does not control every sound source | Web notifications request `silent:false`; celebration audio is separate in `src/lib/confetti.ts`. | **P1:** clarify app-audio vs OS-banner audio; avoid a misleading all-sounds mute promise. |
| Web scheduling still depends on live execution | Dedicated worker posts due IDs to the page; service worker displays notifications and handles clicks only. | **Platform constraint:** a worker is not a guaranteed closed-browser or frozen-tab alarm service. |

### Coverage inventory

| Source | Today | Planned integration |
|---|---|---|
| Pomodoro/Ultradian focus target | Central schedule; focus continues past target | One alert occurrence; do not change overtime behavior. |
| Cycle short/long/recovery break end | Native schedule plus hook transition/chime | One alert; timer transition and audio acknowledgement remain separate. |
| One-minute break warning | Scheduler, dependent on existing notification settings | Optional gentle one-shot; expires when break ends. |
| Flow milestones | Timer callback plus central schedule | One occurrence per interval revision/milestone; coalesce missed milestones. |
| Task focus target | Central schedule | One occurrence per run/task/target revision. |
| Standalone Break countdown | Active/completed Chill records | Persist completion occurrence independently of timer removal. |
| Standalone Break count-up | Optional reminder, manually set again | Clear “after starting” versus “from now”; optional repeating interval later. |
| Scheduled tasks | Global plus per-task enablement; foreground snooze | Unified editor, native/web snooze, local acknowledgement. |
| Calendar events | Missing | Manual/ICS/Google; occurrence identity, source opt-in, local overrides. |
| Daily planning/reflection/weekly review | Scheduler | Same policy and history; calm defaults. |
| Backup and calendar sync attention | Scheduler | Coalesced actionable notices; resolved issues cancel pending notices. |
| Untracked time | Separate contextual card | Keep its useful assignment flow; share dismissal/presentation conventions. No forced sound. |
| Save/error/celebration feedback | Toasts and separate audio | Keep transient feedback lightweight; route app sound through a shared master gate. |

Reviewed integration areas also include `App.tsx`, `WorkspaceApp.tsx`, SettingsContext/registry, task inspector/Today agenda, Focus/Break controls, `useChillTimer`, `taskReminders`, service-worker click routing, calendar import/cache/sync, Tauri capabilities/configuration, and the pinned notification plugin source.

## 3. Product contract and platform limits

The goal is dependable, observable delivery within platform capabilities, not an impossible promise of zero missed alarms in every machine state.

| Runtime/state | Supported target | Honest limitation |
|---|---|---|
| Desktop process alive, computer awake | Rust schedules and plays audio whether main WebView is focused, hidden, minimized, or unresponsive. | Audio output failure, OS mute, device disconnect, and process failure can prevent hearing. |
| Desktop window closed | Background operation continues; Open/Quit and Stop remain reachable. | Tray creation is not proof the shell visibly exposes it. GNOME without tray support needs a taskbar/reopen fallback. |
| Desktop sleep/hibernate | Reconcile once after resume; grace policy and missed summary. | Normal app timers cannot play while the machine sleeps. No wake-timer promise. |
| Explicit Quit/reboot | Recover persisted eligible work on next launch. | No alarms during process exit; launch-at-login is a separate opt-in feature, not implied by close-to-background. |
| Chrome/Edge/Firefox/Safari, live web page | Shared scheduler, worker wakeups, user-activated Web Audio, OS notification fallback. | Background throttling, freeze/discard, browser autoplay rules and tab mute remain authoritative. |
| Closed browser/PWA | No local alarm promise. | Server push would require a separate service and network, and still would not guarantee continuous custom sound. |
| Different OS workspace | Try to present an alarm surface there, with native sound continuing independently. | Windows focus restrictions and Linux compositor policies can refuse activation or placement. |

Do not use inaudible playback, busy polling, or automatic wake locks to evade browser lifecycle policies. Do not require GNOME extensions, `wmctrl`, or undocumented Windows virtual-desktop APIs for core reliability.

## 4. Target architecture

One logical alert system with two platform executors. React becomes a view/controller, not the delivery authority.

```mermaid
flowchart TD
  A["Timer, task and calendar facts"] --> B["Pure planner and policy"]
  B --> C["Versioned alert commands"]
  C --> D["Desktop: durable Rust service"]
  C --> E["Web: transactional alert store"]
  D --> F["Audio, banner and attention adapters"]
  E --> F
  F --> G["Channel results and local history"]
  G --> H["Alarm panel and settings status"]
  H --> C
```

### Model and invariants

An `AlertOccurrence` contains schema version, account/workspace namespace, installation ID, source kind/reference, source revision, occurrence key, due time, optional expiry, policy snapshot, and typed navigation target. A source occurrence is distinct from a delivery attempt and from a snooze occurrence.

Separate occurrence lifecycle (`planned`, `armed`, `active`, `snoozed`, `acknowledged`, `cancelled`, `expired`) from channel results (`not-requested`, `queued`, `accepted`, `running`, `blocked`, `failed`, `unknown`). “Banner submitted” and “audio engine started” are the strongest claims available without user confirmation. Never claim “heard”.

Required invariants:

1. One occurrence per semantic event per installation; one playback owner within that installation.
2. A notification banner succeeding does not hide an audio failure.
3. Stop/Snooze are idempotent and fenced by occurrence/revision. Late start responses cannot restart a stopped alarm.
4. One audible alarm mix per installation; simultaneous occurrences remain individually actionable.
5. Disabling/cancelling an occurrence invalidates its pending retries and playback token.
6. Acknowledging an alert never completes a task, stops a timer, or changes recorded time.
7. Account changes revoke the previous namespace before installing another schedule.
8. In-app rendering, OS banners, audio, and window activation have independent outcomes.
9. All due-time checks revalidate cancellation, policy, ownership, and expiry before side effects.
10. No external OS side effect can be transactionally exactly-once with local storage. Use idempotent logical activation, stable IDs, durable attempts, and explicit recovery for uncertain outcomes.

### Persistence and ownership

**Desktop:** a small Rust-owned SQLite alert journal is the proposed choice for atomic state transitions and recovery; add one maintained SQLite dependency only after reviewing build/size compatibility. Store occurrences, attempts/channel outcomes, local acknowledgements, and active namespace/revision. This is an alerts database, not a migration of all application data. Use bounded retention and sanitized metadata.

**Web:** an isolated IndexedDB alerts database with transactional claims, leases, acknowledgements, and history. Use Web Locks when available and IndexedDB transactions as the correctness fallback; localStorage check-then-set is not an atomic lock. BroadcastChannel communicates updates, but does not grant ownership. Audio leadership should prefer a visible audio-ready tab and yield on freeze/pagehide. New owners reconcile durable state before emitting.

**Domain-to-alert handoff:** persist the timer/task/event change first, then reconcile its schedule revision. Show “Arming…” until executor acknowledgement. If persistence succeeds but scheduling fails, retain the domain change, show “Reminder needs attention”, and retry idempotently. Do not falsely show “armed”. Native startup replays only the validated active namespace; renderer hydration reconciles domain revisions and removals. Logout explicitly revokes persisted schedules and stops audio.

Avoid periodic full-map rewrites. Submit ordered, revisioned upserts/cancellations or a revisioned full snapshot for recovery. Native rejects older revisions and returns accepted revision plus pending/active state. Reject invalid time, volume, source kind, action, route, and oversized payloads at the IPC boundary.

### Scheduling and recovery

Use absolute deadlines with a monotonic waiting mechanism; after clock changes/resume, recompute from domain semantics. Duration timers must distinguish elapsed duration from wall-clock adjustments. Calendar events use original instants/timezone semantics; daily routines use the user's local civil time. Add explicit tests for backward/forward clock jumps and DST.

Native scheduling must not block behind audio-device initialization or a stalled notification backend. Claim due work transactionally, then dispatch independent bounded work to channel adapters. Audio start/stop use generation tokens. Stop has priority over pending starts. A timeout is an uncertain result, not permission to start a second playback backend blindly.

Retry transient failures with a bounded schedule (proposed 1s, 3s, 10s) within expiry. Do not repeatedly retry permission denial. An audio-device-change event can trigger recovery for a still-active continuous alarm; a stopped alarm stays stopped. Missing device or failed native audio is visible in the alert panel. Browser fallback on desktop must be explicit and generation-fenced, not a silent duplicate owner.

On resume/relaunch, proposed timer grace is five minutes, configurable. Older never-started alarms become a grouped missed summary. Drop stale pre-break warnings. Coalesce Flow milestones rather than replaying a sequence. A continuous alarm that was already active remains locally unacknowledged; apply the documented resume policy to its sound and expose it persistently rather than losing it. Do not flood the user with historical chimes.

## 5. Audio: chime and continuous alarm

Create distinct `ambient`, `alerts`, and `feedback` buses under the master app-audio gate. Ambient fade/stop must never change alarm gain or ownership. An optional duck of Karmyatra ambient sound during an alarm restores the previous user level afterwards. Do not change system volume.

| Mode | Behavior |
|---|---|
| Silent | Visual alert/history; independently selected OS banner. |
| Chime | One finite motif; show the alert until handled where appropriate. |
| Alarm | Loop a motif with a short gap until the user stops/snoozes it or cancels its source. No hidden ten-minute cutoff. |

Proposed ramp: start at 15% of the selected alarm maximum, reach that maximum over 20 seconds; offer Off/10s/20s/30s/60s. Use an audio-engine gain envelope, not React render ticks. Do not reset the ramp on rerender or schedule reconciliation. Zero volume means intentionally muted, not playback success. Cap peaks and apply attack/release envelopes to avoid clicks.

Desktop uses Rust/rodio for **all** alarm playback, including foreground and previews. Web prepares a dedicated AudioContext inside Start/Enable/Test gestures even when ambient sound is None. Track state changes; if blocked, offer “Enable sound” without a late burst of queued oscillators. Stop disconnects sources and invalidates async decoding/resume operations. Precache small owned/licensed audio assets if assets replace procedural tones.

Keep one active audio sequence for simultaneous alarms; group their cards and expose Stop all on this device. Do not discard quieter/lower-priority occurrences or replace them silently. Preview is short, explicitly user-triggered, independently stoppable, and cannot stop or restart a live alarm. If a real alarm fires during preview, the alarm wins.

OS notification sound is platform-controlled. Prefer silent OS banners when Karmyatra plays its own alarm **where the installed backend supports it**. The pinned Tauri plugin does not provide a universal desktop silent flag; verify or extend the adapter before promising this. App mute cannot honestly guarantee silence of OS-generated banner sounds.

## 6. Desktop window, tray and actions

Replace the inactive break-immersion scheduler with one attention adapter driven by alert occurrences. Do not resurrect fullscreen takeover as the default.

1. Start native alarm sound independently of presentation.
2. If main is on the current workspace and safely reusable, show/unminimize it and display the shared alarm panel without discarding drafts or forcing navigation.
3. Otherwise prefer a small, dedicated alarm window on the active workspace, backed by the same native service. It must not mount another timer engine, authentication flow, or full workspace scheduler.
4. Request activation once. If denied, retain the panel, request user attention/taskbar indication and post the configured OS notification. Do not repeatedly steal focus.
5. Stop/Snooze work from the alarm panel, tray, and supported notification actions. Rust handles critical actions even while the main renderer is hung; app navigation waits for renderer readiness.
6. Preserve window geometry, fullscreen/maximized state and existing always-on-top behavior. Avoid changing the main window merely to show a small alarm. User rearrangement during the alarm should not be overwritten on dismissal.

Windows implementation spike: use supported virtual-desktop APIs to detect whether the existing window is current; evaluate a newly created alarm window on the current desktop. A hidden/reused window may remain on its old desktop. Tauri's cross-workspace flag is unsupported on Windows. Do not use undocumented COM interfaces or force desktop switches.

Linux implementation spike: test Fedora GNOME Wayland, Arch KDE Wayland, and Arch X11 separately. Wayland activation is compositor-controlled; detect the actual backend/capabilities, not just `WAYLAND_DISPLAY`. X11 workspace hints are requests, not proof of placement. Optional compositor-specific integration is a later, explicit choice if generic APIs cannot meet the desired experience.

Register native notification actions before showing notifications. The pinned plugin supports desktop action reporting but Windows Action Center clicks have limitations; retain app/tray controls. Return actual listener handles and clean them up correctly. Give the alarm window only read-active-alert and validated acknowledge/snooze permissions.

Close-to-background must survive before React settings finish loading. Persist the preference natively. If a usable tray/reopen path cannot be established, minimize to taskbar rather than hide into an inaccessible process. Add a single-instance mechanism so relaunch opens the existing process. Explicit Quit stops audio and exits; clearly state that alerts stop until reopening. Autostart remains opt-in and separate.

## 7. Unified UI and settings specification

This is a first-class UI workstream, not a follow-up polish task. Reuse existing Radix dialogs, Button/Input components, popup/panel tokens, serif section headings, rounded surfaces, Lucide icons, motion policy and light/dark themes. Use the existing `Audio & Alerts` destination; eliminate duplicate ownership of controls scattered across settings categories.

### Audio & Alerts page

Five compact sections with progressive disclosure:

| Section | Contents |
|---|---|
| Delivery check | Sound, OS-banner and background capability shown separately; “Test alert” and contextual repair action. Never show “fully reliable” based on permission alone. |
| Sound | Master app sound; separate ambient and alert volumes; motif picker with short preview; continuous/ramp controls appear when relevant. |
| Alert categories | Focus target, cycle break end, standalone countdown, count-up reminder, Flow/task targets, task schedules, calendar, routines, maintenance. Each row shows its effective mode and expands to policy controls. |
| Quiet hours and pause | Schedule, per-category exceptions, and clear pause scopes: routine reminders vs all alert sound. Show the effect on an already-running alarm. |
| Desktop and recovery | Bring forward/current workspace preference, keep running after close, optional fullscreen, overdue grace, privacy on lock screen, and background test. |

Use summary rows instead of a wall of toggles: “Break ends · Alarm · rises over 20s · bring forward”. Category detail includes enabled, sound mode, optional banner, desktop attention, quiet-hours exception, and “Use category default”. Advanced settings stay collapsed. An override badge identifies session/item-specific choices.

### Contextual controls

One reusable `AlertControl` appears beside Focus, Break, task scheduling, and calendar scheduling. Its compact label reflects the **effective** outcome: “Alarm at 4:30 PM”, “Chime in 5 min”, or “Silent during quiet hours”. Clicking opens the same editor vocabulary everywhere.

Focus: “When target is reached” and “When break ends” are distinct. Stopping the target alarm leaves overtime counting. Starting a break is a separate action.

Standalone Break: countdown alert follows its end; count-up reminder explicitly says “after starting” before start and “from now” when edited mid-run. Keep “Set again”; repeating reminders are optional subsequent work, not confused with continuous sound.

Tasks: snoozing the reminder never changes the scheduled task time. Calendar: put reminder controls outside the imported event's read-only fieldset; edit Karmyatra reminder overrides without implying Google Calendar writes. Source opt-in copy warns about duplicate notifications from other calendar apps.

### Shared alarm panel

Show title, source, scheduled/elapsed time, and at most three primary choices: **Stop alarm**, **Snooze 5 min** with a duration menu, and a contextual action such as **Start break** or **Open event**. Stop has immediate feedback and does not close an unsaved form. Explicit labels distinguish stop sound from stop timer.

The panel remains until handled. Closing/collapsing its view does not silently acknowledge an alarm: collapse into a clearly visible ringing bar with Stop/Snooze. Escape collapses without navigating; native window close hides the surface only if a usable control remains, otherwise shows a compact state. No accidental backdrop acknowledgement. For a deliberately modal version, trap/restore focus; ordinary informational reminders remain nonmodal.

Simultaneous alarms appear in one grouped panel, not stacked modals. Stop all explicitly says “on this device”. A single stopped card cannot restart because another channel reports late. Task completion/starting another phase cancels obsolete source alerts through the domain service.

### Alert center

An existing-shell bell entry opens a lightweight panel with **Active**, **Upcoming**, and **Recent** views. Upcoming is based on acknowledged executor schedules, not merely proposed entries. Recent distinguishes Stopped, Snoozed, Missed while asleep, Quiet hours, Sound blocked, and Banner submitted. Details contain timing and a repair action; technical logs remain in diagnostics.

Keep ordinary successful chimes out of attention badges. Badge only actionable/unacknowledged items. No separate dashboard or noisy gamification. A missed-alert summary provides Open, Dismiss, and an optional ring-now action.

### Test and accessibility

“Test alert” exercises the actual selected platform adapter and effective category policy. Offer an immediate test and a cancellable 10-second background test. Ask “Did you hear it?” / “Did the banner appear?”; submission alone cannot answer these. Native preview must test native audio rather than a WebView approximation.

Cover keyboard navigation, visible focus, screen readers, 200% zoom, narrow layouts, dark/light/high-contrast and reduced-motion modes. Announce the alert once, not every elapsed second. Stop must be usable without colour recognition or hover. Keep large Stop/Snooze targets and avoid flashes. On lock screen, offer generic titles instead of private task/event text.

## 8. Calendar and cross-device semantics

Manual/ICS/Google each have opt-in source controls. The scheduler subscribes globally, independent of visiting Calendar. Reuse cached events and subscriptions rather than introducing extra network polling.

Imported events are currently split into day segments. Schedule **once per source occurrence**, not once per segment. Retain original start/end instants, original timezone/floating-time semantics and occurrence identity at import. Existing lossy records need reimport/resync or a clearly described fallback; do not invent lost timezone information. All-day reminders need an explicit local reminder time and should not ring at midnight by accident.

Keep local reminder overrides in a separate source/occurrence-keyed store so refreshes do not erase them. Handle recurring exceptions, moved starts, cancellations, deleted calendars, stale caches, failed sync, offline edits and timezone travel. Changes replace the old revision; content-only edits should not create another occurrence. Do not import provider VALARM/default-reminder behavior blindly.

“Everywhere” requires passive timer-alert replication: today remote focus/Chill is mainly represented as a conflict/lease, not an alarm source. Publish a minimal versioned timer occurrence snapshot to connected installations without granting them timer ownership or duplicating time records. Receiving a remote schedule arms local delivery; Stop/Snooze acknowledgements stay local as requested. Domain cancellation/phase changes propagate when connected. Offline installations cannot know about remote cancellation immediately; UI and documentation must say so.

Do not add cross-device desktop-preferred suppression. Browser and Tauri are independent installations; deduplicate only within each. Google connections/cache are device-local today, so “everywhere” calendar alerts require the event to be available/connected there; do not silently centralize Google credentials or private cache data.

## 9. Policy, migration and operations

Policy precedence: source still valid → category/item enabled → explicit mute/pause → quiet-hour exception → stale/grace policy → requested channel capability. Evaluate before arming and again before starting effects. Quiet hours must not depend on visibility. OS Do Not Disturb controls OS notifications; independent application audio is not universally muted by DND. Never claim automatic DND detection where unavailable.

Migration preserves `soundEnabled`, `soundVolume`, `alertChime`, `alertSystemNotification`, `notificationsEnabled`, quiet hours, pause intent, chime preset, task overrides, and Chill choices. Existing one-shot chimes remain one-shot. Continuous alarm and window takeover must not silently turn on for all existing users. Apply the user's selected background/attention defaults to their setup explicitly. Keep new persisted fields optional with validated defaults, including import/export sanitization.

Migrate old delivered IDs as terminal historical occurrences to avoid replay storms. Rebuild valid pending work from domain state, retain explicit snooze deadlines, and create distinct snooze IDs. Use versioned migration markers; do not run both old and new executors for the same category. Rollback cancels new executor work before re-enabling old delivery. Never revert a stopped alarm into ringing during rollback.

Diagnostics are local and bounded: occurrence ID, due/claimed/started timestamps, platform/backend versions, policy reason, error code, and lateness. Redact titles, notes, credentials and email addresses from export by default. Add user-controlled export for support. No analytics service is needed. Persist failures visibly even if the OS banner path is blocked.

Proposed modules:

- `src/lib/alerts/{model,planner,policy,service,migration}.ts`
- `src/lib/alerts/sources/{focus,break,tasks,calendar,routines,maintenance}.ts`
- `src/lib/alerts/web/{store,ownership,scheduler,audio}.ts`
- `src/lib/platform/{alertTransport,alertCapabilities}.ts`
- `src/components/alerts/{AlertControl,AlarmPanel,AlertCenter,AlertTest}.tsx`
- `src/components/settings/AudioAlertsSettings.tsx`
- `src-tauri/src/alerts/{mod,store,scheduler,audio,notifications,attention,commands}.rs`

Extract real responsibilities; do not build a generic workflow framework. Keep shared wire types versioned and validate TypeScript/Rust behavior with common fixture cases. Remove the duplicate scheduler/hook sound paths after parity is proven. Update `docs/NOTIFICATIONS.md` and `docs/TAURI_DESKTOP.md` to match shipped behavior.

## 10. Implementation sequence and exit gates

| Phase | Deliverable | Exit gate |
|---|---|---|
| 0: reproduce and design | Regression fixtures for silent foreground audio, listener cleanup, snooze IDs, quiet policy and cancellation races; review settings/alarm wireframes. | Failures reproduced at appropriate seams; platform limitations and UI vocabulary agreed. |
| 1: reliable foundation | Extract planner/policy; durable occurrence/channel state; versioned transport; native foreground/background audio ownership; web activation; listener fix. | Focus/Break one-shot alerts work through the same executor; no terminal-success lies or duplicate owners. |
| 2: continuous alarm + UI | Loop/ramp/stop/snooze; audio buses; AlarmPanel, contextual AlertControl, unified settings, actual-adapter test. | Stop works during renderer failure on desktop; gain isolation; keyboard/theme/zoom review; no unstoppable stale starts. |
| 3: desktop lifecycle | Durable queue recovery, close-to-background, single instance, tray/taskbar fallback, current-workspace attention and resume handling. | Packaged Windows/Fedora/Arch scenarios pass or expose explicit unsupported attention behavior without losing sound/actions. |
| 4: complete ecosystem | Calendar sources and overrides; task/routine/maintenance migration; AlertCenter; passive cross-device timer delivery with local acknowledgements. | Every existing alert surface is accounted for; source changes cancel stale work; user-selected multi-device behavior verified. |
| 5: release hardening | Full platform matrix, long-run tests, staged migration/rollback, accurate docs and support export. | No unresolved critical delivery/stop/data-loss defect; measured results attached to release. |

Ship vertical slices with UI and diagnostics alongside the underlying behavior. Do not postpone settings until all backend phases are finished. Do not package a release based only on compilation or mocked notification success.

## 11. Acceptance and practical failure matrix

Proposed awake-device targets under ordinary load: native claim/start request within one second p95 of deadline; live foreground web within two seconds p95; local Stop confirmed within 250 ms p95. These are engineering targets to measure, not guarantees under arbitrary CPU load, OS suspension or disconnected audio. Measure audio start separately from banner submission and renderer paint.

| Test family | Required cases and expected result |
|---|---|
| Every source | Focus/short-long-recovery break, standalone countdown/count-up, Flow/task target, task, each calendar source, routine, weekly review, backup/sync. Test enabled, disabled and changed while running. |
| Audio | Ambient None/on/fading, master mute, zero volume, ramp off/on, output unplug/replug, Bluetooth switch, unavailable device, backend timeout, preview collision, audio permission revoked. No silent false success. |
| Stop races | Start→Stop before async readiness, Stop→new alarm, rapid Snooze, repeated native action, stale tab, renderer reload/crash, shutdown during ring. No orphaned loops. |
| Scheduling races | Pause/resume/extend/skip/delete just before deadline, stale IPC replacement, dropped response/event, source edit during dispatch, simultaneous due occurrences. No obsolete replay after confirmed cancellation. |
| Sleep/time | Short/long sleep, hibernate, clock forward/backward, timezone change, DST gap/fold, midnight, multi-day event. One sensible recovery, never an alarm storm. |
| Lifecycle | Foreground, visible-unfocused, minimized, tray-hidden, no visible tray, process restart, explicit Quit, OS lock, multiple monitors, disconnected monitor, upgrade while alarms exist. |
| Web | Real Chrome and Edge, Firefox, Safari; installed Chromium PWA; private mode; notification denied; blocked audio; worker error; frozen/discarded tab; two tabs; page reload; SW update. Mock success is insufficient. |
| Native platforms | Installed Windows 11 with current WebView2; Fedora GNOME Wayland with/without tray integration; Arch KDE Wayland and Arch X11, including actual audio and notification daemon. Add Hyprland as an explicit tested target, not inferred from Arch results. |
| Notification actions | Banner visible/expired/history, actions unsupported, renderer not ready, notification server restart, duplicate callbacks, wrong-account route. Always retain local app controls. |
| Storage/account | Quota/full disk, corruption, schema migration, abrupt crash, logout/switch, deleted workspace, backup restore. Old-account sound must stop; failure is surfaced. |
| Cross-device | Browser+desktop+another online device ring; one Stop silences only its installation; remote Stop timer cancels as sync arrives; disconnected device reports stale state honestly. |
| UX | Light/dark/high contrast, 200% zoom, small screen, keyboard-only, screen reader, reduced motion, long titles, unsaved modal open when alert fires, grouped simultaneous alarms. |

Test layers: pure planner/policy and fake clocks; transactional store/ownership tests; Rust scheduler/audio-command tests with controllable adapters; web browser integration; packaged manual audio/OS/window checks. Use golden fixture parity for policy/IPC. A service-worker mock cannot validate actual OS display. A rodio command success cannot prove speakers were audible.

Baseline audit validation: `npm test` passed **306 tests in 68 files**, zero failures/skips. `npm run typecheck` passed. Existing tests cover notification submission fallback, task reminder rules, and timer helpers; they do not establish end-to-end alert reliability. Native hardware, OS-window, and actual sound tests were not run in this planning pass. No application behavior was changed.

## 12. Super Productivity: adopt deliberately

| Local clone reference | Useful pattern | Karmyatra adaptation |
|---|---|---|
| `src/app/util/looping-alarm.ts` | Generation tokens, one loop owner, deterministic teardown | Use in both adapters; do not copy its hidden ten-minute limit because user requested until stopped. |
| `features/reminder/reminder.service.ts` | Occurrence-keyed UI dismissal cooldown | Avoid recurring modal grabs without treating collapse as acknowledgement. |
| `features/reminder/reminder.module.ts` | Alarm-style reminders integrated with actionable UI | Native-owned playback/actions, not tied to dialog mounting. |
| `features/tasks/dialog-view-task-reminders/*` | Grouped reminders, snooze, task actions, keyboard handling | Shared panel; clearer separation between dismissing reminder and unscheduling task. |
| `features/focus-mode/store/focus-mode.effects.ts` | Loop/one-shot exclusion; independent ambient setting | One alert executor and explicit buses. |
| `electron/various-shared.ts` | Window-state preservation and platform-specific raise behavior | Validate Tauri implementations; Electron calls are not portable recipes. |
| `features/take-a-break/take-a-break.service.ts` | Shared teardown for reset/snooze and throttled prompts | Reuse policy/state transitions; do not add forced lock-screen or blocker features. |

## 13. Primary platform references

Read alongside pinned source versions; current online docs can describe newer behavior.

- [Tauri notification plugin: platforms and installation caveats](https://v2.tauri.app/plugin/notification/)
- [Tauri notification API: action listener and platform restrictions](https://v2.tauri.app/reference/javascript/notification/)
- [Tauri 2.12.5 window API](https://docs.rs/tauri/2.12.5/tauri/window/struct.Window.html)
- [Microsoft foreground-window restrictions](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow)
- [Microsoft virtual-desktop window guidance](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nn-shobjidl_core-ivirtualdesktopmanager)
- [Chrome page lifecycle: freeze/discard behavior](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
- [MDN Web Audio best practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices)
- [MDN autoplay behavior](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)

Next implementation step: Phase 0 regression reproductions plus Phase 1 delivery ownership, with the shared settings and alarm components developed alongside Phase 2. No further broad discovery is necessary before starting those slices.
