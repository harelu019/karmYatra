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

/// One native scheduler per OS user/app-data namespace. A loopback listener is
/// also the relaunch-to-open path on shells without a usable tray. The protocol
/// can only request Open; it cannot read data, execute commands, or stop alerts.
/// Binding errors/ambiguous peers fail startup rather than create two owners.
/// This deliberately avoids a network-fetched plugin dependency.
pub fn ensure_single_instance(app: &AppHandle) -> Result<bool, String> {
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::fs::{self, OpenOptions, TryLockError};
    use std::net::{Ipv4Addr, SocketAddrV4, TcpListener};
    use std::time::Duration;
    let folder = app.path().app_data_dir().map_err(|error| error.to_string())?;
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let lock = OpenOptions::new().create(true).truncate(false).read(true).write(true)
        .open(folder.join("desktop-instance.lock")).map_err(|error| error.to_string())?;
    let digest = Sha256::digest(folder.to_string_lossy().as_bytes());
    let fingerprint: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    let request = format!("KARMYATRA-OPEN-V1:{fingerprint}\n").into_bytes();
    let endpoint = folder.join("desktop-instance.port");

    match lock.try_lock() {
        Ok(()) => {}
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
    let expected = request.clone();
    std::thread::Builder::new().name("karmyatra-reopen".into()).spawn(move || {
        for connection in listener.incoming() {
            let Ok(mut stream) = connection else { break; };
            let _ = stream.set_read_timeout(Some(Duration::from_millis(750)));
            let _ = stream.set_write_timeout(Some(Duration::from_millis(750)));
            let mut input = vec![0; expected.len()];
            if stream.read_exact(&mut input).is_ok() && input == expected {
                let opener = handle.clone();
                if handle.run_on_main_thread(move || open_main(&opener)).is_ok() {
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
    close_to_background: AtomicBool,
    tray_available: AtomicBool,
    backend: Mutex<Option<AttentionBackend>>,
    presented: Mutex<Vec<String>>,
    next_request: AtomicU64,
    pending_request: AtomicU64,
}

impl Default for LifecycleState {
    fn default() -> Self {
        Self {
            // React must not be required for close-to-background to work.
            close_to_background: AtomicBool::new(true),
            tray_available: AtomicBool::new(false),
            backend: Mutex::new(None),
            presented: Mutex::new(Vec::new()),
            next_request: AtomicU64::new(0),
            pending_request: AtomicU64::new(0),
        }
    }
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedOptions { close_to_background: bool }

pub fn initialize(app: &AppHandle, backend: AttentionBackend) -> Result<(), String> {
    let state = app.state::<LifecycleState>();
    *state.backend.lock().map_err(|_| "Alert controls are unavailable".to_owned())? = Some(backend);
    if let Ok(path) = app.path().app_config_dir() {
        if let Ok(bytes) = std::fs::read(path.join("desktop-lifecycle.json")) {
            match serde_json::from_slice::<SavedOptions>(&bytes) {
                Ok(options) => state.close_to_background.store(options.close_to_background, Ordering::Release),
                Err(error) => eprintln!("[desktop] Could not read saved background preference: {error}"),
            }
        }
    }
    Ok(())
}

/// Persist before acknowledging the renderer settings update. A failed write
/// must be surfaced, rather than falsely claiming restart-safe behavior.
pub fn persist_options(app: &AppHandle, close_to_background: bool) -> Result<(), String> {
    let folder = app.path().app_config_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let bytes = serde_json::to_vec(&SavedOptions { close_to_background }).map_err(|error| error.to_string())?;
    // A tiny preference file; sync before returning so window closure does not
    // depend on the WebView's settings hydration or write debounce.
    use std::io::Write;
    let temporary = folder.join("desktop-lifecycle.json.tmp");
    let mut file = std::fs::File::create(&temporary)
        .map_err(|error| format!("Background preference could not be saved: {error}"))?;
    file.write_all(&bytes).and_then(|_| file.sync_all())
        .map_err(|error| format!("Background preference could not be saved: {error}"))?;
    drop(file);
    std::fs::rename(&temporary, folder.join("desktop-lifecycle.json"))
        .map_err(|error| format!("Background preference could not be saved: {error}"))?;
    app.state::<LifecycleState>().close_to_background.store(close_to_background, Ordering::Release);
    Ok(())
}

pub fn set_tray_available(app: &AppHandle, available: bool) {
    app.state::<LifecycleState>().tray_available.store(available, Ordering::Release);
}

fn can_hide_to_tray(app: &AppHandle) -> bool {
    // Linux tray creation does not establish shell visibility (notably GNOME).
    // Keep a taskbar/window-list entry without requiring a shell extension.
    !cfg!(target_os = "linux") && app.state::<LifecycleState>().tray_available.load(Ordering::Acquire)
}

pub fn open_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else { return; };
    if window.label() == "focus-overlay" {
        api.prevent_close();
        let _ = window.hide();
        return;
    }
    let app = window.app_handle();
    let state = app.state::<LifecycleState>();
    if window.label() == ATTENTION_WINDOW {
        // Closing the view never acknowledges/stops an occurrence.
        api.prevent_close();
        if can_hide_to_tray(app) { let _ = window.hide(); }
        else { let _ = window.minimize(); }
    } else if window.label() == "main" && state.close_to_background.load(Ordering::Acquire) {
        api.prevent_close();
        if can_hide_to_tray(app) { let _ = window.hide(); }
        else { let _ = window.minimize(); }
    } else if window.label() == "main" {
        // Auxiliary hidden windows must not accidentally retain a process when
        // the user explicitly disabled background operation.
        crate::desktop::silence_before_exit(app);
        app.exit(0);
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
}
