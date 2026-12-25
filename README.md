# karmyatra.

**karmyatra.** is an offline-first personal workspace for planning a day, managing tasks and habits, focusing, tracking goals, and reflecting on completed work. It runs as a web app/PWA and as a desktop app built with Tauri 2.

The project is at [github.com/harelu019/karmYatra](https://github.com/harelu019/karmYatra). Current application version: **1.19.35**.

## Screenshots

Screenshots are not included yet. Add maintainer-approved screenshots of Today, Focus, and Day Closure here before a public launch.

## Features

- Plan the day, select top priorities, and review unfinished work at day closure.
- Capture and organize tasks, assign priorities, schedule work, and track recurring items.
- Run focus and break timers with optional ambient sound mixes.
- Track habits, challenges, goals, promises, and daily reflections.
- Review activity and export structured coaching prompts.
- Work offline with local storage; optionally sign in for Firebase-backed synchronization.
- Install as a PWA or use the native desktop shell on Windows, macOS, and Linux.
- Choose a separate inactive-tab unloading setting, enabled by default, that releases inactive workspace screens after ten seconds.

## Technology

- React 18, TypeScript 6, Vite 6, and Tailwind CSS 4.
- Tauri 2 with a Rust desktop backend.
- IndexedDB for local workspace data and device-local preferences; optional Firebase Authentication and Firestore for account sync.
- Browser ambient audio uses M4A assets and Web Audio. The desktop backend embeds Ogg/Vorbis assets and plays them with Rodio.
- A service worker provides the web app shell and PWA update flow. Tauri bundles local frontend assets and does not use the web service worker.

## Requirements

- Node.js 24 and npm (the CI workflow uses Node 24 and `npm ci`).
- Rust 1.90 or newer for the desktop backend.
- Tauri platform build prerequisites: Microsoft C++ Build Tools and WebView2 on Windows; Xcode Command Line Tools on macOS; WebKitGTK 4.1 and the libraries listed in the CI workflow on Linux.

## Setup

```sh
git clone https://github.com/harelu019/karmYatra.git
cd karmYatra
npm ci
npm run dev
```

Open `http://localhost:3000`. The local workspace can be used without Firebase configuration. To enable account sign-in and cloud sync, copy `.env.example` to `.env.local` and provide the required `VITE_FIREBASE_*` web app configuration (versioned security rules live in `firestore.rules` and `firebase.json`). `VITE_` values are included in client code; they are public configuration, not a place for private keys or server credentials.

Run the desktop development app with:

```sh
npm run tauri:dev
```

## Verification and builds

```sh
npm run typecheck      # TypeScript check
npm run lint           # TypeScript validation and ESLint (src)
npm test               # Frontend/domain regression tests
npm run test:native    # Rust/Tauri native tests
npm run build          # Web/PWA production bundle
npm run build:tauri    # Tauri-compatible frontend bundle only
npm run tauri:build    # Native desktop bundle for the current host OS
```

The CI workflow runs strict `npm ci`, checks version alignment, verifies release artifacts, and builds Windows and Linux desktop bundles (including Arch `PKGBUILD`/`.SRCINFO` validation). Cross-platform CI compilation does not replace installing and exercising the app on each target operating system.

## Project map

```text
src/                 React app, routes, UI, domain hooks, storage adapters, and workers
src/components/      Feature components grouped by responsibility
src/context/         Authentication, settings, calendar, and goal contexts
src/hooks/           Shared domain state and timer providers
src/lib/             Storage, sync, routing policy, audio, alerts, and platform services
src/pages/           Lazy-loaded workspace screens
src-tauri/src/       Rust audio, desktop lifecycle, OAuth, snapshots, and Tauri commands
src-tauri/audio/     Compressed audio embedded by the desktop backend
public/              PWA assets, browser audio, and small standalone desktop surfaces
tests/               Node-based TypeScript regression tests
scripts/             Build/test helpers and asset generators
docs/                Architecture, platform, feature, and historical release notes
```

See [AGENTS.md](AGENTS.md) for contributor instructions and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the current boot, routing, storage, and synchronization flows. Before a public release, use [the release validation checklist](docs/RELEASE_VALIDATION.md) for real-device audio, resource, and responsive checks that automated builds cannot reproduce.

## Contributing and AI coding agents

Start with [AGENTS.md](AGENTS.md); it is the canonical guide for maintainers, contributors, and coding agents. The short `CLAUDE.md`, `GEMINI.md`, and `.cursorrules` files point back to it. New agents should check the existing working tree before editing, trace a feature through its page, shared hook, and storage boundary, then make a focused change and run the relevant checks. See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for a first-change walkthrough and review checklist.

## Low-resource mode behavior

The separate **Unload inactive tabs** setting is on by default and saved per device. It keeps the active screen mounted, then unmounts an inactive screen after a fixed ten-second grace period. The selected screen is restored when revisited, while transient state held only inside the unloaded screen is reset. Shared task, timer, and workspace providers live above the route switch and remain mounted. Turning this setting off keeps visited screens mounted for faster return navigation. The separate **Low resource mode** setting controls visual effects and optional idle preloading.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for current and recent release notes (also visible in **Settings → Account, Data & About → What's New**). Historical milestone notes are kept in `docs/`.

## License

Copyright (c) 2026 harelu019 (karmyatra.). **All rights reserved.** See [LICENSE](LICENSE) for full terms. This repository is proprietary and not open source; copying, redistributing, reselling, or rebranding it without written permission is prohibited.
