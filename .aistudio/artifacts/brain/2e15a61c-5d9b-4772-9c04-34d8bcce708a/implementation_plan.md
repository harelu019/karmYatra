# Recurring Task Auto-Assignment, Interactive Feature-Full Modals & Today Overdue Hub

A production-grade architectural upgrade providing automated recurrence generation with overdue task retention, full-featured spotlight modals (interactive circular rotary dial for duration, advanced recurrence rules, custom category creation/deletion), and an integrated overdue task review experience on the Today tab.

> [!IMPORTANT] User Review & Critical Decisions
> - **Recurrence & Overdue Incomplete Retention**: When a recurring task is left incomplete on previous days, the engine automatically generates today's fresh instance on app load/date rollover while safely preserving yesterday's incomplete instance in Overdue. Both instances exist simultaneously with deterministic IDs (`rec_${seriesId}_${dateId}`).
> - **Interactive Circular Rotary Duration Dial**: Replaces standard numeric input with an interactive SVG rotary dial where rotating clockwise increases estimated minutes and counter-clockwise decreases them, accompanied by 5-minute snapping, quick focus presets (15m, 25m Pomodoro, 45m, 60m, 90m Ultradian), and direct input fallback.
> - **Custom Category Management**: Transitions from hardcoded categories to a dynamic Firestore-backed category manager allowing users to create new categories (custom name, hex color swatch, Lucide icon, subject flag) and safely edit or delete existing categories.
> - **Today Tab Overdue Task Integration**: When viewing the Today tab, after today's scheduled tasks (or via a dedicated spotlight review trigger), an Overdue section and interactive review modal allow users to inspect, complete, or reschedule overdue tasks directly from the Today view.

---

### 1. Overview & Core Concept

This milestone addresses two major operational bottlenecks and transforms task configuration into a delightful, tactile experience:

1. **Intelligent Recurrence Synchronization & Overdue Preservation**:
   - Currently, recurring tasks only spawn a new instance when the current task is marked finished. If a daily task was left unfinished yesterday, today has no scheduled task.
   - The new engine synchronizes recurring series up to the current day. If yesterday's task was incomplete, yesterday's task remains in the **Overdue** queue, and a new occurrence is automatically scheduled for **Today**.

2. **Feature-Full Spotlight Modals (Replacing Naive Dropdowns)**:
   - **Recurrence Modal**: Configures daily, weekdays, selected days of week, custom intervals (every $N$ days), and end conditions (never, on specific date, after $N$ occurrences).
   - **Circular Rotary Duration Dial**: An intuitive circular scrubber with angular drag gesture math, tactile degree-to-minute mapping, and visual progress ring.
   - **Category Management Modal**: Complete CRUD capabilities for categories with color pickers, icon selectors, task reallocation safeguards, and real-time sync with `useCategories`.
   - **Priority & Segment Modals**: Visual matrix selection (Urgent & Important) and time-block segment alignment.

3. **Today View Overdue Integration**:
   - Directly on the Today cockpit (`src/pages/home.tsx`), users see an **Overdue Tasks** card and review modal seamlessly below today's tasks, enabling one-click carryover or completion without navigating away.

---

### 2. User Experience & Visual Design

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Today Cockpit View (home.tsx)                   │
├────────────────────────────────────────────────────────────────────────┤
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ Today's Scheduled Tasks (Current Day)                            │  │
│  │ [✓] Physics Revision · 45m                                       │  │
│  │ [ ] Daily Meditation (Today's Instance) · 20m                    │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ ⚠️ Overdue From Previous Days (1 Overdue)                        │  │
│  │ [ ] Daily Meditation (Yesterday's Unfinished) · 20m  [Move Today]│  │
│  │ [Review All Overdue Tasks Modal Button]                          │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

#### A. Interactive Spotlight Modals Flow
- **Trigger**: In `SmartCaptureInput` and task editors, clicking on `@date`, `~duration`, `#category`, or `^recurrence` opens a focused spotlight modal with backdrop blur.
- **Duration Rotary Dial**:
  - A centered circular SVG dial with a draggable thumb and glowing track indicator.
  - Angular tracking calculates rotation relative to center (`atan2(y, x)`), smoothly mapping full rotations and fractional turns into minutes.
  - Radial tick marks every 5 and 15 minutes with prominent digital readout in the center (`45 mins · 1.8 Pomodoros`).
  - Quick preset buttons below the dial: `15m`, `25m`, `45m`, `60m`, `90m`, `120m`.
- **Recurrence Modal**:
  - Clean segment pills for frequency (`Daily`, `Weekdays`, `Specific Days`, `Interval`).
  - End condition segment: `Never`, `On Date (Calendar)`, `After X Times (Stepper)`.
  - Live human-readable recurrence preview: *"Repeats every day until Nov 15, 2026"*.
- **Category Manager Modal**:
  - Grid of existing categories with color badges, icon glyphs, and task count chips.
  - "+ Add Category" opens an inline creation drawer: Name input, color picker (12 curated harmonious hues), and icon picker (BookOpen, Code, Dumbbell, Palette, Brain, Atom, Heart, etc.).
  - Edit & Delete actions with safety modal: reallocates any existing tasks to "General" prior to deletion.
- **Overdue Tasks Review Modal**:
  - Triggered automatically or via button on the Today tab when previous incomplete tasks exist.
  - Bulk actions: "Bring All to Today", "Mark Selected Finished", "Reschedule".

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Recurrence Occurrence Generation Strategy**:
  - *Approach*: Client-side deterministic sync on app load and date transition. Checks all recurring series (`task.recurrence`) and ensures an occurrence exists for today if scheduled, without mutating past incomplete tasks.
  - *Why*: Guarantees zero latency, works offline, and avoids duplicate Firestore records by using deterministic IDs `rec_${seriesId}_${dateId}`.
- **Decision 2: Rotary Dial Interaction**:
  - *Approach*: Pointer events with `setPointerCapture` supporting mouse drag and mobile touch gestures with angular delta accumulation.
  - *Why*: Provides smooth 60fps interaction on mobile touch screens and desktop mice without stutter or layout shifts.
- **Decision 3: Category Deletion Integrity**:
  - *Approach*: When deleting a category, batch-update all tasks and focus sessions linked to that category to `cat_general` before removing the document from Firestore.
  - *Why*: Prevents orphaned references and broken UI filters in Boards, Planner, and Schedule.

---

### 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────┐
│                        System Architecture Flow                        │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │                 App Mount / Date Boundary Change               │   │
│   │                     (useWallClock / useTasks)                  │   │
│   └───────────────────────────────┬────────────────────────────────┘   │
│                                   │                                    │
│                                   ▼                                    │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │               syncRecurringTasksToToday(tasks, todayId)        │   │
│   │  - Identifies active recurring series                          │   │
│   │  - Evaluates if today is a scheduled occurrence date           │   │
│   │  - If no task exists for today: spawns rec_${seriesId}_${today}│   │
│   │  - Retains past pending tasks as overdue (dateId < todayId)    │   │
│   └───────────────────────────────┬────────────────────────────────┘   │
│                                   │                                    │
│                                   ▼                                    │
│   ┌────────────────────────────────────────────────────────────────┐   │
│   │                       UI Views & Modals                        │   │
│   │  ┌──────────────────────┐  ┌────────────────────────────────┐  │   │
│   │  │   Today Cockpit      │  │     Spotlight Modals           │  │   │
│   │  │  - Today Tasks       │  │  - DurationDialModal (Rotary)  │  │   │
│   │  │  - Overdue Section   │  │  - RecurrencePickerModal       │  │   │
│   │  │  - OverdueReviewModal│  │  - CategoryManagerModal        │  │   │
│   │  └──────────────────────┘  └────────────────────────────────┘  │   │
│   └────────────────────────────────────────────────────────────────┘   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

#### Key Components & Modules to Implement / Update:
1. `src/utils/taskRecurrence.ts`:
   - Add `syncRecurringTasks(tasks: SegmentTask[], todayId: string): NewSegmentTask[]` to compute missing occurrences up to today.
   - Support `endsOnDate` and `endsAfterOccurrences` in `TaskRecurrence`.
2. `src/hooks/useTasks.ts`:
   - Integrate automatic recurrence synchronization on load and date change.
   - Preserve past incomplete tasks as `overdueTasks`.
3. `src/components/modals/DurationDialModal.tsx`:
   - Interactive rotary dial SVG component with angular tracking, sound/vibration feedback tick, and presets.
4. `src/components/modals/RecurrencePickerModal.tsx`:
   - Advanced recurrence configuration with end dates, repeat intervals, and day-of-week toggles.
5. `src/components/modals/CategoryManagerModal.tsx`:
   - Full category manager with custom color picker, icon grid, create/edit/delete, and task migration.
6. `src/components/capture/SmartCaptureInput.tsx`:
   - Replace basic form selects with sleek spotlight modal triggers and chips.
7. `src/pages/home.tsx` & `src/components/day/OverdueTasksCard.tsx`:
   - Render the Overdue Tasks section and review modal directly on the Today tab.

---

### 5. Verification Plan

- **Recurrence & Overdue Sync**:
  - Create a daily recurring task for yesterday (`2026-10-29`), leave it incomplete.
  - Verify that upon viewing today (`2026-10-30`), today's task instance is present in Today's list, AND yesterday's instance remains present in the Overdue list.
  - Verify that marking today's task complete leaves yesterday's overdue task intact, and vice versa.
- **Rotary Dial Modal**:
  - Open Duration Modal, drag the dial clockwise/counterclockwise, confirm minutes adjust accurately with 5m snap. Test preset buttons (`25m`, `45m`, `60m`).
- **Category Manager Modal**:
  - Add a custom category (e.g., "Biology", Emerald color, Atom icon).
  - Assign a task to it. Verify it filters correctly across Today, Planner, and Boards.
  - Delete the category and verify associated tasks safely fall back to General.
- **Today Overdue Section**:
  - Verify the overdue card and review modal render cleanly on the Today tab.
  - Test "Move to Today" action to carry over tasks.
- **Build Verification**:
  - Execute `compile_applet` and `lint_applet` to confirm zero compilation or TypeScript errors.
