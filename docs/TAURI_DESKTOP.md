# Karmyatra desktop app

Karmyatra now has a Tauri 2 desktop shell alongside the existing browser app.
The web target keeps root-relative assets and its service worker. The desktop
target uses relative bundled assets, omits the service worker, and loads the
same React application inside a local WebView.

## Desktop data and offline behavior

On first launch, the desktop app opens the existing on-device workspace and
stores productivity documents transactionally in the WebView's IndexedDB
origin. The browser app remains available and unchanged as a separate target.
Desktop data is local to that installation and is not silently copied to or
from a Firebase account. Users can use the full backup and restore flow to move
their own data between workspaces. Cloud sign-in and sync remain optional
connected features; an on-device workspace does not require an account or
network connection.

Focus elapsed time is derived from persisted wall-clock timestamps, so it stays
accurate when a desktop window is minimized or the computer sleeps. Completion
handling and notifications require the app process to be running; closing the
app does not run a background timer.

## Native integration and permissions

- The platform layer uses native open/save dialogs and text-file access for
  settings, focus-session, habit, and full-workspace backup files. Browser
  builds continue to use browser download and file-selection flows.
- Focus alerts use native system notifications on desktop and browser
  notifications on the web.
- AI prompt provider links open in the user's default browser from desktop;
  the opener permission is limited to the four provider domains used by the UI.
- The main capability grants only dialog access, text-file read/write, and
  notifications. No arbitrary command execution, shell, unrestricted file
  access, or remote navigation permission is configured. File operations are
  initiated by the user through a file dialog.
- The app uses local fonts and does not require a remote page or service worker
  to open. Features that intentionally involve cloud accounts or third-party
  AI sites still need the network.

## Development and builds

Install Node, npm, Rust (1.90 or newer), and the platform build dependencies.
The desktop shell is configured for the Windows MSVC toolchain and Linux
WebKitGTK 4.1. On Arch Linux, Tauri's current prerequisites include
`webkit2gtk-4.1`, `base-devel`, `openssl`, `libappindicator-gtk3`, `librsvg`,
`xdotool`, `curl`, `wget`, `file`, and `appmenu-gtk-module`.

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
