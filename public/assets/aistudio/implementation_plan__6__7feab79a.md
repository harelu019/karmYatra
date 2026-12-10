# Karmyatra: Keyboard Task Mastery, Compact Day Closure & Runtime Stability

A cohesive upgrade that resolves the Day Closure React #310 crash and browser console warnings, redesigns Day Closure into a scannable two-column layout with rounded-square Goal Calendar cells, and introduces full keyboard-driven selection, navigation, inspection, and subtask nesting while preserving smooth Y-axis reordering.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All core workflow ambiguities have been confirmed and locked into this plan:
> - **Confirmed Decision 1 (`W` Global Navigation)**: Pressing `W` anywhere in the workspace immediately jumps to the **Tasks List — Today view**, automatically expands the Today task list if collapsed, and focuses the topmost task.
> - **Confirmed Decision 2 (`Shift` Bulk Selection Scope)**: `Shift` single-task toggle and `Shift + ArrowUp/Down` invert-selection glide + the bottom Bulk Editor Drawer work identically on **both the Today page and Tasks List**, automatically suppressing the floating Powerball Action Island during bulk selection.
> - **Confirmed Decision 3 (`ArrowLeft` & `ArrowRight` Lifecycle)**: `ArrowRight` opens the Task Details drawer sliding in smoothly from the right (completely replacing `Enter` on focused tasks). On **Tasks List only**, pressing `ArrowLeft` on a root task enters sticky-float subtask parent-pick mode, while pressing `ArrowLeft` on an already-nested subtask immediately un-nests it right below its parent.
> - **Confirmed Decision 4 (Compact Day Closure & Goal Calendar)**: Day Closure adopts a **two-column desktop layout**, and the Goal Calendar renders compact **rounded-square day cells everywhere** (both inside Day Closure and on the full Goal Calendar page), displaying day numbers, hint markers, and the closure `X`, revealing full event details upon clicking a day.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. Eliminates the fatal React Hook ordering violation (`Error #310`) crashing Today when opening Day Closure, alongside auditing and fixing React DOM attribute and dialog accessibility warnings in the console.
  2. Reimagines Day Closure into a compact two-column workspace so planning, Goal Calendar rituals, unfinished task triage, reflection, and habits/challenges/promises fit cleanly with far less vertical scrolling.
  3. Transforms the Goal Calendar grid into crisp rounded-square cells that keep the calendar tight and legible while moving detailed event titles into day selection details.
  4. Upgrades keyboard mastery: `W` jumps straight to an expanded Tasks List Today view; `Shift` toggles individual task selection and `Shift + ArrowUp/Down` toggles/inverts each crossed row cleanly; keyboard focus smoothly auto-expands a task's subtasks; `ArrowRight` slides open Task Details; and in Tasks List, `ArrowLeft` lets keyboard users float a task sticky and nest it onto any parent task (with a smooth ~28px right-shift cue on candidate rows) or immediately un-nest a focused subtask—while keeping smooth `Alt + ArrowUp/Down` Y-axis keyboard reordering untouched.
- **Target Audience / Persona**: Keyboard-first power users and daily planners who triage tasks rapidly without leaving the keyboard and want an uncluttered, reliable evening review ritual.
- **Key Value**: Zero-crash Day Closure stability, dramatic reduction in modal scrolling, fluid keyboard selection/subtask workflows, and compositor-friendly motion throughout.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Global `W` Navigation & Immediate Task Focus**:
   - From any workspace route (Schedule, Focus, Habits, Goals, Analysis, Today, etc.), pressing `W` (when not typing in a field) navigates directly to the Tasks List Today view, ensures the active Today section is uncollapsed, and focuses the topmost visible task row.
2. **Keyboard `Shift` Toggle & Invert-Selection Glide (Today + Tasks List)**:
   - When a task row holds keyboard focus, tapping `Shift` alone (pressed and released cleanly without pairing another key) toggles selection on that single task (selecting if unselected, deselecting if already selected), seamlessly activating the bottom full-width Bulk Editor Drawer.
   - Holding `Shift` and pressing `ArrowUp` or `ArrowDown` moves focus step-by-step and **inverts** the selection state of each newly crossed task (selecting unselected tasks, deselecting already-selected tasks), so mistakes along a glide can be undone cleanly without restarting.
   - Whenever 1 or more tasks are selected (or bulk mode is active), pointer drag reordering is paused and the floating Powerball Action Island stays hidden so only the bottom Bulk Editor Drawer anchors the bottom viewport.
3. **Auto-Expanding Subtasks on Focus & `ArrowRight` Task Details**:
   - Whenever keyboard focus moves onto a task row that contains linked subtasks or checklist items, its inline Subtasks drawer expands smoothly without manual toggling, making nested subtasks immediately reachable via `ArrowDown` / `ArrowUp`.
   - Pressing `ArrowRight` on a focused task (or focused subtask) slides open the Task Details inspector drawer from the right; bare `Enter` no longer triggers inspection on task titles, and global tab-switching arrows yield whenever focus is inside a task or subtask item.
4. **Tasks-List Keyboard Subtask Nesting & Un-nesting (`ArrowLeft`)**:
   - **Root Task -> Nest Mode (Tasks List only)**: Pressing `ArrowLeft` on a focused pending root task activates Subtask Reassignment Mode:
     - The chosen task lifts into a **sticky floating bar** anchored near the top of the task list viewport (so scrolling down keeps it clearly in sight).
     - Eligible root tasks smoothly **slide right by ~28px** (inset horizontally via GPU-composited `transform` and crisp border/indicator framing) to signal they are ready to accept a child.
     - As the user arrows (`ArrowUp`/`ArrowDown`) or scrolls down to the desired parent task and presses `ArrowLeft` again, all rows smoothly animate back to full alignment and the sticky task attaches cleanly as that parent's subtask (with full undo/redo support).
     - Pressing `Escape`, switching Tasks List tabs/subtabs, or inspecting any other task cancels reassignment safely with zero changes.
   - **Nested Subtask -> Un-nest Immediately**: When keyboard focus is on an auto-expanded linked subtask inside a parent drawer, pressing `ArrowLeft` immediately promotes it back to a standalone root task positioned directly below its former parent.
   - **Preserved Keyboard Y-Reordering**: `Alt + ArrowUp` / `Alt + ArrowDown` continues to reorder tasks smoothly along the Y axis using native keyboard controls and FLIP/GPU row transitions.
5. **Compact Two-Column Day Closure & Rounded-Square Goal Calendar**:
   - **Header & Footer**: Sticky header (`Day Closure` title, date, start/close timing status) and sticky footer (`Cancel`, `Close day`) stay anchored while the interior scrolls smoothly if needed.
   - **Desktop Two-Column Body**:
     - *Primary Left Column (~58% width)*: Focus & Productivity compact metric grid + Tasks for this day triage cards + Tomorrow's tasks & Tomorrow's top priorities.
     - *Secondary Right Column (~42% width)*: Compact rounded-square Goal Calendar + North-Star Tracked Goals card + Day Rating, Reflection Prompts, and Habits/Challenges/Promises (honoring user's configured review sections and collapsing gracefully on narrow viewports into 1 clean column).
   - **Rounded-Square Goal Calendar (`everywhere`)**:
     - Day buttons use a tight `aspect-square` / rounded-square footprint (`border-radius: 10px–12px`) with centered day number, subtle corner/bottom micro-dots (`work`, `event`, `deadline` flag icon), and the amber crossed `X` overlay—removing inline event text strings from inside calendar squares so the entire month fits compactly. Clicking any day opens/updates the adjacent day-details view showing full events and logs.

### Visual Identity, Motion & Hardware Efficiency

- **Theme Tokens & Surfaces**: Reuses existing `--background`, `--card`, `--border`, `--primary`, and `--kc-amber` tokens across light and dark modes (zero pill bloat on static metadata, crisp `tabular-nums` figures on all metrics and dates).
- **CPU/GPU Cheap Animations**:
  - Row sliding (`20–40px` right offset during `ArrowLeft` reassignment), Powerball hover states, and Task Inspector slide-in animate strictly `transform` and `opacity` with `cubic-bezier(0.22, 1, 0.36, 1)` easing under 220ms.
  - All animations automatically respect `html.reduce-motion`, `html.performance-mode`, and `@media (prefers-reduced-motion: reduce)`.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Clean `Shift` Tap vs `Shift + Arrow` Detection via Key-Pair Tracking**
  - *Chosen Approach*: Track whether another key was pressed while `Shift` was held (`shiftDownTarget` + `shiftDirty` flag on `keydown`/`keyup`). Tapping and releasing `Shift` cleanly on a focused task item toggles that single task; pressing `ArrowUp`/`ArrowDown` while holding `Shift` marks `shiftDirty = true` and toggles/inverts each crossed row as focus moves.
  - *Why*: Browsers fire `Shift` `keydown` immediately before any combo like `Shift+ArrowDown` or `Shift+F`. Waiting for clean `keyup` for the single-task toggle prevents accidental single-row flips when the user actually meant `Shift+F` or `Shift+ArrowDown`.
  - *Trade-Off*: Requires clear `blur` / `visibilitychange` cleanup so a stuck modifier never misbehaves.

- **Decision 2: Sticky Floating Child + GPU `transform: translateX(28px)` Shift for `ArrowLeft` Parent-Pick**
  - *Chosen Approach*: Keep the task list width constrained cleanly with `overflow-x: clip` and shift candidate rows with compositor `transform: translateX(28px)` so candidate parents visually indent to invite dropping inside them, while rendering a lightweight sticky bar above the active scroll container for the picked child task.
  - *Why*: Animating `width` or `margin-left` across 30+ rows triggers continuous layout reflows every frame; animating `transform` stays fast on low-power CPUs/GPUs and delivers the crisp ~28px visual indent requested.

- **Decision 3: Hoisting Hooks + Auditing All Console Warnings Together**
  - *Chosen Approach*: Move all `useMemo`/`useCallback`/`useEffect` declarations in the Day Closure modal strictly above all early returns (`!isOpen`, `blocksDayReview`), add automated regression coverage that toggles closed -> open -> active-timer guard, and fix missing Radix dialog descriptions and non-camelCase DOM warnings spotted across modals.
  - *Why*: React Error #310 (`Rendered more hooks than during the previous render`) occurs whenever hooks sit below conditional `return` statements; fixing hook order globally and checking live browser console guarantees a clean, quiet runtime console.

---

## 4. Technical Architecture & Data Strategy

### System Architecture Diagram

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         Global Shortcuts Controller                       │
│  • W (anywhere) ──▶ Navigate to Tasks List Today + expand + focus #1     │
│  • ArrowRight (on task) ──▶ Slide open Task Details (replaces Enter)      │
│  • Shift tap / Shift+ArrowUp|Down ──▶ Toggle / Invert task selection      │
│  • Guarded ArrowLeft/Right ──▶ Yield to task rows; handle tab switch else │
└───────────────────┬───────────────────────────────────────┬───────────────┘
                    │                                       │
        ┌───────────▼───────────┐               ┌───────────▼───────────┐
        │     Today Workspace   │               │  Tasks List Workspace │
        │ • Shift Bulk Select   │               │ • Shift Bulk Select   │
        │ • Bottom Bulk Drawer  │               │ • Bottom Bulk Drawer  │
        │ • Hide Powerball when │               │ • ArrowLeft Reassign: │
        │   bulk active         │               │   Sticky Child +      │
        │ • Auto-expand subtasks│               │   28px Row Shift      │
        │ • Y-axis Alt+Arrows   │               │ • Instant Un-nest     │
        └───────────┬───────────┘               └───────────┬───────────┘
                    └───────────────────┬───────────────────┘
                                        ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                Shared Task Row & Subtask Focus Architecture               │
│  • Keyboard focus on parent row smoothly opens inline subtasks drawer     │
│  • Linked subtasks expose focusable keyboard targets                      │
│  • Mutual exclusion: Bulk Mode ──▶ Suppresses Powerball Action Island     │
└───────────────────────────────────────────────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────────┐
│                 Day Closure & Goal Calendar Architecture                  │
│  • Hooks hoisted unconditionally above all early returns (fixes #310)     │
│  • 2-Column Desktop Grid: [Triage + Metrics + Tomorrow] │ [Calendar +    │
│    Tracked Goals + Rating + Journal + Habits/Challenges/Promises]         │
│  • Rounded-Square Calendar Cells everywhere; full events on day click     │
│  • Clean Console: Radix Dialog descriptions & clean DOM attributes        │
└───────────────────────────────────────────────────────────────────────────┘
```

### State & Interaction Mapping

1. **Runtime Stability & Console Errors**:
   - **React Error #310 Fix**: Hoist `carriedTaskIdSet`, `tomorrowPriorityCandidates`, and all derived memoized state above `!isOpen` and `blocksDayReview(activeSession)` early returns in the Day Closure modal; derive `pendingTasks` / `planned` / `carried` safely so hook count and call order remain identical in every render state.
   - **Console Error Audit & Cleanup**: Add `DialogDescription` (or explicit `aria-describedby` pairing) where Radix `DialogContent` lacked one (`CycleConfigModal` and any peer dialogs), eliminate any React DOM warnings, and verify zero runtime warnings/errors in browser verification on Today, Tasks List, Day Closure, and Schedule.
2. **Global `W` Navigation & `Schedule` Conflict Resolution**:
   - Update global `nav:list` behavior so pressing `W` navigates to the Tasks List Today view, broadcasts/triggers a clean focus-and-expand intent (`today-expanded`), forces the active Today section open even if previously collapsed, and moves keyboard focus directly to the topmost task item once rendered. Align `schedule:week` / shortcuts catalog so `W` jumps cleanly from anywhere as confirmed.
3. **Keyboard Selection State Machine (Shared Today + Tasks List)**:
   - Shared pure selection-inversion helper (`invertSelectionStep` / `toggleSingleSelection`) ensures `Shift`-tap toggles the single focused row ID, and `Shift+Arrow` inverts every step cleanly while clamping within `TASK_SELECTION_LIMIT`.
   - Add bulk-selection state + bottom Bulk Editor Drawer portal + `Shift`/`Shift+Arrow` listeners + `B` bulk-toggle support on the Today page alongside Tasks List, suppressing `PowerballActionIsland` and pointer drags whenever bulk selection is open.
4. **Focus Auto-Expand, `ArrowRight` Inspection & `ArrowLeft` Subtask Reassignment**:
   - Shared task row body smoothly opens its inline subtasks drawer whenever keyboard focus enters the parent row (without disrupting pointer clicks), while linked subtasks expose keyboard focus stops for sequential arrowing.
   - `ArrowRight` on any task or subtask title triggers `inspect` (smooth right-drawer slide-in), while bare `Enter` is suppressed from triggering `onInspect`.
   - On Tasks List (`ArrowLeft` reassignment controller):
     - Tracks `{ childId, childTask, returnFocusId } | null`.
     - If focused element is a linked subtask, `ArrowLeft` immediately calls `unnestAndReorderTask` to place it right below its parent and focus moves smoothly to the promoted root row.
     - If focused element is a root pending task in Tasks List, `ArrowLeft` enters parent-pick mode: renders the sticky floating selected-task card at the top of the list container, adds `data-subtask-pick-mode="true"` to the list so eligible target rows smoothly `translateX(28px)`, disables self-selection on the picked task, and awaits a second `ArrowLeft` on any eligible parent task (calling `nestTaskAsSubtask` with full undo/redo). `Escape`, tab/subtab route changes, or inspecting another task clears the mode cleanly.
5. **Two-Column Day Closure & Rounded-Square Goal Calendar**:
   - Restructure the Day Closure body into a responsive 2-column CSS Grid (`lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.95fr)]`), pairing action-oriented planning (Metrics + Today Tasks Triage + Tomorrow Tasks & Priorities) in the left track with reflection & time perspective (Rounded-Square Goal Calendar + North-Star Goals + Rating + Journal + Habits/Challenges/Promises) in the right track while respecting user-configured `dayReviewSections`.
   - Refactor calendar day cells and month height tokens so cells maintain clean rounded-square proportions (`aspect-ratio: 1`, `border-radius: 10px`, compact padding) in both compact and spotlight/full views—displaying day number, cross SVG, deadline flag, and work/event indicator dots while surfacing full event details when a day is clicked.
