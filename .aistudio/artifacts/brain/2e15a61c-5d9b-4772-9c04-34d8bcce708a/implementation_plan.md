# Context-Aware Keybinds Hints HUD, Cross-Tab Expert Shortcuts, and Today Block Focus Order

Expand the floating `G`-only prefix popup into an on-demand, context-aware Keybinds Hints Chart across the entire workspace, unify its toggle between Settings and the `?` shortcuts modal, roll out consistent expert shortcuts (`F` for filters, `/` for search, `N` for quick creation, quick filter clearing, and 2D Matrix/Kanban arrow navigation), and fix `W` so Today’s Current Block tasks receive keyboard focus first.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All core UX decisions below reflect your Phase 1 selections. Review the proposed key assignments (`Alt+Backspace` to clear active filters, `N` to create on non-Schedule tabs) before approving.

- **Modifier-Hold Keybinds Hints Chart**: When keyboard hints are enabled, holding a modifier key briefly (`Alt`, `Control`, or `Meta` for ~260ms without pressing a companion key) reveals the full contextual Keybinds Hints Chart for the active screen, focused item, and global workspace. Tapping `G` still reveals the sequence prefix popup immediately.
- **Shared Hints Toggle**: Both the `?` Shortcuts Modal header and Settings (`Keyboard & Shortcuts`) read and update the same persisted `Show keyboard hints` setting (`showKeyboardHints`), keeping tooltips, inline key badges, prefix popups, and the modifier-hold chart synchronized.
- **Cross-Tab Expert Shortcuts**:
  - **Filter Access (`F`)**: Opens, toggles, or focuses the active tab’s filter controls on every view that offers filtering (Today, Tasks, Matrix & Boards, Archive, Analysis, Schedule, Habit Tracker).
  - **Search (`/`), Quick Create (`N`), and Quick Clear (`Alt+Backspace`)**: Unified `/` search focus across all searchable tabs, `N` to create a new Goal, Promise, Habit, Daily Block, or Task outside Schedule (where `N` remains Next range), and `Alt+Backspace` (plus `Esc` exit) to clear active filters cleanly.
  - **2D Spatial Matrix & Boards Navigation**: Full `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` navigation across Eisenhower Matrix quadrants and Kanban columns, plus task action parity.
- **Today Current Block Focus Priority (`W`)**: Fixes `W` and arrow traversal on Today so when a Current Block section is active with visible tasks, its first task receives focus first and `ArrowUp` / `ArrowDown` moves seamlessly across Current Block and Today’s Tasks.

---

## 1. Overview & Core Concept

- **What It Does**: Replaces single-purpose shortcut hints with a cohesive keyboard-first layer spanning the entire workspace: a sleek modifier-triggered cheat-sheet overlay tailored to the active screen and selection, a single synchronized hints toggle accessible directly from `?` or Settings, universal `F` / `/` / `N` / `Alt+Backspace` ergonomics across workspace tabs, 2D spatial keyboard navigation on Matrix and Kanban boards, and deterministic first-task focusing on Today’s active time block.
- **Target Audience & Context**: Keyboard-oriented daily planners, students, and builders working across Today, Tasks, Schedule, Goals, Habits, Promises, and Archive who want muscle memory to transfer cleanly between tabs without memorizing hidden keys.
- **Key Value**: Every shortcut stays discoverable right where the user works without cluttering the canvas when idle, and common mental models (`F` = Filter, `/` = Search, `N` = New, `W` = Work/Task list) behave predictably everywhere.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Modifier-Hold Keybinds Hints Chart & `G`-Chord Popup**
   - While browsing any screen with `Show keyboard hints` enabled on a keyboard-capable device, the user holds `Alt` (or `Control` / `Meta`) for ~260ms without pressing another key.
   - A compact, single-elevation floating HUD slides smoothly into the bottom viewport edge, displaying three scannable groups tailored to live context:
     1. **This Screen** (only shortcuts relevant to the current route—e.g., `F` Filters, `/` Search, `N` New Habit, or Schedule Day/Week/Month controls).
     2. **Focused Item** (rendered when a task or block item is currently focused—e.g., `Space` Complete, `Alt+Enter` Start Focus, `Alt+Up/Down` Reorder).
     3. **Global & Navigation** (`Mod+K` Command Palette, `Alt+Q` Quick Add, `W` Focus List, `G then …` Navigation, `?` All Shortcuts & Practice).
   - If the user taps a quick combo such as `Mod+K` or `Alt+ArrowUp`, the 260ms dwell prevents any flash of the HUD. As soon as the modifier is released, another key is pressed, a typing input is focused, or the window loses focus, the HUD dismisses within 150ms.
   - Tapping `G` (or any configured chord prefix) still triggers the prefix popup immediately (`0ms`) showing exact follow-up targets (`T` Today, `K` Tasks, `S` Schedule, etc.).

2. **Unified Hints Toggle (`?` Modal ↔ Settings)**
   - Inside the `?` Keyboard Shortcuts modal header, a compact, labeled `Keybind hints` switch sits alongside the dialog title/controls.
   - Flipping it immediately toggles `showKeyboardHints` through the shared settings store—updating the modifier-hold chart, `G` prefix popup, toolbar badges, tooltips, and the corresponding switch in Settings (`Keyboard & Shortcuts`) with zero divergence.

3. **Universal Filters (`F`), Search (`/`), Clear (`Alt+Backspace`), and Quick Create (`N`)**
   - **`F` Across All Filter-Bearing Tabs**:
     - **Today**: Focuses the `SubjectFilterBar` category strip so `ArrowLeft`/`ArrowRight` and `Enter`/`Space` pick a subject filter immediately; pressing `F` again (or `Esc`) returns focus to the task list.
     - **Tasks**: Toggles the Filters popover and focuses its first control cleanly.
     - **Matrix & Boards**: Focuses the board’s range/view filter toolbar (or opens filter controls) for rapid `This week` / `Today` / `All open` and `Include scheduled` toggling.
     - **Archive**: Focuses the Month / Rating / Favorites filter strip cleanly.
     - **Analysis**: Focuses the time-range filter bar (`7d`, `7w`, `30d`, `All`, `Custom`).
     - **Schedule**: Toggles/focuses schedule display filters (`Show recorded`, `Show completed`, density).
     - **Habit Tracker**: Toggles/focuses habit view filtering (archived/period view alongside search).
   - **`/` Search Everywhere Search Exists**: Focuses and selects the active search field on **Tasks**, **Archive**, **Habit Tracker**, and **Settings**, with `Esc` returning cleanly out of the input.
   - **`Alt+Backspace` Clear Active Filters**: Resets active search queries and tab filters back to default (`All`) across Today, Tasks, Archive, Matrix & Boards, and Habit Tracker, confirming via quiet status feedback without disrupting scroll position.
   - **`N` Quick Create**: Opens the primary creator dialog on **Goals** (`New goal`), **Promises** (`Add promise`), **Habit Tracker** (`New habit`), **Daily Blocks** (`Add block`), and **Matrix & Boards** (`Quick add`)—while leaving `N` on **Schedule** dedicated to `Next range`.

4. **2D Spatial Arrow Navigation in Matrix & Boards**
   - Pressing `W` focuses the active Quadrant card (in Eisenhower 2×2 grid) or Kanban column card (`To Do` / `In Progress` / `Done`).
   - `ArrowUp` / `ArrowDown` moves vertically within a Quadrant or Column; `ArrowLeft` / `ArrowRight` jumps horizontally to the adjacent Quadrant or Column at the nearest matching vertical row index.
   - Focused cards display the hover-matched highlight (border/elevation tint without an outline box over the task title) and support `Space` (toggle done), `Alt+Enter` (start Focus), and `Enter` (inspect task).

5. **Today Current Block Focus Priority (`W`)**
   - When Today has an active `Current block` with one or more visible tasks, `W` lands directly on the first task of `Current block` (or restores the user’s last focused instance if already navigating Today).
   - If `Current block` has zero visible tasks, `W` steps cleanly into Today’s Tasks without getting trapped on an empty banner.
   - `ArrowUp` and `ArrowDown` traverse seamlessly across Current Block tasks into Today’s Tasks and Overdue tasks as one continuous keyboard list, while distinguishing duplicate task IDs across lists by section instance.

### Visual Identity, Typography & Motion

- **Single-Elevation Surface Restraint**: The modifier-hold Keybinds Hints Chart uses the workspace `--popover` surface with a crisp hairline `1px` `--border`, avoiding stacked card-within-card boxes or decorative status dots.
- **Typographic & Metadata Clarity**: Clean category headers in muted medium weight, left-aligned action labels, right-aligned `<Kbd>` caps rendered in crisp monospace with subtle hairline contrast, and zero pill-capsule clutter on descriptive labels.
- **Compositor-Only Motion Budget**: HUD entry/exit uses GPU-cheap `opacity` + `translateY` (`<= 160ms`, `cubic-bezier(0.16, 1, 0.3, 1)`), immediately flattened when reduced motion or performance mode is enabled.

---

## 3. Key Product Decisions & Trade-Offs

1. **Dwell-Timed Modifier Detection vs. Instant Modifier Popup**
   - *Chosen Approach*: Trigger the expanded hints chart after a ~260ms modifier hold (`Alt`, `Control`, or `Meta` alone), cancelling immediately if any non-modifier key or pointer action occurs.
   - *Why*: Users routinely tap `Ctrl+C`, `Mod+K`, or `Alt+ArrowUp`; an instant 0ms popup would flash distractingly on every shortcut chord. A ~260ms hold feels intentional and instantaneous when learning shortcuts while remaining invisible during fast muscle-memory execution.
   - *Alternatives Considered*: Requiring a separate dedicated hotkey (rejected per preference for natural hold-to-peek discovery).

2. **Unified Tab Capabilities & Non-Conflicting Key Scopes**
   - *Chosen Approach*: Expand the existing `tasks:filter` (`F`) and add scoped workspace capabilities—Search (`/`), Quick Create (`N`, yielding to `schedule:next` on `/schedule`), Clear Filters (`Alt+Backspace`), plus a Matrix/Boards 2D grid navigator—all registered in the central `REMAPPABLE_SHORTCUTS` catalog so every new key is automatically discoverable, searchable, remappable, and playable inside the interactive Practice Studio.
   - *Why*: One central shortcut catalog prevents split-brain behavior between what works on pages, what appears in the modifier-hold chart, what renders in `?`, and what can be practiced or remapped. Using `Alt+Backspace` for clearing filters ensures it works even inside text inputs and when single-letter shortcuts are disabled.

3. **Scoped List Instance Identity for `W` on Today**
   - *Chosen Approach*: Treat Today’s Current Block and Today’s Tasks as ordered primary sections under a shared workspace container (`data-keyboard-list` sections evaluated in DOM order when picking the primary focus entry, and unified arrow traversal across sections), keying remembered focus by both item ID and container section.
   - *Why*: A task linked to Today’s Current Block can appear both in Current Block and Today’s Tasks. Matching solely by task ID previously mis-resolved focus or locked `ArrowUp`/`ArrowDown` inside a single `<section>`. Disambiguating by section guarantees deterministic entry on Current Block first and smooth cross-section navigation.

---

## 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────────┐
│                   Settings Store (showKeyboardHints, bindings)             │
└───────────────┬──────────────────────────────────────────┬─────────────────┘
                │ shared boolean + custom keys             │
                ▼                                          ▼
┌────────────────────────────────────┐    ┌──────────────────────────────────┐
│ ? Keyboard Shortcuts Modal         │    │ Global Shortcuts & Hints HUD     │
│ - Shared Hints Switch in header    │    │ - Prefix HUD (0ms on G chord)    │
│ - Contextual filter/search rows    │    │ - Modifier-Hold Chart (~260ms)   │
│ - Practice Studio (all new keys)   │    │   └─ Context Resolver (route +   │
└────────────────────────────────────┘    │      focused item + custom keys) │
                                          └────────────────┬─────────────────┘
                                                           │
        ┌──────────────────────────────────────────────────┼─────────────────┐
        ▼                                                  ▼                 ▼
┌───────────────────────┐   ┌───────────────────────────────┐   ┌─────────────────────────┐
│ Workspace Focus Engine│   │ Cross-Tab Action Dispatcher   │   │ Matrix & Kanban 2D Grid │
│ - Current Block first │   │ - F : Open/focus active filter│   │ - Up/Down within column │
│ - Cross-section Up/Dn │   │ - / : Focus tab search input  │   │ - Left/Right spatial col│
│ - Section+ID memory   │   │ - Alt+Backspace: Clear filters│   │ - Space / Alt+Enter parity│
└───────────────────────┘   │ - N : Quick create (non-Sched)│   └─────────────────────────┘
                            └───────────────────────────────┘
```

### Data Model & Context Mapping

- **Shared Hints State**: Reuse `settings.showKeyboardHints` (`boolean`, default `true`) in the persisted settings registry and Settings context, wired directly to both Settings → Keyboard & Shortcuts and a toggle switch in the `?` modal header.
- **Contextual Shortcut Resolver**: Pure helper deriving active hints for any `{ route, hasFocusedItem, bindings, enableCharacterShortcuts, featureFlags }` into three structured groups (`This Screen`, `Focused Item`, `Global & Navigation`), respecting all user-remapped bindings, hidden feature flags, and character-shortcut permissions—and reusing exact metadata so the modifier HUD and `?` modal never drift.
- **Cross-Tab Capability Bridge**: Lightweight declarative DOM attributes (`data-keyboard-filter-bar`, `data-keyboard-filter-clear`, `data-keyboard-search`, `data-keyboard-create`) paired with custom workspace events where modals/popovers must open programmatically (e.g., Tasks filter popover, Goals/Promises/Habits/Daily Blocks creation modals, Schedule filter toggle), ensuring zero stale handlers on route changes or overlay openings.

### Interactive Flows & Verification Scope

- **HUD Lifecycle Guards**: Track active modifier press timestamp, cancel timer on any non-modifier `keydown`, `pointerdown`, typing-target focus, overlay open (except primary overlays where appropriate), window `blur`, or tab visibility change so stuck modifier states cannot trap the HUD on screen.
- **Fallback Safety**: On tabs without filters or search inputs (e.g., Settings `About`, Trophies, Guide), `F` and `/` cleanly no-op without stealing native behavior, and the modifier-hold chart omits unavailable contextual keys so users only see shortcuts that genuinely work on the open screen.
- **Unit & Regression Coverage**: Add deterministic unit tests for contextual HUD grouping/remapping logic, Today Current Block vs. Today’s Tasks focus prioritization, 2D Matrix/Kanban spatial coordinate stepping, and non-conflicting `F` / `/` / `N` / `Alt+Backspace` policy rules.
