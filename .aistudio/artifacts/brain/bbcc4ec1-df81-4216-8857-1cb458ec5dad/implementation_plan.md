# Implementation Plan: Sticky Active Day, Lifecycle Alignment & 2D Floating Timer

## Goals
1. **Sticky Active Day Until Manual Closure**: Prevent Today, Tasks Today, Habits, and Focus views from silently advancing to a new day when the night boundary hour or calendar day passes while the current day is still open.
2. **Accurate Closed-Day Summary & Full Summary Modal**: Ensure the closed-day card, "Inspect Full Summary" modal, metrics, habits, challenges, journal, and focus notes all reflect the exact ended day rather than leaking the next calendar day.
3. **Cohesive Day Start / Day End Lifecycle Across Modals & Panels**:
   - **Closed Day View**: Show ended-day Challenges and Journal strictly as **read-only** with a direct **Reopen Day** option, lock block habit completion until reopened, and provide a **Start New Day Early** action when the new calendar day has begun before the configured wake-up time.
   - **Pre-Start View**: Allow planning Challenges and capturing pre-day Journal notes before clicking Start Today, while locking outcome/completion tracking across Challenges, block habits, and start/end timing metrics until the day starts.
4. **Full 2D Dragging for the Floating Focus Widget**: Fix vertical clamping, measure expanded/minimized bounds, and harden desktop pointer drag so the quick-toggle focus widget can be moved and placed freely anywhere on screen.

---

## Detailed Design

### 1. Sticky Active Day & Unified Lifecycle State
- **Decouple Clock Boundary from Active Workspace Day**:
  - Preserve the wall-clock boundary date as the calendar reference (used for detecting late-night/unclosed rollovers and showing overdue warnings), while exposing a unified **active workspace day** that remains anchored to any currently open day until the user explicitly completes Day Closure or Quick Close.
  - Propagate this sticky active day to Today (`/`), the Tasks "Today" bucket and sidebar pending counter, the Habit Tracker & Daily Blocks "Today" anchor, Today's Journal & Challenges, and Focus/Break day attribution so every surface stays consistent on the same open day.
  - Keep a clear banner when an open day extends past the night boundary so users know they are finishing yesterday's open track and can either **Quick Close** or **Review & Close** on demand.

- **Single Pure Lifecycle Presentation Model**:
  - Compute Today's display state from one pure, testable state resolver yielding:
    - **Lifecycle mode**: `open` | `closed` | `not_started_waiting` | `not_started_ready`
    - **Display date**: the open day's date when open, the closed summary's date (even overnight before wake-up time) when viewing a closed day, or the new day's date once waiting/ready to start.
    - **Permission flags**:
      - Whether task/habit/challenge completion tracking is unlocked (only when `open`).
      - Whether Challenge planning (add, edit, pin, delete, reschedule, reuse) is enabled (`open` or `not_started`), vs read-only (`closed`).
      - Whether Journal is read-only (`closed`) or editable (`open` or `not_started`).
      - Whether **Start New Day Early** is available (rolled over past night boundary, not yet at wake-up time, and user has not yet started the new day).

### 2. Fixing the Closed-Day Summary & Full Summary Modal
- Bind the **"Inspect Full Summary"** modal date directly to the closed summary record's date rather than the rolled-over clock date.
- Bind the **Closed Day Summary** card props (tasks, habits, habit history logs, daily schedule blocks, reflection excerpt, focus sessions, and break sessions) to that exact closed day's date so yesterday's overnight summary never mixes in tomorrow's blank records.
- Lock Today's summary metrics (`Day Spent`, `Untracked`, `Done`, `Focus`, `Break`, `Estimate`) to the closed day's date and close timestamp rather than ticking forward on an unstarted next day.
- Surface a crisp **"Start New Day Early"** action on the overnight closed-day summary (and on the early-morning waiting screen) when the new calendar day has begun before the configured wake-up time, plus a subtle "View closed summary" toggle if the user opens setup early and wants to peek back before starting.

### 3. Linked Modals & Sidebar Lifecycle Behavior
- **Today's Challenges Panel & Outcome Controls**:
  - When **Closed**: Render challenges for the ended day in read-only mode—disable Add, Edit, Delete, Pin, Outcome buttons (`Met` / `Unmet`), Move/Plan-Again date actions, and historical "Use today" actions, while showing a clear closed-day notice with a **Reopen Day** button.
  - When **Not Started**: Keep Add, Edit, Delete, Pin, Reschedule, and Past Challenges reuse active for pre-day planning, while locking `Open` / `Met` / `Unmet` outcome toggles with an inline *"Start your day first to mark challenge outcomes"* prompt (plus quick access to Start Today).
- **Today's Journal Modal & Sidebar Card**:
  - When **Closed**: Open Today's Journal for the ended day in **non-editable read-only mode** (disabling prompt editing, rating changes, method switching, and draft persistence so no accidental edits or orphan next-day drafts are written), replacing the bottom save/done state with a closed-day badge, **Reopen Day** link, and Close action.
  - When **Not Started**: Allow full morning journaling and method customization ahead of starting the day, while updating header copy to reflect pre-day reflection cleanly.
  - Ensure the full day-timeline drilldown modal also respects closed-day status clearly and provides a direct **Reopen Day** path when opened from a closed day.
- **Current Block, Focus Notes & Start/End Modals**:
  - When **Closed** or **Not Started**: Lock habit completion toggles inside the sidebar's Current Block panel with clear contextual cues, and keep Today's Focus Notes bound to the displayed day.
  - Update Start Day card/modal to surface pre-planned Today Challenges and morning journal readiness alongside carried/overdue items and night-before priorities, and handle early-start wake-up timing gracefully.
  - Ensure Day Closure modal always binds to the still-open day cleanly (including late-night / next-morning sessions), keeps section order and timer guards intact, and prevents stale cross-day drift.

### 4. Global Floating Focus Quick-Toggle 2D Dragging
- **Fix Viewport Clamping Coordinates**:
  - Correct vertical coordinate clamping for the bottom-right anchored floating container so upward offsets (`y <= 0`) span the full available viewport height rather than clamping negative `y` to `0`.
- **Dynamic Bounds, Resize Safety & Crisp Desktop Drag**:
  - Measure the active floating widget's actual rendered width and height (handling both the minimized badge and the expanded focus pill) and keep a safe margin around all four viewport edges.
  - Re-clamp persisted coordinates on mount, window resize, and expanded/minimized toggles so the pill can never drift off-screen.
  - Support dragging smoothly from the drag handle or non-button container surface with pointer capture and native-drag suppression, using GPU-friendly `translate3d` transforms and zero layout-thrashing animations.

### 5. Automated Tests & Documentation
- Add dedicated unit tests covering:
  - Sticky active day retention across midnight and `dayBoundaryHour` rollovers until explicit closure.
  - Lifecycle state transitions across same-day closed, overnight closed hold, early-start unlock, pre-start waiting/ready, and reopen flows.
  - Permission flags for closed-day read-only Challenges & Journal vs pre-start challenge planning with locked outcome tracking.
  - 2D floating viewport clamping across positive/negative axes, minimized vs expanded bounds, and viewport resize clamping.
- Update project documentation with the unified day-lifecycle ownership contract, then verify with full type checking, unit test suite, web production build, desktop frontend build, and lint checks.
