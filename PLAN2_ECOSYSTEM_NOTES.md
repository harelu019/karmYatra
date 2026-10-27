# Lumina Plan 2 — Ecosystem Architecture & Maintainers' Note

This document serves as the architectural reference for **Plan 2: Smart Capture, Planner Ecosystem & Day Cycle**, implemented across Lumina Web.

---

## 1. Shared Categories Foundation (`src/types/categories.ts`, `src/hooks/useCategories.ts`)

- **Entity**: `Category`
  - `id`: unique string ID
  - `name`: user-facing name
  - `color`: hex color or Tailwind color class
  - `icon`: emoji or Lucide icon key
  - `isSubject`: boolean (whether this category counts as a study subject)
  - `archivedAt`: optional ISO timestamp
  - `order`: sort index
- **Storage**: Firestore collection `users/{uid}/categories`.
- **Defaults**: Seeded automatically on first load: Physics, Chemistry, Maths, General.
- **Unification**:
  - Focus sessions store `categoryId` (and backwards-compatible `subject`).
  - Tasks store `categoryId`.
  - Habits can optionally be linked to a `categoryId`.
  - Categories can be merged (`mergeCategories`), safely repointing all existing tasks and focus sessions without orphaned data or broken metrics.

---

## 2. Smart Capture Architecture (`src/utils/captureParser.ts`, `src/components/capture/`)

- **Grammar Symbols (configurable via Settings Registry)**:
  - `@`: Date resolution (`@today`, `@tmrw`, `@mon`, `@25dec`, `@next friday`).
  - `~`: Duration estimate (`~1h30m`, `~45m`, `~1.5h`, `~90`).
  - `#`: Category resolution (`#physics`, `#chemistry` — creates on-the-fly if missing).
  - `>`: Planner segment target (`>morning`, `>deepwork`).
  - `!`: Priority level (`!1`, `!2`, `!3`).
  - `^`: Recurrence schedule (`^daily`, `^weekdays`, `^mon,thu`, `^interval:3`).
  - `//`: Inline task notes (`// review notes from lecture 4`).
  - `\`: Literal escaping (e.g. `\#physics` keeps `#physics` in title).
- **Extensibility**:
  - Pure, zero-dependency parser function `parseSmartCapture(input, context)`.
  - Tokenizers are modular regex definitions matching prefix symbols. Adding new tokens (e.g. `+tag` or `%progress`) requires adding an entry to `TOKEN_MATCHERS` in `captureParser.ts`.
- **Interactive UI**:
  - `SmartCaptureInput.tsx` displays live interactive chips for all detected tokens.
  - Mobile symbol toolbar enables 1-tap token insertions on touchscreen keyboards.
  - Command Palette (`Ctrl/Cmd+K` or search button) provides global quick-add from any route.
  - Global `q` shortcut and mobile center plus button launch `GlobalQuickAddModal.tsx`.

---

## 3. Tasks v2 (`src/types/tasks.ts`, `src/hooks/useTasks.ts`, `src/pages/tasks.tsx`)

- **Additive Schema**:
  - Statuses: `pending`, `finished`, `dropped`.
  - Priority: `1` (High), `2` (Medium), `3` (Low).
  - Subtasks: `TaskSubtask[]` (`id`, `title`, `completed`, `order`).
  - Recurrence: `TaskRecurrence` (`type`, `daysOfWeek`, `intervalDays`). Completed recurring tasks automatically generate the next instance via `taskRecurrence.ts`.
  - Undated Inbox: `isInbox: true`, `dateId: 'inbox'` (never disrupts date-based calendar views).
  - Actual Time: calculated dynamically from Focus sessions linked to `task.id`.
- **UI**:
  - High-density Tasks v2 page with Smart Lists tabs: Today, Inbox, Overdue, Upcoming, Dropped.
  - Floating bulk action bar with undoable operations: Move Date, Assign Category, Link Segment, Mark Finished/Dropped, Delete.
  - Task templates for reusable multi-step workflows.

---

## 4. Day Lifecycle & Cockpit (`src/types/dayCycle.ts`, `src/hooks/useDayCycle.ts`, `src/components/day/`)

- **Day Model (superseding strict 4 AM boundary)**:
  - A Day is a user-driven `DayRecord` in `users/{uid}/dayRecords/{dateId}` with states: `not_started`, `open`, `closed`.
  - Sessions and task completions record `attributedDayId: getAttributedDayId()`:
    - If a day is explicitly open, actions are attributed to that open day regardless of midnight passage.
    - If forgotten or unmanaged, falls back to the configured `dayBoundaryHour` (default 4 AM).
- **Morning Brief (`StartDayModal.tsx`)**:
  - Reviews yesterday's performance, yesterday's evening reflections, and lets user select up to 3 Top Priorities for today.
- **Evening Ritual (`EndDayModal.tsx`)**:
  - Step 1: Automated summary (focus time by category, session count, best hour, tasks and habits completion).
  - Step 2: Triage unfinished tasks (Carry to Tomorrow, Move to Inbox, Drop, or Carry All).
  - Step 3: Journaling (3-prompt reflections + intentions for tomorrow).
  - Active Timer Guard: prevents closing day while a focus session is in progress.
- **Cockpit (`TodayCockpit.tsx`) & Forgotten Day Banner (`ForgottenDayBanner.tsx`)**:
  - Always displays active day state, quick stats, priority checkoffs, and 1-tap quick capture on Today view.

---

## 5. Planner Timeline & Nested Segment Tasks (`src/components/SegmentCard.tsx`)

- Day planner timeline shows tasks nested directly inside their scheduled time segment blocks.
- Tasks feature inline completion checkoffs, estimate badges, and 1-tap focus launcher buttons (`setLocation('/focus?taskId=' + task.id)`).

---

## 6. Habits v2 (`src/types/habits.ts`, `src/components/HabitCreator.tsx`, `src/utils/habitPresets.ts`)

- New `'time_based'` habit type with `targetFocusMinutes` alongside checkmark and numeric counters.
- Built-in study and wellness preset templates.
- Optional Category linkage and minimum target thresholds.

---

## 7. Prelude Companion App Compatibility Guarantee

- Prelude (`/home/nmn/JEE RAW/prelaude`) reads Firestore `dailyHabits/{dateId}` and `segmentTasks` collection with `.whereEqualTo("dateId", dateId)`.
- All additions to `SegmentTask`, `TimeSegment`, and `HabitDefinition` are strictly additive and optional with safe fallbacks.
- Inbox tasks use `isInbox: true` and `dateId: 'inbox'`, meaning Prelude's date queries will never inadvertently fetch undated tasks.
- No existing collections, documents, or fields were renamed or deleted.
