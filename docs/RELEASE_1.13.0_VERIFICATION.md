# Karmyatra 1.13.0 verification

The release covers the Schedule redesign, journal methods, Task Trash, Ctrl+K, Focus refinements, and alert reliability changes. The package, npm lockfile, Cargo manifest, Cargo lockfile, and Tauri config all identify the release as 1.13.0.

## Headless verification

Run the following from the project root.

```sh
npm ci
npm run typecheck
npm test
npm run build -- --outDir dist-web
npm run build:tauri
node scripts/check-release-builds.mjs dist-web dist
```

The build check verifies the release identifiers, web manifest and icons, service worker click handler, and the relative paths of Tauri assets. The tests exercise the real alert planner, IndexedDB-backed alert state, worker scheduling, fallback notification path and Tauri JavaScript command adapter with deterministic doubles. The scenarios include rescheduling a reminder, simultaneous task, calendar and Break alerts, closing a PWA window during a click, a wake while another banner is pending, quiet hours, snoozes, Stop, revoked workspaces and linked navigation. Schedule and journal regressions cover midnight, overlap, drag geometry, and legacy journal data.

## Native verification

The Windows/Linux workflow in `.github/workflows/verify-platforms.yml` compiles and runs the Rust tests with the lockfile. It builds an NSIS bundle on Windows and a Debian bundle on Linux. Run it from GitHub Actions or run the matching commands on a host with the Tauri prerequisites.

```sh
npm ci
npm run build:tauri
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run tauri:build -- --bundles deb
```

On Windows, substitute `nsis` for `deb`. Device-level verification needs an installed Windows build or a Linux desktop session with a notification service and a usable audio output. Check alert sound and Stop, repeated snooze, minimized or tray delivery, reminder changes, quiet-hours transitions, and the effect of revoking the active workspace. Check both offline storage and expired reminders after reopening. Browser and installed-PWA tests should cover permission rejection, sound unlock, background and resume, and the cold-notification route. Entirely closed PWA reminders depend on a live app runtime for Karmyatra's local schedule.

The release workspace can build and inspect both frontends. It lacks Cargo and WebKitGTK for the native Linux package and has no Windows runner. Live browser and installed desktop verification are separate from the headless checks.

- [Tauri build prerequisites](https://v2.tauri.app/start/prerequisites/)
- [Tauri notification platform behavior](https://v2.tauri.app/plugin/notification/)
