# Karmyatra Workspace Polish, Neumorphic Focus Controls & Unified Low-Resource Immersion

This plan refines six connected areas of the Karmyatra workspace: restricting bulk editing to a compact toolbar toggle inside Tasks List, preserving the Recurring tab context when inspecting tasks, styling the left sidebar brand wordmark in gold, re-architecting the Focus Cycle Configurator as a hanging neumorphic spotlight drawer with tactile press-in presets, and unifying the three immersion modes under a low-resource engine with configurable Break Inspiration and Break-tab shortcut parity.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All core UX directions below were confirmed during discovery and govern the implementation.

- **Confirmed Decision 1 (Immersion Visual Identity)**: Use a **unified low-resource immersion engine with subtle mode-specific tints** across Focus (violet-rose), Session Break (cool teal-blue), and Manual Break (warm amber-gold).
- **Confirmed Decision 2 (Break Inspiration Configuration)**: Provide a **global enable/disable toggle** in Settings plus a **shared-or-separate mode option** so users can either share one Break Inspiration across all breaks or maintain distinct imagery and quotes for Session Breaks versus Manual Breaks.
- **Confirmed Decision 3 (Bulk Edit Placement)**: Remove hover-triggered bulk select icons from Today and Tasks List rows, and add a **compact Bulk Edit toggle button in the Tasks List top toolbar** beside Search and Filters.
- **Confirmed Decision 4 (Focus Preset Neumorphism)**: Apply **theme-adaptive soft neumorphic depth** for both Light (warm ivory) and Dark (deep navy) themes so study-technique presets press smoothly inward on hover and active selection without flat background fills.

---

## 1. Overview & Core Concept

- **What It Does**:
  - Cleanly separates single-day triage (Today) from batch management (Tasks List) by giving Tasks List a dedicated, always-discoverable compact Bulk Edit mode toggle.
  - Fixes the navigation jump where opening a task from the Recurring tab switched the view away from Recurring upon closing the inspector.
  - Elevates left-rail brand identity with a legible burnished/luminous gold wordmark.
  - Transforms Focus cycle configuration and duration presets into tactile, physics-inspired neumorphic controls anchored directly to the user's click point.
  - Consolidates three inconsistent immersion overlays into one lightweight, GPU-friendly scene with mode-specific color atmosphere, customizable Break Inspiration, and `Z` keyboard entry from the Break tab.
- **Target Audience / Persona**: Deep-work practitioners and daily planners using Karmyatra across desktop and mobile who rely on fast keyboard workflows, calm visual focus, and low battery/CPU overhead during long sessions.
- **Key Value**: Eliminates workflow friction (lost tab context, hidden hover checkboxes, missing Break shortcut), reduces GPU fill-rate strain during immersion, and creates cohesive tactile polish across Focus and Tasks.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Tasks List Compact Bulk Editing**:
   - User opens Tasks List and clicks the compact **Select / Bulk edit** toggle in the top toolbar beside Search and Filters.
   - Task rows smoothly transition to reveal round selection checkboxes; clicking rows or checkboxes builds a selection and opens the bottom bulk-action drawer.
   - Clicking the toolbar toggle again or pressing `Esc` exits bulk mode cleanly. Today view remains focused on fast single-task execution without hover selection clutter.
2. **Recurring Tab Task Inspection**:
   - User browses the Recurring tab, expands a series or clicks **Open task** on an occurrence.
   - The task inspector drawer opens alongside the Recurring list while keeping the active tab on Recurring.
   - Closing the inspector leaves the user right where they started in the Recurring list with expanded series state preserved.
3. **Hanging Neumorphic Cycle Configurator & Tactile Presets**:
   - Hovering over a study-technique preset (`25 / 5`, `50 / 10`, `90 / 20`, or Flow chime interval) smoothly depresses the button inward via concave shadows and a `1px` downward settle; active presets remain subtly recessed with crisp primary typography.
   - Clicking **Cycles** dims the background workspace with a spotlight scrim and drops a hanging neumorphic panel smoothly down from the Cycles button (viewport-clamped on narrower screens).
   - Every control inside—summary pills, slider tracks, duration buttons, frequency grid, and phase auto-advance switch—features coordinated soft bevels and crisp `≤ 200ms` transitions. Clicking the spotlight backdrop or pressing `Esc` collapses it cleanly.
4. **Unified Immersion & Break Inspiration Flow**:
   - Pressing `Z` (or clicking Immersion) from either the Focus tab or the Break tab enters the unified immersion scene, smoothly transitioning via a lightweight compositor-only curtain.
   - Entering a Session Break automatically after a focus block—or entering a Manual Break—displays the Break Inspiration panel (if globally enabled in Settings), showing either the shared inspiration or the mode-specific inspiration configured for that break type.

### Visual Identity & Theme

- **Aesthetic Direction**: Calm, tactile studio instrument—pairing Karmyatra's existing warm ivory light canvas (`#FBF9F5`) and deep navy dark canvas (`#191E2B`) with precision neumorphic depth in Focus controls and restrained, low-luminance atmosphere in Immersion.
- **Color Palette & Mode Atmosphere**:
  - *Sidebar Branding*: Deep burnished gold (`#8F620A`) in Light Mode and warm luminous gold (`#F2CA78`) in Dark Mode for the wordmark, achieving high legibility while matching warm editorial serif typography.
  - *Neumorphic Tokens (Theme-Adaptive)*:
    - Light Mode: Soft ivory highlight (`rgba(255, 255, 255, 0.85)`) + warm umber shadow (`rgba(155, 138, 114, 0.22)`) for raised and pressed bevels.
    - Dark Mode: Subtle slate-navy specular edge (`rgba(255, 255, 255, 0.06)`) + deep ambient shadow (`rgba(7, 9, 16, 0.65)`) for raised and pressed bevels.
  - *Unified Immersion Tints*:
    - Focus Mode: Deep nocturnal plum-slate backdrop with luminous lavender-rose (`#EADFFF`) display & primary actions.
    - Session Break Mode: Calm midnight-teal backdrop with misty aqua-blue (`#BFE9F2`) display & primary actions.
    - Manual Break Mode: Warm espresso-slate backdrop with soft amber-gold (`#FAEDB6`) display & primary actions.
- **Typography & Hierarchy**: Preserves Karmyatra's `Playfair Display` display headings, `DM Sans` UI prose, and `JetBrains Mono` / `tabular-nums` for all timers, counts, and cycle durations. Single-line `whitespace-nowrap` controls throughout toolbars.
- **Interactive Feedback & Motion**:
  - All button presses, preset depressions, and toolbar state changes settle within `150–200ms` using `cubic-bezier(0.16, 1, 0.3, 1)` on compositor-friendly properties (`transform`, `opacity`, `box-shadow` with performance-mode bypass).
  - Immersion entrance/exit drops heavy `160vmax` rotating blur/ink layers in favor of a single GPU-light radial gradient scrim + opacity/translate scene reveal.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 (Anchor-Positioned Hanging Configurator vs Centered Modal)**:
  - *Chosen Approach*: Measure the Cycles trigger button coordinates on open and position the Cycle Configurator directly underneath it (clamped horizontally inside viewport margins), anchored with `transform-origin` at the trigger edge.
  - *Why*: Creates direct spatial cause-and-effect ("hanging down from the clicked control") and spotlights the panel against a dimmed backdrop without losing context of the timer beneath.
  - *Alternatives Considered*: Fixed CSS top-center drawer (rejected because it detaches visually from the Cycles button when the toolbar wraps on different screen widths).

- **Decision 2 (Preserving Recurring View Route on Task Open)**:
  - *Chosen Approach*: Keep `view=recurring` in the Tasks route when opening a task inspector from the Recurring tab, rather than rewriting `view` to `day`.
  - *Why*: The task store already resolves both stored and projected recurring occurrences by ID, so keeping `view=recurring` preserves scroll position, expanded series accordions, and tab state seamlessly when the inspector closes.
  - *Alternatives Considered*: Remembering a `returnView` query parameter and rewriting history on close (unnecessary complexity and causes visible list flash).

- **Decision 3 (Single Compositor Curtain vs Multi-Layer `160vmax` Clouds for Immersion)**:
  - *Chosen Approach*: Replace the three `160vmax` rotating cloud DOM nodes with a single viewport-sized radial gradient scrim animated strictly via `opacity` and `transform` (respecting `performanceMode` and `prefers-reduced-motion`).
  - *Why*: Eliminates massive pixel-fill overdraw during immersion transitions and idle frame retention while preserving a smooth, atmospheric reveal.
  - *Alternatives Considered*: Canvas/WebGL particle backdrop (higher continuous CPU/GPU usage, contrary to the low-resource goal).

- **Decision 4 (Break Inspiration Settings & Storage Migration)**:
  - *Chosen Approach*: Add `breakInspirationEnabled` (boolean) and `breakInspirationMode` (`shared` vs `separate`) to user settings, and store separate per-mode records (`cycle-break` and `standalone-break`) alongside the existing shared key.
  - *Why*: Existing saved inspiration remains immediately intact as the shared default, while users can opt into distinct imagery/quotes for automatic session breaks versus manual breaks or turn inspiration off cleanly in Settings and the Inspiration dialog.

- **Decision 5 (Cross-Browser Uniformity & Production-Grade Engineering)**:
  - *Chosen Approach*: Standardize all new surfaces, range controls, shadows, and viewport positioning across Chromium, Firefox, and WebKit/Safari using standard CSS custom properties, explicit cross-browser slider track/thumb styling (`appearance: none` with `-webkit-` and `-moz-` pseudo-elements), `100vh`/`100dvh` safe sizing, viewport-clamped anchor positioning that recalculates on resize/scroll, and full type-safe unit test coverage without fragile CSS overrides or `!important` hacks.
  - *Why*: Eliminates browser-specific rendering drift (e.g., native range input appearance differences, Safari flexbox/min-height clipping, or mismatched shadow compositing) and prevents regressions during future changes.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌──────────────────────────────────────────────────────────────────────────┐
│                           KARMYATRA WORKSPACE                            │
├──────────────────────────┬───────────────────────┬───────────────────────┤
│   LEFT NAVIGATION RAIL   │   TASKS LIST VIEW     │   FOCUS & BREAK TAB   │
│  • Gold Brand Wordmark   │  • Toolbar Bulk Btn   │  • Neumorphic Presets │
│    (Light & Dark Tokens) │  • Bulk Mode State    │  • Hanging Cycle Modal│
│                          │  • Recurring View     │    (Spotlight Scrim)  │
│                          │    (In-Place Inspect) │  • Break Tab Z Key    │
└──────────────────────────┴───────────────────────┴───────────────────────┘
                                                           │
                                                           ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                  UNIFIED LOW-RESOURCE IMMERSION ENGINE                   │
│  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  │
│  │    Focus Mode      │  │   Session Break    │  │    Manual Break    │  │
│  │  (Violet-Rose)     │  │   (Teal-Blue)      │  │   (Warm Amber)     │  │
│  └─────────┬──────────┘  └─────────┬──────────┘  └─────────┬──────────┘  │
│            └───────────────────────┴───────────────────────┘             │
│                                    │                                     │
│         ┌──────────────────────────▼──────────────────────────┐          │
│         │          Break Inspiration Resolver & Settings      │          │
│         │  • Enabled Flag (Settings + Dialog Toggle)          │          │
│         │  • Scope: Shared Inspiration vs Separate Per-Mode   │          │
│         └─────────────────────────────────────────────────────┘          │
└──────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **Settings Schema**:
  - `breakInspirationEnabled: boolean` (default `true`): Controls whether Break Inspiration is shown during any break immersion.
  - `breakInspirationMode: "shared" | "separate"` (default `"shared"`): Determines whether Session Breaks and Manual Breaks read/edit the shared record or independent records.
- **Break Inspiration Store**:
  - Keys scoped by authenticated user ID: shared (`v1`), session break (`cycle-break`), and manual break (`standalone-break`), synchronized via cross-component custom events and `storage` listeners.
- **Tasks List Selection & Route State**:
  - Explicit `bulkMode` boolean state in Tasks List (coupled with `visibleSelection.size > 0` and disabled on the Recurring series summary view), ensuring checkboxes appear cleanly only when toggled on from the toolbar.
  - Task inspector route stays pinned to `view=recurring` when opened from Recurring series rows or occurrence details.

### Interactive Component & State Mapping

- **Tasks List Toolbar & Rows**:
  - Toolbar button toggles `bulkMode`; turning it off clears active selection; `Esc` exits selection mode when no modal/inspector is open.
  - Today task rows no longer accept or render hover selection affordances or bulk drawer state.
- **Focus Presets & Cycle Configurator**:
  - Preset buttons compare `[focus, rest]` against active timer target (or `flowAlertIntervalMinutes` in Flow mode) to render recessed active depth vs raised idle depth with smooth press-in hover transitions.
  - Clicking **Cycles** records the trigger element's `DOMRect`, opens the hanging panel anchored below it (updating coordinates on window resize/scroll) with a click-outside spotlight overlay, and animates down smoothly.
- **Immersion Overlay & Break Tab**:
  - Break tab attaches a `keydown` handler matching the configurable `focus:zen` binding (`Z` by default) to dispatch `openImmersion('standalone-break')`.
  - Unified immersion container applies a single `data-immersion-mode` attribute (`focus` | `cycle-break` | `standalone-break`) driving coordinated CSS variables for backdrop tint, text ink, and primary button contrast without cascading overrides.
- **Cross-Browser & Regression Verification**:
  - Cross-engine CSS parity across Chromium, Firefox, and Safari/WebKit (`-webkit-` / `-moz-` range tracks, `dvh` fallbacks, clean `box-shadow` compositing, `focus-visible` outlines, and `prefers-reduced-motion` compliance).
  - Unit and state-invariant tests updated to cover recurring task inspection routing, break inspiration resolution/settings, and bulk-mode transitions.

---

## 5. Today Tab Modern Modular Metrics Deck & Right Column Streamlining

- **Compact Modular Card Deck (`src/pages/home.tsx`)**:
  - Replaced the wide text-heavy metrics banner with a modern, compact card-based deck (`app-panel rounded-2xl border border-border/70 p-2.5 sm:p-3 shadow-xs`).
  - Layout: Left side displays the formatted date and active/total task counts; right side houses a 5-card responsive deck (`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5 sm:gap-2 flex-1 xl:max-w-[760px]`) that sits in a clean, single row on desktop and laptop viewports ($\ge 1280\text{px}$).
  - Cards:
    1. **Estimate**: Displays active task minutes remaining with 30-day overrun projection tooltip and amber caution tint if late evening.
    2. **Time Left**: Displays scheduled waking hours remaining and percentage of the waking day left with MoonStar icon.
    3. **Focus**: Interactive card displaying recorded focus minutes, percentage of waking hours, and session count; clicking navigates directly to `/focus`.
    4. **Break**: Interactive card displaying recorded break minutes (or live `ChillClock` when a break is running); clicking navigates directly to `/focus?tab=break`.
    5. **Done**: Interactive card displaying completed vs total task ratio and completion percentage; clicking toggles the completed task accordion.
- **Right Column Focus Card Removal**:
  - Removed the redundant Focus summary card from the right-hand `aside` (`src/pages/home.tsx`).
  - Allows `TodayChallengesEntry` and the live `Current block` card (with inline habit and task completion controls) to rise to the top of the sidebar, eliminating vertical duplication and placing actionable items immediately above the fold.

---

## 6. Restored 160vmax Atmospheric Cloud Layers & Signature Entrance/Exit Choreography

- **Restored Cloud Geometry (`ImmersionDialog.tsx` & `index.css`)**:
  - Re-introduced the three signature `160vmax` `.focus-immersion-cloud` elements inside `Dialog.Overlay` behind the immersion workspace.
  - Mode-adaptive atmospheric colors:
    - Focus: Deep nocturnal plum backdrop with luminous rose-magenta and violet clouds (`--cloud-1-color: rgba(217, 70, 239, 0.22)`, `--cloud-2-color: rgba(124, 58, 237, 0.26)`).
    - Session Break: Midnight-teal backdrop with bright sky cyan and deep teal clouds (`--cloud-1-color: rgba(56, 189, 248, 0.24)`, `--cloud-2-color: rgba(13, 148, 136, 0.26)`).
    - Manual Break: Warm espresso-slate backdrop with warm amber and gold clouds (`--cloud-1-color: rgba(245, 158, 11, 0.22)`, `--cloud-2-color: rgba(217, 119, 6, 0.24)`).
- **Exact Entrance & Exit Choreography**:
  - **Entrance (`[data-state="open"]`)**:
    - Backdrop smoothly fades in over 300ms (`cubic-bezier(.16, 1, .3, 1)`).
    - Clouds expand from `scale(0.78–0.82)` with subtle angular rotation into full atmospheric bloom (480–600ms stagger), then transition smoothly into perpetual gentle drift (26–32s alternate cycles).
    - Scene content enters with a rising translation and scale settle (`translateY(18px) scale(0.98)` to `0/1` over 340ms).
  - **Exit (`[data-state="closed"]`)**:
    - Clouds contract and dissolve smoothly over 240ms (`scale(1)` to `scale(0.88)` and `opacity: 0`).
    - Backdrop fades out in lockstep (240ms).
    - Scene content gently settles downward (`translateY(0)` to `translateY(12px)` and `opacity: 0` over 200ms).
  - **Performance & Accessibility Protections**:
    - `html.performance-mode`: Drops heavy blurs and animations, rendering clean, lightweight gradient clouds without continuous GPU frame overhead.
    - `html.reduce-motion` and `@media (prefers-reduced-motion: reduce)`: Immediately settles all animations to zero duration.


