# Alert Snooze Redesign, Untracked Time Check-In Upgrade & Firestore Resilience

This update elevates two high-frequency productivity workflows—snoozing active alerts and logging untracked idle time—while eliminating the root causes behind Firestore/Auth network failures, QUIC stream drops, and SDK internal assertion crashes (`ID: 3c6b`) during flaky connectivity.

## User Review & Critical Decisions

> [!IMPORTANT]
> All Phase 1 design and scope choices have been confirmed and lock in the behavior below.

- **Confirmed Decision 1 — Snooze Presets**: The expanded Snooze control provides **1m**, **2m**, **5m**, and **Custom** duration options (removing the legacy `<select>` dropdown everywhere).
- **Confirmed Decision 2 — Viewport-Aware Snooze Expansion**: The Snooze capsule expands **to the right** by default when horizontal clearance permits, and automatically **flips left** (or falls back vertically when both horizontal edges are constrained) when near viewport or container edges.
- **Confirmed Decision 3 — Untracked Time Modal Scope**: The custom task selector includes a **live search bar** alongside **Today**, **Overdue**, and **Tomorrow** tabs ordered identically to the Today workspace, plus **1–5 star quality rating and notes** when logging **Break** time.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Break Rating & Notes at Check-In**: Lets users rate how restorative an untracked break was (1–5 stars) and record session notes directly inside the Time Check-In ("Assign time") dialog when selecting **Break**.
  2. **macOS-Inspired Expanding Snooze Control**: Replaces the two-part Snooze button + native `<select>` dropdown (and the static `Snooze 5 min` button in collapsed alert panels) across the entire app with a single unified Snooze button that smoothly unfolds an adaptive duration capsule.
  3. **Custom Searchable Task Selector**: Replaces the native `<select>` in the Assign Untracked Time modal with a responsive, keyboard-friendly custom task list featuring **Today**, **Overdue**, and **Tomorrow** tabs, preserving Today's exact manual task arrangement, plus live client-side search.
  4. **Firestore & Auth Connection Hardening**: Fixes the underlying causes of `BatchGetDocuments` (`focusActive/current`) retry storms, `ERR_QUIC_PROTOCOL_ERROR` stream drops, `auth/network-request-failed` crashes (`INTERNAL ASSERTION FAILED: Unexpected state (ID: 3c6b)`), and unhandled promise rejections on intermittent networks.
- **Target Audience / Persona**: Daily focus and time-blocking users on desktop (Tauri) and web across Light, Dark, Neumorphism, Reduced Motion, and Low Resource modes.
- **Key Value**: Faster, zero-friction check-ins with hundreds of tasks, cohesive tactile alert controls that never clip off-screen, and silent offline/reconnection stability without console error floods.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Assigning Untracked Time to a Task**:
   - User clicks **Assign time** on the "Time to check in" reminder.
   - Under **Existing task**, instead of a native `<select>`, the user sees a clean search input and three segmented view tabs: **Today**, **Overdue**, and **Tomorrow** (each showing its pending count as quiet unboxed text).
   - **Today** lists pending tasks in the exact manual drag-and-drop order configured on the Today page. **Overdue** lists pending overdue tasks ordered by due/planned date then manual order. **Tomorrow** lists pending tasks scheduled for tomorrow (including projected recurring tasks, which materialize cleanly if selected).
   - Typing in the search bar filters rows immediately; if the active tab has no matches while another tab does, a quiet one-click hint offers to switch tabs.

2. **Logging Untracked Time as Break**:
   - Switching to **Break** inside the Assign Untracked Time dialog reveals an interactive 1–5 star rating row (hover preview, click to select or clear, descriptive mood label) and a **Session notes & remarks** textarea matching the existing Break Review & Break Session Editor experience.
   - Submitting saves the interval, rating, and notes directly into Break history and Today's Schedule.

3. **Snoozing Any Alert Across the App**:
   - Every active alert surface—Alert Center popover (`Active` & `Missed`), Centered Alarm Spotlight dialog, and Expanded/Collapsed Floating Alarm Panel—uses the unified **Snooze** button.
   - Clicking **Snooze** smoothly expands a compact surface outward from the button's edge (`right` when room exists, `left` when near the right viewport edge like corner panels/popovers, or `down/up` on narrow mobile screens).
   - Inside are four clean actions: **1m**, **2m**, **5m**, and **Custom**. Clicking a preset triggers the snooze immediately and collapses the surface. Clicking **Custom** smoothly transitions into an inline minute input (`>= 1` whole minutes, `Enter` to confirm, `Escape` to return/close).

### Visual Identity & Theme

- **Theme Parity (Light / Dark / Neumorphism)**:
  - All new surfaces consume semantic CSS variables (`--popover`, `--card`, `--border`, `--primary`, `--ring`) and `.app-popup-surface` so Light and Dark themes maintain crisp WCAG AA contrast (`>= 4.5:1`).
  - When Neumorphism (`.neu-enabled`) is active, buttons and the expanded Snooze capsule inherit `--neu-surface`, `--neu-raised`, and `--neu-inset` depth tokens, while `html.performance-mode` gracefully strips heavy shadows.
- **Zero-Pill Metadata & Clean Task Rows**:
  - Task rows in the custom selector avoid pill/badge clutter—using single-level subtle hairline borders, category accent indicators, and quiet `·`-separated unboxed metadata (scheduled time, time block name, `tabular-nums` estimate/focus time).
- **CPU/GPU-Cheap Motion & Accessibility**:
  - The macOS-inspired Snooze expand/collapse animates **compositor-only** properties (`transform` with directional `transform-origin` + `opacity`) using a crisp deceleration curve (`cubic-bezier(0.16, 1, 0.3, 1)` open / `cubic-bezier(0.4, 0, 1, 1)` close), avoiding layout reflows (`width`/`height` animations) and expensive `backdrop-filter` blurs inside popups.
  - Animations automatically snap to instant transitions when **Reduce Motion**, **Low Resource Mode** (`performanceMode`), or OS `prefers-reduced-motion: reduce` is enabled.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Portal + Collision Geometry for Expanding Snooze**
  - *Chosen Approach*: Compute anchor `DOMRect` against viewport (and scroll container) bounds to choose `right`, `left`, or `vertical` placement, setting matching `transform-origin` for the macOS-like scale/slide reveal, and portal when inside clipped containers (`overflow-y-auto` lists in Alert Center) while staying inside active Dialog focus scopes when opened from modal spotlight dialogs.
  - *Why*: Alert cards live inside scrollable containers (`AlertCenter` popover and `AlarmPanel` scroll lists) and near the bottom-right viewport corner. Rendering purely inline would either get clipped by `overflow-y: auto` or push off the right edge of the screen.
  - *Alternatives Considered*: Pure inline CSS flex expansion (clips inside scrollable cards and shifts card layout); fixed left-only dropdown (violates expand-right behavior where room is available).

- **Decision 2 — Preserving Exact Today Task Order & Recurring Materialization**
  - *Chosen Approach*: Drive the **Today** tab from `todayTasks` (`status === 'pending'`, sorted by `compareTaskManualOrder`), **Overdue** via `overdueTaskReason` + date/manual order, and **Tomorrow** via `getTasksForDates([tomorrowId])` + manual order, materializing any projected recurring occurrence via `prepareTaskForFocus` before logging a focus session.
  - *Why*: Guarantees 1:1 parity with the Today tab's drag-and-drop order and prevents broken references if a user assigns untracked time to a projected recurring task for Today or Tomorrow.

- **Decision 3 — Multi-Layered Firestore / Auth Network Resilience**
  - *Chosen Approach*: Address all three distinct failure mechanisms in the stack:
    1. **Stop Idle `focusActive/current` Polling Storms**: Restrict `useFocusTimer`'s 15-second `runTransaction` heartbeat to only run when a timer is actively running (or when a known cloud lease needs release/expiry as observed by `onSnapshot`), and add exponential backoff on transient failures instead of firing `BatchGetDocuments` every 15 seconds while idle or DNS-offline.
    2. **WebChannel / QUIC Transport Fallback**: Enable `experimentalAutoDetectLongPolling: true` in Firestore initialization (`initializeFirestore`) so browsers experiencing `ERR_QUIC_PROTOCOL_ERROR` automatically fall back to clean HTTP long-polling instead of repeatedly dropping `Listen/channel` streams.
    3. **Prevent `auth/network-request-failed` Assertion (`0x3c6b`) & Unhandled Rejections**: Coordinate Firestore network state (`disableNetwork` / `enableNetwork`) with actual connectivity & Auth token health, and guard `auth.getIdToken()` / Firestore auth-token bridging + global transient promise handling so when DNS/network drops (`ERR_NAME_NOT_RESOLVED`, `ERR_INTERNET_DISCONNECTED`, `ERR_NETWORK_CHANGED`), Firestore pauses cleanly offline using its `persistentLocalCache` without hitting `isPermanentError("auth/network-request-failed") -> fail(0x3c6b)` or leaking uncaught promise rejections.
  - *Why*: Patching only one symptom (e.g., silencing logs) leaves the `0x3c6b` crash and battery/network drain intact; fixing transport auto-detection, heartbeat gating, and offline auth-token coordination eliminates both the root cause and the user-visible errors cleanly while preserving offline persistence.

---

## 4. Technical Architecture & Data Strategy

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        Alert & Focus UI Surfaces                        │
│                                                                         │
│  ┌──────────────────────┐   ┌────────────────────────────────────────┐  │
│  │  AlertCenter /       │   │  AssignUntrackedModal                  │  │
│  │  AlarmPanel          │   │  ├─ Mode: Existing Task | New | Break  │  │
│  │  └─ SnoozeControl    │   │  ├─ Custom Task Selector               │  │
│  │     ├─ Geometry Calc │   │  │  ├─ Search + Today/Overdue/Tomorrow │  │
│  │     ├─ Direction:    │   │  │  └─ Manual Order + Projection Safe  │  │
│  │     │  R -> L -> V   │   │  └─ Break Rating (1-5★) & Notes        │  │
│  │     └─ 1m/2m/5m/Cust │   └────────────────────────────────────────┘  │
│  └──────────┬───────────┘                      │                        │
└─────────────┼──────────────────────────────────┼────────────────────────┘
              │                                  │
              ▼                                  ▼
┌───────────────────────────┐    ┌────────────────────────────────────────┐
│  Alert Executors          │    │  Domain & Data Persistence             │
│  ├─ WebAlertExecutor      │    │  ├─ useTasks (Today/Overdue/Tomorrow)  │
│  └─ NativeAlertExecutor   │    │  ├─ useFocusSessions / useChillSessions│
└───────────────────────────┘    │  └─ useFocusTimer (Gated Heartbeat)    │
                                 └──────────────────┬─────────────────────┘
                                                    │
                                                    ▼
                                 ┌────────────────────────────────────────┐
                                 │  Firebase SDK Resilience Layer         │
                                 │  ├─ experimentalAutoDetectLongPolling  │
                                 │  ├─ Connectivity & Backoff Coordinator │
                                 │  │  (disableNetwork / enableNetwork)   │
                                 │  └─ Auth Token Network-Failure Guard   │
                                 └────────────────────────────────────────┘
```

### Data Model & State

- **Break Session Records**: Reuses the existing `ChillSession` shape (`rating?: 1..5`, `ratingNote?: string`, `notes: string`) via `makeChillRecord`, ensuring seamless display and editing across Schedule, Today Agenda, and Break Review.
- **Snooze Actions**: Continues calling `snoozeAlert(id, minutes)` with positive integer minutes (`1`, `2`, `5`, or validated custom `1..1440`), compatible with both IndexedDB (`WebAlertExecutor`) and Tauri (`snooze_native_alert` requiring `u32`).
- **Firestore Network & Heartbeat State**:
  - `useFocusTimer` tracks observed `focusActive/current` document existence/ownership from `onSnapshot` so `!activeCloudRun` never triggers periodic `runTransaction` reads when no cloud document needs updating or cleanup.
  - A central connectivity coordinator listens to `offline`/`online` events and transient `auth/network-request-failed` / `unavailable` signals to pause/resume Firestore network sync gracefully and prevent the Firebase SDK `0x3c6b` assertion loop.

### Interactive Component & State Mapping

- **Snooze Geometry & Lifecycle**:
  - Trigger click -> compute placement (`right` preferred, `left` if right clearance < panel width, `bottom`/`top` if neither side fits) -> set CSS origin variables -> render expanded capsule -> selecting `1m`/`2m`/`5m` or submitting `Custom` calls `snoozeAlert` -> close with exit animation & return focus to trigger.
- **Assign Untracked Modal**:
  - Switching tabs (`Today`, `Overdue`, `Tomorrow`) updates the filtered list without losing the search query; selecting a task highlights the row and enables `Assign time`; switching to `Break` preserves entered star rating and notes until saved or closed.
