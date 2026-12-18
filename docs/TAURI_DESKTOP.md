# Karmyatra desktop app

Karmyatra now has a Tauri 2 desktop shell alongside the existing browser app.
The web target keeps root-relative assets and its service worker. The desktop
target uses relative bundled assets, omits the service worker, and loads the
same React application inside a local WebView.

## Desktop data and offline behavior

On first launch, the desktop app restores a signed-in Firebase account session
when one is available. Otherwise it opens the sign-in screen, where the user can
choose an account or explicitly open the on-device workspace. A saved on-device
workspace choice is remembered across launches. Device data is stored
transactionally in the WebView's IndexedDB origin and is not silently copied to
or from a Firebase account. Users can use the full backup and restore flow to
move their own data between workspaces. An on-device workspace does not require
an account or network connection.

Focus elapsed time is derived from persisted wall-clock timestamps, so it stays
accurate when a desktop window is minimized or the computer sleeps. A native
notification queue delivers scheduled alerts while the process remains running,
including when the window is minimized or hidden to the tray. Closing the app
process stops timer completion handling and scheduled notifications; no network
connection is required while the app remains open.

### Desktop recovery snapshots

The main window debounces recovery saves after edits and also saves when it
becomes hidden. Saves are serialized and coalesced; edits arriving during a save
request a follow-up export. Snapshot v2 reads documents, pending device actions,
account writes/deletes, and migration metadata in one IndexedDB transaction.
Account replay history is preserved together with the values it will replay.
Workspace-scoped localStorage caches and drafts accompany that recovery unit.

Native snapshots live under the OS app-data directory in
`snapshots/<sha256-workspace-id>/latest.json` and `previous.json`. The native layer
accepts v1 and v2 recovery files, enforces a 64 MiB limit, and falls back to the
previous file when the latest has invalid JSON, mismatched workspace metadata,
or missing/wrongly typed recovery arrays. Snapshot v1 does not require the v2
account outbox. Structural checks stream over document bodies without retaining
another parsed history. File IO, JSON validation, durable writes, and rotation
run on blocking workers, outside the native UI event loop. Atomic replacement
uses write-through replacement on Windows and directory sync on Unix.

Automatic recovery only runs for an empty workspace. Its write transaction
rechecks documents, pending actions, account outbox, and migration metadata so
an edit made while the file loads wins over stale recovery. Snapshot caches fill
missing keys; they do not replace existing drafts. Recovery files stay plain
JSON for existing-version compatibility. They are a local safety copy; the full
backup/export flow remains available for a separately stored copy.

## Alarm presentation and background operation

The break screen is mounted above the route switch, so it appears regardless of
which Karmyatra page is open. Each browser tab can show the overlay while that
tab is visible; when a background tab becomes visible, it catches up from the
persisted timer clock. Browsers do not let a website take over another tab or
application, so a hidden web tab relies on the configured browser/PWA system
notification and displays the full-screen overlay when the user returns.

Desktop alarm sound runs independently of window presentation. A focused main
window receives the shared alarm panel. Otherwise a small, separate alarm
window can be requested by the alert policy, without changing the main window's geometry, fullscreen,
always-on-top state, route, or drafts. This surface reads the native active
queue; Stop, Stop all on this device, and Snooze act on that same native service
without requiring the main renderer to respond. It mounts no authentication,
timer engine, or application scheduler. Escape collapses its details while
retaining the alarm controls. Closing the surface does not acknowledge alarms.

A newly created alarm window requests activation once. The OS/compositor chooses
its workspace and can refuse activation; taskbar attention and the independently
configured OS banner remain fallbacks. This is a best-effort current-workspace
request. Fullscreen presentation is an explicit option for the separate alarm
window. Placement still follows compositor policy. Windows and each Linux compositor/backend still need physical checks.

The background-close preference is persisted natively and restored before React
settings finish loading. With background operation enabled, closing the main
window hides it only when an available tray provides a reasonable reopen path.
On Linux, tray creation cannot prove shell visibility, so closing minimizes to
the taskbar/window list instead. If tray creation fails, other platforms also
minimize rather than leave an inaccessible process. The tray offers Open,
Stop all alarms on this device, and Quit. Explicit Quit stops local audio and
exits; reminders cannot ring until Karmyatra is opened again. This does not
enable launch-at-login or wake the computer from sleep.

An OS file lock in the user's app-data directory selects the desktop owner.
A second launch reads the owner's loopback port and sends an Open request. The second process exits before starting schedulers. Ambiguous endpoint ownership prevents startup rather than
allowing duplicate alarm owners. No alert data or alarm-control actions are
available through this endpoint. Security software that blocks local loopback
IPC can prevent this reopen path and must be checked on target installations.

## Pinned focus pill

The focus pill can open as a separate, compact native micro-window (`public/focus-overlay.html`) from the floating timer's hamburger menu. It renders a single-row capsule with live status, phase, tabular clock, primary start/pause/end-break button, and a hamburger menu that expands the transparent window vertically (`set_focus_overlay_expanded`) to surface full task context, Open Focus Workspace, Skip Phase, Always-on-Top pinning, and Hide actions while keeping the capsule edge anchored. Keeping one timer engine prevents multiple windows from independently completing or recording the same focus phase. The pill stays available while the main window is hidden and records its resting coordinates when closed.

Always-on-top and cross-workspace visibility depend on the operating system and
window manager. The app requests both where Tauri supports them and reports
when the desktop cannot provide them. Windows does not expose cross-virtual-
desktop visibility through Tauri's shared API; Linux Wayland does not support
Tauri's always-on-top/window-workspace hints. The pill remains a normal compact
window in those cases. This feature is desktop-only; browser floating timers
remain inside the browser window.

## Native integration and permissions

- The ambient mixer uses a dedicated native audio worker on desktop. Three
  noise sources and seven original synthesized nature soundscapes work offline.
  Active layers share one output stream; their gains are smoothed in place,
  with coalesced slider updates. Compact Ogg/Vorbis loops are embedded in the
  app and decoded by Rodio when playback starts. The worker recovers from
  decoder or device panics and reports playback errors to the UI. Browser builds
  use M4A assets and Web Audio. See
  [ambient preset evidence and limitations](AMBIENT_SOUND_PRESETS.md).
- One-shot native alarm streams release their audio device after playback. Alarm
  ramps compute the existing gain envelope during playback and share the ringtone
  buffer with the following loop, avoiding a separate 60-second PCM allocation
  (about 10 MiB at the maximum ramp). The waveform, sample rate, stereo ambient
  modes, ramp curve, and timer/alert policy are retained.
- The platform layer uses native open/save dialogs and text-file access for
  settings, focus-session, habit, and full-workspace backup files. Browser
  builds continue to use browser download and file-selection flows.
- Focus, task, routine, backup, and calendar-sync alerts use native system
  notifications on desktop and browser/PWA notifications on the web. PWA local
  alarms require the browser app to remain open; service workers cannot provide
  a reliable offline alarm after the user closes the app.
- AI prompt provider links open in the user's default browser from desktop;
  the opener permission is limited to the four provider domains used by the UI.
- The main desktop capability grants dialog access, text-file read/write,
  notifications, and the window/event APIs used by the main window and compact
  focus pill. No arbitrary command execution, shell, unrestricted file
  access, or remote navigation permission is configured. File operations are
  initiated by the user through a file dialog.
- App-command permissions are explicitly generated by the build manifest. The
  separate alarm window receives only active-alert reads, validated local
  acknowledgement/Stop all and Snooze, plus event-listener cleanup. It cannot
  invoke OAuth, file dialogs, filesystem access, ambient audio, arbitrary window
  controls, or the main scheduler's schedule-replacement commands. The focus
  pill retains only its existing status/pin/hide controls and timer events.
- The app uses local fonts and does not require a remote page or service worker
  to open. Features that intentionally involve cloud accounts or third-party
  AI sites still need the network.

## Development and builds

Install Node, npm, Rust (1.90 or newer), and the platform build dependencies.
The desktop shell is configured for the Windows MSVC toolchain and Linux
WebKitGTK 4.1. On Arch Linux, Tauri's current prerequisites include
`webkit2gtk-4.1`, `base-devel`, `openssl`, `libappindicator-gtk3`, `librsvg`,
`xdotool`, `curl`, `wget`, `file`, and `appmenu-gtk-module`.

On Fedora, install the corresponding build prerequisites, including
`webkit2gtk4.1-devel`, `gtk3-devel`, `alsa-lib-devel`, `librsvg2-devel`,
`openssl-devel`, `libappindicator-gtk3-devel`, and `rpm-build`. The tray
also needs the appindicator runtime and a desktop shell with tray support.
`npm run tauri:build` selects an RPM on Fedora; install the resulting RPM
with `sudo dnf install ./src-tauri/target/release/bundle/rpm/*.rpm`.

Google sign-in on desktop opens the system browser and receives the authorization
code through an ephemeral `127.0.0.1` callback. The native flow validates state,
uses PKCE S256, times out after three minutes, and exchanges the code over HTTPS.
Only the main app window may initiate it; simultaneous attempts are rejected.
The web app continues to use Firebase popups. Google Calendar uses an isolated,
in-memory Firebase identity and requests Calendar read access only on connection.
Google tokens remain in memory; normal Firebase session persistence handles
subsequent app launches. No Google refresh token is requested or saved.

This installation uses Desktop OAuth client
`664744074166-ii0vgp26al0r0msmhd7musqol7kuae2e.apps.googleusercontent.com`
in project `journalsabhitak`. Google requires its Desktop client secret for the
token exchange. In Google Cloud Console, select that project and open Google Auth Platform → Clients. Choose the matching Desktop app client. Download its JSON if available, or use your previously saved download. Save it under the following filename for the OS account that runs the app. Create the folder if needed.

- Windows: `%APPDATA%\app.karmyatra.desktop\google-oauth-client.json` (paste the folder path into File Explorer).
- Linux: `${XDG_CONFIG_HOME:-~/.config}/app.karmyatra.desktop/google-oauth-client.json` (mode 600).

The app
validates the JSON's `installed.client_id` before using it and reads the secret
only in native code. Do not put the JSON in source control or a `VITE_` variable.
A distributor may alternatively set `KARMYATRA_GOOGLE_CLIENT_SECRET` at build time;
desktop client secrets cannot be treated as confidential in distributed binaries.

Enable the Google provider in Firebase Authentication. If Firebase reports an
invalid Google credential, check the Google provider's list of allowed external
OAuth client IDs and add this Desktop client if needed. Configure the Google
OAuth consent audience/test users. For Calendar, also enable Google Calendar API
and approve `calendar.events.owned.readonly`. Real account consent and Firebase
acceptance must be checked with the user; passing callback tests cannot verify
those console settings.

Install the Tauri v2 CLI once with `cargo install tauri-cli --version '^2'`.
Then use:

```sh
npm run tauri:dev
npm run tauri:build
```

The build configuration can produce Windows NSIS/MSI installers and a Linux
AppImage. Arch Linux can run the AppImage; a native AUR package still needs a
maintained PKGBUILD and release checksums.

Windows installers must be built on a Windows runner with the Microsoft C++
Build Tools and WebView2 prerequisites. Linux bundles should be built on a
supported Linux runner with WebKitGTK 4.1 development libraries. Test actual
install, upgrade, notification, file-dialog, offline, sleep/resume, and backup
flows on each target before publishing.

## Signed desktop updates

The desktop shell includes `tauri-plugin-updater` and `tauri-plugin-process`
configured to check
`https://github.com/harelu019/karmYatra/releases/latest/download/latest.json`.
Unsigned dev and verification builds (`verify-platforms.yml`) omit updater
artifact generation and skip plugin registration when no public key is
configured, so ordinary local and CI builds never fail on missing signing keys.

### One-time release signing setup

1. Generate a Minisign updater keypair once (never commit the private key):

   ```sh
   npx tauri signer generate -w ~/.tauri/karmyatra.key
   ```

2. Add the **private key** file contents as repository secret
   `TAURI_SIGNING_PRIVATE_KEY` (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if you
   entered a password during generation) in GitHub repository Settings →
   Secrets and variables → Actions.
3. Put the generated **public key** string (from the `.key.pub` file) into
   `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` so both local
   `npm run tauri:build` binaries and CI releases can verify updates, or store it
   as `TAURI_UPDATER_PUBKEY` in repository Secrets/Variables (`src-tauri/build.rs`
   tracks `TAURI_UPDATER_PUBKEY` across rebuilds).
4. Push a version tag matching `v*` (for example `v1.19.1`) or run the
   **Desktop Release** workflow manually via GitHub Actions. Preflight runs
   `scripts/verify-release-signing.mjs` to prove the private key, password, and
   public key belong to the same keypair before creating a release or building
   installers. The publish job then passes `src-tauri/tauri.release.conf.json`
   (`createUpdaterArtifacts: true`) and publishes signed installers plus
   `latest.json` to GitHub Releases.
5. Existing installations pause any running focus clock, flush local workspace
   snapshots (`saveDesktopWorkspaceSnapshot`), verify the package signature,
   run the installer, and restart cleanly.
6. After the Linux publish pass finishes uploading installers and `latest.json`,
   the release workflow downloads `latest.json` and verifies valid HTTPS URLs and
   Minisign signatures for both `windows-x86_64` and `linux-x86_64`.

## Linux runtime smoothness & Wayland parity

- **Hardware rendering & fallback**: Intel and AMD GPUs keep WebKitGTK DMA-BUF
  acceleration enabled by default. On NVIDIA + Wayland, startup automatically
  sets `__NV_DISABLE_EXPLICIT_SYNC=1` (unless overridden) to prevent Wayland
  protocol errors without sacrificing GPU acceleration. Users hitting broken
  GPU drivers can launch with `KARMYATRA_SOFTWARE_RENDER=1`.
- **WebKitGTK CSS tuning**: Linux Tauri builds tag
  `html[data-engine="webkitgtk"]` to skip costly large-surface backdrop blur
  readbacks and scroll-time `content-visibility` height jitter while keeping
  Chromium/WebView2 rendering unchanged.
- **Safe close-to-tray**: Before hiding the main window on close, Linux checks
  whether `org.kde.StatusNotifierWatcher` is active on the session bus (bounded
  timeout). If no tray host is present, closing minimizes safely to the
  taskbar/window list.
- **Wayland global Quick Capture**: Because Wayland blocks X11 global key grabs,
  bind `karmyatra --quick-capture` in your compositor settings (copyable from
  **Settings → Controls & Integrations → Desktop App & System Tray**). It uses
  the authenticated single-instance IPC endpoint to open Quick Capture inside
  the running instance immediately.
