# karmyatra.

> *An immersive, offline-first personal operating system for deep work, habit consistency, goal mastery, and mindful telemetry.*

[![Version](https://img.shields.io/badge/version-1.15.0-blue.svg)](https://github.com/nmnvarshney019/karmyatra)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.x-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.x-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.x-38Bdf8?logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)

---

## 🌟 Overview

**karmyatra.** is a comprehensive, offline-first personal productivity and reflection suite designed for focused deep work, sustainable habits, goal mastery, and honest self-review. It unifies daily planning, smart task capture, habit tracking, structured goal calendars (Kaalchakra), customizable evening reflection methods, and transparent AI coaching prompt exports in a single workspace.

Built with an **IndexedDB + LocalStorage offline-first storage engine** and optional Firebase cloud synchronization, karmyatra. runs smoothly as a Progressive Web App (PWA) and a native desktop application powered by **Tauri v2** (Windows, macOS, Linux).

---

## 🚀 Key Features & Modules

### 1. 🌅 Day Lifecycle & Closed-Day Review
- **Guided Morning Brief (`Start day`)**: Review yesterday's reflection and summary, pick top priorities, and log real wake/start time against your expected schedule (`dayStartTime` + shared grace window).
- **Evening Ritual (`End day`)**: Review focus totals, completed/unfinished tasks, triage remaining items (carry, move to inbox, drop, or keep), record reflections, and close the day cleanly.
- **Inline Closed-Day Summary Card**: Closing your day smoothly swaps Today's task view for a rich Day Summary card showing actual vs. expected timing, schedule blocks, habits, goals, and an instant **Reopen day** toggle.
- **Forgotten-Day Recovery**: Automatically surfaces unclosed prior days past the day boundary so multi-day attribution stays clean.

### 2. ⏱️ Focus, Immersion & Break Engine
- **Multi-Technique Timers**: Pomodoro, Ultradian 90-minute blocks, and Flow counters with customizable ambient sound mixing (rain, stream, ocean, fireplace, birds, storm, summer night) and Web Audio synths.
- **Immersion Mode (`Z` shortcut)**: Distraction-free atmospheric canvas with smooth cloud drift, reduced-motion compliance, and quick keyboard controls.
- **Break Overtime, Chill Sessions & Timeline Editing**: Seamless cycle and standalone breaks with overtime tracking, contextual break/focus session editing dialogs, and split timeline blocks.
- **Reliable Alerts & Ringtones**: Web Worker / Service Worker alarms paired with Tauri v2 native attention dialogs, tray notifications, and configurable quiet hours.

### 3. ✅ Smart Capture, Tasks & Weekly Planner
- **Smart Capture Grammar (`Q` & `Ctrl/Cmd+K`)**: Inline tokens for dates (`@today`, `@tmrw`), estimates (`~45m`), categories (`#work`), daily blocks (`>morning`), priorities (`!1`), recurrence (`^daily`), and notes (`//`).
- **Tasks, Overdue Triage & Trash**: Today, Inbox, Overdue, Upcoming, and Dropped views with drag-to-reorder, subtask checklists, recurring series, move history tracking, and recoverable Trash with configurable retention.
- **Weekly Planner & Daily Schedule**: 7-column planner and interactive daily timeline supporting drag-to-schedule, overlap detection, Google Calendar / ICS import, and recurring block suggestions.
- **Optional Workspace Tabs**: Matrix (`Kanban`) and Trophies can be toggled on/off in Settings (both default off for a focused workspace).

### 4. 🔥 Habits & Built-In Schedule Punctuality
- **Flexible Habit Tracking**: Checkmark, numeric target, and focus time-based habits with scheduled days, skip support, archive/soft-delete preservation, and streak analytics.
- **Built-In Timing Habits**: Automatic non-deletable `Start day on time` and `End day on time` habits that log completions based on your shared `dayScheduleGraceMinutes` window.

### 5. 📅 Kaalchakra Goal Calendar & Promises
- **Hierarchical Goals**: Track short-term and long-term milestones, links to tasks/focus time, and health indicators (`on-track`, `at-risk`, `achieved`).
- **Promises & Recovery**: PIN-protected commitments with fracture/healing mechanics and crack counters stored transactionally.

### 6. 📖 Customizable Reflections & Flashback
- **Dynamic Reflection Methods**: Classic reflection, Daily Stoic, Plus/Minus/Next, Wins & Gratitude, Energy & Mood, or custom user-defined prompt templates.
- **Rich Flashback Comparison & Day Drilldown**: Compare past days side by side with full dynamic journal fields, historical/deleted habit states, planned schedule blocks, moved/trashed tasks, and start/end punctuality.

### 7. 📊 Cross-Pillar Analysis & "Absolute Everything" AI Prompts
- **Five-Pillar Telemetry**: Trends across focus time, breaks, task execution, habits, goals, and journaling.
- **Honest AI Coaching Prompt Exporter**: Export compact Memory Cards or deep Coaching Prompts across any date range—including an **Absolute Everything** unfiltered telemetry mode capturing moved/trashed tasks, estimate overruns, abandoned sessions, and day timing variances for Claude, ChatGPT, Gemini, or Perplexity.

---

## 🛠️ Tech Stack

- **Frontend**: React 18, TypeScript 6, Vite 6, Tailwind CSS v4, Framer Motion, Radix UI primitives.
- **Desktop Wrapper**: Tauri v2 (Rust backend + Webview frontend).
- **Data & Sync**: IndexedDB & LocalStorage offline-first storage engine with replayable intent queues, transactional writes, and optional Firebase Auth / Firestore cloud sync.
- **Audio & Scheduling**: Web Audio API procedural synths, local `.wav` ambient presets, Web Workers, and Workbox PWA caching.

---

## ⚙️ Development & Setup

### Prerequisites
- Node.js (v20+ recommended; CI runs Node 22)
- npm
- Optional for native desktop binaries: Rust toolchain (`rustup`/`cargo`) and Tauri OS prerequisites (e.g. WebKitGTK on Linux)

### Local Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/nmnvarshney019/karmyatra.git
   cd karmyatra
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Run the development server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

### Testing, Verification & Production Builds

- **Typecheck**:
  ```bash
  npm run typecheck
  ```
- **Unit & Regression Test Suite**:
  ```bash
  npm test
  ```
- **Web / PWA Production Build**:
  ```bash
  npm run build -- --outDir dist-web
  ```
- **Tauri Frontend Build**:
  ```bash
  npm run build:tauri
  ```
- **Release Artifact Verification**:
  ```bash
  node scripts/check-release-builds.mjs dist-web dist
  ```
- **Full Native Desktop Bundle (requires Rust/Tauri system deps)**:
  ```bash
  npm run tauri:build
  ```

---

## 📦 Project Directory Structure

```tree
karmyatra/
├── src/                  # React frontend source
│   ├── components/       # UI views, day cycle cockpit, dialogs, charts, capture & layout
│   ├── content/          # Shortcut docs and static guide data
│   ├── context/          # React contexts (Auth, Settings, Kaalchakra, Calendar)
│   ├── hooks/            # Domain & keyboard hooks (useTasks, useDayCycle, useFocusTimer, etc.)
│   ├── lib/              # Offline IndexedDB engine, sync buffers, alerts, PWA, audio, motion
│   ├── pages/            # Route screens (Today, Tasks, Planner, Schedule, Focus, Analysis, Flashback, Settings)
│   ├── styles/           # Palettes, startup screen, surface & UI motion CSS
│   ├── types/            # TypeScript domain interfaces
│   ├── utils/            # Parsers, telemetry, scheduling, recurrence, export engines
│   └── workers/          # Web workers (ICS import, backup validation, alarm timer)
├── src-tauri/            # Tauri v2 Rust desktop backend, capabilities, icons, permissions
├── public/               # Static icons, self-hosted fonts, ambient audio, native attention UI
├── scripts/              # Test runner, release checks, icon/audio generators, Tauri wrappers
├── docs/                 # Architecture notes, design specs, and release verification logs
├── tests/                # Node test suite covering offline sync, timers, alerts, schedule & UI logic
├── package.json          # Project metadata, scripts, and dependencies
└── vite.config.ts        # Vite + PWA + chunk configuration
```

---

## 📜 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for more information.
