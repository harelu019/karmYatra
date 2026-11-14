#[cfg(desktop)]
mod google_oauth;

#[cfg(desktop)]
mod desktop {
    use rodio::{buffer::SamplesBuffer, OutputStream, Sink, Source};
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    };
    use std::{
        collections::HashMap,
        sync::{mpsc, Condvar},
        thread,
        time::{Duration, SystemTime, UNIX_EPOCH},
    };

    use tauri::{
        menu::{Menu, MenuItem, PredefinedMenuItem},
        tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
        AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
    };
    use tauri_plugin_notification::NotificationExt;

    const QUICK_CAPTURE_SHORTCUT: &str = "Ctrl+Alt+Space";
    const AMBIENT_SAMPLE_RATE: u32 = 44_100;
    const AMBIENT_BUFFER_SECONDS: usize = 4;

    #[derive(Clone)]
    struct BreakAlarm { session_id: String, fire_at: u64 }

    #[derive(Default)]
    pub(super) struct BreakAlarmQueue { alarm: Mutex<Option<BreakAlarm>>, changed: Condvar }

    #[derive(Default)]
    struct BreakWindowRestore { fullscreen: bool, visible: bool, minimized: bool, always_on_top: bool }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct FocusOverlayStatus {
        pinned: bool,
        visible_on_all_workspaces: bool,
    }

    fn focus_overlay_status(window: &tauri::WebviewWindow) -> FocusOverlayStatus {
        let pinned = window.is_always_on_top().unwrap_or(false);
        #[cfg(target_os = "linux")]
        let visible_on_all_workspaces = std::env::var_os("WAYLAND_DISPLAY").is_none();
        #[cfg(target_os = "macos")]
        let visible_on_all_workspaces = true;
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        let visible_on_all_workspaces = false;
        FocusOverlayStatus {
            pinned,
            visible_on_all_workspaces,
        }
    }

    #[tauri::command]
    pub async fn show_focus_overlay(app: AppHandle) -> Result<FocusOverlayStatus, String> {
        let window = if let Some(window) = app.get_webview_window("focus-overlay") {
            window
        } else {
            let mut builder = WebviewWindowBuilder::new(
                &app,
                "focus-overlay",
                WebviewUrl::App("index.html?window=focus-overlay".into()),
            )
            .title("Karmyatra Focus")
            .inner_size(340.0, 78.0)
            .min_inner_size(340.0, 78.0)
            .max_inner_size(340.0, 78.0)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .focused(false);
            let monitor = app
                .get_webview_window("main")
                .and_then(|main| main.current_monitor().ok().flatten())
                .or_else(|| app.primary_monitor().ok().flatten());
            if let Some(monitor) = monitor {
                let scale = monitor.scale_factor();
                let position = monitor.position();
                let size = monitor.size();
                let x = position.x as f64 / scale + size.width as f64 / scale - 340.0 - 24.0;
                let y = position.y as f64 / scale + size.height as f64 / scale - 78.0 - 48.0;
                builder = builder.position(x, y);
            } else {
                builder = builder.center();
            }
            builder
                .build()
                .map_err(|error| format!("The desktop focus pill could not be created: {error}"))?
        };

        window
            .show()
            .map_err(|error| format!("The desktop focus pill could not be shown: {error}"))?;
        let _ = window.set_always_on_top(true);
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        let _ = window.set_visible_on_all_workspaces(true);
        Ok(focus_overlay_status(&window))
    }

    fn show_break_immersion(app: &AppHandle, session_id: &str) {
        let mut raised = false;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            raised = window.show().is_ok();
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            {
                // A fullscreen window on one virtual desktop is not enough for
                // this feature. Treat a compositor refusal as a partial raise
                // and provide the OS notification fallback as well.
                raised = window.set_visible_on_all_workspaces(true).is_ok() && raised;
            }
            raised = window.set_always_on_top(true).is_ok() && raised;
            raised = window.set_fullscreen(true).is_ok() && raised;
            raised = window.set_focus().is_ok() && raised;
            let _ = app.emit("desktop:break-immersion-due", serde_json::json!({ "sessionId": session_id }));
        }
        if !raised {
            let _ = app.notification().builder().title("Break time").body("Your focus block is complete. Take a breath before the next one.").show();
        }
    }

    #[tauri::command]
    pub fn replace_break_immersion_alarm(
        state: State<'_, DesktopState>,
        session_id: Option<String>,
        fire_at: Option<u64>,
    ) -> Result<(), String> {
        let next = session_id.zip(fire_at).map(|(session_id, fire_at)| BreakAlarm { session_id, fire_at });
        *state.break_alarms.alarm.lock().map_err(|_| "Break alarm is unavailable".to_owned())? = next;
        state.break_alarms.changed.notify_all();
        Ok(())
    }

    #[tauri::command]
    pub fn restore_main_window_after_break(app: AppHandle, state: State<'_, DesktopState>) -> Result<(), String> {
        if let Some(window) = app.get_webview_window("main") {
            if let Ok(mut previous) = state.break_window_restore.lock() {
                if let Some(restore) = previous.take() {
                    let _ = window.set_fullscreen(restore.fullscreen);
                    let _ = window.set_always_on_top(restore.always_on_top);
                    #[cfg(any(target_os = "macos", target_os = "linux"))]
                    let _ = window.set_visible_on_all_workspaces(false);
                    if restore.minimized { let _ = window.minimize(); }
                    if !restore.visible { let _ = window.hide(); }
                }
            }
        }
        Ok(())
    }

    #[tauri::command]
    pub fn set_focus_overlay_pinned(
        app: AppHandle,
        pinned: bool,
    ) -> Result<FocusOverlayStatus, String> {
        let window = app
            .get_webview_window("focus-overlay")
            .ok_or_else(|| "The desktop focus pill is not open.".to_owned())?;
        window
            .set_always_on_top(pinned)
            .map_err(|error| format!("Always-on-top could not be changed: {error}"))?;
        Ok(focus_overlay_status(&window))
    }

    #[tauri::command]
    pub fn get_focus_overlay_status(app: AppHandle) -> Result<FocusOverlayStatus, String> {
        let window = app
            .get_webview_window("focus-overlay")
            .ok_or_else(|| "The desktop focus pill is not open.".to_owned())?;
        Ok(focus_overlay_status(&window))
    }

    #[tauri::command]
    pub fn hide_focus_overlay(app: AppHandle) -> Result<(), String> {
        if let Some(window) = app.get_webview_window("focus-overlay") {
            window
                .hide()
                .map_err(|error| format!("The desktop focus pill could not be hidden: {error}"))?;
        }
        Ok(())
    }

    /// Desktop ambient playback lives outside the embedded WebView. This avoids
    /// WebView autoplay and suspension behavior while keeping audio offline.
    pub(super) struct NativeAudioEngine {
        stream: Option<OutputStream>,
        ambient_sink: Option<Sink>,
        alarm_stream: Option<OutputStream>,
        alarm_sink: Option<Sink>,
    }

    impl Default for NativeAudioEngine {
        fn default() -> Self {
            Self {
                stream: None,
                ambient_sink: None,
                alarm_stream: None,
                alarm_sink: None,
            }
        }
    }

    impl NativeAudioEngine {
        fn stop(&mut self) {
            if let Some(sink) = self.ambient_sink.take() {
                sink.stop();
            }
            self.stream = None;
        }

        fn start(&mut self, sound_type: &str, volume: f32) -> Result<(), String> {
            let samples = generate_ambient_samples(sound_type)?;
            self.stop();
            let (stream, stream_handle) = OutputStream::try_default()
                .map_err(|error| format!("No desktop audio output is available: {error}"))?;
            let sink = Sink::try_new(&stream_handle)
                .map_err(|error| format!("Desktop audio output could not be opened: {error}"))?;
            sink.set_volume(volume.clamp(0.0, 1.0));
            sink.append(SamplesBuffer::new(2, AMBIENT_SAMPLE_RATE, samples).repeat_infinite());
            sink.play();
            // OutputStream must remain owned for the full playback lifetime.
            self.stream = Some(stream);
            self.ambient_sink = Some(sink);
            Ok(())
        }

        fn set_volume(&mut self, volume: f32) {
            if let Some(sink) = &self.ambient_sink {
                sink.set_volume(volume.clamp(0.0, 1.0));
            }
            if let Some(sink) = &self.alarm_sink {
                sink.set_volume(volume.clamp(0.0, 1.0));
            }
        }

        fn play_alarm_chime(
            &mut self,
            preset: &str,
            volume: f32,
            repeat_count: u8,
        ) -> Result<(), String> {
            if volume <= 0.0 {
                return Ok(());
            }
            let samples = generate_chime_samples(preset, repeat_count.clamp(1, 5));
            if let Some(sink) = self.alarm_sink.take() {
                sink.stop();
            }
            self.alarm_stream = None;
            let (stream, stream_handle) = OutputStream::try_default()
                .map_err(|error| format!("No desktop audio output is available: {error}"))?;
            let sink = Sink::try_new(&stream_handle)
                .map_err(|error| format!("Desktop alarm audio could not be opened: {error}"))?;
            sink.set_volume(volume.clamp(0.0, 1.0));
            sink.append(SamplesBuffer::new(1, AMBIENT_SAMPLE_RATE, samples));
            sink.play();
            self.alarm_stream = Some(stream);
            self.alarm_sink = Some(sink);
            Ok(())
        }
    }

    enum NativeAudioCommand {
        Start {
            sound_type: String,
            volume: f32,
            reply: mpsc::SyncSender<Result<(), String>>,
        },
        Stop {
            reply: mpsc::SyncSender<Result<(), String>>,
        },
        SetVolume {
            volume: f32,
            reply: mpsc::SyncSender<Result<(), String>>,
        },
        PlayAlarmChime {
            preset: String,
            volume: f32,
            repeat_count: u8,
            reply: mpsc::SyncSender<Result<(), String>>,
        },
    }

    /// `OutputStream` is deliberately thread-bound on some platforms. This
    /// controller gives Tauri a Send + Sync handle while one dedicated worker
    /// owns the stream for the duration of playback.
    pub(super) struct NativeAudioController {
        sender: mpsc::Sender<NativeAudioCommand>,
    }

    impl Default for NativeAudioController {
        fn default() -> Self {
            let (sender, receiver) = mpsc::channel::<NativeAudioCommand>();
            let _ = thread::Builder::new()
                .name("karmyatra-ambient-audio".into())
                .spawn(move || {
                    let mut engine = NativeAudioEngine::default();
                    for command in receiver {
                        match command {
                            NativeAudioCommand::Start {
                                sound_type,
                                volume,
                                reply,
                            } => {
                                let _ = reply.send(engine.start(&sound_type, volume));
                            }
                            NativeAudioCommand::Stop { reply } => {
                                engine.stop();
                                let _ = reply.send(Ok(()));
                            }
                            NativeAudioCommand::SetVolume { volume, reply } => {
                                engine.set_volume(volume);
                                let _ = reply.send(Ok(()));
                            }
                            NativeAudioCommand::PlayAlarmChime {
                                preset,
                                volume,
                                repeat_count,
                                reply,
                            } => {
                                let _ = reply.send(engine.play_alarm_chime(
                                    &preset,
                                    volume,
                                    repeat_count,
                                ));
                            }
                        }
                    }
                    engine.stop();
                });
            Self { sender }
        }
    }

    impl NativeAudioController {
        fn request(&self, command: NativeAudioCommand) -> Result<(), String> {
            self.sender
                .send(command)
                .map_err(|_| "Desktop audio worker is unavailable".to_owned())
        }

        fn start(&self, sound_type: String, volume: f32) -> Result<(), String> {
            let (reply, response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::Start {
                sound_type,
                volume,
                reply,
            })?;
            response
                .recv_timeout(Duration::from_secs(2))
                .map_err(|_| "Desktop audio worker did not respond".to_owned())?
        }

        fn stop(&self) -> Result<(), String> {
            let (reply, response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::Stop { reply })?;
            response
                .recv_timeout(Duration::from_secs(2))
                .map_err(|_| "Desktop audio worker did not respond".to_owned())?
        }

        fn set_volume(&self, volume: f32) -> Result<(), String> {
            let (reply, response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::SetVolume { volume, reply })?;
            response
                .recv_timeout(Duration::from_secs(2))
                .map_err(|_| "Desktop audio worker did not respond".to_owned())?
        }

        fn play_alarm_chime(
            &self,
            preset: String,
            volume: f32,
            repeat_count: u8,
        ) -> Result<(), String> {
            let (reply, response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::PlayAlarmChime {
                preset,
                volume,
                repeat_count,
                reply,
            })?;
            response
                .recv_timeout(Duration::from_secs(2))
                .map_err(|_| "Desktop audio worker did not respond".to_owned())?
        }
    }

    fn generate_chime_samples(preset: &str, repeat_count: u8) -> Vec<f32> {
        let (frequencies, decay_seconds): (&[f32], f32) = match preset {
            "school_bell" => (&[1046.5, 1318.5, 1567.9, 2093.0], 1.2),
            "zen_gong" => (&[144.0, 288.0, 432.0, 576.0], 3.5),
            "digital_chime" => (&[523.25, 659.25, 783.99, 1046.5], 1.5),
            _ => (&[440.0, 554.37, 659.25, 880.0], 2.5),
        };
        let strike_gap = 0.45_f32;
        let duration = decay_seconds + f32::from(repeat_count.saturating_sub(1)) * strike_gap;
        let sample_count = (duration * AMBIENT_SAMPLE_RATE as f32).ceil() as usize;
        let mut samples = Vec::with_capacity(sample_count);
        for frame in 0..sample_count {
            let time = frame as f32 / AMBIENT_SAMPLE_RATE as f32;
            let mut value = 0.0_f32;
            for strike in 0..repeat_count {
                let local_time = time - f32::from(strike) * strike_gap;
                if !(0.0..=decay_seconds).contains(&local_time) {
                    continue;
                }
                let envelope = (-4.0 * local_time / decay_seconds).exp();
                for (index, frequency) in frequencies.iter().enumerate() {
                    let partial_gain = 0.45 / (index as f32 + 1.0);
                    value += (std::f32::consts::TAU * frequency * local_time).sin()
                        * envelope
                        * partial_gain;
                }
            }
            samples.push(value.clamp(-1.0, 1.0));
        }
        samples
    }

    /// Generates a four-second stereo buffer that is looped by the native audio
    /// engine. It mirrors the web sounds without media files or decoder support.
    fn generate_ambient_samples(sound_type: &str) -> Result<Vec<f32>, String> {
        let frame_count = AMBIENT_SAMPLE_RATE as usize * AMBIENT_BUFFER_SECONDS;
        let mut samples = Vec::with_capacity(frame_count * 2);
        let mut random_state = 0xA3C5_9AC3_u32;
        let mut pink = [0.0_f32; 7];
        let mut brown = 0.0_f32;

        for frame in 0..frame_count {
            let time = frame as f32 / AMBIENT_SAMPLE_RATE as f32;
            random_state ^= random_state << 13;
            random_state ^= random_state >> 17;
            random_state ^= random_state << 5;
            let white = (random_state as f32 / u32::MAX as f32) * 2.0 - 1.0;
            let (left, right) = match sound_type {
                "white" => (white * 0.25, white * 0.25),
                "pink" => {
                    pink[0] = 0.99886 * pink[0] + white * 0.0555179;
                    pink[1] = 0.99332 * pink[1] + white * 0.0750759;
                    pink[2] = 0.96900 * pink[2] + white * 0.1538520;
                    pink[3] = 0.86650 * pink[3] + white * 0.3104856;
                    pink[4] = 0.55000 * pink[4] + white * 0.5329522;
                    pink[5] = -0.7616 * pink[5] - white * 0.0168980;
                    let value = (pink[0]
                        + pink[1]
                        + pink[2]
                        + pink[3]
                        + pink[4]
                        + pink[5]
                        + pink[6]
                        + white * 0.5362)
                        * 0.06;
                    pink[6] = white * 0.115926;
                    (value, value)
                }
                "brown" => {
                    brown = ((brown + 0.02 * white) / 1.02).clamp(-1.0, 1.0);
                    let value = brown * 1.4;
                    (value, value)
                }
                "binaural_alpha" => binaural_sample(time, 200.0, 10.0),
                "binaural_theta" => binaural_sample(time, 200.0, 6.0),
                "binaural_gamma" => binaural_sample(time, 200.0, 40.0),
                "isochronic_focus" => {
                    let carrier = (std::f32::consts::TAU * 220.0 * time).sin();
                    let pulse = ((std::f32::consts::TAU * 10.0 * time).sin() + 1.0) * 0.125;
                    let value = carrier * pulse;
                    (value, value)
                }
                _ => return Err(format!("Unsupported ambient sound: {sound_type}")),
            };
            samples.push(left.clamp(-1.0, 1.0));
            samples.push(right.clamp(-1.0, 1.0));
        }
        Ok(samples)
    }

    fn binaural_sample(time: f32, base_frequency: f32, beat_frequency: f32) -> (f32, f32) {
        let left = (std::f32::consts::TAU * base_frequency * time).sin() * 0.2;
        let right = (std::f32::consts::TAU * (base_frequency + beat_frequency) * time).sin() * 0.2;
        (left, right)
    }

    #[derive(Clone, serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct ScheduledNotification {
        id: String,
        title: String,
        body: String,
        fire_at: u64,
        route: String,
        task_id: String,
        high_priority: bool,
        system_notification: bool,
        alarm_sound: bool,
        chime_preset: String,
        sound_volume: f32,
    }

    #[derive(Default)]
    pub(super) struct NotificationAlarmQueue {
        state: Mutex<NotificationQueueState>,
        changed: Condvar,
    }

    #[derive(Default)]
    struct NotificationQueueState {
        alarms: HashMap<String, ScheduledNotification>,
        fired: HashMap<String, FiredNotification>,
    }

    #[derive(Clone)]
    struct FiredNotification {
        fired_at: u64,
        delivered: Option<(bool, bool)>,
    }

    #[derive(Default)]
    pub struct DesktopState {
        close_to_tray: AtomicBool,
        quick_capture_enabled: AtomicBool,
        tray: Mutex<Option<TrayIcon>>,
        focus_action: Mutex<Option<MenuItem<tauri::Wry>>>,
        end_focus_action: Mutex<Option<MenuItem<tauri::Wry>>>,
        pub(super) notification_alarms: Arc<NotificationAlarmQueue>,
        pub(super) notification_scheduler_ready: AtomicBool,
        pub(super) native_audio: NativeAudioController,
        pub(super) break_alarms: Arc<BreakAlarmQueue>,
        break_window_restore: Mutex<Option<BreakWindowRestore>>,
    }

    #[tauri::command]
    pub async fn start_ambient_sound(
        state: State<'_, DesktopState>,
        sound_type: String,
        volume: f32,
    ) -> Result<(), String> {
        state.native_audio.start(sound_type, volume)
    }

    #[tauri::command]
    pub async fn stop_ambient_sound(state: State<'_, DesktopState>) -> Result<(), String> {
        state.native_audio.stop()
    }

    #[tauri::command]
    pub async fn set_ambient_sound_volume(
        state: State<'_, DesktopState>,
        volume: f32,
    ) -> Result<(), String> {
        state.native_audio.set_volume(volume)
    }

    fn now_unix_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64
    }

    pub(super) fn start_notification_scheduler(
        app: AppHandle,
        queue: Arc<NotificationAlarmQueue>,
    ) -> bool {
        let started = thread::Builder::new()
            .name("karmyatra-notifications".into())
            .spawn(move || loop {
                let mut state = match queue.state.lock() {
                    Ok(state) => state,
                    Err(_) => {
                        eprintln!("[notifications] Native alarm queue is unavailable");
                        return;
                    }
                };
                let next = state
                    .alarms
                    .values()
                    .min_by_key(|alarm| (alarm.fire_at, !alarm.high_priority))
                    .cloned();
                let Some(alarm) = next else {
                    state = match queue.changed.wait(state) {
                        Ok(state) => state,
                        Err(_) => return,
                    };
                    drop(state);
                    continue;
                };

                let wait_ms = alarm.fire_at.saturating_sub(now_unix_ms());
                if wait_ms > 0 {
                    let wait = Duration::from_millis(wait_ms.min(30_000));
                    match queue.changed.wait_timeout(state, wait) {
                        Ok((guard, _)) => drop(guard),
                        Err(_) => return,
                    }
                    continue;
                }
                state.alarms.remove(&alarm.id);
                state.fired.insert(
                    alarm.id.clone(),
                    FiredNotification {
                        fired_at: now_unix_ms(),
                        delivered: None,
                    },
                );
                drop(state);
                let delivered = deliver_scheduled_notification(&app, alarm.clone());
                if let Ok(mut state) = queue.state.lock() {
                    if let Some(fired) = state.fired.get_mut(&alarm.id) {
                        fired.delivered = Some(delivered);
                    }
                }
            });
        match started {
            Ok(_) => true,
            Err(error) => {
                eprintln!("[notifications] Native alarm scheduler could not start: {error}");
                false
            }
        }
    }

    pub(super) fn start_break_alarm_scheduler(app: AppHandle, queue: Arc<BreakAlarmQueue>) -> bool {
        thread::Builder::new().name("karmyatra-break-immersion".into()).spawn(move || loop {
            let mut guard = match queue.alarm.lock() { Ok(value) => value, Err(_) => return };
            let Some(alarm) = guard.clone() else {
                guard = match queue.changed.wait(guard) { Ok(value) => value, Err(_) => return };
                drop(guard);
                continue;
            };
            let remaining = alarm.fire_at.saturating_sub(now_unix_ms());
            if remaining > 0 {
                match queue.changed.wait_timeout(guard, Duration::from_millis(remaining.min(30_000))) {
                    Ok((value, _)) => drop(value), Err(_) => return,
                }
                continue;
            }
            *guard = None;
            drop(guard);
            if let Some(window) = app.get_webview_window("main") {
                if let Ok(mut restore) = app.state::<DesktopState>().break_window_restore.lock() {
                    if restore.is_none() {
                        *restore = Some(BreakWindowRestore {
                            fullscreen: window.is_fullscreen().unwrap_or(false),
                            visible: window.is_visible().unwrap_or(false),
                            minimized: window.is_minimized().unwrap_or(false),
                            always_on_top: window.is_always_on_top().unwrap_or(false),
                        });
                    }
                }
                show_break_immersion(&app, &alarm.session_id);
            }
        }).is_ok()
    }

    fn native_notification_id(id: &str) -> i32 {
        let hash = id.bytes().fold(2_166_136_261_u32, |hash, byte| {
            (hash ^ u32::from(byte)).wrapping_mul(16_777_619)
        });
        (hash & 0x7fff_ffff) as i32
    }

    fn deliver_scheduled_notification(app: &AppHandle, alarm: ScheduledNotification) -> (bool, bool) {
        // The foreground React scheduler owns visible toasts/navigation.
        // The native scheduler only raises OS alerts while the window is unfocused.
        let foreground = app
            .get_webview_window("main")
            .and_then(|window| window.is_focused().ok())
            .unwrap_or(false);
        let mut chime_played = false;
        if !foreground && alarm.alarm_sound {
            match app.state::<DesktopState>().native_audio.play_alarm_chime(
                alarm.chime_preset.clone(),
                alarm.sound_volume,
                3,
            ) {
                Ok(_) => chime_played = true,
                Err(error) => eprintln!("[notifications] Native alarm sound failed: {error}"),
            }
        }
        let delivered = if foreground || !alarm.system_notification {
            false
        } else {
            app.notification()
                .builder()
                .id(native_notification_id(&alarm.id))
                .title(alarm.title)
                .body(alarm.body)
                .extra("route", alarm.route)
                .extra("taskId", alarm.task_id)
                .extra("id", alarm.id.clone())
                .show()
                .map(|_| true)
                .unwrap_or_else(|error| {
                    eprintln!("[notifications] Native notification failed: {error}");
                    false
                })
        };
        let _ = app.emit(
            "desktop:notification-fired",
            serde_json::json!({
                "id": alarm.id,
                "delivered": delivered,
                "chimePlayed": chime_played,
            }),
        );
        (delivered, chime_played)
    }

    #[tauri::command]
    pub fn replace_scheduled_notifications(
        state: State<'_, DesktopState>,
        alarms: Vec<ScheduledNotification>,
    ) -> Result<(), String> {
        if !state.notification_scheduler_ready.load(Ordering::Acquire) {
            return Err("Native alarm scheduler is unavailable".to_owned());
        }
        let now = now_unix_ms();
        let mut queue = state
            .notification_alarms
            .state
            .lock()
            .map_err(|_| "Native alarm queue is unavailable".to_owned())?;
        queue.alarms.clear();
        queue
            .fired
            .retain(|_, fired| now.saturating_sub(fired.fired_at) <= 90 * 24 * 60 * 60 * 1000);
        for alarm in alarms {
            if alarm.id.trim().is_empty()
                || alarm.fire_at <= now
                || alarm.title.is_empty()
                || queue.fired.contains_key(&alarm.id)
            {
                continue;
            }
            queue.alarms.insert(alarm.id.clone(), alarm);
        }
        state.notification_alarms.changed.notify_all();
        Ok(())
    }

    #[tauri::command]
    pub fn fire_scheduled_notification(
        app: AppHandle,
        state: State<'_, DesktopState>,
        id: String,
    ) -> Result<bool, String> {
        if !state.notification_scheduler_ready.load(Ordering::Acquire) {
            return Err("Native alarm scheduler is unavailable".to_owned());
        }
        let alarm = {
            let mut queue = state
                .notification_alarms
                .state
                .lock()
                .map_err(|_| "Native alarm queue is unavailable".to_owned())?;
            if let Some(fired) = queue.fired.get(&id) {
                if let Some((delivered, chime_played)) = fired.delivered {
                    let _ = app.emit(
                        "desktop:notification-fired",
                        serde_json::json!({
                            "id": id,
                            "delivered": delivered,
                            "chimePlayed": chime_played,
                        }),
                    );
                }
                return Ok(true);
            }
            let Some(alarm) = queue.alarms.remove(&id) else {
                return Ok(false);
            };
            queue.fired.insert(
                id.clone(),
                FiredNotification {
                    fired_at: now_unix_ms(),
                    delivered: None,
                },
            );
            alarm
        };
        state.notification_alarms.changed.notify_all();
        let delivered = deliver_scheduled_notification(&app, alarm.clone());
        if let Ok(mut queue) = state.notification_alarms.state.lock() {
            if let Some(fired) = queue.fired.get_mut(&alarm.id) {
                fired.delivered = Some(delivered);
            }
        }
        Ok(true)
    }

    fn show_main_window(app: &AppHandle) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    fn emit_action(app: &AppHandle, event: &str, payload: &str) {
        let _ = app.emit(event, payload.to_owned());
    }

    fn create_tray(app: &AppHandle) -> tauri::Result<()> {
        let state = app.state::<DesktopState>();
        let mut tray_slot = state.tray.lock().expect("tray state mutex poisoned");
        if tray_slot.is_some() {
            return Ok(());
        }

        let show = MenuItem::with_id(app, "show", "Open Karmyatra", true, None::<&str>)?;
        let today = MenuItem::with_id(app, "nav:today", "Today", true, None::<&str>)?;
        let tasks = MenuItem::with_id(app, "nav:tasks", "Tasks", true, None::<&str>)?;
        let planner = MenuItem::with_id(app, "nav:planner", "Planner", true, None::<&str>)?;
        let schedule = MenuItem::with_id(app, "nav:schedule", "Schedule", true, None::<&str>)?;
        let focus = MenuItem::with_id(app, "nav:focus", "Focus", true, None::<&str>)?;
        let settings = MenuItem::with_id(app, "nav:settings", "Settings", true, None::<&str>)?;
        let quick_capture =
            MenuItem::with_id(app, "quick-capture", "Quick capture…", true, None::<&str>)?;
        let focus_action = MenuItem::with_id(
            app,
            "focus:toggle",
            "Start focus session",
            true,
            None::<&str>,
        )?;
        let end_focus_action =
            MenuItem::with_id(app, "focus:end", "End focus session", false, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", "Quit Karmyatra", true, None::<&str>)?;
        let separator_one = PredefinedMenuItem::separator(app)?;
        let separator_two = PredefinedMenuItem::separator(app)?;
        let separator_three = PredefinedMenuItem::separator(app)?;
        let menu = Menu::with_items(
            app,
            &[
                &show,
                &separator_one,
                &today,
                &tasks,
                &planner,
                &schedule,
                &focus,
                &settings,
                &separator_two,
                &quick_capture,
                &separator_three,
                &focus_action,
                &end_focus_action,
                &quit,
            ],
        )?;

        *state
            .focus_action
            .lock()
            .expect("focus menu mutex poisoned") = Some(focus_action);
        *state
            .end_focus_action
            .lock()
            .expect("end focus menu mutex poisoned") = Some(end_focus_action);

        let tray = TrayIconBuilder::with_id("karmyatra-tray")
            .icon(
                app.default_window_icon()
                    .expect("default application icon is configured")
                    .clone(),
            )
            .menu(&menu)
            .show_menu_on_left_click(true)
            .on_menu_event(|app, event| match event.id.as_ref() {
                "show" => show_main_window(app),
                "nav:today" => {
                    show_main_window(app);
                    emit_action(app, "desktop:navigate", "/");
                }
                "nav:tasks" => {
                    show_main_window(app);
                    emit_action(app, "desktop:navigate", "/tasks");
                }
                "nav:planner" => {
                    show_main_window(app);
                    emit_action(app, "desktop:navigate", "/planner");
                }
                "nav:schedule" => {
                    show_main_window(app);
                    emit_action(app, "desktop:navigate", "/schedule");
                }
                "nav:focus" => {
                    show_main_window(app);
                    emit_action(app, "desktop:navigate", "/focus");
                }
                "nav:settings" => {
                    show_main_window(app);
                    emit_action(app, "desktop:navigate", "/settings");
                }
                "quick-capture" => {
                    show_main_window(app);
                    emit_action(app, "desktop:quick-capture", "");
                }
                "focus:toggle" => emit_action(app, "desktop:focus-toggle", ""),
                "focus:end" => {
                    show_main_window(app);
                    emit_action(app, "desktop:focus-end", "");
                }
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if matches!(
                    event,
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                ) {
                    show_main_window(tray.app_handle());
                }
            })
            .build(app)?;

        *tray_slot = Some(tray);
        Ok(())
    }

    #[tauri::command]
    pub fn update_desktop_options(
        app: AppHandle,
        state: State<'_, DesktopState>,
        show_tray: bool,
        close_to_tray: bool,
        global_quick_capture: bool,
    ) -> Result<(), String> {
        let show_tray = show_tray || close_to_tray;
        if show_tray {
            create_tray(&app).map_err(|error| format!("System tray is unavailable: {error}"))?;
        }
        if let Some(tray) = state
            .tray
            .lock()
            .map_err(|_| "Tray state is unavailable".to_owned())?
            .as_ref()
        {
            tray.set_visible(show_tray)
                .map_err(|error| format!("System tray could not be updated: {error}"))?;
        }
        state.close_to_tray.store(close_to_tray, Ordering::Release);

        let currently_enabled = state.quick_capture_enabled.load(Ordering::Acquire);
        if global_quick_capture && !currently_enabled {
            use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
            app.global_shortcut()
                .on_shortcut(QUICK_CAPTURE_SHORTCUT, |app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        show_main_window(app);
                        emit_action(app, "desktop:quick-capture", "");
                    }
                })
                .map_err(|error| format!("Global shortcut is unavailable: {error}"))?;
            state.quick_capture_enabled.store(true, Ordering::Release);
        } else if !global_quick_capture && currently_enabled {
            use tauri_plugin_global_shortcut::GlobalShortcutExt;
            app.global_shortcut()
                .unregister(QUICK_CAPTURE_SHORTCUT)
                .map_err(|error| format!("Global shortcut could not be disabled: {error}"))?;
            state.quick_capture_enabled.store(false, Ordering::Release);
        }

        Ok(())
    }

    #[tauri::command]
    pub fn update_tray_focus_state(
        state: State<'_, DesktopState>,
        status: String,
    ) -> Result<(), String> {
        let has_session = status == "running" || status == "paused";
        let label = match status.as_str() {
            "chill" => "Stop Break timer",
            "running" => "Pause focus session",
            "paused" => "Resume focus session",
            _ => "Start focus session",
        };
        if let Some(item) = state
            .focus_action
            .lock()
            .map_err(|_| "Focus menu is unavailable".to_owned())?
            .as_ref()
        {
            item.set_text(label).map_err(|error| error.to_string())?;
        }
        if let Some(item) = state
            .end_focus_action
            .lock()
            .map_err(|_| "Focus menu is unavailable".to_owned())?
            .as_ref()
        {
            item.set_enabled(has_session)
                .map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    pub fn close_window_to_tray(window: &Window, event: &WindowEvent) {
        if let WindowEvent::CloseRequested { api, .. } = event {
            if window.label() == "focus-overlay" {
                api.prevent_close();
                let _ = window.hide();
                return;
            }
            let app = window.app_handle();
            if app
                .state::<DesktopState>()
                .close_to_tray
                .load(Ordering::Acquire)
            {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    }

    #[cfg(test)]
    mod audio_tests {
        use super::*;

        #[test]
        fn every_supported_ambient_sound_generates_valid_stereo_audio() {
            let sounds = [
                "white",
                "pink",
                "brown",
                "binaural_alpha",
                "binaural_theta",
                "binaural_gamma",
                "isochronic_focus",
            ];
            let expected_samples = AMBIENT_SAMPLE_RATE as usize * AMBIENT_BUFFER_SECONDS * 2;

            for sound in sounds {
                let samples = generate_ambient_samples(sound).expect("supported sound");
                assert_eq!(samples.len(), expected_samples, "{sound}");
                assert!(samples.iter().all(|sample| sample.is_finite()), "{sound}");
                assert!(
                    samples.iter().any(|sample| sample.abs() > f32::EPSILON),
                    "{sound}"
                );
                assert!(
                    samples.iter().all(|sample| (-1.0..=1.0).contains(sample)),
                    "{sound}"
                );
            }
        }

        #[test]
        fn binaural_audio_preserves_distinct_left_and_right_channels() {
            let samples = generate_ambient_samples("binaural_alpha").expect("binaural audio");
            assert!(samples.chunks_exact(2).any(|frame| frame[0] != frame[1]));
        }

        #[test]
        fn unknown_ambient_sound_is_rejected() {
            assert!(generate_ambient_samples("not-a-sound").is_err());
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    use tauri::Manager;

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(desktop::DesktopState::default())
        .invoke_handler(tauri::generate_handler![
            google_oauth::google_oauth,
            desktop::update_desktop_options,
            desktop::update_tray_focus_state,
            desktop::show_focus_overlay,
            desktop::replace_break_immersion_alarm,
            desktop::restore_main_window_after_break,
            desktop::set_focus_overlay_pinned,
            desktop::get_focus_overlay_status,
            desktop::hide_focus_overlay,
            desktop::replace_scheduled_notifications,
            desktop::fire_scheduled_notification,
            desktop::start_ambient_sound,
            desktop::stop_ambient_sound,
            desktop::set_ambient_sound_volume
        ])
        .setup(|app| {
            let state = app.state::<desktop::DesktopState>();
            let queue = state.notification_alarms.clone();
            let ready = desktop::start_notification_scheduler(app.handle().clone(), queue);
            state
                .notification_scheduler_ready
                .store(ready, std::sync::atomic::Ordering::Release);
            let break_queue = state.break_alarms.clone();
            if !desktop::start_break_alarm_scheduler(app.handle().clone(), break_queue) {
                eprintln!("[focus] Native break immersion scheduler could not start");
            }
            Ok(())
        })
        .on_window_event(desktop::close_window_to_tray);

    builder
        .run(tauri::generate_context!())
        .expect("Karmyatra desktop runtime failed");
}
