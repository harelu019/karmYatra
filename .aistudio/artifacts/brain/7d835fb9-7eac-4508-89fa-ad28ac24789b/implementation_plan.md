# Karmyatra Workspace Polish, Keyboard Ergonomics & Flow Upgrades

This plan upgrades eleven core workflows across focus execution, header popovers, keyboard ergonomics, search bars, queue management, day closure visibility, ambient audio realism, goal wishlists, and schedule task ordering—designed for production stability across both web and Tauri desktop runtimes.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> All Phase 1 clarifications have been locked into this specification and take precedence over initial assumptions.

- **Confirmed — Header Panel Consistency**: Keep the existing Notification popover and Quick Schedule slide-over behaviors intact, and unify the **header trigger icon button styling** (dimensions, border, surface tint, hover/active states, badge geometry) so both utility controls look cohesive.
- **Confirmed — Focus Main Content Keybind**: Keep `W` bound to focusing the primary content list/grid so `F` remains dedicated to opening tab filters without shortcut collisions.
- **Confirmed — Keybind Cheatsheet Consolidation**: Remove duplicate inline shortcut hint strips from workspace buttons/rows, keeping the single contextual **Alt-hold HUD** (tailored to the active tab, sub-tab, and focused item) paired with the `?` full Keyboard Shortcuts modal.
- **Confirmed — Direct Task Pause & Shift-Select Queue**: Pausing a focused task from its task row keeps the session active/paused and immediately saves elapsed progress to that task; Shift-selecting in the Focus Queue modal adds the selected range in order up to the queue limit (with full manual reordering available in the queue).

---

### 1. Overview & Core Concept

- **What It Does**: Eliminates friction across daily planning and deep execution—letting users play/pause task focus directly from any task list, navigate every tab and sub-tab seamlessly via keyboard without focus traps, toggle unified `/` search bars, build focus queues in a floating desktop side-car, review full timelines and finished habits at day closure, listen to organic fading ambient audio, and promote wishlist goals cleanly.
- **Target Audience / Persona**: Keyboard-first productivity users and deep-work practitioners running Karmyatra on desktop browsers and the Tauri desktop app.
- **Key Value**: Zero mouse-forced interruptions during focus/break transitions, predictable keyboard ergonomics across every screen, richer end-of-day reflection context, and smoother sensory polish.

---

### 2. User Experience & Visual Design

#### Key User Flows

1. **Inline Task Play / Pause Focus**:
   - On Today, Tasks List, and Block cards, each pending task displays a circular/rounded Play trigger.
   - Clicking Play starts/resumes the focus timer linked directly to that task (without forcing a page navigation away from Today/Tasks) and smoothly morphs the Play icon into an active Pause indicator with subtle pulsing/progress feedback.
   - Clicking Pause pauses the focus timer in place and commits/updates elapsed task focus time immediately, morphing back to Play. Clicking Play on a different task pauses/saves the active task's run and switches focus cleanly.
2. **Header Utility Alignment & Focused Quick Schedule**:
   - The Alert Center bell button and Quick Schedule button share identical trigger geometry, border opacity, hover surface tint, and focus-visible rings.
   - Opening Today's Quick Schedule shows a clean, single-purpose view of the user's planned day schedule—with both duplicate date headers removed, the "Open full schedule" expand action removed, and logged focus/break history blocks omitted.
3. **Keyboard-First Navigation, Focus-Ring Fix & Alt-Hold Ultimate HUD**:
   - Switching between Focus sub-tabs (`Focus`, `Break`, `Stats`, `Notes`) via Left/Right arrows or `<`/`>` moves cleanly between views without landing keyboard focus on the outer stage wrapper (eliminating the pinkish focus-outline box around the entire Focus container that broke subsequent shortcuts).
   - Pressing `Space` on the **Break** sub-tab starts or stops/pauses the break timer just like the **Focus** sub-tab.
   - `Backspace` deletes the focused item consistently across Tasks, Schedule, Goals/Wishlist, and Queue; `Escape` or toggling clears task selection in Tasks List.
   - Duplicate inline `<Kbd>` strips are removed; holding `Alt` opens the single contextual cheatsheet showing all shortcuts valid for the current parent tab, active sub-tab, and focused item, while `?` opens the full searchable shortcuts reference.
4. **Unified `/` Search Bars with `//` Escape**:
   - Search inputs across Tasks, Schedule Day's Tasks, Archive, Habit Tracker, Settings, Focus Notes, Focus Queue, and Shortcuts share a consistent visual shell (search icon, clear button, subtle `/` hint).
   - Pressing `/` anywhere outside text inputs focuses the active view's search bar; pressing `/` while inside a search bar exits/blurs it back to the workspace—except pressing `/` twice consecutively (`//`) types a literal `/` character into the search query.
5. **Floating Active Queue & Batch Selection (Large Screens)**:
   - In the Focus Queue modal (`Tasks`, `Habits`, `Goals`), desktop viewports (`lg+`) render the **Active Queue** as an independent floating glass/surface panel anchored to the right of the main picker modal ("floating in air" with subtle elevation and gap), expanding smoothly in height as items are added.
   - Inside the picker's task list, a `Select all` control and `Shift+Click` range selection add tasks sequentially up to the queue cap (`FOCUS_QUEUE_LIMIT`) with instant visual sync into the floating queue.
6. **Whole-Day Closure Summary & Timeline**:
   - In Day Closure and the Closed Day Summary card, users see: (a) a chronological whole-day timeline merging planned blocks/scheduled tasks, focus sessions, and breaks; (b) explicit lists of which habits were marked finished vs skipped/pending; and (c) planned vs actual comparisons.
7. **Organic Ambient Audio & Smooth Gain Ramping**:
   - Ambient noise and nature layers incorporate subtle LFO filter sweeps, gentle stereo/amplitude breathing, and micro-variation so prolonged sessions never sound static or looped.
   - Toggling any ambient layer, preset, or master mute ramps volume smoothly over a slow attack/release curve (~600–900ms fade-in/fade-out) rather than snapping abruptly.
8. **Wishlist Goals Edit, Delete & Title-Only Promotion + Schedule Sorting**:
   - Each Wishlist Goal row offers inline **Edit**, **Delete** (with confirmation), and **Move to Goal** actions. Clicking Move to Goal opens the standard Goal creation modal pre-populated with *only* the wishlist title (leaving term, commitment type, deadline, parent, and targets for the user), smoothly removing the wishlist entry once saved.
   - In Schedule's Day's Tasks panel, unscheduled tasks appear before timed/scheduled tasks by default.

#### Visual Identity & Theme

- **Aesthetic Direction**: Calm, tactile productivity workspace following SaaS & Dashboard discipline—crisp structural hairlines, generous whitespace, and purposeful focal anchors rather than nested card clutter.
- **Color Palette & Mood**: Preserves existing theme CSS tokens (`--background`, `--card`, `--popover`, `--primary`, `--muted`, `--border`, `--ring`), adhering to a 60-30-10 balance where primary accent color marks active focus/play states and interactive selection, while semantic emerald/amber/crimson denote completion, caution, and destructive actions paired with explicit icons/labels.
- **Typography & Hierarchy**: Existing display serif headings paired with clean sans body copy and strict `font-mono tabular-nums` across all timers, session durations, counts, and timeline timestamps so ticking numbers never jitter.
- **Component Styling & Layout**: Single-elevation surfaces (`1px` subtle borders, `backdrop-filter` glass only on floating overlays), zero-pill static metadata using `·` separators instead of capsule badges, and uniform search bar geometry (`36px–40px` height, consistent icon/clear/hint alignment).

#### Interactive Feedback & Motion

- **Play ↔ Pause Morph & Hover States**: Compositor-only (`transform`, `opacity`) icon crossfade/scale transitions settling within `150–200ms` (`cubic-bezier(0.16, 1, 0.3, 1)`), respecting `prefers-reduced-motion` and the user's performance/reduce-motion settings.
- **Floating Queue & Collapse Transitions**: Smooth height/opacity entrance for the floating right-hand Active Queue panel and smooth `CssCollapse` / `CssPresence` animations when promoting/deleting wishlist goals or selecting tasks.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Focus Stage Outline & Sub-Tab Focus Management**
  - *Chosen Approach*: Remove `tabIndex={0}` + visible ring styling from the outer Focus stage wrapper (`data-keyboard-focus-stage`), move focus either to the primary timer control or keep workspace shell focus (`focus-visible:outline-none` on structural containers while preserving visible focus rings on actual interactive buttons/items), and listen for Focus/Break keyboard shortcuts at the active view level regardless of which non-typing child holds focus.
  - *Why*: Eliminates the "pinkish box" outline around the entire Focus stage after arrow-key sub-tab switches and prevents shortcuts (`Space`, `S`, `E`, `Z`) from dying when focus lands outside the inner wrapper.
  - *Alternatives Considered*: Keeping `tabIndex={0}` and hiding its outline via CSS alone—rejected because stranding focus on a wrapper still broke child-targeted `closest('[data-keyboard-focus-stage]')` checks and confused screen-reader/keyboard navigation.

- **Decision 2 — Double-Tap `/` Detection inside Search Inputs**
  - *Chosen Approach*: Create a shared `useSearchSlashToggle` hook / unified `SearchInput` component used by all search bars. Outside inputs, `/` focuses and selects the active view's search input. Inside a search input, a single `/` starts a short (~280ms) pending window: if no second `/` arrives, the input blurs cleanly back to workspace focus; if a second `/` arrives within the window, it cancels the blur and inserts a single literal `/` at the cursor position.
  - *Why*: Lets `/` act as a true instant toggle without breaking users who genuinely need to search for `/` (e.g., dates, fractions, or notes containing slashes).
  - *Alternatives Considered*: Requiring `Escape` to exit and `/` only to enter—rejected because the user explicitly requested `/` for both entering and exiting with `//` to type `/`.

- **Decision 3 — Dual-Runtime Organic Ambient Audio (Web Audio + Tauri Rust)**
  - *Chosen Approach*: Upgrade both `FocusAudioEngine` (Web Audio API: gentle LFO-modulated biquad bandpass/lowpass breathing, subtle stereo panning drift, layered micro-texture modulation, and exponential/linear ~0.7s fade-in / ~0.8s fade-out curves on layer & play toggles) and the Tauri Rust `NativeAudioEngine` (`SmoothAmbient` with slower ramp time constant for toggles plus gentle slow-varying amplitude/filter modulation per layer so desktop playback feels equally organic).
  - *Why*: Tauri desktop routes ambient playback through Rust `rodio` rather than Web Audio; updating only the browser engine would leave desktop users with flat loops and abrupt layer switches.

- **Decision 4 — Wishlist Promotion Without Duplicate Goal Creation**
  - *Chosen Approach*: Pass an optional `initialTitle` / `promotingWishlistId` into `GoalEditModal` when clicking **Move to Goal** on a wishlist item. When the user fills the remaining fields and saves, atomically create the new active goal (or update/promote cleanly) and remove the wishlist entry, rather than flipping status behind the scenes with incomplete fields.
  - *Why*: Ensures only the title carries over while requiring explicit user choice for term, deadline, commitment type, and health, matching the requested workflow.

---

### 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────────┐
│                           App Shell & Shortcuts                            │
│  GlobalShortcuts ──▶ Contextual Alt-Hold HUD + Single ? Shortcuts Modal    │
│  AppHeader       ──▶ Unified AlertCenter Trigger & TodayAgenda Trigger     │
│                      (Quick Schedule: Planned Only, No Dates/Logged Runs)  │
└───────────────┬────────────────────────────────────────┬───────────────────┘
                │                                        │
                ▼                                        ▼
┌───────────────────────────────┐        ┌───────────────────────────────────┐
│     Unified Search Layer      │        │      Focus & Ambient Runtime      │
│  Shared SearchInput +         │        │  FocusTimerContext (Play/Pause)   │
│  useSearchSlashToggle         │        │  ├─ Inline Task Row Play ⇄ Pause  │
│  ('/' enter/exit, '//' char)  │        │  ├─ Focus & Break Sub-Tab Keys    │
└───────────────┬───────────────┘        │  ├─ Floating Right Active Queue   │
                │                        │  │   (lg+ Side-Car + Shift-Select)│
                │                        │  └─ WebAudio + Rust Ambient LFOs  │
                │                        │      & Smooth Fade-In / Fade-Out  │
                ▼                        └───────────────────────────────────┘
┌────────────────────────────────────────────────────────┐
│         Planning, Goals & Day Closure Views            │
│  TasksPage       ──▶ Escape / Toggle Deselect & Bulk   │
│  SchedulePage    ──▶ Unscheduled-First Day Task Order  │
│  GoalPyramid     ──▶ Wishlist Edit / Delete / Promote  │
│  EndDayModal + ClosedDaySummaryCard                    │
│                  ──▶ Chronological Day Timeline +      │
│                      Finished Habits + Planned/Actual  │
└────────────────────────────────────────────────────────┘
```

#### Data Model & State

- **Active Focus & Task Time Attribution**: Leverages existing `useFocusTimer` (`activeSession`, `startTimer`, `pauseTimer`, `resumeTimer`, `setLinkedTask`, `rebaseTaskSwitch`) so pausing directly from any task row updates `activeSession.taskWork` / elapsed time synchronously without losing progress.
- **Day Closure Timeline & Habits**: Derived client-side in pure utility helpers from existing `dayRecords`, `tasksByDate`, `segments`, `sessions`, `chillSessions`, and `historyLogs`—requiring no schema migrations or breaking Firestore changes.
- **Wishlist Goal Promotion**: Uses existing `useGoals` (`addGoal`, `updateGoal`, `deleteGoal`) with modal state tracking `promotingWishlistGoal` so deletion/promotion only commits on successful goal save.
- **Keyboard Bindings & Sub-Tab State**: Uses `settings.keyboardBindings` and `REMAPPABLE_SHORTCUTS` (`W` preserved for `nav:list`, `F` for `tasks:filter`), plus `buildContextualHintsChart` enriched with sub-tab awareness (e.g., Focus vs Break vs Stats vs Notes) so the Alt-hold HUD always displays accurate context-specific actions.

#### Interactive Component & State Mapping

- **Task Row Play/Pause Button**: Reads `activeSession?.taskId === task.id && activeSession?.phase === 'focus' && activeSession?.status === 'running'` to render Pause vs Play. Clicking Play when idle/paused on another task links the target task and starts/resumes the timer; clicking Pause pauses the running timer and persists elapsed seconds immediately; clicking Play on a different running task safely rebases and switches or prompts cleanly without losing elapsed time.
- **Search Input Hook**: Attaches to all search inputs (`data-keyboard-search`) across Tasks, Schedule, Archive, Habit Tracker, Settings, Focus Notes, Focus Queue, and Shortcuts modal; intercepts `/` keydown globally and inside the input to handle focus, timed blur-vs-double-slash insertion, and `Escape` blur.
- **Focus Queue Dual-Surface Dialog**: On `min-width: 1024px`, `Dialog.Content` expands into a transparent flex/grid wrapper hosting the left Picker card (`search`, `Tasks/Habits/Goals` tabs, `Select all`, `Shift+Click` range toggle) and a separate floating right-hand Active Queue card (`ml-4`, independent surface border/shadow, animated item addition/removal and height growth); on smaller viewports it gracefully stacks in a single scrollable dialog.
- **Wishlist Action Controls**: Each wishlist item renders Edit, Delete (triggering `ConfirmDialog`), and Move to Goal (opening `GoalEditModal` with `presetTitle={goal.title}` and `promotingFromWishlistId={goal.id}`), with `CssCollapse` / `CssPresence` animations on list mutations.
- **Ambient Engine Fading**: `FocusAudioEngine` tracks per-layer gain nodes with `setTargetAtTime` / linear ramping across `0.7s–0.9s` before stopping disconnected nodes, and `NativeAudioEngine` in Rust uses a smoothed per-sample envelope (`0.5s–0.8s` ramp) and retains fading-out sinks until their gain reaches zero before dropping them.
