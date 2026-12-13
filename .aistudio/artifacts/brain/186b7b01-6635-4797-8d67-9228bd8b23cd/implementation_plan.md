# Sitewide Bug Hunt, Day-Boundary Unification & Desktop Optimization Plan

A prioritized, four-phase engineering roadmap resolving critical logic bugs in time allocation and keybind focus trapping, unifying wake-up and day-end boundaries, consolidating duplicate settings, replacing browser-default form inputs with theme-native controls, adding a configurable Matrix tab toggle, and optimizing the Windows and Linux Tauri desktop apps (including Launch at Startup).

## User Review & Critical Decisions

> [!IMPORTANT]
> All core architectural choices below incorporate your answers from Phase 1 along with your follow-up directives on theme-native Settings inputs, making the Matrix tab configurable, and resolving keyboard focus-trapping across the app. Please confirm before implementation begins.

- **Confirmed Decision 1 — Untracked Time Buckets**: Remove the nonsensical "Tomorrow" tab from Assign Untracked Time and replace it with **Today (Pending)**, **Overdue**, and **Completed Today**, while unlocking optional **session notes/remarks** on Focus logging (matching Break mode).
- **Confirmed Decision 2 — Keybind Focus Recovery & Escape Ladder**: Fix silent shortcut lockouts by implementing a layered **Escape Recovery** flow (disarm sequences, exit trapped typing controls/comboboxes/aux widgets, repair orphaned focus after unmounts, and harden overlay detection so stale or auxiliary portals never block workspace shortcuts).
- **Confirmed Decision 3 — Unified Wake-Up & Day End Boundaries**: Consolidate fragmented wake-up, bedtime, and late-night cutoff parameters into a single coherent **Daily Boundaries** model with theme-native **Time Pickers**, automatically powering Today metrics (`Day Spent` & `Time Left`), awake-time feedback, planner capacity, and untracked reminders without silent mismatches.
- **Confirmed Decision 4 — Notification Consolidation & Matrix Toggle**: Merge redundant system-notification and tray toggles into a clear three-part control hierarchy, clean up dead/inverted settings metadata, and add a **Show Matrix Tab** switch (enabled **ON** by default) controlling navigation, shortcuts, and routes.
- **Confirmed Decision 5 — Theme-Native Settings Inputs**: Replace every browser-default `<select>`, clock `<input type="time">`, numeric spinner, range slider, and raw checkbox inside Settings and its sub-panels with custom, accessible, theme-aware UI controls across every palette (Obsidian, Paper, Neumorphic, Midnight, etc.).
- **Confirmed Decision 6 — Windows & Linux Launch at Startup**: Implement an opt-in **Launch at Startup** setting in Desktop preferences paired with **Start Minimized** (hiding directly to tray or minimized taskbar before the main window flashes), backed by native Registry Run keys on Windows and AppImage-safe XDG `.desktop` entries on Linux.

> [!NOTE]
> **Deferral Commitment**: Live interactive browser verification, final release packaging, and workspace version bumps remain deferred until after code execution finishes, ready for your explicit instructions.

---

## 1. Overview & Core Concept

- **What It Does**: Eliminates everyday reliability gaps across **karmyatra.** by fixing paradoxical task-assignment workflows, preventing focus traps that silently disable keyboard shortcuts, unifying how a user's day begins and ends across all views, decluttering Settings with polished theme-native controls, and elevating the Windows and Linux desktop builds into low-overhead, tray-resilient daily utilities.
- **Target Audience / Persona**: Keyboard-driven daily users running **karmyatra.** across web/PWA and Windows or Linux (X11/Wayland/AppImage) desktops who switch themes frequently, navigate fast with keybinds, track untracked time honestly, and rely on desktop timers staying quiet and lean in the background.
- **Key Value**: Honest time attribution (including retroactive work finished earlier today), unbreakable global shortcuts where **Escape** always puts keyboard control back in your hands, trustworthy `Time Left` and `Day Spent` figures, cohesive UI across all themes, ~80–150 MB lower idle desktop RAM usage, and native Launch at Startup.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  - **Retroactive Untracked Assignment**: Opening *Assign Untracked Time* displays three segmented tabs—**Today**, **Overdue**, and **Completed Today**—plus a **Focus / Break** mode switch and an always-available optional **Notes / Remarks** field. Logging against a task completed earlier today attaches the focus record safely without distorting completion state or tomorrow's plan.
  - **Predictable Escape & Keybind Recovery**: Whenever focus lands inside a search box, text input, combobox, sidebar button, detached toast/control, or auxiliary widget—leaving single-key workspace shortcuts temporarily muted—pressing **Escape** cleanly exits or blurs that control and immediately hands focus back to the primary workspace canvas/list so single-key binds (`Space`, `N`, `F`, `<` / `>`, `G then ...`, Focus Zen binds) work on the very next keystroke.
  - **Unified Daily Rhythm Configuration**: Under *Settings -> Planner & Schedule* (and linked from Today tooltips), users configure clean **Wake-up Time** and **Day End Time** pickers alongside a clearly labeled **Late-Night Rollover Cutoff** for past-midnight workers, without disabling bedtime nudges silently reverting morning hours to `4:00 AM`.
  - **Theme-Native Settings Interaction**: Every dropdown (themes, alert presets, calendars, plugins), time picker, numeric duration stepper, slider, and toggle opens inside crisp, hairline-bordered floating surfaces matching the active palette—eliminating stark white OS popups and browser clock widgets.
  - **Navigation Customization**: Toggling **Show Matrix Tab** off in Settings immediately removes Matrix from the sidebar, `<` / `>` tab cycling, shortcut guides, and command palette (with `/boards` gracefully redirecting to Tasks).
  - **Desktop Startup & Tray Flow**: In *Settings -> Desktop*, turning on **Launch at Startup** reveals **Start Minimized** directly below; on reboot, Windows/Linux starts quietly in tray/minimized mode with zero window flash, while Linux desktops with StatusNotifierItem tray support obey **Close to Tray** properly.

- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Crisp, high-craft SaaS instrument aesthetic with single-elevation surfaces, clean alignment, and total visual continuity across dark, light, paper, and neumorphic themes.
  - *Color Palette & Mood*: Uses existing semantic theme tokens (`--background`, `--surface`, `--popover`, `--border`, `--primary`, `--muted-foreground`) plus semantic state cues reserved strictly for status (**emerald** for active/on-track, **amber** for warning/untracked gaps, **crimson** for overdue/errors).
  - *Typography & Hierarchy*: Crisp sans labels paired with strict `font-variant-numeric: tabular-nums` and monospace clarity on all durations, time pickers (`HH:MM AM/PM`), stepped minute controls, and shortcut keys so multi-row alignment never jitters.
  - *Component Styling & Layout*: Single-elevation Settings cards framed by hairline 1px borders (`border-border`), compact 36–44px rows, custom Popover Time Pickers (stepped hours/minutes + `AM/PM` + direct keyboard entry), Radix Select dropdowns replacing `<select>`, and themed Slider + stepped numeric inputs replacing raw `<input type="range">` / `<input type="number">`. Motions stay subtle and cheap (`transform`/`opacity`), honoring **Reduce Motion** and **Low Resource Mode**.

- **Interactive Feedback & Motion**:
  - Pressing **Escape** out of a trapped typing/aux control gives subtle, clean focus feedback on the active workspace target without jarring scroll jumps (`preventScroll` where appropriate).
  - Live time-boundary feedback shows real awake hours right beside Wake-up / Day End inputs (e.g., `16h 00m awake window`).
  - Unsupported desktop capabilities (such as global shortcuts under Linux Wayland or missing OS tray daemons) surface inline, actionable environment notices rather than generic failure toasts.
  - Startup & tray preference changes commit through the native OS backend first, reverting cleanly on failure.

---

## 3. Key Product Decisions & Priority Phases

We will execute improvements in **four prioritized phases**, fixing daily-driver bugs and keybind reliability first, then unifying settings and visual controls, hardening Windows/Linux Tauri apps, and trimming memory/CPU overhead.

### Phase 1 — Critical Workflow, Keybind Focus & Logic Bug Fixes *(Highest Priority)*

- **1A. Global Keybind Focus-Trap Prevention & Escape Recovery Ladder**:
  - *Chosen Approach*:
    - Implement a deterministic **Escape Recovery** handler inside the global keyboard dispatcher (respecting active IME composition and genuine modal/inline-edit Escape handlers that cancel/close first): pressing **Escape** disarms pending key sequences, blurs trapped typing inputs (`INPUT`, `TEXTAREA`, `SELECT`, `contenteditable`, `[role="textbox"]`, `[role="searchbox"]`, `[role="combobox"]`), exits orphaned auxiliary toolbar/nav focus, and restores focus cleanly to the primary workspace region (`#workspace-main` / active list item).
    - Harden overlay detection (`openKeyboardOverlay`) so closing transitions (`data-state="closed"` / exiting portals / inert / non-interactive decorative overlays) never falsely lock out global shortcuts.
    - Guard against focus falling into dead limbs: when *any* focused element unmounts, becomes `disabled`, or enters `inert`/`aria-hidden`, recover focus back to the primary workspace automatically—not only for task list rows—and prevent focusable traps in chart SVGs, header badges, or auxiliary controls.
  - *Why*: Users frequently click a search input, combobox, filter chip, or dialog trigger and then expect `Escape` to hand keyboard control straight back to workspace keybinds. Today, `Escape` leaves focus stuck inside inputs/comboboxes or stale overlays block shortcuts indefinitely.
  - *Alternatives Considered*: Intercepting shortcuts even while typing inside inputs—rejected because normal text entry would trigger single-key commands; disciplined **Escape-to-reclaim** preserves clean typing while guaranteeing a zero-friction 1-key exit.

- **1B. Untracked Time Task Buckets & Retroactive Completion Support**:
  - *Chosen Approach*: Replace the `'tomorrow'` bucket in the untracked task selector with `'completed'` (**Completed Today**); expose **Today**, **Overdue**, and **Completed Today** tabs with optional **Session Notes** in Focus mode as well as Break mode; allow logging retroactive Focus time onto tasks completed earlier today without altering completion status.
  - *Why*: Attributing elapsed past minutes to tomorrow corrupts upcoming day estimates, whereas forgetting to start a timer before finishing a task today is one of the most common real-world workflows.
  - *Alternatives Considered*: Keeping "Tomorrow" inside a collapsed section—rejected because past hours should never pollute future task allocations.

- **1C. Strict Day-Closure Target Passing**:
  - *Chosen Approach*: Wire the explicit `dateId` emitted by the Forgotten Day banner directly into End Day modal state so past-day closures never rely on implicit fallback date resolution around midnight rollovers.
  - *Why*: Prevents closing the wrong day boundary if midnight crosses while confirming.

### Phase 2 — Unified Day Boundaries, Matrix Toggle & Settings Overhaul

- **2A. Unified Wake-Up & Day End Boundary Model**:
  - *Chosen Approach*: Introduce explicit unified **Wake-up Time** (`dayStartTime`) and **Day End Time** (`dayEndTime`) preferences seeded cleanly from existing `sleepBlockEnd` / `sleepBlockStart` values, strictly separated from the **Late-Night Rollover Cutoff** (`dayBoundaryHour`, `00:00–06:00` used solely for deciding when calendar "Today" flips). Wire Today's `Day Spent`, `Time Left`, awake-window feedback, and untracked reminders to this single source of truth so turning bedtime nudges off never resets morning wake time to `4:00 AM`.
  - *Why*: Resolves contradicting math between Today summary pills, Planner capacity, and untracked reminders.

- **2B. Notification Consolidation & Settings Registry Cleanup**:
  - *Chosen Approach*:
    - Consolidate redundant notification controls (`notificationsEnabled`, `alertSystemNotification`, `notificationsPaused`) into a clear hierarchy: **System Notifications** master switch, **Pause Non-Focus Reminders** toggle, and concise per-category behavior matrix inside Audio & Alerts.
    - Remove the duplicate `closeToTray` checkbox from Audio & Alerts (keeping it strictly inside **Desktop** alongside its tray dependency coupling) and move custom `backupReminderEnabled` controls into the declarative Settings registry.
    - Fix the inverted `reduceMotion` toggle semantics so Settings labels, search index, and exported JSON align honestly, and eliminate or properly apply the hardcoded `alertVolume` stub.
  - *Why*: Removes contradictory states where identical-sounding toggles disagree or silently bypass side effects.

- **2C. Matrix Tab Visibility Setting (ON by Default)**:
  - *Chosen Approach*: Add a persistent `showMatrixTab` setting (`true` by default) in Workspace/Navigation preferences wired dynamically across Sidebar navigation, `<` / `>` tab cycling, Global Shortcuts & Cheat Sheet, Command Palette, and `/boards` route redirects.
  - *Why*: Lets workflow minimalists hide the Matrix board cleanly without deleting underlying task priority data, while keeping default behavior intact.

- **2D. Theme-Native Settings Input System**:
  - *Chosen Approach*: Replace every native browser control in Settings and its sub-panels (`CategoryManager`, `AudioAlertsSettings`, `PluginsSettings`, core Settings rows):
    - Swap raw `<select>` tags for themed **Radix Select** popovers.
    - Build an accessible **Themed Time Picker** popover (tabular hour/minute selectors, `AM/PM` toggle, keyboard time entry) replacing `<input type="time">` and broken plain-text wake/bed inputs.
    - Swap raw `<input type="range">` and browser numeric spinners for the themed **Slider** paired with a clean tabular **Numeric Stepper** (`-` / value / `+` + unit).
    - Replace unstyled checkboxes and raw text inputs with unified **Switch / Checkbox** and **Control Input** tokens matching every palette.
  - *Why*: Native browser dropdowns and clock flyouts ignore dark/paper theme variables, creating glaring OS-white boxes across custom themes and inconsistent rendering on Linux WebKitGTK.

### Phase 3 — Windows & Linux Tauri Desktop Fixes, Optimizations & Launch at Startup

- **3A. Launch at Startup + Start Minimized (Windows & Linux)**:
  - *Chosen Approach*: Build pure-Rust OS autostart registration inside the Tauri backend (zero external network crate dependencies so offline/isolated release builds stay fast and deterministic):
    - **Windows**: Manage quoted executable entries in `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` passing `--autostart` (plus `--minimized` when enabled).
    - **Linux**: Manage XDG autostart entries under `$XDG_CONFIG_HOME/autostart/` prioritizing `$APPIMAGE` over `current_exe()` so AppImage updates survive reboots without pointing into expired temporary mount paths.
    - **Zero-Flash Startup**: Create the main window hidden initially until lifecycle initialization inspects launch flags (`--autostart`, `--minimized`) and saved `start_minimized` state—displaying immediately on normal launch, or booting silently into the tray/minimized taskbar on background startup.
  - *Alternatives Considered*: Adding third-party Cargo autostart plugins—rejected to preserve offline build reliability and full control over `$APPIMAGE` path resolution and `--minimized` launch flags.

- **3B. Linux Close-to-Tray & Conditional Tray Creation**:
  - *Chosen Approach*: Remove the unconditional Linux block on hide-to-tray; verify tray creation cleanly so Linux environments with StatusNotifierItem / AppIndicator support (KDE, XFCE, configured GNOME/Hyprland/Waybar) honor **Close to Tray**, while trayless sessions fall back safely to standard minimize/quit instead of stranding the app invisibly. Defer creating the tray icon at launch until saved settings confirm Tray or Close-to-Tray is active.

- **3C. Persistent Window Geometry, Wayland Diagnostics & Rich Tray Status**:
  - *Chosen Approach*: Persist main window dimensions, screen coordinates, and maximized state in local desktop config (clamped to active monitor work areas on restore so disconnecting an external display never leaves the window off-screen; laptop-friendly default bounds `1280×800`). Update the tray tooltip with live Focus/Break countdown text (`karmyatra. · Focus 18:42`), surface an honest Wayland shortcut capability notice under Linux Wayland sessions, and hide Desktop-only settings rows cleanly on regular web browsers.

### Phase 4 — Memory, CPU & Bundle Performance Optimizations

- **4A. Focus Floating Pill WebView Lifecycle (RAM Savings)**:
  - *Chosen Approach*: Save the Focus Pill window's last dragged screen position cleanly and **destroy/close** the secondary WebView window when hidden (after an idle grace period or explicit dismissal) instead of keeping a hidden Chromium WebView2 / WebKitGTK renderer permanently loaded (~80–150 MB RAM saved while idle), re-creating cleanly at its saved coordinates when reopened.

- **4B. Renderer Idle CPU & Theme Hardware Cost Reduction**:
  - *Chosen Approach*: Halt Focus Pill timer subscriptions whenever invisible, ensure **Low Resource Mode** strips expensive CSS blur/filter/shadow layers reliably (improving Linux WebKitGTK software/Wayland rendering smoothness), and keep lazy background route preloads strictly non-blocking after startup readiness.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                         CLIENT APPLICATION & SETTINGS                        │
│                                                                              │
│  ┌──────────────────────┐   ┌───────────────────────┐   ┌─────────────────┐  │
│  │ Keyboard Focus Guard │   │  Theme-Native UI Kit  │   │  App Features   │  │
│  │  • Escape Ladder     │   │  • Radix Select Pop   │   │  • showMatrix   │  │
│  │  • Overlay Sanitizer │   │  • Tabular TimePicker │   │    ──► Sidebar  │  │
│  │  • Unmount Recovery  │   │  • Slider + Stepper   │   │    ──► Routes   │  │
│  └──────────┬───────────┘   └───────────────────────┘   └─────────────────┘  │
│             │                                                                │
│             ▼                                                                │
│  ┌──────────────────────┐   ┌─────────────────────────────────────────────┐  │
│  │  Time & Task Domain  │   │  Desktop Bridge (Tauri Capabilities Only)   │  │
│  │  • Today / Overdue / │   │  • Sync Tray / Close-to-Tray / Autostart    │  │
│  │    Completed Today   │   │  • Query Wayland/Tray Diagnostics           │  │
│  │  • Unified Awake Math│   │  • Sync Live Timer Tooltip & Tray Controls  │  │
│  └──────────────────────┘   └──────────────────────┬──────────────────────┘  │
└────────────────────────────────────────────────────┼─────────────────────────┘
                                                     │ IPC Commands & Events
┌────────────────────────────────────────────────────┼─────────────────────────┐
│                    NATIVE TAURI HOST (WINDOWS & LINUX)                       │
│                                                    ▼                         │
│  ┌──────────────────────┐   ┌─────────────────────────────────────────────┐  │
│  │ Lifecycle Config     │   │  OS Integration Layer                       │  │
│  │  • tray / close_tray │   │  • Windows: HKCU\...\Run (+ --minimized)    │  │
│  │  • autostart / min   │◄──┤  • Linux: XDG autostart ($APPIMAGE aware)   │  │
│  │  • window_geometry   │   │  • Tray: Conditional init & Linux SNI check │  │
│  └──────────┬───────────┘   └──────────────────────┬──────────────────────┘  │
│             │                                      │                         │
│             ▼                                      ▼                         │
│  ┌──────────────────────┐   ┌─────────────────────────────────────────────┐  │
│  │ Main Window Startup  │   │  Focus Pill Window Lifecycle                │  │
│  │  • Hidden pre-paint  │   │  • Spawned on-demand at saved screen coords │  │
│  │  • Clamp to monitor  │   │  • Destroyed after hide/idle to free WebView│  │
│  └──────────────────────┘   └─────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **Keyboard Focus & Escape State**:
  - Global shortcut dispatcher tracks pending chord sequences, active typing/combobox owners, and valid open modal overlays (`openKeyboardOverlay`), ignoring closing animations (`data-state="closed"`), invisible portals, or inert nodes; any unmount or disabling of `document.activeElement` automatically schedules focus restoration onto the primary workspace target when no modal owns focus.
- **Unified Day-Boundary Settings**:
  - `dayStartTime` (`"07:00"` default, `'time'` control) and `dayEndTime` (`"23:00"` default, `'time'` control) govern waking-window calculations (`Day Spent`, `Time Left`, awake timeline reminders), seamlessly migrated from legacy `sleepBlockEnd` / `sleepBlockStart`.
  - `dayBoundaryHour` (`0–6 AM`) remains exclusively the late-night rollover boundary for calendar day switching, while `sleepBlockEnabled` controls only bedtime alerts/guards.
- **Navigation & Workspace Flags**:
  - `showMatrixTab` (`boolean`, default `true`) stored in persisted user settings and read reactively across navigation rails, keyboard tab cycling, shortcut sheets, command palette, and route guards.
- **Desktop Lifecycle State**:
  - Local desktop configuration includes `launch_at_startup: bool`, `start_minimized: bool`, `window_bounds: { x, y, width, height, maximized }`, and `pill_position: { x, y }`—read synchronously by Rust before revealing the main window.

### Interactive Component & State Mapping

- **Escape Focus Ladder Flow**:
  - `Escape` keydown -> if composing (`isComposing`) ignore -> if chord sequence or Alt HUD active, disarm/hide -> if an interactive overlay owns Escape, allow it to close and verify focus didn't drop to `body` -> otherwise if `document.activeElement` is inside an input, combobox, toolbar chip, or non-workspace chrome, blur it and call primary workspace focus restoration so single-key workspace shortcuts resume cleanly.
- **Untracked Assignment Flow**:
  - Mode (`focus` | `break`) and Bucket (`today` | `overdue` | `completed`) reactively filter eligible tasks; submitting Focus mode attaches optional user notes and logs cleanly without overwriting completed-today task states.
- **Settings Control Bindings**:
  - Registry item schemas (`boolean`, `number`, `time`, `select`, `text`, `shortcut`) and sub-panel forms render themed Radix Select, custom Popover Time Picker, themed Slider + Stepper, and themed Switches/Inputs with full keyboard accessibility and optimistic persistence + per-setting reset.
  - Desktop toggles (`launchAtStartup`, `startMinimized`, `showSystemTray`, `closeToTray`) call Tauri IPC commands directly and roll back cleanly with clear diagnostics if OS registration fails.
- **Window & Tray Synchronization**:
  - Resize/move listeners debounce geometry writes on settle; timer state sync updates the tray tooltip cleanly when visible countdown minutes/state shift without idle IPC overhead.
