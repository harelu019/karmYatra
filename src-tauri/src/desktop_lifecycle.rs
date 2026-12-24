//! Window presentation is deliberately independent of alarm audio and scheduling.
//! No workspace/compositor API is treated as proof that a user saw an alert.
use std::sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Mutex};
use tauri::{AppHandle, Emitter, Manager, UserAttentionType, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};

const ATTENTION_WINDOW: &str = "alert-attention";

#[derive(Debug, PartialEq)]
enum ExistingInstance { Opened, Other }

fn request_existing_open(address: std::net::SocketAddr, request: &[u8]) -> Result<ExistingInstance, String> {
    use std::io::Write;
    use std::net::TcpStream;
    use std::time::Duration;
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(750))
        .map_err(|error| format!("Could not establish desktop alarm ownership: {error}"))?;
    stream.set_read_timeout(Some(Duration::from_millis(1000))).map_err(|error| error.to_string())?;
    stream.set_write_timeout(Some(Duration::from_millis(750))).map_err(|error| error.to_string())?;
    stream.write_all(request).map_err(|error| format!("Could not reopen karmyatra.: {error}"))?;
    read_open_response(&mut stream)
}

fn read_open_response(stream: &mut impl std::io::Read) -> Result<ExistingInstance, String> {
    let mut response = [0; 5];
    stream.read_exact(&mut response).map_err(|error| format!("Another process occupies karmyatra.'s reopen endpoint: {error}"))?;
    match &response {
        b"OPEN\n" => Ok(ExistingInstance::Opened),
        b"OTHER" => Ok(ExistingInstance::Other),
        _ => Err("Desktop alarm ownership could not be verified".to_owned()),
    }
}

fn confirm_panel_request(pending: &AtomicU64, request_id: u64) -> bool {
    request_id != 0 && pending.compare_exchange(request_id, 0, Ordering::AcqRel, Ordering::Acquire).is_ok()
}

struct DesktopInstanceLock { _file: std::fs::File }

#[derive(Debug, PartialEq, Eq)]
pub enum ReopenAction {
    Open,
    QuickCapture,
}

fn build_reopen_request(fingerprint: &str, action: &ReopenAction) -> Vec<u8> {
    match action {
        ReopenAction::Open => format!("KARMYATRA-OPEN-V1:{fingerprint}\n").into_bytes(),
        ReopenAction::QuickCapture => format!("KARMYATRA-QUICK-CAPTURE-V1:{fingerprint}\n").into_bytes(),
    }
}

fn parse_reopen_request(line: &[u8], expected_fingerprint: &str) -> Option<ReopenAction> {
    let text = std::str::from_utf8(line).ok()?.trim_end_matches(&['\r', '\n'][..]);
    if let Some(fp) = text.strip_prefix("KARMYATRA-OPEN-V1:") {
        return (fp == expected_fingerprint).then_some(ReopenAction::Open);
    }
    if let Some(fp) = text.strip_prefix("KARMYATRA-QUICK-CAPTURE-V1:") {
        return (fp == expected_fingerprint).then_some(ReopenAction::QuickCapture);
    }
    None
}

fn requested_reopen_action_from_args() -> ReopenAction {
    if std::env::args().any(|arg| arg == "--quick-capture") {
        ReopenAction::QuickCapture
    } else {
        ReopenAction::Open
    }
}

fn read_bounded_line(stream: &mut impl std::io::Read, limit: usize) -> std::io::Result<Vec<u8>> {
    let mut buffer = Vec::with_capacity(limit.min(128));
    let mut byte = [0u8; 1];
    while buffer.len() < limit {
        let count = stream.read(&mut byte)?;
        if count == 0 {
            break;
        }
        buffer.push(byte[0]);
        if byte[0] == b'\n' {
            break;
        }
    }
    Ok(buffer)
}

/// One native scheduler per OS user/app-data namespace. A loopback listener is
/// also the relaunch-to-open and Wayland compositor hotkey (`--quick-capture`)
/// path. The protocol accepts only fixed Open / QuickCapture actions; it cannot
/// read data, execute arbitrary commands, or stop alerts.
pub fn ensure_single_instance(app: &AppHandle) -> Result<bool, String> {
    use sha2::{Digest, Sha256};
    use std::io::Write;
    use std::fs::{self, OpenOptions, TryLockError};
    use std::net::{Ipv4Addr, SocketAddrV4, TcpListener};
    use std::time::Duration;
    let folder = app.path().app_data_dir().map_err(|error| error.to_string())?;
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let lock = OpenOptions::new().create(true).truncate(false).read(true).write(true)
        .open(folder.join("desktop-instance.lock")).map_err(|error| error.to_string())?;
    let digest = Sha256::digest(folder.to_string_lossy().as_bytes());
    let fingerprint: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    let launch_action = requested_reopen_action_from_args();
    let request = build_reopen_request(&fingerprint, &launch_action);
    let endpoint = folder.join("desktop-instance.port");

    match lock.try_lock() {
        Ok(()) => {
            if launch_action == ReopenAction::QuickCapture {
                app.state::<LifecycleState>()
                    .pending_quick_capture
                    .store(true, Ordering::Release);
            }
        }
        Err(TryLockError::WouldBlock) => {
            // The owner may still be publishing its endpoint during simultaneous launches.
            for _ in 0..12 {
                let port = fs::read_to_string(&endpoint).ok().and_then(|text| text.trim().parse::<u16>().ok());
                if let Some(port) = port {
                    let address = SocketAddrV4::new(Ipv4Addr::LOCALHOST, port);
                    if let Ok(ExistingInstance::Opened) = request_existing_open(address.into(), &request) {
                        return Ok(false);
                    }
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            return Err("karmyatra. is already running, but its window could not be reopened".into());
        }
        Err(TryLockError::Error(error)) => return Err(error.to_string()),
    }
    // Keep the OS lock for the complete app lifetime, independently of the listener.
    // The kernel releases it on crash or exit. A stale port file cannot create an owner.
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    fs::write(endpoint, port.to_string()).map_err(|e| e.to_string())?;
    app.manage(DesktopInstanceLock { _file: lock });
    let handle = app.clone();
    std::thread::Builder::new().name("karmyatra-reopen".into()).spawn(move || {
        for connection in listener.incoming() {
            let Ok(mut stream) = connection else { break; };
            let _ = stream.set_read_timeout(Some(Duration::from_millis(750)));
            let _ = stream.set_write_timeout(Some(Duration::from_millis(750)));
            let Ok(input) = read_bounded_line(&mut stream, 160) else {
                let _ = stream.write_all(b"OTHER\n");
                continue;
            };
            if let Some(action) = parse_reopen_request(&input, &fingerprint) {
                let opener = handle.clone();
                if handle.run_on_main_thread(move || {
                    open_main(&opener);
                    if action == ReopenAction::QuickCapture {
                        let _ = opener.emit_to("main", "desktop:quick-capture", "");
                    }
                }).is_ok() {
                    let _ = stream.write_all(b"OPEN\n");
                }
            } else {
                let _ = stream.write_all(b"OTHER\n");
            }
        }
    }).map_err(|error| format!("The desktop reopen service could not start: {error}"))?;
    Ok(true)
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttentionAlert {
    pub namespace: String,
    pub id: String,
    pub title: String,
    pub body: String,
    pub category: String,
    pub fire_at: u64,
    pub fullscreen: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timer_context: Option<TimerAlertContext>,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerAlertContext {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focus_cycles: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub break_cycles: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub break_deadline: Option<u64>,
}

type ReadActive = fn(&AppHandle) -> Result<Vec<AttentionAlert>, String>;
type Acknowledge = fn(&AppHandle, &str, &str) -> Result<(), String>;
type Snooze = fn(&AppHandle, &str, &str, u32) -> Result<(), String>;
type StopAll = fn(&AppHandle) -> Result<(), String>;

/// These callbacks must read/change the authoritative native service, never emit
/// a request for the main renderer to perform a critical alarm action.
#[derive(Clone, Copy)]
pub struct AttentionBackend {
    pub read_active: ReadActive,
    pub acknowledge: Acknowledge,
    pub snooze: Option<Snooze>,
    pub stop_all: StopAll,
}

pub struct LifecycleState {
    pub(crate) close_to_background: AtomicBool,
    pub(crate) launch_at_startup: AtomicBool,
    pub(crate) start_minimized: AtomicBool,
    pub(crate) tray_available: AtomicBool,
    pub(crate) pending_quick_capture: AtomicBool,
    backend: Mutex<Option<AttentionBackend>>,
    presented: Mutex<Vec<String>>,
    next_request: AtomicU64,
    pending_request: AtomicU64,
    saved_bounds: Mutex<Option<SavedWindowBounds>>,
    focus_overlay_pos: Mutex<Option<(f64, f64)>>,
}

impl Default for LifecycleState {
    fn default() -> Self {
        Self {
            close_to_background: AtomicBool::new(true),
            launch_at_startup: AtomicBool::new(false),
            start_minimized: AtomicBool::new(false),
            tray_available: AtomicBool::new(false),
            pending_quick_capture: AtomicBool::new(false),
            backend: Mutex::new(None),
            presented: Mutex::new(Vec::new()),
            next_request: AtomicU64::new(0),
            pending_request: AtomicU64::new(0),
            saved_bounds: Mutex::new(None),
            focus_overlay_pos: Mutex::new(None),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

fn default_true() -> bool { true }

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedOptions {
    #[serde(default = "default_true")]
    pub close_to_background: bool,
    #[serde(default)]
    pub launch_at_startup: bool,
    #[serde(default)]
    pub start_minimized: bool,
    #[serde(default)]
    pub window_bounds: Option<SavedWindowBounds>,
    #[serde(default)]
    pub focus_overlay_pos: Option<(f64, f64)>,
}

impl Default for SavedOptions {
    fn default() -> Self {
        Self {
            close_to_background: true,
            launch_at_startup: false,
            start_minimized: false,
            window_bounds: None,
            focus_overlay_pos: None,
        }
    }
}

pub fn read_saved_options(app: &AppHandle) -> SavedOptions {
    if let Ok(path) = app.path().app_config_dir() {
        if let Ok(bytes) = std::fs::read(path.join("desktop-lifecycle.json")) {
            if let Ok(options) = serde_json::from_slice::<SavedOptions>(&bytes) {
                return options;
            }
        }
    }
    SavedOptions::default()
}

pub fn persist_lifecycle_options(app: &AppHandle, updater: impl FnOnce(&mut SavedOptions)) -> Result<SavedOptions, String> {
    let folder = app.path().app_config_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let mut options = read_saved_options(app);
    updater(&mut options);
    let bytes = serde_json::to_vec(&options).map_err(|error| error.to_string())?;
    use std::io::Write;
    let temporary = folder.join("desktop-lifecycle.json.tmp");
    let mut file = std::fs::File::create(&temporary)
        .map_err(|error| format!("Desktop options could not be saved: {error}"))?;
    file.write_all(&bytes).and_then(|_| file.sync_all())
        .map_err(|error| format!("Desktop options could not be saved: {error}"))?;
    drop(file);
    std::fs::rename(&temporary, folder.join("desktop-lifecycle.json"))
        .map_err(|error| format!("Desktop options could not be saved: {error}"))?;

    let state = app.state::<LifecycleState>();
    state.close_to_background.store(options.close_to_background, Ordering::Release);
    state.launch_at_startup.store(options.launch_at_startup, Ordering::Release);
    state.start_minimized.store(options.start_minimized, Ordering::Release);
    if let Ok(mut lock) = state.saved_bounds.lock() {
        *lock = options.window_bounds;
    }
    if let Ok(mut lock) = state.focus_overlay_pos.lock() {
        *lock = options.focus_overlay_pos;
    }
    Ok(options)
}

pub fn initialize(app: &AppHandle, backend: AttentionBackend) -> Result<(), String> {
    let state = app.state::<LifecycleState>();
    *state.backend.lock().map_err(|_| "Alert controls are unavailable".to_owned())? = Some(backend);
    let options = read_saved_options(app);
    state.close_to_background.store(options.close_to_background, Ordering::Release);
    state.launch_at_startup.store(options.launch_at_startup, Ordering::Release);
    state.start_minimized.store(options.start_minimized, Ordering::Release);
    if let Ok(mut lock) = state.saved_bounds.lock() {
        *lock = options.window_bounds;
    }
    if let Ok(mut lock) = state.focus_overlay_pos.lock() {
        *lock = options.focus_overlay_pos;
    }
    Ok(())
}

pub fn set_tray_available(app: &AppHandle, available: bool) {
    app.state::<LifecycleState>().tray_available.store(available, Ordering::Release);
}

/// Runs a short-lived desktop probe command with a hard timeout so D-Bus or
/// portal issues never block startup or UI responsiveness.
#[cfg(target_os = "linux")]
fn run_probe_bounded(program: &str, args: &[&str], timeout_ms: u64) -> Option<String> {
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    let mut child = Command::new(program)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return None;
                }
                let mut output = String::new();
                if let Some(mut stdout) = child.stdout.take() {
                    let _ = stdout.read_to_string(&mut output);
                }
                return Some(output);
            }
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(15));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// Checks whether a Linux session actually hosts a StatusNotifier tray watcher
/// so closing the window never hides into an unreachable background process.
pub fn tray_host_available() -> bool {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_none() {
            return false;
        }
        let probes: [(&str, &[&str]); 2] = [
            (
                "dbus-send",
                &[
                    "--session",
                    "--print-reply",
                    "--dest=org.freedesktop.DBus",
                    "/org/freedesktop/DBus",
                    "org.freedesktop.DBus.NameHasOwner",
                    "string:org.kde.StatusNotifierWatcher",
                ],
            ),
            (
                "busctl",
                &[
                    "--user",
                    "call",
                    "org.freedesktop.DBus",
                    "/org/freedesktop/DBus",
                    "org.freedesktop.DBus",
                    "NameHasOwner",
                    "s",
                    "org.kde.StatusNotifierWatcher",
                ],
            ),
        ];
        for (program, args) in probes {
            if let Some(output) = run_probe_bounded(program, args, 350) {
                return output.contains("true");
            }
        }
        false
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

/// Parses `org.freedesktop.portal.Settings` `ReadOne` output from `busctl` or `gdbus`.
/// Per the XDG Desktop Portal spec: 1 = prefer dark, 2 = prefer light, 0 = no preference.
#[cfg(any(target_os = "linux", test))]
fn parse_portal_color_scheme(output: &str) -> Option<&'static str> {
    let cleaned = output
        .trim()
        .replace(['(', ')', ',', '<', '>', '\'', '"'], " ");
    let mut tokens = cleaned.split_whitespace().rev();
    match tokens.next()? {
        "1" => Some("dark"),
        "2" => Some("light"),
        _ => None,
    }
}

/// Parses `gsettings get org.gnome.desktop.interface color-scheme`.
#[cfg(any(target_os = "linux", test))]
fn parse_gsettings_color_scheme(output: &str) -> Option<&'static str> {
    let normalized = output.trim().trim_matches('\'').trim_matches('"').to_ascii_lowercase();
    match normalized.as_str() {
        "prefer-dark" => Some("dark"),
        "prefer-light" => Some("light"),
        _ => None,
    }
}

/// Detects explicit dark GTK theme names (e.g. `Adwaita:dark`, `Adwaita-dark`).
#[cfg(any(target_os = "linux", test))]
fn parse_gtk_theme_name(name: &str) -> Option<&'static str> {
    let normalized = name.trim().trim_matches('\'').trim_matches('"').to_ascii_lowercase();
    if normalized.is_empty() {
        return None;
    }
    if normalized.contains(":dark") || normalized.ends_with("-dark") || normalized.ends_with("_dark") {
        Some("dark")
    } else {
        None
    }
}

/// Parses GTK `settings.ini` for `gtk-application-prefer-dark-theme` and `gtk-theme-name`.
#[cfg(any(target_os = "linux", test))]
fn parse_gtk_settings_ini(content: &str) -> Option<&'static str> {
    let mut prefer_dark: Option<bool> = None;
    let mut dark_theme_name = false;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with(';') || trimmed.starts_with('[') {
            continue;
        }
        let Some((raw_key, raw_value)) = trimmed.split_once('=') else {
            continue;
        };
        let key = raw_key.trim().to_ascii_lowercase();
        let value = raw_value.trim().to_ascii_lowercase();
        if key == "gtk-application-prefer-dark-theme" {
            prefer_dark = match value.as_str() {
                "1" | "true" | "yes" => Some(true),
                "0" | "false" | "no" => Some(false),
                _ => prefer_dark,
            };
        } else if key == "gtk-theme-name" && parse_gtk_theme_name(&value) == Some("dark") {
            dark_theme_name = true;
        }
    }
    if prefer_dark == Some(true) || dark_theme_name {
        Some("dark")
    } else if prefer_dark == Some(false) {
        Some("light")
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
fn detect_linux_system_theme() -> Option<&'static str> {
    // 1. XDG Desktop Portal works uniformly on GNOME, KDE, Hyprland, Sway, Cosmic, and Ryoku.
    if std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_some() {
        let portal_probes: [(&str, &[&str]); 2] = [
            (
                "busctl",
                &[
                    "--user",
                    "call",
                    "org.freedesktop.portal.Desktop",
                    "/org/freedesktop/portal/desktop",
                    "org.freedesktop.portal.Settings",
                    "ReadOne",
                    "ss",
                    "org.freedesktop.appearance",
                    "color-scheme",
                ],
            ),
            (
                "gdbus",
                &[
                    "call",
                    "--session",
                    "--dest",
                    "org.freedesktop.portal.Desktop",
                    "--object-path",
                    "/org/freedesktop/portal/desktop",
                    "--method",
                    "org.freedesktop.portal.Settings.ReadOne",
                    "org.freedesktop.appearance",
                    "color-scheme",
                ],
            ),
        ];
        for (program, args) in portal_probes {
            if let Some(output) = run_probe_bounded(program, args, 350) {
                if let Some(theme) = parse_portal_color_scheme(&output) {
                    return Some(theme);
                }
            }
        }
    }

    // 2. GNOME / gsettings color-scheme (also honored by many wlroots/Arch setups).
    if let Some(output) = run_probe_bounded("gsettings", &["get", "org.gnome.desktop.interface", "color-scheme"], 250) {
        if let Some(theme) = parse_gsettings_color_scheme(&output) {
            return Some(theme);
        }
    }

    // 3. Explicit GTK_THEME env override (e.g. GTK_THEME=Adwaita:dark).
    if let Ok(gtk_theme) = std::env::var("GTK_THEME") {
        if let Some(theme) = parse_gtk_theme_name(&gtk_theme) {
            return Some(theme);
        }
    }

    // 4. Configured GTK theme name via gsettings.
    if let Some(output) = run_probe_bounded("gsettings", &["get", "org.gnome.desktop.interface", "gtk-theme"], 250) {
        if let Some(theme) = parse_gtk_theme_name(&output) {
            return Some(theme);
        }
    }

    // 5. GTK user config files (~/.config/gtk-4.0/settings.ini, gtk-3.0/settings.ini).
    let config_root = std::env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::PathBuf::from(home).join(".config")));
    if let Some(root) = config_root {
        for sub in ["gtk-4.0/settings.ini", "gtk-3.0/settings.ini"] {
            if let Ok(content) = std::fs::read_to_string(root.join(sub)) {
                if let Some(theme) = parse_gtk_settings_ini(&content) {
                    return Some(theme);
                }
            }
        }
    }

    None
}

fn theme_to_str(theme: tauri::Theme) -> &'static str {
    match theme {
        tauri::Theme::Dark => "dark",
        _ => "light",
    }
}

/// Returns the native OS color scheme (`"dark"` or `"light"`), or `None` if unavailable.
/// On Linux this probes XDG Desktop Portal / gsettings / GTK config first because
/// WebKitGTK's `prefers-color-scheme` often stays light on tiling WMs and custom setups.
#[tauri::command]
pub async fn get_system_theme(app: AppHandle) -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        let probed = tauri::async_runtime::spawn_blocking(detect_linux_system_theme)
            .await
            .ok()
            .flatten();
        if let Some(theme) = probed {
            return Some(theme.to_owned());
        }
    }
    app.get_webview_window("main")
        .and_then(|window| window.theme().ok())
        .map(|theme| theme_to_str(theme).to_owned())
}

pub fn can_hide_to_tray(app: &AppHandle) -> bool {
    // Only hide to tray when the tray was created and a host is actually present.
    app.state::<LifecycleState>().tray_available.load(Ordering::Acquire)
}

#[tauri::command]
pub fn consume_pending_quick_capture(app: AppHandle, window: WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Only the main window may consume quick capture requests".to_owned());
    }
    Ok(app
        .state::<LifecycleState>()
        .pending_quick_capture
        .swap(false, Ordering::AcqRel))
}

pub fn sync_launch_at_startup(enabled: bool, start_minimized: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let mut cmd = std::process::Command::new("reg");
        if enabled {
            let flag = if start_minimized { " --autostart --minimized" } else { " --autostart" };
            let value = format!("\"{}\"{}", exe.display(), flag);
            cmd.args(&["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "karmyatra", "/t", "REG_SZ", "/d", &value, "/f"]);
        } else {
            cmd.args(&["delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "karmyatra", "/f"]);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let output = cmd.output().map_err(|e| format!("Windows Registry command failed: {e}"))?;
        if !output.status.success() && enabled {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Could not register Windows startup: {err}"));
        }
    }
    #[cfg(target_os = "linux")]
    {
        let autostart_dir = std::env::var_os("XDG_CONFIG_HOME")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| {
                let home = std::env::var_os("HOME").unwrap_or_default();
                std::path::PathBuf::from(home).join(".config")
            })
            .join("autostart");
        let desktop_file = autostart_dir.join("app.karmyatra.desktop.desktop");
        if enabled {
            std::fs::create_dir_all(&autostart_dir).map_err(|e| e.to_string())?;
            let exe_path = std::env::var_os("APPIMAGE")
                .map(std::path::PathBuf::from)
                .or_else(|| std::env::current_exe().ok())
                .ok_or_else(|| "Could not determine application executable path".to_owned())?;
            let flag = if start_minimized { " --autostart --minimized" } else { " --autostart" };
            let exec = format!("\"{}\"{}", exe_path.display(), flag);
            let content = format!(
                "[Desktop Entry]\n\
                Type=Application\n\
                Name=karmyatra.\n\
                Comment=Offline-first planning, focus, and reflection\n\
                Exec={exec}\n\
                Icon=app.karmyatra.desktop\n\
                Terminal=false\n\
                Categories=Utility;Productivity;\n"
            );
            let tmp = desktop_file.with_extension("desktop.tmp");
            std::fs::write(&tmp, content).map_err(|e| format!("Could not write autostart entry: {e}"))?;
            std::fs::rename(&tmp, &desktop_file).map_err(|e| format!("Could not commit autostart entry: {e}"))?;
        } else if desktop_file.exists() {
            let _ = std::fs::remove_file(desktop_file);
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (enabled, start_minimized);
    }
    Ok(())
}

pub fn apply_saved_window_geometry(window: &WebviewWindow) {
    let app = window.app_handle();
    let options = read_saved_options(app);
    if let Some(bounds) = options.window_bounds {
        let monitors = window.available_monitors().unwrap_or_default();
        let fits_monitor = monitors.iter().any(|m| {
            let pos = m.position();
            let size = m.size();
            let scale = m.scale_factor();
            let mx = (pos.x as f64 / scale) as i32;
            let my = (pos.y as f64 / scale) as i32;
            let mw = (size.width as f64 / scale) as i32;
            let mh = (size.height as f64 / scale) as i32;

            bounds.x + 100 > mx
                && bounds.x < mx + mw - 100
                && bounds.y + 60 > my
                && bounds.y < my + mh - 60
        });

        if fits_monitor {
            // Keep the clamp aligned with tauri.conf.json so tiling WMs (e.g. Hyprland)
            // never squeeze the WebKitGTK surface below its declared GTK minimum size.
            let width = bounds.width.max(480);
            let height = bounds.height.max(480);
            let _ = window.set_size(tauri::LogicalSize::new(width, height));
            let _ = window.set_position(tauri::LogicalPosition::new(bounds.x, bounds.y));
            if bounds.maximized {
                let _ = window.maximize();
            }
            return;
        }
    }
    let _ = window.set_size(tauri::LogicalSize::new(1280.0, 800.0));
    let _ = window.center();
}

pub fn save_focus_overlay_position(app: &AppHandle, pos: (f64, f64)) {
    let _ = persist_lifecycle_options(app, |opts| {
        opts.focus_overlay_pos = Some(pos);
    });
}

pub fn get_saved_focus_overlay_position(app: &AppHandle) -> Option<(f64, f64)> {
    read_saved_options(app).focus_overlay_pos
}

pub fn open_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            if window.label() == "focus-overlay" {
                api.prevent_close();
                let delta = crate::desktop::focus_overlay_expanded_y_offset(app);
                if let Ok(pos) = window.outer_position() {
                    let scale = window.scale_factor().unwrap_or(1.0);
                    save_focus_overlay_position(app, (pos.x as f64 / scale, pos.y as f64 / scale + delta));
                }
                let _ = window.destroy();
                return;
            }
            let state = app.state::<LifecycleState>();
            if window.label() == ATTENTION_WINDOW {
                api.prevent_close();
                if can_hide_to_tray(app) { let _ = window.hide(); }
                else { let _ = window.minimize(); }
            } else if window.label() == "main" {
                // Record geometry before closing/hiding
                if let (Ok(pos), Ok(size), Ok(maximized)) = (window.outer_position(), window.inner_size(), window.is_maximized()) {
                    let scale = window.scale_factor().unwrap_or(1.0);
                    let _ = persist_lifecycle_options(app, |opts| {
                        opts.window_bounds = Some(SavedWindowBounds {
                            x: (pos.x as f64 / scale) as i32,
                            y: (pos.y as f64 / scale) as i32,
                            width: (size.width as f64 / scale) as u32,
                            height: (size.height as f64 / scale) as u32,
                            maximized,
                        });
                    });
                }
                if state.close_to_background.load(Ordering::Acquire) {
                    api.prevent_close();
                    if can_hide_to_tray(app) { let _ = window.hide(); }
                    else { let _ = window.minimize(); }
                } else {
                    crate::desktop::silence_before_exit(app);
                    app.exit(0);
                }
            }
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if window.label() == "main" {
                if let (Ok(pos), Ok(size), Ok(maximized)) = (window.outer_position(), window.inner_size(), window.is_maximized()) {
                    let scale = window.scale_factor().unwrap_or(1.0);
                    let state = app.state::<LifecycleState>();
                    if let Ok(mut lock) = state.saved_bounds.lock() {
                        *lock = Some(SavedWindowBounds {
                            x: (pos.x as f64 / scale) as i32,
                            y: (pos.y as f64 / scale) as i32,
                            width: (size.width as f64 / scale) as u32,
                            height: (size.height as f64 / scale) as u32,
                            maximized,
                        });
                    };
                }
            }
        }
        WindowEvent::ThemeChanged(theme) => {
            if window.label() == "main" {
                let _ = app.emit_to("main", "desktop:system-theme-changed", theme_to_str(*theme));
            }
        }
        _ => {}
    }
}

fn backend(app: &AppHandle) -> Result<AttentionBackend, String> {
    app.state::<LifecycleState>().backend.lock()
        .map_err(|_| "Alert controls are unavailable".to_owned())?
        .ok_or_else(|| "The native alert service is starting".to_owned())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttentionSnapshot {
    alerts: Vec<AttentionAlert>,
    snooze_available: bool,
}

fn allowed_window(window: &WebviewWindow) -> Result<(), String> {
    match window.label() {
        "main" | ATTENTION_WINDOW => Ok(()),
        _ => Err("This window cannot control alerts".to_owned()),
    }
}

#[tauri::command]
pub fn read_active_attention(app: AppHandle, window: WebviewWindow) -> Result<AttentionSnapshot, String> {
    allowed_window(&window)?;
    let service = backend(&app)?;
    Ok(AttentionSnapshot { alerts: (service.read_active)(&app)?, snooze_available: service.snooze.is_some() })
}

fn validate_identity(namespace: &str, id: &str) -> Result<(), String> {
    if namespace.is_empty() || namespace.len() > 256 || id.is_empty() || id.len() > 512
        || namespace.chars().chain(id.chars()).any(char::is_control) {
        Err("Invalid alert identity".to_owned())
    } else { Ok(()) }
}

#[tauri::command]
pub fn acknowledge_attention(app: AppHandle, window: WebviewWindow, namespace: String, id: String) -> Result<(), String> {
    allowed_window(&window)?;
    validate_identity(&namespace, &id)?;
    let service = backend(&app)?;
    (service.acknowledge)(&app, &namespace, &id)?;
    refresh_attention(&app);
    Ok(())
}

#[tauri::command]
pub fn snooze_attention(app: AppHandle, window: WebviewWindow, namespace: String, id: String, minutes: u32) -> Result<(), String> {
    allowed_window(&window)?;
    validate_identity(&namespace, &id)?;
    if ![1, 5, 10, 15, 30, 60].contains(&minutes) { return Err("Choose a supported snooze duration".to_owned()); }
    let service = backend(&app)?;
    let snooze = service.snooze.ok_or_else(|| "Snooze is unavailable; Stop alarm remains available".to_owned())?;
    snooze(&app, &namespace, &id, minutes)?;
    refresh_attention(&app);
    Ok(())
}

/// Tray and Quit use the same local stop action as the attention window.
pub fn stop_all(app: &AppHandle) -> Result<(), String> {
    (backend(app)?.stop_all)(app)?;
    refresh_attention(app);
    Ok(())
}

#[tauri::command]
pub fn stop_all_attention(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    allowed_window(&window)?;
    stop_all(&app)
}

/// A focused but hung main renderer is not a usable Stop surface. The main
/// panel confirms rendering; an unanswered request receives a native fallback.
#[tauri::command]
pub fn attention_panel_ready(app: AppHandle, window: WebviewWindow, request_id: u64) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the main panel may confirm presentation".to_owned()); }
    confirm_panel_request(&app.state::<LifecycleState>().pending_request, request_id);
    Ok(())
}

/// Notify an already-created view without activating it again. Native service
/// cancellation/namespace changes should call this as well as acknowledgements.
pub fn notify_attention_changed(app: &AppHandle) {
    let _ = app.emit_to("main", "desktop:attention-changed", ());
    let _ = app.emit_to(ATTENTION_WINDOW, "desktop:attention-changed", ());
}

pub fn refresh_attention(app: &AppHandle) {
    notify_attention_changed(app);
    if let Ok(service) = backend(app) {
        if let Ok(alerts) = (service.read_active)(app) {
            let ids: Vec<_> = alerts.iter().map(|alert| format!("{}:{}", alert.namespace, alert.id)).collect();
            if let Ok(mut presented) = app.state::<LifecycleState>().presented.lock() {
                presented.retain(|id| ids.contains(id));
            }
            if alerts.is_empty() {
                app.state::<LifecycleState>().pending_request.store(0, Ordering::Release);
                if let Some(window) = app.get_webview_window(ATTENTION_WINDOW) { let _ = window.destroy(); }
            }
        }
    }
}

/// Called only for occurrences whose policy requests desktop attention. Audio
/// starts elsewhere, before/independently of this best-effort UI work.
pub fn present_attention(app: &AppHandle) -> Result<(), String> {
    let alerts = (backend(app)?.read_active)(app)?;
    if alerts.is_empty() { return Ok(()); }
    let ids: Vec<_> = alerts.iter().map(|alert| format!("{}:{}", alert.namespace, alert.id)).collect();
    let request_id = {
        let state = app.state::<LifecycleState>();
        let mut presented = state.presented.lock().map_err(|_| "Attention state is unavailable".to_owned())?;
        if ids.iter().all(|id| presented.contains(id)) { return Ok(()); }
        *presented = ids;
        let request_id = state.next_request.fetch_add(1, Ordering::AcqRel) + 1;
        state.pending_request.store(request_id, Ordering::Release);
        request_id
    };
    let fullscreen = alerts.iter().any(|alert| alert.fullscreen);
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if handle.state::<LifecycleState>().pending_request.load(Ordering::Acquire) != request_id { return; }
        // Focused main is the only generic positive evidence it is safely on the
        // current workspace. Never activate a background main on an old workspace.
        if let Some(main) = handle.get_webview_window("main") {
            if !fullscreen && main.is_focused().unwrap_or(false) && main.is_visible().unwrap_or(false) {
                let _ = handle.emit_to("main", "desktop:attention-requested", serde_json::json!({ "requestId": request_id }));
                let fallback = handle.clone();
                let spawned = std::thread::Builder::new().name("karmyatra-attention-fallback".into()).spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(750));
                    let ui = fallback.clone();
                    let _ = fallback.run_on_main_thread(move || {
                        if confirm_panel_request(&ui.state::<LifecycleState>().pending_request, request_id) {
                            create_attention_window(&ui, true);
                        }
                    });
                });
                if spawned.is_err() {
                    if confirm_panel_request(&handle.state::<LifecycleState>().pending_request, request_id) {
                        create_attention_window(&handle, true);
                    }
                }
                return;
            }
        }
        if confirm_panel_request(&handle.state::<LifecycleState>().pending_request, request_id) {
            create_attention_window(&handle, true);
        }
    }).map_err(|error| format!("Alarm window could not be queued: {error}"))
}

/// Continuous sound always needs a renderer-independent Stop path, even when
/// the user disabled bring-forward and the Linux shell does not show a tray.
/// Create an ordinary taskbar-visible control surface without requesting focus.
pub fn ensure_alarm_controls(app: &AppHandle) -> Result<(), String> {
    if (backend(app)?.read_active)(app)?.is_empty() { return Ok(()); }
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if handle.get_webview_window(ATTENTION_WINDOW).is_none()
            && backend(&handle).and_then(|service| (service.read_active)(&handle)).is_ok_and(|alerts| !alerts.is_empty()) {
            create_attention_window(&handle, false);
        }
    }).map_err(|error| format!("Alarm controls could not be queued: {error}"))
}

fn create_attention_window(handle: &AppHandle, activate: bool) {
        // Revalidate after queuing: cancellation can win before this UI callback.
        let Ok(alerts) = backend(handle).and_then(|service| (service.read_active)(handle)) else { return; };
        if alerts.is_empty() { return; }
        let fullscreen = activate && alerts.iter().any(|alert| alert.fullscreen);
        if let Some(previous) = handle.get_webview_window(ATTENTION_WINDOW) {
            if previous.is_visible().unwrap_or(false) && previous.is_focused().unwrap_or(false) {
                if previous.is_fullscreen().is_ok_and(|current| current != fullscreen) {
                    let _ = previous.set_fullscreen(fullscreen);
                }
                return;
            }
            // A hidden or unfocused window may still belong to an old workspace.
            // Placement of a new window remains compositor policy.
            let _ = previous.destroy();
        }
        let result = WebviewWindowBuilder::new(handle, ATTENTION_WINDOW, WebviewUrl::App("attention.html".into()))
            .title("karmyatra. · Active alarms")
            .inner_size(540.0, 600.0)
            .min_inner_size(320.0, 260.0)
            .center()
            .resizable(true)
            .skip_taskbar(false)
            .focused(false)
            .fullscreen(fullscreen)
            .build();
        match result {
            Ok(window) => {
                // One request per new group. Never poll/steal focus repeatedly.
                let activation_requested = activate && window.set_focus().is_ok();
                if activate && (!activation_requested || !window.is_focused().unwrap_or(false)) {
                    let _ = window.request_user_attention(Some(UserAttentionType::Critical));
                }
                let _ = handle.emit_to("main", "desktop:attention-result", serde_json::json!({
                    "status": "requested", "activationRequested": activation_requested,
                    "placement": "current-workspace-best-effort", "window": ATTENTION_WINDOW
                }));
            }
            Err(error) => {
                // Native alarm audio continues; the separate notification adapter
                // remains responsible for the user's configured OS banner.
                let _ = handle.emit_to("main", "desktop:attention-result", serde_json::json!({ "status": "failed", "reason": error.to_string() }));
                if activate { if let Some(main) = handle.get_webview_window("main") {
                    let _ = main.request_user_attention(Some(UserAttentionType::Critical));
                } }
            }
        }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saved_options_normalize_missing_close_to_tray_to_enabled() {
        let options: SavedOptions = serde_json::from_str("{}").unwrap();
        assert!(options.close_to_background);
    }
    #[test]
    fn attention_actions_reject_empty_oversized_and_control_character_identities() {
        assert!(validate_identity("account:workspace", "occurrence:1").is_ok());
        assert!(validate_identity("", "alarm").is_err());
        assert!(validate_identity("account", "alarm\nquit").is_err());
        assert!(validate_identity("account", &"x".repeat(513)).is_err());
    }

    #[test]
    fn late_panel_confirmation_cannot_cancel_a_newer_fallback() {
        let pending = AtomicU64::new(2);
        assert!(!confirm_panel_request(&pending, 1));
        assert_eq!(pending.load(Ordering::Acquire), 2);
        assert!(confirm_panel_request(&pending, 2));
        assert!(!confirm_panel_request(&pending, 2));
        assert!(!confirm_panel_request(&pending, 0));
    }

    #[test]
    fn reopen_response_handles_fragmented_truncated_and_unrecognized_messages() {
        struct Fragments<'a>(&'a [u8]);
        impl std::io::Read for Fragments<'_> {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                let count = buffer.len().min(1);
                self.0.read(&mut buffer[..count])
            }
        }
        assert_eq!(read_open_response(&mut Fragments(b"OPEN\n")).unwrap(), ExistingInstance::Opened);
        assert_eq!(read_open_response(&mut Fragments(b"OTHER\n")).unwrap(), ExistingInstance::Other);
        assert!(read_open_response(&mut Fragments(b"OP")).is_err());
        assert!(read_open_response(&mut Fragments(b"QUIT\n")).is_err());
    }

    #[test]
    fn instance_lock_releases_when_owner_exits_and_rejects_a_second_handle() {
        use std::fs::{File, OpenOptions, TryLockError};
        let path = std::env::temp_dir().join(format!("karmyatra-instance-lock-test-{}", std::process::id()));
        let first = File::create(&path).unwrap();
        let second = OpenOptions::new().read(true).write(true).open(&path).unwrap();
        first.try_lock().unwrap();
        assert!(matches!(second.try_lock(), Err(TryLockError::WouldBlock)));
        drop(first);
        second.try_lock().unwrap();
        drop(second);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn reopen_handshake_distinguishes_existing_instance_from_unrelated_peer() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        for (response, expected) in [(b"OPEN\n".as_slice(), Ok(ExistingInstance::Opened)), (b"OTHER\n".as_slice(), Ok(ExistingInstance::Other)), (b"ERROR".as_slice(), Err(()))] {
            let listener = TcpListener::bind("127.0.0.1:0").expect("loopback test listener");
            let address = listener.local_addr().unwrap();
            let response = response.to_vec();
            let peer = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                stream.set_read_timeout(Some(std::time::Duration::from_secs(2))).unwrap();
                let mut request = [0; 4]; stream.read_exact(&mut request).unwrap();
                assert_eq!(&request, b"OPEN");
                // Exercise TCP fragmentation rather than relying on one read.
                stream.write_all(&response[..2]).unwrap();
                stream.write_all(&response[2..]).unwrap();
            });
            let result = request_existing_open(address, b"OPEN");
            match expected { Ok(value) => assert_eq!(result.unwrap(), value), Err(()) => assert!(result.is_err()) }
            peer.join().unwrap();
        }
    }

    #[test]
    fn reopen_request_parser_accepts_open_and_quick_capture_only_for_matching_fingerprint() {
        let fp = "abc123def456";
        assert_eq!(
            parse_reopen_request(&build_reopen_request(fp, &ReopenAction::Open), fp),
            Some(ReopenAction::Open)
        );
        assert_eq!(
            parse_reopen_request(&build_reopen_request(fp, &ReopenAction::QuickCapture), fp),
            Some(ReopenAction::QuickCapture)
        );
        assert_eq!(
            parse_reopen_request(&build_reopen_request("wrong", &ReopenAction::QuickCapture), fp),
            None
        );
        assert_eq!(parse_reopen_request(b"KARMYATRA-QUIT-V1:abc123def456\n", fp), None);
    }

    #[test]
    fn linux_system_theme_parsers_handle_portal_gsettings_and_gtk_formats() {
        assert_eq!(parse_portal_color_scheme("v u 1\n"), Some("dark"));
        assert_eq!(parse_portal_color_scheme("(<uint32 1>,)\n"), Some("dark"));
        assert_eq!(parse_portal_color_scheme("v u 2\n"), Some("light"));
        assert_eq!(parse_portal_color_scheme("(<uint32 2>,)\n"), Some("light"));
        assert_eq!(parse_portal_color_scheme("v u 0\n"), None);

        assert_eq!(parse_gsettings_color_scheme("'prefer-dark'\n"), Some("dark"));
        assert_eq!(parse_gsettings_color_scheme("'prefer-light'\n"), Some("light"));
        assert_eq!(parse_gsettings_color_scheme("'default'\n"), None);

        assert_eq!(parse_gtk_theme_name("Adwaita:dark"), Some("dark"));
        assert_eq!(parse_gtk_theme_name("'catppuccin-mocha-dark'"), Some("dark"));
        assert_eq!(parse_gtk_theme_name("Adwaita"), None);

        assert_eq!(
            parse_gtk_settings_ini("[Settings]\ngtk-application-prefer-dark-theme=1\n"),
            Some("dark")
        );
        assert_eq!(
            parse_gtk_settings_ini("[Settings]\ngtk-theme-name=Arc-Dark\ngtk-application-prefer-dark-theme=0\n"),
            Some("dark")
        );
        assert_eq!(
            parse_gtk_settings_ini("[Settings]\ngtk-application-prefer-dark-theme=false\n"),
            Some("light")
        );
        assert_eq!(parse_gtk_settings_ini("[Settings]\n# gtk-application-prefer-dark-theme=1\n"), None);
    }
}
