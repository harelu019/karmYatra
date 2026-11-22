# Karmyatra (कर्मयात्रा)

> *An immersive, offline-first personal operating system for deep work, habit consistency, goal mastery, and mindful telemetry.*

[![Version](https://img.shields.io/badge/version-1.13.0-blue.svg)](https://github.com/nmnvarshney019/karmyatra)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.x-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.x-38Bdf8?logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)

---

## 🌟 Overview

**Karmyatra** is a comprehensive, production-grade personal productivity and reflection suite designed for serious practitioners, students, and engineers. It bridges the gap between deep uninterrupted focus and long-term macro strategy, uniting task management, habit building, structured goal tracking (Kaalchakra), evening journaling, and cross-pillar AI coaching telemetry into a single unified workspace.

Built with an **offline-first local-storage engine** and optional multi-device cloud synchronization, Karmyatra runs smoothly as both a progressive web app (PWA) and a native desktop application powered by **Tauri v2** (Windows, macOS, Linux).

---

## 🚀 Key Features & Modules

### 1. ⏱️ Focus & Immersion Engine
- **Multi-Technique Timers**: Pomodoro, Ultradian 90-minute blocks, and Flow state counters with custom audio and ambient sound support (rain, brown noise, binaural beats, isochronic pulses).
- **Immersion Mode (`Z` shortcut)**: A distraction-free, low-resource atmospheric canvas with smooth cloud drift and calm contrast.
- **Break Overtime & Split Timeline**: Seamless transition into session breaks with overtime count-up and split timeline blocks (teal expected, amber overtime).
- **Focus Queue & Keybinds**: Quick keyboard shortcuts (`/` search, `F` filter, space to toggle, `Z` for immersion) to manage active tasks without leaving deep focus.
- **Alarm Ringtones**: 6 distinct custom alarm-only ringtones (`sunrise_arpeggio`, `classic_radar`, `beacon_chime`, `digital_alarm`, `marimba_wake`, `urgent_siren`) optimized for maximum loudness on Web and Tauri desktop platforms.

### 2. ✅ Tasks & Kanban Workspace
- **Multi-View Task Management**: Today schedule, Kanban boards, recurring task templates, and backlog categorization.
- **Trash & Permanent Deletion**: Deleted tasks safely move to Trash (with full focus history and goal links preserved), filterable and searchable. Configurable auto-deletion retention.
- **Contextual Keybinds**: Instant search and tag filtering.

### 3. 🔥 Habits & Daily Consistency
- **Habit Streaks & Library**: Track keystone daily and weekly habits with streak counts, adherence rates, and flexible scheduling.
- **Robust Local Storage**: Offline-first snapshot isolation preventing any sync loss or bootstrap caching errors.

### 4. 📅 Kaalchakra Goal Calendar
- **Hierarchical Goals**: Short-term and long-term goal tracking with health indicators (`on-track`, `at-risk`, `achieved`).
- **Visual Life Calendar**: Day-by-day mapping of milestones, reflections, and commitments.

### 5. 📖 Evening Journal & Reflections
- **Nightly Review Ritual**: Closing prompts for wins, setbacks, and tomorrow's focus.
- **Flashback & History**: Searchable history of every past reflection and milestone badge.

### 6. 📊 Analysis Telemetry & Context Cards
- **Cross-Pillar Analytics**: Overview trends and five-pillar weekly digests across focus, habits, tasks, goals, and journaling.
- **Personal Context Card Exporter**: View and edit your Core Why & Identity Anchor, exporting compact markdown snapshots to seed any external AI chat (Claude, ChatGPT, Gemini, Perplexity).

---

## 🛠️ Tech Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS (v4), Framer Motion, Radix UI primitives.
- **Desktop Wrapper**: Tauri v2 (Rust backend + Webview frontend).
- **Data & Sync**: LocalStorage-first robust data layer with 10-second batched debounce sync windows and optional Firebase Firestore / Auth integration.
- **Audio Engine**: Web Audio API programmatic synths (zero external audio file asset loading issues) + Tauri native system audio hooks.

---

## ⚙️ Development & Setup

### Prerequisites
- Node.js (v18+)
- npm or pnpm or bun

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

### Building for Production

- **Web Build**:
  ```bash
  npm run build
  ```
- **Desktop Build (Tauri)**:
  ```bash
  npm run build:tauri
  ```

---

## 📦 Project Directory Structure

```tree
karmyatra/
├── src/                  # React frontend source
│   ├── components/       # Modals, immersion overlays, task lists, charts, UI pills
│   ├── context/          # React contexts (Settings, Auth, Kaalchakra, etc.)
│   ├── hooks/            # Custom React hooks (useFocusTimer, useTasks, useReflections)
│   ├── lib/              # Core storage layer, Web Audio alarm generators, sync buffers
│   ├── pages/            # Top-level screen views (Focus, Tasks, Habits, Analysis, Schedule, Settings)
│   ├── types/            # TypeScript interfaces & definitions
│   └── utils/            # Calculation engines, telemetry, date utilities
├── src-tauri/            # Tauri v2 Rust desktop application configuration & entry
├── public/               # Static assets, icons, service workers
├── tests/                # Unit test suites (offline, alarms, cloud sync, task state)
├── package.json          # Project metadata and dependencies
└── vite.config.ts        # Vite build configuration
```

---

## 📜 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for more information.
