# `karmyatra.` Resource Optimization & Lighter UI Component Playbook

> **Status:** Historical audit and implementation log. Its initial inventory and proposed work predate the current code.
> **Scope:** CPU, GPU, RAM, Battery, Bundle Size, PWA Cache, and Tauri v2 Desktop Footprint  
> **Non-Goal:** Preserve the visual aesthetic, typography, translucent surfaces, palettes, keyboard accessibility, and feature set—while replacing heavy runtime machinery with lighter equivalents.

> **Maintenance note:** Some baseline tables and open questions below are stale snapshots, not current facts or active requests. The later implementation log records changes that superseded parts of those tables. For current architecture and low-resource behavior, use [the architecture guide](ARCHITECTURE.md), [the contributor guide](../AGENTS.md), and verify the source. Native ambience now uses Ogg/Vorbis, browser ambience uses M4A, and the app has no Framer Motion dependency.

---

## 1. Executive Summary & Measured Baseline

A full audit of the codebase, production build artifacts (`dist-web/assets/`), `package.json`, CSS pipeline, data hooks, PWA manifest, and `src-tauri/` reveals that **most runtime CPU/GPU/RAM cost does not come from business complexity—it comes from heavy library abstractions and unwindowed render/data paths**.

| Area | Current State (Verified) | Primary Cost | High-Confidence Replacement / Fix | Estimated Impact |
| :--- | :--- | :--- | :--- | :--- |
| **Motion & Micro-UI** | `framer-motion` (`118 KB` min) imported in **75 files** + synchronous root `<MotionConfig>` (`src/App.tsx:9`) + `Reorder.Group` + `useDragControls` | JS runtime animation loop, layout-measurement thrash (`layout="position"`, height `'auto'`), bundle weight on critical path | Replace simple fade/slide/collapse wrappers with existing CSS system (`src/styles/ui-system.css` + CSS `@starting-style`/height grid/keyframes) + lightweight PointerEvents drag | **-90 to -118 KB** JS, zero JS animation ticks for routine UI |
| **Charts & Analytics** | `recharts` + `victory-vendor` + `d3-*` (`440 KB` min `vendor-charts`) used in **only 2 files** (`FocusStatsView.tsx`, `AnalysisTrendsTab.tsx`) | Massive JS payload, `ResizeObserver` churn, SVG DOM reconciliation | Replace 4 simple charts (2 Bar, 1 Donut, 1 Dual-Axis Line) with bespoke responsive SVG + CSS Flex/Grid chart primitives using existing CSS tooltips | **-440 KB** vendor JS (~95% chart code reduction), zero `ResizeObserver` overhead |
| **Unused / Dead Libraries** | `@tanstack/react-query` (`QueryClientProvider` at `src/App.tsx:104`, **0 hooks**), `vaul`, `react-icons`, `@tailwindcss/typography`, `input-otp`, `embla-carousel-react`, `react-resizable-panels` (`129 KB` `vendor-misc`) | Unnecessary root provider, tree-shaking leakage, slower installs & builds | Remove dead imports/files and uninstall unused packages (keep `cmdk` & `zod` or replace `cmdk` later if desired) | Cleaner bundle (`vendor-misc` drops significantly), faster cold boot |
| **GPU Immersion & Blurs** | `.focus-immersion-cloud` uses three `102–118vmax` layers with `filter: blur(72px)` + `will-change` + 26–32s infinite drift (`src/index.css:679–766`); `backdrop-blur-xs` on full-screen `FocusTaskPicker` & `AssignUntrackedModal` overlays; universal `*` pause rule (`src/index.css:816`) | Continuous GPU offscreen Gaussian blur + compositing during long focus sessions; backdrop sampling behind full-screen overlays | Pre-baked soft multi-stop `radial-gradient` layers (visually identical soft glow, **0px CSS blur**), bounded slow/optional opacity drift, solid/tinted scrims, replace `*` selector pause | Major GPU/battery savings during Zen Focus & Break sessions |
| **Ambient Audio Assets** | 7 uncompressed PCM16 `.wav` files (`12 MB` total in `public/audio/ambient/`), **precached eagerly by VitePWA** (`vite.config.ts:185`) AND **compiled into Rust binary via `include_bytes!`** (`src-tauri/src/ambient_audio.rs:54–62`) | 12 MB PWA install bloat (`20 MB` `dist-web`), +12 MB Tauri binary size & static memory | Convert to Opus/Ogg/WebM or AAC/MP3 (~1–1.5 MB total), exclude audio from eager precache on web (`CacheFirst` on-demand in `sw.js`), decode compressed audio or streamed assets in Tauri | **-10.5 MB** PWA precache & Tauri installer size |
| **Tauri `focus-overlay`** | Secondary Tauri window loads `index.html?window=focus-overlay` (`src-tauri/src/lib.rs:107`, `src/App.tsx:23`), spawning a full 2nd WebView + Auth + Settings + Theme + CSS | ~80–150 MB extra desktop RAM + startup CPU for a tiny 290px pill | Migrate to an ultra-lightweight pure HTML/CSS/JS micro-window (`public/focus-overlay.html`), matching the existing `public/attention.html` pattern | **-70 to -120 MB** desktop RAM when pill is open, instant show |
| **Grids, Lists & Cache** | `LoopHabitTracker.tsx` renders full non-virtualized `habits × up to 720 days` grid calculating stats inline per row; `useFocusSessions`, `useReflections`, `useTasks` subscribe to unbounded Firestore collections and run sync `JSON.stringify` into `localStorage` | DOM explosion (thousands of buttons), O(N×days) render recalculations, main-thread `JSON.stringify` stalls + `localStorage` quota pressure | Window/virtualize visible columns/rows + `useMemo` habit metrics; split active/recent Firestore windows (`limit`/date bounds) + archive on-demand; move large collections to IndexedDB | Smooth 60fps scrolling & typing even with years of history |

---

## 2. Lighter UI Component & CSS Alternatives (Same Look & Feel, Fraction of CPU/GPU)

### 2.1 Replacing `framer-motion` (`118 KB` min, 75 imports) with Zero-Runtime CSS + Tiny Pointer Helpers
`src/styles/ui-system.css` and `src/components/ui/overlay-motion.css` **already implement** the exact timing tokens (`--ui-motion-fast: 140ms`, `--ui-motion-standard: 200ms`, `--ui-motion-expand: 220ms`, `--ui-motion-ease: cubic-bezier(.2, .8, .2, 1)`) and keyframes (`ui-surface-in/out`, `ui-expand/collapse`, `ui-sheet-in/out`, `task-status-check`). Yet `framer-motion` is still loaded synchronously via `<MotionConfig>` in `src/App.tsx:9` and used for trivial wrappers across **75 files**.

**Categorized Replacement Plan (Preserving Visual Fidelity):**
1. **Simple Enter/Fade/Slide Surfaces (~55 files, e.g. `accomplishments.tsx`, `BadgesDisplay.tsx`, `ReflectionCard.tsx`, `modals`, `banners`)**:
   - **Alternative:** Pure CSS utility classes / `<Reveal>` / `data-state="open" | "closed"` using `ui-system.css` + `@starting-style` (progressive enhancement with `@keyframes` fallback).
   - **Look & Feel:** Identical 200ms `cubic-bezier(.2, .8, .2, 1)` `opacity` + `translateY(4px)` lift—executed 100% on the browser compositor without JS animation frames.
2. **Height Collapses (`collapseMotion` / `bannerMotion`)**:
   - **Alternative:** CSS `display: grid; grid-template-rows: 0fr -> 1fr; transition: grid-template-rows 220ms cubic-bezier(.2, .8, .2, 1)` (with `inert` when closed).
   - **Look & Feel:** Smooth height expand/collapse without JS `getBoundingClientRect()` DOM measurements every frame.
3. **List Row Enter/Exit (`listItemMotion`, e.g. `tasks.tsx`, `TodayTaskItem.tsx`)**:
   - **Alternative:** CSS grid-row collapse or CSS transition on exit (`useExitRetainedValue` already exists in `src/components/ui/use-exit-retained-value.ts`!). Avoid `layout="position"` on long lists, which measures every sibling's layout box on add/remove.
4. **Drag-to-Reorder (`DayReviewSectionsEditor.tsx`) & Draggable Floating Pill (`GlobalFloatingTimer.tsx`)**:
   - **Alternative:** `DayReviewSectionsEditor` only reorders ~5–7 settings items (`Reorder.Group` + `useDragControls`); `GlobalFloatingTimer` only drags one fixed card (`useDragControls` + `dragConstraints`). Both can use a **~40-line PointerEvents hook** (`setPointerCapture`, `translate3d`, viewport clamping—just like `useTaskReorderGesture` already used elsewhere in the app!).
5. **Truly Complex Spring / Spatial Components (`GoalCalendarExperience.tsx`, `GoalWallBoard.tsx`, `FocusTimerView.tsx`, `AppSidebar.tsx`)**:
   - **Option A (Zero `framer-motion`):** Migrate the remaining 3–4 shared-element (`layoutId`) indicators (`AppSidebar` selection marker, `TaskListToolbar`, `FocusTimerView` tabs) to CSS transitions / View Transitions API / CSS `transform`, and **uninstall `framer-motion` completely (`-118 KB` min)**.
   - **Option B (Hybrid LazyMotion):** Remove `MotionConfig` from `src/App.tsx`, migrate 70+ trivial files to CSS, and use `<LazyMotion features={domAnimation}>` (`~15 KB` async) ONLY inside `GoalWallBoard` / `Goal Calendar` if bespoke physics are kept.

### 2.2 Replacing `recharts` (`440 KB` min `vendor-charts`) with Bespoke SVG/CSS Charts
`recharts` + `victory-vendor` + `d3-*` accounts for **`440 KB`** of minified JS (`dist-web/assets/vendor-charts-*.js`)—almost as large as React + Radix combined—yet is imported in **only two files**:
- `src/components/focus/FocusStatsView.tsx` (lines 15–25, 410–480):
  1. **Bar Chart**: Hourly (`24` bars) / Weekly (`7` bars) / Category minutes with hover tooltip and click-to-drilldown on weekly bars.
  2. **Donut Chart**: Subject focus breakdown (typically `2–6` slices) with hover tooltip.
- `src/components/analysis/AnalysisTrendsTab.tsx` (lines 2–12, 142–288):
  1. **Grouped Bar Chart**: Focus vs. Break minutes (`dailySeries` / `weeklySeries`) with hover tooltip and click-to-open-day.
  2. **Dual-Axis Line Chart**: Habit adherence % (`0–100%`) & Day Rating (`1–5`) with `connectNulls` and hover tooltip.
  *(Notice `AnalysisTrendsTab.tsx:333` ALREADY uses a "CPU-Cheap CSS Grid Focus Rhythm Heatmap" instead of Recharts!)*

**Lighter Alternative (Same Look & Feel):**
- Replace both components' 4 charts with **3 lightweight, zero-dependency, theme-native React + SVG/CSS primitives** (`src/components/charts/MiniCharts.tsx`, ~200 lines total, **~4–6 KB**):
  - **Responsive `<BarChart>`**: CSS/Flex column bars or `<svg viewBox>` with rounded tops (`rounded-t-[4px]`), dashed horizontal gridlines, clean `<button>`/`<div>` hit targets (giving **real keyboard accessibility** that Recharts lacks!), and a shared floating popover tooltip styled identically (`app-glass-surface rounded-xl border bg-card`).
  - **Conic/SVG `<DonutChart>`**: Pure SVG `<circle strokeDasharray strokeDashoffset>` segments (literally ~30 lines of math for `2–8` categories, CSS hover opacity, zero `ResizeObserver`).
  - **Dual-Axis SVG `<TrendLineChart>`**: Deterministic SVG `<polyline>` / Catmull-Rom smooth `<path>` + interactive column hover bands so hovering anywhere over a day snaps cleanly to that day's tooltip without mouse-hitbox precision friction.
- **Result:** Removes **`440 KB`** (`vendor-charts`), removes `recharts` + `victory-vendor` + `d3-*`, removes `ResizeObserver` recalculation loops, improves keyboard focus/screen-reader support, and renders in <1ms.

### 2.3 Auditing Dead Packages & Unused `ui/` Primitives
Verified import counts across `src/`:
- **`@tanstack/react-query`** (`package.json:48`): Mounted in `src/App.tsx:104` (`<QueryClientProvider client={queryClient}>`), **`0` calls to `useQuery` or `useMutation`** anywhere in `src/`. All data hooks use Firebase `onSnapshot` + custom IndexedDB/localStorage caching. Removing it cleans root mounting and cuts `vendor-misc`.
- **Zero-consumer packages in `package.json`**:
  - `react-icons` (`0` imports)
  - `@tailwindcss/typography` (`0` imports)
  - `vaul` (only imported in unused `src/components/ui/drawer.tsx`)
  - `input-otp` (only imported in unused `src/components/ui/input-otp.tsx`)
  - `embla-carousel-react` (only imported in unused `src/components/ui/carousel.tsx`)
  - `react-resizable-panels` (only imported in unused `src/components/ui/resizable.tsx`)
  - `src/components/ui/chart.tsx` (`0` consumers)
- **Single-consumer heavy UI packages worth reviewing**:
  - `react-day-picker` (`~96 KB` combined with `date-fns` in `vendor-dates`): only used in `src/components/ui/calendar.tsx` -> `src/components/tasks/TaskDateOptions.tsx`. Worth evaluating if `TaskDateOptions` needs full `react-day-picker` or a sleek 40-line month grid (we already use custom calendar grids in Goal Calendar!).
  - `cmdk`: only used in `src/components/capture/CommandPalette.tsx` (reasonable to keep or replace with a tiny ARIA `role="listbox"` filter if purging `vendor-misc`).

### 2.4 GPU Compositing, Blur Filters & Paint Layers
1. **Zen Immersion Clouds (`src/index.css:679–766`, `ImmersionDialog.tsx:65–68`)**:
   - Currently: 3 divs of `118vmax × 118vmax` (`102vmax` for cloud 3) with **`filter: blur(72px)`**, `will-change: transform, opacity`, and **infinite 26s–32s drift animations** (`immersion-cloud-drift-1/2`).
   - *Why it hurts:* Every frame during a 25–90 minute focus session, the compositor animates 3 huge layers behind a `72px` blur filter. `docs/PERFORMANCE_PASS.md` explicitly left this pending a trace.
   - *Identical Look Alternative:* A `radial-gradient(circle at center, var(--cloud-color) 0%, transparent 56%)` is **already Gaussian-soft** if given a smooth multi-stop falloff (`0%`, `28%`, `52%`, `74%`, `100%`)! Removing `filter: blur(72px)` completely and pre-compositing the 3 gradients into **1 static or slow-breathing (`opacity` fade-in only, no continuous infinite `rotate`/`translate` loop)** layer preserves 100% of the lush atmospheric glow with **near-zero idle GPU usage** during focus sessions.
2. **Stray Full-Screen `backdrop-blur-xs` Scrims**:
   - `src/components/focus/FocusTaskPicker.tsx:286,537` and `src/components/today/AssignUntrackedModal.tsx:288` still apply `backdrop-blur-xs` on `fixed inset-0` overlays, forcing a full-viewport GPU readback blur behind modals (contradicting `surfaces.css` which intentionally stripped backdrop blur from dialogs).
   - `src/index.css:903–904` (`.sidebar-glass` fallback), `1196` (`.kc-goal-pill`), `1515` (`.cycle-spotlight-backdrop`): keep `kc-goal-pill` optional or replace with crisp translucent surface fill (`hsl(var(--card) / 0.85)`) + 1px highlight edge for zero GPU blur passes.
3. **Universal `*` Selector Pause (`src/index.css:816`) & Wordmark `filter: drop-shadow` (`929,937`)**:
   - `html[data-focus-immersive="true"] .lumina-app-frame * { animation-play-state: paused !important; }` forces style recalculation across every node in the DOM when toggling Zen mode. Scoping pause states to known animated classes or simply unmounting/pausing via `data-focus-immersive` on specific animated containers avoids global style recalc spikes.
   - `.sidebar-wordmark` uses `background-clip: text` + `filter: drop-shadow(...)`; replacing `drop-shadow` with subtle text color/gradient without a filter avoids a dedicated SVG filter pass on sidebar paints.

---

## 3. CPU, DOM Virtualization & Data Layer Optimizations

### 3.1 Heavy Non-Virtualized DOM Grids & Expensive Inline Calculations
- **`src/components/LoopHabitTracker.tsx` (`755–890`)**:
  - Renders a full CSS Grid of `habits.length × dayCount` (`30` up to `720` days) with `AppGlassSurface` + sticky cells + `new Date(\`${date}T00:00:00\`)` parsed twice per header column and **twice per cell**, plus `getHabitStreakStats()`, `getWeeklyTargetStatus()`, and `getHabitBacklog()` computed **inside the render loop** for every habit on every keystroke/state toggle!
  - **Fix:**
    1. Memoize streak/weekly/backlog stats in a `Map<habitId, HabitComputedStats>` keyed on `[orderedHabits, historyLogs, todayId]`.
    2. Pre-parse `dates` metadata (`{ dateId, weekdayLabel, dayLabel, dateObj }`) once per `dates` change.
    3. Virtualize horizontal date columns (only render visible viewport columns + `~7` overscan days—turning `720 × 20 = 14,400` buttons into `~18 × 20 = 360` buttons!) and optionally vertical habit rows when `habits.length > 25`.
- **`src/pages/accomplishments.tsx`**:
  - Renders **every reflection card in history simultaneously** (`filteredEntries.map(...)`) with 3 styled sub-blocks + `<DayRating>` + `<motion.div>` per card. Add progressive pagination (`30` initially + IntersectionObserver "Load more") or CSS `content-visibility: auto; contain-intrinsic-size: 260px;`.
- **`src/pages/tasks.tsx` & `src/hooks/useTasks.ts`**:
  - Already has `TASK_LIST_PAGE_SIZE` pagination in `tasks.tsx`, which helps DOM count, **but** `useTasks` holds every stored/deleted task in memory and re-indexes `searchIndex` (`tasks.tsx:114`) across all tasks whenever any task changes. Incremental/debounced indexing + keeping completed/trashed tasks archived out of the hot listener fixes scaling past 1,000+ tasks.

### 3.2 Unbounded Firestore Subscriptions & Synchronous `localStorage` Serialization
1. **9 Global Eager Providers (`src/components/AppDataProviders.tsx:88`)**:
   - Every authenticated launch mounts `CalendarIntegration`, `Tasks`, `FocusSessions`, `ChillSessions`, `Categories`, `Goals`, `DayCycle`, `Reflections`, and `Goal Calendar` simultaneously, blocking initial `dataReady` readiness and subscribing to full collections.
   - Goal Calendar and `AnalysisReports` / historical `Reflections` & `FocusSessions` don't need full multi-year histories on initial `/` Today boot.
2. **Unbounded `onSnapshot` Queries**:
   - `src/hooks/useFocusSessions.ts:113`: `query(colRef, orderBy("startedAt", "desc"))` — fetches **all lifetime sessions** in realtime.
   - `src/hooks/useReflections.ts:69`: `query(reflectionsRef, orderBy("date", "desc"))` — fetches **all lifetime journals** in realtime.
   - `src/hooks/useTasks.ts:250`: `query(tasksRef, orderBy("createdAt", "desc"))` — fetches **all lifetime tasks** (including completed/archived/trashed) in realtime.
   - **Fix:** Hot `onSnapshot` covers active/pending + recent `60–90 days` (fast startup, small memory, minimal Firestore reads); older history loads on demand (e.g., when opening `/accomplishments`, `/analysis`, `/flashback`, or scrolling past 90 days in `FocusStatsView`), cached cleanly in **IndexedDB** rather than synchronous `localStorage`.
3. **Synchronous `JSON.stringify` Prefix Check on Main Thread (`src/lib/localCache.ts:119–121`)**:
   - Every snapshot calls `localCache.set(uid, key, data)`, which executes `JSON.stringify({ uid, data })` **synchronously on the UI thread** just to compare string prefixes, then calls synchronous `localStorage.setItem()`. For large `focusSessions` / `segmentTasks` / `reflections`, this can stall typing/animations for 10–50ms and risk hitting the 5–10 MB `localStorage` limit.
   - **Fix:** Track lightweight revision/dirty state or reference identity before serializing, schedule heavy cache persistence asynchronously to **IndexedDB** (`deviceStateStorage` pattern or `requestIdleCallback`), and reserve `localStorage` strictly for tiny synchronous boot flags (theme, active timer, auth hints).
4. **Idle/Background Timers**:
   - `DesktopBridge.tsx:92` polls `computeCountdown()` every `15_000ms` **even when `activeSession` is idle/null and `chill` is null**! When idle, no interval is needed at all.
   - `FocusStage.tsx:64` runs `useWallClock(60_000)` and constructs `new Intl.DateTimeFormat(...)` inline; hoist formatter singletons to module scope.

---

## 4. PWA & Tauri Desktop Resource Optimizations

### 4.1 12 MB Uncompressed `.wav` Ambient Audio (`public/audio/ambient/` + Rust `include_bytes!`)
- **Current state:**
  - `public/audio/ambient/` contains 7 uncompressed stereo 22.05 kHz PCM16 `.wav` files (`1.7 MB` each = **`12 MB` total**).
  - `vite.config.ts:185` includes `wav` in `injectManifest.globPatterns` (`maximumFileSizeToCacheInBytes: 5 * 1024 * 1024`), meaning **every PWA user downloads and precaches all 12 MB of audio during install/update** (`dist-web` is `20 MB` total—audio is 60% of the entire PWA)!
  - `src-tauri/src/ambient_audio.rs:54–62` embeds all 7 `.wav` files directly into the Rust binary via `include_bytes!`, inflating the native binary by **+12 MB** and holding static PCM pages.
- **Optimization:**
  1. Transcode all 7 loops to **Opus/Ogg** (or **AAC/MP3** / **Vorbis** for universal Safari + WebView2 + WebKitGTK compatibility—or dual `.ogg` + `.m4a`/`.mp3` at ~96–128 kbps): `20s × 7` drops from **`12 MB` to `~1.1–1.5 MB`** (an **~88% reduction**).
  2. On Web/PWA: Remove audio files from eager `globPatterns` precache and cache them with a **`CacheFirst` runtime route in `src/sw.js`** (or optional "Download offline ambient pack" toggle). Initial PWA install payload drops by **~12 MB**!
  3. On Tauri: If using `.ogg` (`rodio` with `vorbis` feature—pure Rust `lewton`/`symphonia`), binary asset bloat drops by **~10.5 MB**; or bundle as compressed Tauri `resources` decoded only when the user actually plays an ambient sound (`Drop`ped when stopped!).

### 4.2 Tauri `focus-overlay` Window: Full Second WebView -> Pure Micro-Window
- **Current state (`src-tauri/src/lib.rs:101–115`, `src/App.tsx:23,87`):**
  - Pinning the desktop focus pill opens a **second Tauri WebView** loading `index.html?window=focus-overlay`.
  - That second WebView boots **React, `ThemeProvider`, `QueryClientProvider`, `MotionConfig`, `AuthProvider` (Firebase Auth!), `SettingsProvider`, `Toaster`, `TooltipProvider`, and the full global Tailwind CSS (`index.css`, 1,744 lines + `surfaces.css`)**, just to render a ~290×64px timer pill.
  - Meanwhile, `public/attention.html` + `public/attention.js` + `public/attention.css` **already proves** karmyatra's own ultra-lightweight micro-window architecture: pure HTML/CSS/JS communicating via `@tauri-apps/api` or `window.__TAURI__.event` / `core.invoke`.
- **Optimization:**
  - Replace `index.html?window=focus-overlay` with **`public/focus-overlay.html` + `public/focus-overlay.js` + `public/focus-overlay.css`** (~6 KB total, 0 React/Firebase/Framer Motion).
  - Receives `desktop:focus-snapshot` + theme tokens (`dark`/accent) from `DesktopBridge.tsx`, ticks locally with a 1s `setInterval` while `running`, and sends `desktop:focus-overlay-action` back to `main`.
  - **Result:** Cuts pill RAM from **~90–150 MB** down to **~12–20 MB** (WebView baseline) and makes opening the pinned pill instantaneous.

### 4.3 Minor Build & Preload Cleanups
- **`preloadCommonScreens` (`src/WorkspaceApp.tsx:130–135`)**: Currently auto-preloads `tasks`, `focus`, and `schedule` right after startup ready—downloading/parsing extra JS/CSS even if the user only uses Today + Habits. Consider gating eager chunk preload on `navigator.connection?.saveData` / low-memory hints or preloading only on pointer/focus intent (`onMouseEnter`/`onFocus` on sidebar links).
- **Stale committed `dist-web/` (`20 MB`)**: Repo contains `dist-web/` alongside `dist/` build output; verify whether `dist-web/` is needed by any workflow/script before trimming/ignoring.

---

## 5. Open Discussion & Alignment Questions

Before making any code edits, let's align on 4 key engineering trade-offs:

1. **Motion Strategy (`framer-motion`, `118 KB`, 75 files):**
   - *Option A (Purge completely):* Migrate all 75 files to CSS transitions/keyframes (`ui-system.css`) + tiny PointerEvents drag (`~40 lines`). `GoalWallBoard` / Goal Calendar lose complex spring physics but keep smooth CSS transitions. Saves **`118 KB` JS** + zero runtime dependency.
   - *Option B (`LazyMotion` hybrid):* Convert ~70 simple files to CSS, keep `<LazyMotion features={domAnimation}>` (`~15 KB`, loaded async) strictly for `GoalWallBoard`, Goal Calendar, and `AppSidebar` shared-element tabs.
2. **Chart Strategy (`recharts`, `440 KB`, 2 files):**
   - *Option A (Full custom SVG/CSS primitives):* Remove `recharts` + `victory-vendor` + `d3-*` completely (`-440 KB`), building bespoke accessible SVG/Flex bars, SVG donut, and SVG dual-line trend chart matching the exact current colors & tooltips.
   - *Option B (Keep Recharts):* Keep as-is (it's already lazy-loaded inside `analysis` and `focus`), only fixing `<ResponsiveContainer>` resize churn.
3. **Desktop `focus-overlay` & Ambient Audio:**
   - Are you happy converting `focus-overlay` to a standalone `public/focus-overlay.html` micro-window (matching `attention.html`, saving ~80–120 MB RAM) and compressing/lazy-caching ambient audio (`-10.5 MB` binary & PWA precache)?
4. **Data Windowing Scope (`useFocusSessions`, `useReflections`, `useTasks`):**
   - Should initial boot `onSnapshot` listeners default to **active + last 90 days** (with seamless on-demand fetch when browsing older history in Archive / Analysis / Focus Stats), or keep full collection sync while fixing `localCache` (`IndexedDB` async writes) + `LoopHabitTracker` grid virtualization first?

---

## 6. Reusable Implementation Prompt (Update After Discussion)

> *Use or paste this prompt once decisions above are filled in:*

```text
Implement the agreed resource optimizations in docs/RESOURCE_OPTIMIZATION_PLAYBOOK.md incrementally by tier, verifying `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test` after each tier while preserving karmyatra.'s exact visual design, themes, palettes, accessibility, and keyboard shortcuts:

- Tier 1 (Quick Wins — Zero Visual Change):
  - Remove dead root `@tanstack/react-query` QueryClientProvider (`src/App.tsx`), unused shadcn UI wrappers (`drawer`, `input-otp`, `carousel`, `resizable`, `chart`), and unused `package.json` dependencies (`react-icons`, `@tailwindcss/typography`, `vaul`, `input-otp`, `embla-carousel-react`, `react-resizable-panels`).
  - Replace full-viewport `filter: blur(72px)` + continuous infinite drift on `.focus-immersion-cloud` (`src/index.css`) with multi-stop soft `radial-gradient` layers; remove full-screen `backdrop-blur-xs` from `FocusTaskPicker.tsx` & `AssignUntrackedModal.tsx`; scope `html[data-focus-immersive="true"]` animation pauses without `*`; stop `DesktopBridge.tsx` 15s polling when timer is idle.
  - Exclude ambient audio from eager PWA precache (`vite.config.ts`) and add `CacheFirst` runtime caching (`src/sw.js`); compress ambient audio assets cleanly for web + Tauri `rodio`.

- Tier 2 (Component & Render Efficiency):
  - [Selected Motion Strategy: Option A / Option B] using `src/styles/ui-system.css`.
  - [Selected Chart Strategy: Option A / Option B] for `FocusStatsView.tsx` & `AnalysisTrendsTab.tsx`.
  - Memoize habit streak/weekly/backlog calculations and virtualize date columns/rows in `src/components/LoopHabitTracker.tsx`; add progressive rendering / `content-visibility: auto` to `src/pages/accomplishments.tsx`.

- Tier 3 (Tauri Micro-Window & Data/Storage Architecture):
  - Migrate Tauri `focus-overlay` to standalone `public/focus-overlay.html` + `js`/`css` micro-window driven by `desktop:focus-snapshot`.
  - Replace synchronous `JSON.stringify` + `localStorage` full-collection persistence in `src/lib/localCache.ts` with async IndexedDB persistence, and [Selected Data Windowing Policy].
```

---

## 7. Discussion Decisions & Implementation Log
- **Ambient decoder recovery and route memory policy:** Tauri now embeds compressed Ogg/Vorbis copies while the browser retains M4A assets. Native decoder and device panics are contained on the audio worker and surfaced as recoverable playback errors; saved ambient mixes do not auto-start on app launch. Low-resource mode defaults on and unmounts inactive routes after ten seconds while shared data providers remain mounted. These behaviors are covered by Rust and frontend regression tests; they do not imply a measured RAM reduction on every device.
- **Priority and day-closure status cues:** Priority tasks and top-of-day priorities have distinct cues in Today and Tasks. Day Closure uses outcome colors for habits and challenges and presents focus and tracked-time indicators consistently with Today.
- **Dead dependencies & root overhead removed:** Removed `@tanstack/react-query` (`QueryClientProvider` at `src/App.tsx`), unused shadcn wrapper files (`drawer`, `input-otp`, `carousel`, `resizable`, `chart`), and unused packages (`react-icons`, `@tailwindcss/typography`, `vaul`, `input-otp`, `embla-carousel-react`, `react-resizable-panels`).
- **GPU blur & idle animation elimination:** Replaced full-viewport `filter: blur(72px)` + continuous infinite drift on `.focus-immersion-cloud` (`src/index.css`) with smooth multi-stop radial gradients; stripped full-screen `backdrop-blur-xs` from `FocusTaskPicker` & `AssignUntrackedModal`; removed universal `*` animation-pause selector overhead; ensured `DesktopBridge` polls countdowns only during active sessions.
- **Recharts replaced with zero-dependency primitives (`src/components/charts/MiniCharts.tsx`):** Migrated `FocusStatsView.tsx` and `AnalysisTrendsTab.tsx` to keyboard-accessible CSS/SVG `MiniBarChart`, `MiniDonutChart`, and `MiniDualLineChart`, eliminating `recharts`, `victory-vendor`, `d3-*`, and the `~440 KB` `vendor-charts` bundle chunk.
- **Full `framer-motion` removal (`0` imports across `src/`):** Migrated all 13 pages and 42 components to compositor-driven CSS motion (`src/styles/ui-system.css`, `src/components/ui/css-motion.tsx`, `useExitRetainedValue`, and lightweight `PointerEvents` gestures in `GlobalFloatingTimer.tsx` and `DayReviewSectionsEditor.tsx`), removing `framer-motion` from `package.json` and the `vendor-motion` Rollup chunk.
- **Grid virtualization, Archive windowing & idle-batched cache:** Added horizontal date-column windowing (`ResizeObserver` + rAF-throttled horizontal scroll state) and memoized row metrics in `LoopHabitTracker.tsx`; memoized timeline gaps/sleep/habit states in `HabitsTimeline.tsx`; added progressive windowing + `content-visibility: auto` in `accomplishments.tsx`; added object-reference fast-path and `requestIdleCallback`-batched browser Web Storage writes in `src/lib/localCache.ts` with synchronous lifecycle/export/import flushes.
- **Standalone Tauri `focus-overlay` micro-window & lazy PWA ambient audio:** Replaced `index.html?window=focus-overlay` (`FocusOverlayWindow.tsx`) with pure HTML/CSS/JS `public/focus-overlay.html` + `focus-overlay.css` + `focus-overlay.js` wired cleanly to `src-tauri/src/lib.rs` and `DesktopBridge.tsx`. Removed `wav` from eager Workbox precache (`vite.config.ts`) and added a `CacheFirst` runtime route for `/audio/ambient/` in `src/sw.js` (keeping embedded desktop `.wav` / `ambient_audio.rs` untouched for native parity).
- **Web Audio Context Auto-Suspension (`FocusAudioEngine`):** Updated `src/utils/focusSound.ts` to suspend the hardware `AudioContext` (`ctx.suspend()`) when ambient audio stops or fades out, and safely resume it when playback starts. Eliminates background audio hardware thread CPU consumption when ambient sound is paused or silent.
- **Critical Shell Bundle Code-Splitting & Rollup Tuning:**
  - Code-split `KeyboardShortcutsModal`, `ShortcutPracticeStudio` (52 KB), and `ShortcutRecorderDialog` in `GlobalShortcuts.tsx` and `KeyboardShortcutsModal.tsx` so interactive practice tracks and keybind recorders load only on user demand.
  - Converted `CommandPalette.tsx` into an ultra-lean event listener shell that dynamically imports `CommandPaletteDialog.tsx` on `Cmd+K` or search click, keeping `cmdk`, habit/goal search indexing, and task queues off the cold-start critical path.
  - Extracted and lazy-loaded `BreakInspirationSettings.tsx`, `GoalSpotlight.tsx`, and `GoalEditModal.tsx` from `AppHeader` and `BreakInspirationDialogHost`.
  - Tuned Vite `manualChunks` in `vite.config.ts` to isolate `vendor-cmdk` (11.87 KB) and `vendor-day-picker` (71.85 KB) from core `vendor-dates` and `vendor-misc`, dropping `vendor-dates` from 97 KB to 25 KB.
  - **Results:** Critical `WorkspaceApp.js` reduced from **921 KB** to **756 KB** (-165 KB) and `vendor-dates` reduced by 72 KB, delivering **~237 KB** less initial JavaScript on every cold start while passing all 137 test suites.
