//! Wires the Rust services and commands exposed to the Tauri desktop shell.
//! Keep native capabilities and long-lived desktop owners inside this crate.

#[cfg(desktop)]
mod ambient_audio;
#[cfg(desktop)]
mod google_oauth;
#[cfg(desktop)]
mod desktop_lifecycle;
#[cfg(desktop)]
mod desktop_snapshots;

#[cfg(desktop)]
mod desktop {
    use rodio::{buffer::SamplesBuffer, OutputStream, Sink, Source};
    use std::sync::{
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
        Arc, Mutex,
    };
    use std::{
        collections::HashMap,
        sync::{mpsc, Condvar},
        thread,
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    };

    use tauri::{
        menu::{Menu, MenuItem, PredefinedMenuItem},
        tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
        AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
    };
    use tauri_plugin_notification::NotificationExt;
    use chrono::Timelike;
    use std::{fs, io::Write, path::PathBuf};

    const QUICK_CAPTURE_SHORTCUT: &str = "Ctrl+Alt+Space";
    const AMBIENT_SAMPLE_RATE: u32 = 44_100;
    const AMBIENT_BUFFER_SECONDS: usize = 4;

    /// A finite linear-gain prefix over a repeating source. Keeping the envelope
    /// lazy avoids a second PCM allocation of up to 60 seconds (~10 MiB).
    struct AlarmRamp<S> {
        source: S,
        sample_index: usize,
        sample_count: usize,
    }

    impl<S: Source<Item = f32>> AlarmRamp<S> {
        fn new(source: S, sample_count: usize) -> Self {
            Self { source, sample_index: 0, sample_count }
        }
    }

    impl<S: Source<Item = f32>> Iterator for AlarmRamp<S> {
        type Item = f32;

        fn next(&mut self) -> Option<Self::Item> {
            if self.sample_index >= self.sample_count { return None; }
            let sample = self.source.next()?;
            let gain = 0.15 + 0.85 * self.sample_index as f32 / self.sample_count as f32;
            self.sample_index += 1;
            Some(sample * gain)
        }
    }

    impl<S: Source<Item = f32>> Source for AlarmRamp<S> {
        fn current_frame_len(&self) -> Option<usize> {
            let remaining = self.sample_count.saturating_sub(self.sample_index);
            Some(self.source.current_frame_len().map_or(remaining, |length| length.min(remaining)))
        }

        fn channels(&self) -> u16 { self.source.channels() }
        fn sample_rate(&self) -> u32 { self.source.sample_rate() }
        fn total_duration(&self) -> Option<Duration> {
            Some(Duration::from_secs_f64(
                self.sample_count as f64 / self.sample_rate() as f64 / self.channels() as f64,
            ))
        }
    }

    const FOCUS_OVERLAY_WIDTH: f64 = 296.0;
    const FOCUS_OVERLAY_COLLAPSED_HEIGHT: f64 = 56.0;
    const FOCUS_OVERLAY_EXPANDED_HEIGHT: f64 = 264.0;

    fn is_linux_wayland() -> bool {
        #[cfg(target_os = "linux")]
        {
            std::env::var_os("WAYLAND_DISPLAY").is_some()
        }
        #[cfg(not(target_os = "linux"))]
        {
            false
        }
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct FocusOverlayStatus {
        pinned: bool,
        visible_on_all_workspaces: bool,
        is_wayland: bool,
        always_on_top_supported: bool,
        position_supported: bool,
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct FocusOverlayExpandStatus {
        expanded: bool,
        direction: &'static str,
    }

    fn focus_overlay_status(window: &tauri::WebviewWindow) -> FocusOverlayStatus {
        let is_wayland = is_linux_wayland();
        let pinned = if is_wayland {
            false
        } else {
            window.is_always_on_top().unwrap_or(false)
        };
        #[cfg(target_os = "linux")]
        let visible_on_all_workspaces = !is_wayland;
        #[cfg(target_os = "macos")]
        let visible_on_all_workspaces = true;
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        let visible_on_all_workspaces = false;
        FocusOverlayStatus {
            pinned,
            visible_on_all_workspaces,
            is_wayland,
            always_on_top_supported: !is_wayland,
            position_supported: !is_wayland,
        }
    }

    #[tauri::command]
    pub async fn show_focus_overlay(
        app: AppHandle,
        state: State<'_, DesktopState>,
    ) -> Result<FocusOverlayStatus, String> {
        if let Ok(mut dir) = state.focus_overlay_expanded_up.lock() {
            *dir = None;
        }
        let window = if let Some(window) = app.get_webview_window("focus-overlay") {
            let _ = window.set_size(tauri::LogicalSize::new(
                FOCUS_OVERLAY_WIDTH,
                FOCUS_OVERLAY_COLLAPSED_HEIGHT,
            ));
            window
        } else {
            let mut builder = WebviewWindowBuilder::new(
                &app,
                "focus-overlay",
                WebviewUrl::App("focus-overlay.html".into()),
            )
            .title("karmyatra. Focus")
            .inner_size(FOCUS_OVERLAY_WIDTH, FOCUS_OVERLAY_COLLAPSED_HEIGHT)
            .min_inner_size(FOCUS_OVERLAY_WIDTH, FOCUS_OVERLAY_COLLAPSED_HEIGHT)
            .max_inner_size(FOCUS_OVERLAY_WIDTH, FOCUS_OVERLAY_EXPANDED_HEIGHT)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .focused(false);
            let is_wayland = is_linux_wayland();
            if !is_wayland {
                if let Some((x, y)) = crate::desktop_lifecycle::get_saved_focus_overlay_position(&app) {
                    builder = builder.position(x, y);
                } else {
                    let monitor = app
                        .get_webview_window("main")
                        .and_then(|main| main.current_monitor().ok().flatten())
                        .or_else(|| app.primary_monitor().ok().flatten());
                    if let Some(monitor) = monitor {
                        let scale = monitor.scale_factor();
                        let position = monitor.position();
                        let size = monitor.size();
                        let x = position.x as f64 / scale + size.width as f64 / scale - FOCUS_OVERLAY_WIDTH - 24.0;
                        let y = position.y as f64 / scale + size.height as f64 / scale - FOCUS_OVERLAY_COLLAPSED_HEIGHT - 48.0;
                        builder = builder.position(x, y);
                    } else {
                        builder = builder.center();
                    }
                }
            }
            builder
                .build()
                .map_err(|error| format!("The desktop focus pill could not be created: {error}"))?
        };

        window
            .show()
            .map_err(|error| format!("The desktop focus pill could not be shown: {error}"))?;
        if !is_linux_wayland() {
            let _ = window.set_always_on_top(true);
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            let _ = window.set_visible_on_all_workspaces(true);
        }
        Ok(focus_overlay_status(&window))
    }

    #[tauri::command]
    pub fn set_focus_overlay_expanded(
        app: AppHandle,
        state: State<'_, DesktopState>,
        expanded: bool,
    ) -> Result<FocusOverlayExpandStatus, String> {
        let window = app
            .get_webview_window("focus-overlay")
            .ok_or_else(|| "The desktop focus pill is not open.".to_owned())?;
        let mut dir_lock = state
            .focus_overlay_expanded_up
            .lock()
            .map_err(|_| "Focus overlay state is unavailable.".to_owned())?;

        let is_wayland = is_linux_wayland();
        let delta = FOCUS_OVERLAY_EXPANDED_HEIGHT - FOCUS_OVERLAY_COLLAPSED_HEIGHT;
        if expanded {
            if let Some(was_up) = *dir_lock {
                return Ok(FocusOverlayExpandStatus {
                    expanded: true,
                    direction: if was_up { "up" } else { "down" },
                });
            }
            if is_wayland {
                // Wayland compositors govern window placement; avoid client-side position jumps.
                let _ = window.set_size(tauri::LogicalSize::new(
                    FOCUS_OVERLAY_WIDTH,
                    FOCUS_OVERLAY_EXPANDED_HEIGHT,
                ));
                *dir_lock = Some(false);
                return Ok(FocusOverlayExpandStatus {
                    expanded: true,
                    direction: "down",
                });
            }
            let scale = window.scale_factor().unwrap_or(1.0);
            let pos = window.outer_position().ok();
            let x = pos.map_or(0.0, |p| p.x as f64 / scale);
            let y = pos.map_or(0.0, |p| p.y as f64 / scale);
            let monitor_top = window
                .current_monitor()
                .ok()
                .flatten()
                .or_else(|| app.primary_monitor().ok().flatten())
                .map_or(0.0, |m| m.position().y as f64 / m.scale_factor());
            let expand_up = pos.is_some() && (y - monitor_top) >= (delta + 12.0);
            if expand_up {
                let _ = window.set_position(tauri::LogicalPosition::new(x, (y - delta).max(monitor_top)));
            }
            let _ = window.set_size(tauri::LogicalSize::new(
                FOCUS_OVERLAY_WIDTH,
                FOCUS_OVERLAY_EXPANDED_HEIGHT,
            ));
            *dir_lock = Some(expand_up);
            Ok(FocusOverlayExpandStatus {
                expanded: true,
                direction: if expand_up { "up" } else { "down" },
            })
        } else {
            let was_up = dir_lock.take().unwrap_or(false);
            let _ = window.set_size(tauri::LogicalSize::new(
                FOCUS_OVERLAY_WIDTH,
                FOCUS_OVERLAY_COLLAPSED_HEIGHT,
            ));
            if was_up && !is_wayland {
                if let Ok(pos) = window.outer_position() {
                    let scale = window.scale_factor().unwrap_or(1.0);
                    let x = pos.x as f64 / scale;
                    let y = pos.y as f64 / scale + delta;
                    let _ = window.set_position(tauri::LogicalPosition::new(x, y));
                }
            }
            Ok(FocusOverlayExpandStatus {
                expanded: false,
                direction: if was_up { "up" } else { "down" },
            })
        }
    }

    #[tauri::command]
    pub fn open_focus_workspace_from_overlay(app: AppHandle, route: Option<String>) -> Result<(), String> {
        crate::desktop_lifecycle::open_main(&app);
        let target = route.unwrap_or_else(|| "/focus".to_owned());
        let _ = app.emit_to("main", "desktop:navigate", target);
        Ok(())
    }

    pub(crate) fn focus_overlay_expanded_y_offset(app: &AppHandle) -> f64 {
        let Some(state) = app.try_state::<DesktopState>() else {
            return 0.0;
        };
        let was_up = state
            .focus_overlay_expanded_up
            .lock()
            .ok()
            .and_then(|mut guard| guard.take())
            .unwrap_or(false);
        if was_up {
            FOCUS_OVERLAY_EXPANDED_HEIGHT - FOCUS_OVERLAY_COLLAPSED_HEIGHT
        } else {
            0.0
        }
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
    pub fn hide_focus_overlay(
        app: AppHandle,
        state: State<'_, DesktopState>,
    ) -> Result<(), String> {
        let was_up = state
            .focus_overlay_expanded_up
            .lock()
            .ok()
            .and_then(|mut guard| guard.take())
            .unwrap_or(false);
        if let Some(window) = app.get_webview_window("focus-overlay") {
            if let Ok(pos) = window.outer_position() {
                let scale = window.scale_factor().unwrap_or(1.0);
                let delta = if was_up {
                    FOCUS_OVERLAY_EXPANDED_HEIGHT - FOCUS_OVERLAY_COLLAPSED_HEIGHT
                } else {
                    0.0
                };
                crate::desktop_lifecycle::save_focus_overlay_position(
                    &app,
                    (pos.x as f64 / scale, pos.y as f64 / scale + delta),
                );
            }
            let _ = window.destroy();
        }
        Ok(())
    }

    #[derive(serde::Deserialize)]
    pub struct AmbientLayer { sound: String, gain: f32 }

    fn sound_seed(id: &str) -> u32 {
        let mut hash: u32 = 2166136261;
        for byte in id.as_bytes() {
            hash ^= *byte as u32;
            hash = hash.wrapping_mul(16777619);
        }
        hash % 997
    }

    /// One-pole gain smoothing plus subtle prime-ratio organic LFO breathing,
    /// stereo drift, and warmth filtering on the audio thread (zero allocations).
    struct SmoothAmbient<S> {
        source: S,
        target: Arc<AtomicU32>,
        current: f32,
        coefficient: f32,
        channels: u16,
        channel_idx: u16,
        phase_amp: f32,
        phase_pan: f32,
        phase_filt: f32,
        inc_amp: f32,
        inc_pan: f32,
        inc_filt: f32,
        lp_l: f32,
        lp_r: f32,
        frame_amp: f32,
        frame_pan: f32,
        frame_alpha: f32,
    }
    impl<S: Source<Item = f32>> SmoothAmbient<S> {
        fn new(source: S, target: Arc<AtomicU32>, id: &str) -> Self {
            let sr = source.sample_rate().max(1) as f32;
            let ch = source.channels().max(1);
            let coefficient = 1.0 - (-1.0 / (0.24 * sr * ch as f32)).exp();
            let seed = sound_seed(id);
            let scale = 1.0 + (seed % 17) as f32 * 0.025;
            let tau = std::f32::consts::TAU;
            Self {
                source,
                target,
                current: 0.0,
                coefficient,
                channels: ch,
                channel_idx: 0,
                phase_amp: (seed as f32 * 0.37) % tau,
                phase_pan: (seed as f32 * 0.61) % tau,
                phase_filt: (seed as f32 * 0.89) % tau,
                inc_amp: tau * (0.067 * scale) / sr,
                inc_pan: tau * (0.031 * scale) / sr,
                inc_filt: tau * (0.043 * scale) / sr,
                lp_l: 0.0,
                lp_r: 0.0,
                frame_amp: 1.0,
                frame_pan: 0.0,
                frame_alpha: 0.72,
            }
        }
    }
    impl<S: Source<Item = f32>> Iterator for SmoothAmbient<S> {
        type Item = f32;
        fn next(&mut self) -> Option<f32> {
            let sample = self.source.next()?;
            let tau = std::f32::consts::TAU;
            if self.channel_idx == 0 {
                self.phase_amp += self.inc_amp;
                if self.phase_amp >= tau { self.phase_amp -= tau; }
                self.phase_pan += self.inc_pan;
                if self.phase_pan >= tau { self.phase_pan -= tau; }
                self.phase_filt += self.inc_filt;
                if self.phase_filt >= tau { self.phase_filt -= tau; }

                self.frame_amp = 0.94 + 0.06 * self.phase_amp.sin();
                self.frame_pan = if self.channels >= 2 { 0.12 * self.phase_pan.sin() } else { 0.0 };
                self.frame_alpha = 0.72 + 0.16 * self.phase_filt.sin();
            }

            let is_right = self.channels >= 2 && self.channel_idx == 1;
            let lp = if is_right { &mut self.lp_r } else { &mut self.lp_l };
            *lp += (sample - *lp) * self.frame_alpha;
            let spatial = if is_right { 1.0 + self.frame_pan } else { 1.0 - self.frame_pan };

            self.channel_idx += 1;
            if self.channel_idx >= self.channels { self.channel_idx = 0; }

            self.current += (f32::from_bits(self.target.load(Ordering::Relaxed)) - self.current) * self.coefficient;
            Some((*lp) * self.frame_amp * spatial * self.current)
        }
    }
    impl<S: Source<Item = f32>> Source for SmoothAmbient<S> {
        fn current_frame_len(&self) -> Option<usize> { self.source.current_frame_len() }
        fn channels(&self) -> u16 { self.source.channels() }
        fn sample_rate(&self) -> u32 { self.source.sample_rate() }
        fn total_duration(&self) -> Option<Duration> { self.source.total_duration() }
    }

    /// Desktop ambient playback lives outside the embedded WebView. This avoids
    /// WebView autoplay and suspension behavior while keeping audio offline.
    pub(super) struct NativeAudioEngine {
        stream: Option<OutputStream>,
        ambient_handle: Option<rodio::OutputStreamHandle>,
        ambient_sinks: HashMap<String, (Sink, Arc<AtomicU32>, f32)>,
        fading_sinks: Vec<(Sink, Arc<AtomicU32>, Instant)>,
        stream_release_at: Option<Instant>,
        ambient_volume: f32,
        alarm_stream: Option<OutputStream>,
        alarm_sink: Option<Sink>,
        alarm_cleanup_at: Option<Instant>,
        preview: bool,
        looping: bool,
    }

    impl Default for NativeAudioEngine {
        fn default() -> Self {
            Self {
                stream: None,
                ambient_handle: None,
                ambient_sinks: HashMap::new(),
                fading_sinks: Vec::new(),
                stream_release_at: None,
                ambient_volume: 0.5,
                alarm_stream: None,
                alarm_sink: None, preview: false, looping: false,
                alarm_cleanup_at: None,
            }
        }
    }

    impl NativeAudioEngine {
        fn stop_alarm(&mut self) {
            if let Some(sink) = self.alarm_sink.take() {
                sink.stop();
            }
            self.alarm_stream = None;
            self.alarm_cleanup_at = None;
            self.preview = false;
            self.looping = false;
        }

        fn release_finished_alarm(&mut self) {
            if self.alarm_cleanup_at.is_some_and(|deadline| deadline <= Instant::now()) {
                if self.alarm_sink.as_ref().is_none_or(|sink| sink.empty()) {
                    self.stop_alarm();
                } else {
                    // Device startup or an output interruption may delay completion.
                    // Keep the stream alive until the sink actually finishes.
                    self.alarm_cleanup_at = Some(Instant::now() + Duration::from_millis(250));
                }
            }
        }

        fn release_finished_ambient(&mut self) {
            let now = Instant::now();
            self.fading_sinks.retain(|(sink, _, deadline)| {
                if *deadline <= now {
                    sink.stop();
                    false
                } else {
                    true
                }
            });
            if self.ambient_sinks.is_empty()
                && self.fading_sinks.is_empty()
                && self.stream_release_at.is_some_and(|deadline| deadline <= now)
            {
                self.ambient_handle = None;
                self.stream = None;
                self.stream_release_at = None;
            }
        }

        fn next_ambient_cleanup_at(&self) -> Option<Instant> {
            let earliest_fade = self.fading_sinks.iter().map(|(_, _, d)| *d).min();
            match (earliest_fade, self.stream_release_at) {
                (Some(a), Some(b)) => Some(a.min(b)),
                (a, b) => a.or(b),
            }
        }

        fn force_stop(&mut self) {
            for (_, (sink, _, _)) in self.ambient_sinks.drain() { sink.stop(); }
            for (sink, _, _) in self.fading_sinks.drain(..) { sink.stop(); }
            self.ambient_handle = None;
            self.stream = None;
            self.stream_release_at = None;
        }

        fn stop(&mut self) {
            if self.ambient_sinks.is_empty() && self.fading_sinks.is_empty() {
                self.ambient_handle = None;
                self.stream = None;
                self.stream_release_at = None;
                return;
            }
            let now = Instant::now();
            let deadline = now + Duration::from_millis(760);
            for (_, (sink, target, _)) in self.ambient_sinks.drain() {
                target.store(0.0f32.to_bits(), Ordering::Relaxed);
                self.fading_sinks.push((sink, target, deadline));
            }
            self.stream_release_at = Some(now + Duration::from_millis(820));
        }

        fn start(&mut self, layers: Vec<AmbientLayer>, volume: f32) -> Result<(), String> {
            let mut wanted = HashMap::new();
            for layer in layers {
                if layer.sound == "none" { continue; }
                if !["white", "pink", "brown", "rain", "ocean", "summer_night", "birds", "stream", "fireplace", "storm"].contains(&layer.sound.as_str()) {
                    return Err(format!("Unsupported ambient sound: {}", layer.sound));
                }
                wanted.insert(layer.sound, if layer.gain.is_finite() { layer.gain.clamp(0.0, 1.0) } else { 0.0 });
            }
            if wanted.is_empty() { self.stop(); return Ok(()); }
            self.stream_release_at = None;
            let divisor = wanted.values().copied().sum::<f32>().max(1.0);
            let fade_deadline = Instant::now() + Duration::from_millis(950);
            let removed: Vec<String> = self.ambient_sinks.keys().filter(|id| !wanted.contains_key(*id)).cloned().collect();
            for id in removed {
                if let Some((sink, target, _)) = self.ambient_sinks.remove(&id) {
                    target.store(0.0f32.to_bits(), Ordering::Relaxed);
                    self.fading_sinks.push((sink, target, fade_deadline));
                }
            }
            // All ambient layers share one output stream; layer changes retain
            // existing sinks/cursors. The alert stream remains independent.
            if self.stream.is_none() {
                let (stream, handle) = OutputStream::try_default().map_err(|error| format!("No desktop audio output is available: {error}"))?;
                self.stream = Some(stream);
                self.open_ambient_layers(wanted, divisor, volume, &handle)?;
            } else {
                // rodio's stream handle can be retained without opening another device.
                let handle = self.ambient_handle.as_ref().ok_or("Missing ambient output")?.clone();
                self.open_ambient_layers(wanted, divisor, volume, &handle)?;
            }
            Ok(())
        }

        /// A decoder or output backend can panic even when its API returns
        /// an error. Keep that failure inside the audio worker and clear any
        /// sinks that were opened before the panic.
        fn start_with_recovery(&mut self, layers: Vec<AmbientLayer>, volume: f32) -> Result<(), String> {
            let result = recover_ambient_start(|| self.start(layers, volume));
            if result.is_err() {
                // Cleanup can also call into the audio backend, so keep it inside the recovery boundary.
                if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.force_stop())).is_err() {
                    eprintln!("[desktop audio] Ambient playback cleanup also panicked; releasing the worker state.");
                    let sinks = std::mem::take(&mut self.ambient_sinks);
                    let fading_sinks = std::mem::take(&mut self.fading_sinks);
                    let handle = self.ambient_handle.take();
                    let stream = self.stream.take();
                    self.stream_release_at = None;
                    if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| drop((sinks, fading_sinks, handle, stream)))).is_err() {
                        eprintln!("[desktop audio] Ambient audio resources could not be dropped cleanly.");
                    }
                }
            }
            result
        }

        fn open_ambient_layers(&mut self, wanted: HashMap<String, f32>, divisor: f32, volume: f32, handle: &rodio::OutputStreamHandle) -> Result<(), String> {
            self.ambient_handle = Some(handle.clone());
            self.ambient_volume = if volume.is_finite() { volume.clamp(0.0, 1.0) } else { 0.0 };
            for (id, gain) in wanted {
                let level = gain / divisor;
                if let Some((_, target, previous)) = self.ambient_sinks.get_mut(&id) {
                    *previous = level;
                    target.store((level * self.ambient_volume).to_bits(), Ordering::Relaxed);
                    continue;
                }
                let sink = Sink::try_new(handle).map_err(|error| format!("Desktop audio output could not be opened: {error}"))?;
                let target = Arc::new(AtomicU32::new((level * self.ambient_volume).to_bits()));
                if let Some(source) = crate::ambient_audio::embedded_loop(&id) {
                    sink.append(SmoothAmbient::new(source?, target.clone(), &id));
                } else {
                    sink.append(SmoothAmbient::new(SamplesBuffer::new(2, AMBIENT_SAMPLE_RATE, generate_ambient_samples(&id)?).repeat_infinite(), target.clone(), &id));
                }
                sink.play();
                self.ambient_sinks.insert(id, (sink, target, level));
            }
            Ok(())
        }

        fn set_volume(&mut self, volume: f32) {
            self.ambient_volume = if volume.is_finite() { volume.clamp(0.0, 1.0) } else { 0.0 };
            for (_, target, level) in self.ambient_sinks.values() {
                target.store((level * self.ambient_volume).to_bits(), Ordering::Relaxed);
            }
        }

        fn play_alarm_chime(
            &mut self,
            preset: &str,
            volume: f32,
            repeat_count: u8,
            continuous: bool,
            ramp_seconds: u32,
            preview: bool,
            fence: Option<(&AtomicU64, u64)>,
        ) -> Result<(), String> {
            if volume <= 0.0 {
                return Ok(());
            }
            if self.alarm_sink.as_ref().is_some_and(|sink| !sink.empty()) && !self.preview {
                if preview { return Err("An alert is already playing".into()); }
                if self.looping || !continuous { return Ok(()); }
            }
            let is_alarm_ringtone = alarm_ringtone_pattern(preset).is_some();
            let mut samples = generate_chime_samples(preset, if is_alarm_ringtone { 1 } else { repeat_count.clamp(1, 5) });
            if continuous && !is_alarm_ringtone { samples.resize(samples.len() + AMBIENT_SAMPLE_RATE as usize / 2, 0.0); }
            let playback_duration = Duration::from_secs_f64(samples.len() as f64 / AMBIENT_SAMPLE_RATE as f64);
            self.stop_alarm();
            let (stream, stream_handle) = OutputStream::try_default()
                .map_err(|error| format!("No desktop audio output is available: {error}"))?;
            let sink = Sink::try_new(&stream_handle)
                .map_err(|error| format!("Desktop alarm audio could not be opened: {error}"))?;
            sink.pause();
            sink.set_volume(volume.clamp(0.0, 1.0));
            let source = SamplesBuffer::new(1, AMBIENT_SAMPLE_RATE, samples);
            if continuous {
                let source = source.repeat_infinite();
                if ramp_seconds > 0 {
                    let length = ramp_seconds as usize * AMBIENT_SAMPLE_RATE as usize;
                    // Both cursors share the buffered repeating PCM. The prefix
                    // retains the original gain curve, then the loop restarts.
                    sink.append(AlarmRamp::new(source.clone(), length));
                }
                sink.append(source);
            } else {
                sink.append(source);
            }
            if fence.is_some_and(|(current, expected)| current.load(Ordering::Acquire) != expected) { sink.stop(); return Err("Alarm start was cancelled".into()); }
            sink.play();
            self.preview = preview;
            self.looping = continuous;
            // One-shot streams otherwise retain the device and its mixing thread
            // forever while the worker blocks waiting for another command.
            self.alarm_cleanup_at = (!continuous).then(|| Instant::now() + playback_duration + Duration::from_millis(100));
            self.alarm_stream = Some(stream);
            self.alarm_sink = Some(sink);
            Ok(())
        }
    }

    /// Release builds must unwind here so a panic in playback does not abort
    /// the whole Tauri process before the audio worker can recover.
    fn recover_ambient_start<T>(start: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(start)).unwrap_or_else(|panic| {
            let reason = panic.downcast_ref::<&str>().copied()
                .or_else(|| panic.downcast_ref::<String>().map(String::as_str))
                .unwrap_or("unknown audio backend panic");
            eprintln!("[desktop audio] Ambient playback panic recovered: {reason}");
            Err("Ambient playback stopped after an internal audio error. Try Play again.".to_owned())
        })
    }

    enum NativeAudioCommand {
        Start {
            layers: Vec<AmbientLayer>,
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
        Preview { preset: String, volume: f32, reply: mpsc::SyncSender<Result<(), String>> },
        StopPreview,
        StopAlarm { reply: mpsc::SyncSender<Result<(), String>> },
        PlayAlarmChime {
            generation: u64,
            continuous: bool,
            ramp_seconds: u32,
            preset: String,
            volume: f32,
            repeat_count: u8,
            reply: mpsc::SyncSender<Result<(), String>>,
        },
    }

    /// `OutputStream` is deliberately thread-bound on some platforms. This
    /// controller gives Tauri a Send + Sync handle while one dedicated worker
    /// owns the stream for the duration of playback. The worker is created
    /// lazily because an idle desktop app does not need an audio thread.
    pub(super) struct NativeAudioController {
        sender: Mutex<Option<mpsc::Sender<NativeAudioCommand>>>,
        generation: Arc<AtomicU64>,
    }

    impl Default for NativeAudioController {
        fn default() -> Self {
            Self {
                sender: Mutex::new(None),
                generation: Arc::new(AtomicU64::new(0)),
            }
        }
    }

    impl NativeAudioController {
        fn ensure_sender(&self) -> Result<mpsc::Sender<NativeAudioCommand>, String> {
            let mut slot = self.sender.lock().map_err(|_| "Desktop audio worker state is unavailable".to_owned())?;
            if let Some(sender) = slot.as_ref() {
                return Ok(sender.clone());
            }
            let (sender, receiver) = mpsc::channel::<NativeAudioCommand>();
            let worker_generation = self.generation.clone();
            thread::Builder::new()
                .name("karmyatra-ambient-audio".into())
                .spawn(move || {
                    let mut engine = NativeAudioEngine::default();
                    loop {
                        engine.release_finished_alarm();
                        engine.release_finished_ambient();
                        let next_cleanup = match (engine.alarm_cleanup_at, engine.next_ambient_cleanup_at()) {
                            (Some(a), Some(b)) => Some(a.min(b)),
                            (a, b) => a.or(b),
                        };
                        let command = if let Some(deadline) = next_cleanup {
                            match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                                Ok(command) => command,
                                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                            }
                        } else {
                            match receiver.recv() {
                                Ok(command) => command,
                                Err(_) => break,
                            }
                        };
                        match command {
                            NativeAudioCommand::Start { layers, volume, reply } => {
                                let result = engine.start_with_recovery(layers, volume);
                                let _ = reply.send(result);
                            }
                            NativeAudioCommand::Stop { reply } => {
                                engine.stop();
                                let _ = reply.send(Ok(()));
                            }
                            NativeAudioCommand::SetVolume { volume, reply } => {
                                engine.set_volume(volume);
                                let _ = reply.send(Ok(()));
                            }
                            NativeAudioCommand::Preview { preset, volume, reply } => {
                                let _ = reply.send(engine.play_alarm_chime(&preset, volume, 1, false, 0, true, None));
                            }
                            NativeAudioCommand::StopPreview => {
                                if engine.preview { engine.stop_alarm(); }
                            }
                            NativeAudioCommand::StopAlarm { reply } => {
                                engine.stop_alarm();
                                let _ = reply.send(Ok(()));
                            }
                            NativeAudioCommand::PlayAlarmChime {
                                generation,
                                continuous,
                                ramp_seconds,
                                preset,
                                volume,
                                repeat_count,
                                reply,
                            } => {
                                if generation != worker_generation.load(Ordering::Acquire) {
                                    let _ = reply.send(Err("Alarm start was cancelled".into()));
                                    continue;
                                }
                                let _ = reply.send(engine.play_alarm_chime(
                                    &preset,
                                    volume,
                                    repeat_count,
                                    continuous,
                                    ramp_seconds,
                                    false,
                                    Some((&worker_generation, generation)),
                                ));
                            }
                        }
                    }
                    engine.force_stop();
                })
                .map_err(|error| format!("Desktop audio worker could not start: {error}"))?;
            *slot = Some(sender.clone());
            Ok(sender)
        }

        fn request(&self, command: NativeAudioCommand) -> Result<(), String> {
            self.ensure_sender()?
                .send(command)
                .map_err(|_| "Desktop audio worker is unavailable".to_owned())
        }

        fn start(&self, layers: Vec<AmbientLayer>, volume: f32) -> Result<(), String> {
            let (reply, response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::Start {
                layers,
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
            continuous: bool,
            ramp_seconds: u32,
            generation: u64,
        ) -> Result<(), String> {
            let (reply, response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::PlayAlarmChime {
                generation,
                continuous,
                ramp_seconds,
                preset,
                volume,
                repeat_count,
                reply,
            })?;
            response
                .recv_timeout(Duration::from_secs(2))
                .map_err(|_| "Desktop audio worker did not respond".to_owned())?
        }
        fn invalidate(&self) { self.generation.fetch_add(1, Ordering::AcqRel); }
        fn stop_alarm(&self) -> Result<(), String> {
            let (reply, _response) = mpsc::sync_channel(1);
            self.request(NativeAudioCommand::StopAlarm { reply })
        }
    }

    struct AlarmNote {
        offset: f32,
        duration: f32,
        freq: f32,
        overtone_ratio: Option<f32>,
        triangle: bool,
        gain: f32,
    }

    const SUNRISE_ARPEGGIO_NOTES: &[AlarmNote] = &[
        AlarmNote { offset: 0.0, duration: 0.55, freq: 523.25, overtone_ratio: Some(2.0), triangle: false, gain: 0.25 },
        AlarmNote { offset: 0.22, duration: 0.55, freq: 659.25, overtone_ratio: Some(2.0), triangle: false, gain: 0.25 },
        AlarmNote { offset: 0.44, duration: 0.60, freq: 783.99, overtone_ratio: Some(2.0), triangle: false, gain: 0.27 },
        AlarmNote { offset: 0.66, duration: 0.80, freq: 987.77, overtone_ratio: Some(2.0), triangle: false, gain: 0.28 },
        AlarmNote { offset: 0.90, duration: 0.95, freq: 1046.50, overtone_ratio: None, triangle: false, gain: 0.24 },
    ];
    const CLASSIC_RADAR_NOTES: &[AlarmNote] = &[
        AlarmNote { offset: 0.0, duration: 0.16, freq: 1046.50, overtone_ratio: Some(1.5), triangle: true, gain: 0.30 },
        AlarmNote { offset: 0.20, duration: 0.16, freq: 1046.50, overtone_ratio: Some(1.5), triangle: true, gain: 0.30 },
        AlarmNote { offset: 0.40, duration: 0.22, freq: 1046.50, overtone_ratio: Some(1.5), triangle: true, gain: 0.32 },
        AlarmNote { offset: 0.88, duration: 0.16, freq: 1046.50, overtone_ratio: Some(1.5), triangle: true, gain: 0.28 },
        AlarmNote { offset: 1.08, duration: 0.24, freq: 1046.50, overtone_ratio: Some(1.5), triangle: true, gain: 0.30 },
    ];
    const BEACON_CHIME_NOTES: &[AlarmNote] = &[
        AlarmNote { offset: 0.0, duration: 0.34, freq: 880.00, overtone_ratio: Some(2.0), triangle: false, gain: 0.27 },
        AlarmNote { offset: 0.38, duration: 0.34, freq: 659.25, overtone_ratio: Some(2.0), triangle: false, gain: 0.25 },
        AlarmNote { offset: 0.78, duration: 0.34, freq: 880.00, overtone_ratio: Some(2.0), triangle: false, gain: 0.27 },
        AlarmNote { offset: 1.16, duration: 0.44, freq: 659.25, overtone_ratio: Some(2.0), triangle: false, gain: 0.25 },
    ];
    const DIGITAL_ALARM_NOTES: &[AlarmNote] = &[
        AlarmNote { offset: 0.0, duration: 0.10, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.15, duration: 0.10, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.30, duration: 0.10, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.45, duration: 0.12, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.30 },
        AlarmNote { offset: 0.92, duration: 0.10, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.26 },
        AlarmNote { offset: 1.07, duration: 0.10, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.26 },
        AlarmNote { offset: 1.22, duration: 0.10, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.26 },
        AlarmNote { offset: 1.37, duration: 0.14, freq: 1318.51, overtone_ratio: None, triangle: true, gain: 0.28 },
    ];
    const MARIMBA_WAKE_NOTES: &[AlarmNote] = &[
        AlarmNote { offset: 0.0, duration: 0.38, freq: 587.33, overtone_ratio: Some(3.98), triangle: false, gain: 0.27 },
        AlarmNote { offset: 0.18, duration: 0.38, freq: 739.99, overtone_ratio: Some(3.98), triangle: false, gain: 0.27 },
        AlarmNote { offset: 0.36, duration: 0.42, freq: 880.00, overtone_ratio: Some(3.98), triangle: false, gain: 0.29 },
        AlarmNote { offset: 0.56, duration: 0.52, freq: 1174.66, overtone_ratio: Some(2.0), triangle: false, gain: 0.30 },
        AlarmNote { offset: 0.84, duration: 0.62, freq: 880.00, overtone_ratio: Some(2.0), triangle: false, gain: 0.26 },
    ];
    const URGENT_SIREN_NOTES: &[AlarmNote] = &[
        AlarmNote { offset: 0.0, duration: 0.17, freq: 987.77, overtone_ratio: Some(2.4), triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.13, duration: 0.17, freq: 830.61, overtone_ratio: Some(2.4), triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.26, duration: 0.17, freq: 987.77, overtone_ratio: Some(2.4), triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.39, duration: 0.17, freq: 830.61, overtone_ratio: Some(2.4), triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.52, duration: 0.17, freq: 987.77, overtone_ratio: Some(2.4), triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.65, duration: 0.17, freq: 830.61, overtone_ratio: Some(2.4), triangle: true, gain: 0.28 },
        AlarmNote { offset: 0.82, duration: 0.52, freq: 987.77, overtone_ratio: Some(2.0), triangle: false, gain: 0.26 },
    ];

    fn alarm_ringtone_pattern(preset: &str) -> Option<(f32, &'static [AlarmNote])> {
        match preset {
            "sunrise_arpeggio" => Some((2.40, SUNRISE_ARPEGGIO_NOTES)),
            "classic_radar" => Some((2.00, CLASSIC_RADAR_NOTES)),
            "beacon_chime" => Some((2.20, BEACON_CHIME_NOTES)),
            "digital_alarm" => Some((1.90, DIGITAL_ALARM_NOTES)),
            "marimba_wake" => Some((2.30, MARIMBA_WAKE_NOTES)),
            "urgent_siren" => Some((2.10, URGENT_SIREN_NOTES)),
            _ => None,
        }
    }

    fn triangle_wave(phase_turns: f32) -> f32 {
        let t = phase_turns.fract();
        4.0 * (t - 0.5).abs() - 1.0
    }

    fn generate_chime_samples(preset: &str, repeat_count: u8) -> Vec<f32> {
        if let Some((loop_seconds, notes)) = alarm_ringtone_pattern(preset) {
            let sample_count = (loop_seconds * AMBIENT_SAMPLE_RATE as f32).ceil() as usize;
            let mut samples = Vec::with_capacity(sample_count);
            for frame in 0..sample_count {
                let time = frame as f32 / AMBIENT_SAMPLE_RATE as f32;
                let mut value = 0.0_f32;
                for note in notes {
                    let local_time = time - note.offset;
                    if local_time < 0.0 || local_time > note.duration {
                        continue;
                    }
                    let attack = 0.012_f32.min(note.duration * 0.25);
                    let env = if local_time < attack {
                        local_time / attack.max(1e-4)
                    } else {
                        (-5.2 * (local_time - attack) / (note.duration - attack).max(1e-4)).exp()
                    };
                    let fundamental = if note.triangle {
                        triangle_wave(note.freq * local_time)
                    } else {
                        (std::f32::consts::TAU * note.freq * local_time).sin()
                    };
                    value += fundamental * env * note.gain * 0.85;
                    if let Some(ratio) = note.overtone_ratio {
                        let overtone_dur = note.duration * 0.8;
                        if local_time <= overtone_dur {
                            let overtone = (std::f32::consts::TAU * (note.freq * ratio) * local_time).sin();
                            value += overtone * env * note.gain * 0.28;
                        }
                    }
                }
                samples.push(value.clamp(-1.0, 1.0));
            }
            return samples;
        }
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

    /// Precomputes the three procedural noise sources once per new layer.
    /// Nature sources instead read the shared embedded stereo PCM directly.
    fn generate_ambient_samples(sound_type: &str) -> Result<Vec<f32>, String> {
        let frame_count = AMBIENT_SAMPLE_RATE as usize * AMBIENT_BUFFER_SECONDS;
        let mut samples = Vec::with_capacity(frame_count * 2);
        let mut random_state = 0xA3C5_9AC3_u32;
        let mut pink = [0.0_f32; 7];
        let mut brown = 0.0_f32;

        for _ in 0..frame_count {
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
                _ => return Err(format!("Unsupported ambient sound: {sound_type}")),
            };
            samples.push(left.clamp(-1.0, 1.0));
            samples.push(right.clamp(-1.0, 1.0));
        }
        Ok(samples)
    }

    #[derive(Clone, serde::Serialize, serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct QuietHours { start: String, end: String }
    #[derive(Clone, serde::Serialize, serde::Deserialize)]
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
        #[serde(default)] sound_mode: Option<String>,
        #[serde(default)] ramp_seconds: u32,
        #[serde(default)] expires_at: Option<u64>,
        #[serde(default)] attention: bool,
        #[serde(default)] fullscreen: bool,
        #[serde(default)] category: String,
        #[serde(default)] private_banner: bool,
        #[serde(default)] quiet_hours: Option<QuietHours>,
        #[serde(default)] paused: bool,
        #[serde(default)] parent_id: Option<String>,
        #[serde(default)] remote_timer: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        timer_context: Option<crate::desktop_lifecycle::TimerAlertContext>,
    }

    #[derive(Default)]
    pub(super) struct NotificationAlarmQueue {
        state: Mutex<NotificationQueueState>,
        changed: Condvar,
        journal: Mutex<Option<PathBuf>>,
    }

    #[derive(Default, Clone, serde::Serialize, serde::Deserialize)]
    struct NotificationQueueState {
        #[serde(default)]
        namespace: String,
        #[serde(default)]
        epoch: u64,
        #[serde(default)]
        revision: u64,
        alarms: HashMap<String, ScheduledNotification>,
        fired: HashMap<String, FiredNotification>,
    }

    #[derive(Clone, serde::Serialize, serde::Deserialize)]
    struct FiredNotification {
        fired_at: u64,
        delivered: Option<(Option<bool>, Option<bool>)>,
        #[serde(default)] alarm: Option<ScheduledNotification>,
        #[serde(default)] acknowledged: bool,
        #[serde(default)] terminal_reason: Option<String>,
    }

    impl NotificationAlarmQueue {
        fn persist(&self, state: &NotificationQueueState) -> Result<(), String> {
            let path = self.journal.lock().map_err(|_| "Alert journal unavailable")?.clone()
                .ok_or("Alert journal unavailable")?;
            let bytes = serde_json::to_vec(state).map_err(|e| e.to_string())?;
            let temporary = path.with_extension("tmp");
            let mut file = fs::File::create(&temporary).map_err(|e| e.to_string())?;
            file.write_all(&bytes).and_then(|_| file.sync_all()).map_err(|e| e.to_string())?;
            #[cfg(not(windows))]
            fs::rename(&temporary, &path).map_err(|e| e.to_string())?;
            #[cfg(windows)]
            {
                use std::os::windows::ffi::OsStrExt;
                use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
                let from: Vec<u16> = temporary.as_os_str().encode_wide().chain(Some(0)).collect();
                let to: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
                // Both paths are nul-terminated and remain alive during the call.
                if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) } == 0 { return Err(std::io::Error::last_os_error().to_string()); }
            }
            #[cfg(unix)]
            if let Some(parent) = path.parent() { fs::File::open(parent).and_then(|f| f.sync_all()).map_err(|e| e.to_string())?; }
            Ok(())
        }
        pub(super) fn initialize(&self, path: PathBuf) -> Result<(), String> {
            if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
            let restored = if path.exists() {
                let bytes = fs::read(&path).map_err(|e| e.to_string())?;
                serde_json::from_slice::<NotificationQueueState>(&bytes).map_err(|e| format!("Invalid alert journal: {e}"))?
            } else { NotificationQueueState::default() };
            *self.state.lock().map_err(|_| "Alert queue unavailable")? = restored;
            *self.journal.lock().map_err(|_| "Alert journal unavailable")? = Some(path);
            Ok(())
        }
    }

    fn parse_clock(value: &str) -> Option<u32> {
        let (h, m) = value.split_once(':')?;
        if h.len() != 2 || m.len() != 2 { return None; }
        let h: u32 = h.parse().ok()?; let m: u32 = m.parse().ok()?;
        if h > 23 || m > 59 { return None; } Some(h * 60 + m)
    }
    fn quiet_now(hours: &QuietHours, minute: u32) -> bool {
        let (Some(start), Some(end)) = (parse_clock(&hours.start), parse_clock(&hours.end)) else { return false; };
        if start == end { false } else if start < end { minute >= start && minute < end } else { minute >= start || minute < end }
    }
    fn validate_alarms(alarms: &[ScheduledNotification]) -> Result<(), String> {
        if alarms.len() > 5000 { return Err("Too many alerts".into()); }
        let mut ids = std::collections::HashSet::new();
        for alarm in alarms {
            if alarm.id.is_empty() || alarm.id.len() > 512 || !ids.insert(&alarm.id)
                || alarm.title.is_empty() || alarm.title.chars().count() > 256 || alarm.body.chars().count() > 2048
                || alarm.timer_context.as_ref().and_then(|context| context.task_title.as_ref()).is_some_and(|title| title.chars().count() > 256)
                || alarm.task_id.len() > 256 || alarm.route.len() > 512
                || !alarm.route.starts_with('/') || alarm.route.starts_with("//")
                || alarm.route.chars().any(char::is_control)
                || alarm.fire_at == 0 || alarm.fire_at > 253_402_300_799_999
                || !alarm.sound_volume.is_finite() || !(0.0..=1.0).contains(&alarm.sound_volume)
                || alarm.sound_mode.as_deref().is_some_and(|v| !matches!(v, "silent" | "chime" | "alarm"))
                || !matches!(alarm.ramp_seconds, 0 | 10 | 20 | 30 | 60)
                || alarm.quiet_hours.as_ref().is_some_and(|q| parse_clock(&q.start).is_none() || parse_clock(&q.end).is_none())
                || !matches!(alarm.category.as_str(), "focus" | "cycleBreak" | "breakCountdown" | "breakReminder" | "flow" | "task" | "calendar" | "routine" | "maintenance")
                || !matches!(alarm.chime_preset.as_str(), "school_bell" | "zen_gong" | "digital_chime" | "default" | "classic" | "soft_bell" | "singing_bowl" | "sunrise_arpeggio" | "classic_radar" | "beacon_chime" | "digital_alarm" | "marimba_wake" | "urgent_siren") {
                return Err(format!("Invalid alert: {}", alarm.id.chars().take(64).collect::<String>()));
            }
        }
        Ok(())
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct NativeAlertStatus { revision: u64, pending: Vec<String>, active: Vec<String> }

    fn apply_active_alert_policy(active: &mut ScheduledNotification, replacement: &ScheduledNotification, local_minute: u32) -> bool {
        if active.category == "breakCountdown" {
            active.timer_context = replacement.timer_context.clone();
        }
        active.paused = replacement.paused;
        active.quiet_hours = replacement.quiet_hours.clone();
        active.system_notification &= replacement.system_notification;
        active.private_banner |= replacement.private_banner;
        let quiet = active.quiet_hours.as_ref().is_some_and(|hours| quiet_now(hours, local_minute));
        let should_stop = active.alarm_sound && (
            !replacement.alarm_sound || replacement.paused || quiet || replacement.sound_volume <= 0.0 ||
            (active.sound_mode.as_deref() == Some("alarm") && replacement.sound_mode.as_deref() != Some("alarm"))
        );
        if should_stop {
            active.alarm_sound = false;
            active.sound_mode = Some("silent".into());
        }
        should_stop
    }

    fn has_audible_loop(data: &NotificationQueueState) -> bool {
        data.fired.values().any(|f| !f.acknowledged && f.alarm.as_ref().is_some_and(|a| a.alarm_sound && a.sound_mode.as_deref() == Some("alarm")))
    }
    fn crosses_quiet_boundary(alarm: &ScheduledNotification, minute: u32) -> bool {
        alarm.alarm_sound && alarm.sound_mode.as_deref() == Some("alarm") &&
            alarm.quiet_hours.as_ref().is_some_and(|hours| quiet_now(hours, minute))
    }

    fn verify_owner(data: &NotificationQueueState, namespace: &str, epoch: u64) -> Result<(), String> {
        if data.namespace != namespace || data.epoch != epoch || namespace.is_empty() {
            return Err("The active alert workspace changed".into());
        }
        Ok(())
    }
    #[tauri::command]
    pub fn get_native_alert_epoch(state: State<'_, DesktopState>) -> Result<u64, String> {
        Ok(state.notification_alarms.state.lock().map_err(|_| "Alert queue unavailable")?.epoch)
    }
    #[tauri::command]
    pub fn bind_native_alert_namespace(state: State<'_, DesktopState>, namespace: String, expected_epoch: u64) -> Result<u64, String> {
        if namespace.is_empty() || namespace.len() > 256 || namespace.chars().any(char::is_control) { return Err("Invalid alert workspace".into()); }
        let queue = &state.notification_alarms;
        let mut data = queue.state.lock().map_err(|_| "Alert queue unavailable")?;
        if data.epoch != expected_epoch { return Err("The active alert workspace changed".into()); }
        if data.namespace == namespace { return Ok(data.epoch); }
        let mut next = NotificationQueueState::default();
        next.namespace = namespace;
        next.epoch = data.epoch.checked_add(1).ok_or("Alert session exhausted")?;
        queue.persist(&next)?;
        *data = next;
        state.native_audio.invalidate();
        state.native_audio.stop_alarm()?;
        queue.changed.notify_all();
        Ok(data.epoch)
    }
    #[tauri::command]
    pub fn reconcile_native_alerts(app: AppHandle, state: State<'_, DesktopState>, namespace: String, epoch: u64, revision: u64, alarms: Vec<ScheduledNotification>) -> Result<NativeAlertStatus, String> {
        if !state.notification_scheduler_ready.load(Ordering::Acquire) { return Err("Native alarm scheduler is unavailable".into()); }
        if namespace.is_empty() || namespace.len() > 256 || namespace.chars().any(char::is_control) { return Err("Invalid alert namespace".into()); }
        validate_alarms(&alarms)?;
        let queue = &state.notification_alarms;
        let mut data = queue.state.lock().map_err(|_| "Alert queue unavailable")?;
        let previous = data.clone();
        verify_owner(&data, &namespace, epoch)?;
        if revision < data.revision { return Err("Stale alert revision".into()); }
        if revision > data.revision {
            data.revision = revision;
            let retention_cutoff = now_unix_ms().saturating_sub(90 * 24 * 60 * 60 * 1000);
            data.fired.retain(|_, fired| !fired.acknowledged || fired.fired_at >= retention_cutoff);
            let incoming: HashMap<_, _> = alarms.iter().map(|a| (a.id.clone(), a)).collect();
            let mut silence = false;
            let local = chrono::Local::now();
            let local_minute = local.hour() * 60 + local.minute();
            for (id, fired) in data.fired.iter_mut().filter(|(_, f)| !f.acknowledged) {
                let Some(active) = fired.alarm.as_mut() else { continue };
                let root = active.parent_id.as_deref().unwrap_or(id.as_str());
                if let Some(replacement) = incoming.get(root) {
                    silence |= apply_active_alert_policy(active, replacement, local_minute);
                } else {
                    fired.acknowledged = true;
                    fired.terminal_reason = Some("cancelled".into());
                    silence |= active.alarm_sound;
                }
            }
            let snoozes: Vec<_> = data.alarms.values().filter_map(|a| {
                let replacement = incoming.get(a.parent_id.as_ref()?)?;
                let mut next = (*replacement).clone();
                next.id = a.id.clone(); next.parent_id = a.parent_id.clone();
                next.fire_at = a.fire_at; next.expires_at = a.expires_at;
                Some(next)
            }).collect();
            let now = now_unix_ms();
            data.alarms = alarms.into_iter().chain(snoozes).filter(|alarm| {
                let historical = matches!(alarm.category.as_str(), "routine" | "task" | "calendar")
                    && alarm.expires_at.is_some_and(|expiry| expiry <= now);
                !data.fired.contains_key(&alarm.id) && (!historical || data.alarms.contains_key(&alarm.id))
            }).map(|alarm| (alarm.id.clone(), alarm)).collect();
            if let Err(error) = queue.persist(&data) { *data = previous; return Err(error); }
            if silence && !has_audible_loop(&data) {
                state.native_audio.invalidate();
                state.native_audio.stop_alarm()?;
            }
        }
        let status = NativeAlertStatus { revision: data.revision, pending: data.alarms.keys().cloned().collect(), active: data.fired.iter().filter(|(_,f)| !f.acknowledged).map(|(id,_)| id.clone()).collect() };
        queue.changed.notify_all();
        drop(data); crate::desktop_lifecycle::refresh_attention(&app);
        let _ = app.emit("desktop:alerts-changed", ());
        Ok(status)
    }

    #[tauri::command]
    pub fn acknowledge_native_alert(app: AppHandle, state: State<'_, DesktopState>, namespace: String, epoch: u64, id: String) -> Result<(), String> {
        let queue = &state.notification_alarms;
        let mut data = queue.state.lock().map_err(|_| "Alert queue unavailable")?;
        let previous = data.clone();
        verify_owner(&data, &namespace, epoch)?;
        data.alarms.remove(&id);
        if let Some(fired) = data.fired.get_mut(&id) { fired.acknowledged = true; if matches!(fired.terminal_reason.as_deref(), Some("expired" | "quiet-hours" | "paused")) { fired.terminal_reason = None; fired.fired_at = now_unix_ms(); } } else { data.fired.insert(id, FiredNotification { fired_at: now_unix_ms(), delivered: Some((Some(false), Some(false))), alarm: None, acknowledged: true, terminal_reason: None }); }
        if let Err(error) = queue.persist(&data) { *data = previous; return Err(error); }
        if !has_audible_loop(&data) { state.native_audio.invalidate(); state.native_audio.stop_alarm()?; }
        queue.changed.notify_all();
        drop(data); crate::desktop_lifecycle::refresh_attention(&app);
        let _ = app.emit("desktop:alerts-changed", ());
        Ok(())
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct NativeAlertRow { #[serde(flatten)] alarm: ScheduledNotification, status: String, audio: String, banner: String, updated_at: u64 }
    fn alert_row(a: &ScheduledNotification, status: &str, result: Option<(Option<bool>, Option<bool>)>, updated_at: u64) -> NativeAlertRow {
        NativeAlertRow { alarm: a.clone(), status: status.into(),
            audio: if !a.alarm_sound || a.sound_mode.as_deref() == Some("silent") || a.sound_volume == 0.0 { "not-requested" } else if let Some((_, Some(true))) = result { if a.sound_mode.as_deref() == Some("alarm") { "running" } else { "accepted" } } else if let Some((_, Some(false))) = result { "failed" } else if result.is_some() { "unknown" } else { "queued" }.into(),
            banner: if !a.system_notification { "not-requested" } else if let Some((Some(true), _)) = result { "accepted" } else if let Some((Some(false), _)) = result { "failed" } else if result.is_some() { "unknown" } else { "queued" }.into(), updated_at }
    }
    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct NativeAlertSnapshot { namespace: String, revision: u64, pending: Vec<NativeAlertRow>, active: Vec<NativeAlertRow>, recent: Vec<NativeAlertRow> }
    #[tauri::command]
    pub fn get_native_alert_namespace(state: State<'_, DesktopState>) -> Result<String, String> {
        Ok(state.notification_alarms.state.lock().map_err(|_| "Alert queue unavailable")?.namespace.clone())
    }
    #[tauri::command]
    pub fn get_native_alert_state(state: State<'_, DesktopState>, namespace: String) -> Result<NativeAlertSnapshot, String> {
        let data = state.notification_alarms.state.lock().map_err(|_| "Alert queue unavailable")?;
        if data.namespace != namespace && !data.namespace.is_empty() { return Err("Alert namespace does not match".into()); }
        let pending = data.alarms.values().map(|a| alert_row(a, "armed", None, a.fire_at)).collect();
        let active = data.fired.values().filter(|f| !f.acknowledged).filter_map(|f| f.alarm.as_ref().map(|a| alert_row(a, "active", f.delivered, f.fired_at))).collect();
        let recent = data.fired.values().filter(|f| f.acknowledged).filter_map(|f| f.alarm.as_ref().map(|a| alert_row(a, f.terminal_reason.as_deref().unwrap_or("acknowledged"), f.delivered, f.fired_at))).collect();
        Ok(NativeAlertSnapshot { namespace: data.namespace.clone(), revision: data.revision, pending, active, recent })
    }
    #[tauri::command]
    pub fn revoke_native_alerts(app: AppHandle, state: State<'_, DesktopState>, namespace: String, epoch: u64) -> Result<(), String> {
        let queue = &state.notification_alarms;
        let mut data = queue.state.lock().map_err(|_| "Alert queue unavailable")?;
        let previous = data.clone();
        verify_owner(&data, &namespace, epoch)?;
        state.native_audio.invalidate();
        data.alarms.clear(); data.fired.clear(); data.namespace.clear(); data.revision = 0; data.epoch = data.epoch.checked_add(1).ok_or("Alert epoch exhausted")?;
        if let Err(error) = queue.persist(&data) { *data = previous; return Err(error); } state.native_audio.stop_alarm()?; queue.changed.notify_all(); drop(data); crate::desktop_lifecycle::refresh_attention(&app); let _ = app.emit("desktop:alerts-changed", ()); Ok(())
    }
    #[tauri::command]
    pub fn stop_native_alerts(app: AppHandle, state: State<'_, DesktopState>) -> Result<(), String> {
        let queue = &state.notification_alarms;
        let mut data = queue.state.lock().map_err(|_| "Alert queue unavailable")?;
        let previous = data.clone();
        state.native_audio.invalidate();
        for f in data.fired.values_mut() { f.acknowledged = true; }
        if let Err(error) = queue.persist(&data) { *data = previous; return Err(error); } state.native_audio.stop_alarm()?; drop(data); crate::desktop_lifecycle::refresh_attention(&app); let _ = app.emit("desktop:alerts-changed", ()); Ok(())
    }
    #[tauri::command]
    pub fn snooze_native_alert(app: AppHandle, state: State<'_, DesktopState>, namespace: String, epoch: u64, id: String, minutes: u32) -> Result<String, String> {
        if !(1..=120).contains(&minutes) { return Err("Invalid snooze duration".into()); }
        let queue = &state.notification_alarms;
        let mut data = queue.state.lock().map_err(|_| "Alert queue unavailable")?;
        let previous = data.clone();
        verify_owner(&data, &namespace, epoch)?;
        let fired = data.fired.get_mut(&id).ok_or("Alert not found")?;
        if fired.acknowledged { return Ok(id); }
        let mut alarm = fired.alarm.clone().ok_or("Alert details unavailable")?;
        fired.acknowledged = true; fired.terminal_reason = Some("snoozed".into());
        let grace = alarm.expires_at.map(|expiry| expiry.saturating_sub(alarm.fire_at)).unwrap_or(300_000);
        alarm.fire_at = now_unix_ms().saturating_add(u64::from(minutes) * 60_000);
        alarm.expires_at = Some(alarm.fire_at.saturating_add(grace.max(1)));
        alarm.parent_id = Some(alarm.parent_id.unwrap_or_else(|| id.clone()));
        alarm.id = format!("{}:snooze:{}", alarm.parent_id.as_deref().unwrap_or(&id), alarm.fire_at);
        let new_id = alarm.id.clone(); data.alarms.insert(new_id.clone(), alarm);
        if let Err(error) = queue.persist(&data) { *data = previous; return Err(error); } if !has_audible_loop(&data) { state.native_audio.invalidate(); state.native_audio.stop_alarm()?; } queue.changed.notify_all(); drop(data); crate::desktop_lifecycle::refresh_attention(&app); let _ = app.emit("desktop:alerts-changed", ()); Ok(new_id)
    }

    #[cfg(test)]
    mod alert_tests {
        use super::*;
        #[test] fn quiet_hours_cross_midnight() {
            let q = QuietHours { start: "22:00".into(), end: "07:00".into() };
            assert!(quiet_now(&q, 23 * 60)); assert!(quiet_now(&q, 6 * 60)); assert!(!quiet_now(&q, 12 * 60));
            assert_eq!(parse_clock("25:00"), None);
        }
        #[test] fn channel_outcomes_are_independent() {
            let alarm: ScheduledNotification = serde_json::from_value(serde_json::json!({
                "id":"one", "title":"Alert", "body":"Body", "fireAt":1000, "route":"/focus", "taskId":"",
                "highPriority":false, "systemNotification":true, "alarmSound":true,
                "chimePreset":"school_bell", "soundVolume":0.5, "soundMode":"chime", "category":"focus"
            })).unwrap();
            let row = alert_row(&alarm, "active", Some((Some(true), Some(false))), 1000);
            assert_eq!(row.banner, "accepted"); assert_eq!(row.audio, "failed");
            let row = alert_row(&alarm, "active", Some((None, Some(true))), 1000);
            assert_eq!(row.banner, "unknown"); assert_eq!(row.audio, "accepted");
        }
        #[test] fn switching_a_running_alarm_to_chime_or_quiet_stops_the_loop() {
            let ringing: ScheduledNotification = serde_json::from_value(serde_json::json!({
                "id":"one", "title":"Alert", "body":"Body", "fireAt":1000, "route":"/focus", "taskId":"",
                "highPriority":true, "systemNotification":true, "alarmSound":true,
                "chimePreset":"school_bell", "soundVolume":0.5, "soundMode":"alarm", "category":"focus"
            })).unwrap();
            let mut chime = ringing.clone();
            chime.sound_mode = Some("chime".into());
            let mut active = ringing.clone();
            assert!(apply_active_alert_policy(&mut active, &chime, 12 * 60));
            assert!(!active.alarm_sound);
            assert_eq!(active.sound_mode.as_deref(), Some("silent"));

            let mut quieter = ringing.clone();
            quieter.quiet_hours = Some(QuietHours { start: "22:00".into(), end: "07:00".into() });
            assert!(!crosses_quiet_boundary(&quieter, 12 * 60));
            assert!(crosses_quiet_boundary(&quieter, 22 * 60));
            quieter.private_banner = true;
            quieter.system_notification = false;
            let mut active = ringing.clone();
            assert!(!apply_active_alert_policy(&mut active, &quieter, 12 * 60));
            assert!(active.private_banner);
            assert!(!active.system_notification);
            assert!(apply_active_alert_policy(&mut active, &quieter, 23 * 60));
        }
        #[test] fn namespace_epoch_rejects_old_owner() {
            let mut state = NotificationQueueState::default();
            state.namespace = "workspace-a".into(); state.epoch = 4;
            assert!(verify_owner(&state, "workspace-a", 4).is_ok());
            state.epoch = 5; state.namespace = "workspace-b".into();
            assert!(verify_owner(&state, "workspace-a", 4).is_err());
            assert!(verify_owner(&state, "workspace-b", 4).is_err());
            assert!(verify_owner(&state, "workspace-b", 5).is_ok());
        }
        #[test] fn stopped_generation_cannot_start_on_audio_worker() {
            let audio = NativeAudioController::default();
            let old = audio.generation.load(Ordering::Acquire);
            audio.invalidate();
            let result = audio.play_alarm_chime("school_bell".into(), 0.5, 1, true, 0, old);
            assert_eq!(result.unwrap_err(), "Alarm start was cancelled");
        }
        #[test] fn journal_round_trips_and_rejects_corruption() {
            let root = std::env::temp_dir().join(format!("karmyatra-alert-test-{}-{}", std::process::id(), now_unix_ms()));
            let path = root.join("alerts.json"); let queue = NotificationAlarmQueue::default();
            queue.initialize(path.clone()).unwrap();
            { let mut data = queue.state.lock().unwrap(); data.namespace = "test".into(); data.revision = 5; queue.persist(&data).unwrap(); }
            let recovered = NotificationAlarmQueue::default(); recovered.initialize(path.clone()).unwrap();
            assert_eq!(recovered.state.lock().unwrap().revision, 5);
            fs::write(&path, b"broken").unwrap(); assert!(NotificationAlarmQueue::default().initialize(path).is_err());
            let _ = fs::remove_dir_all(root);
        }
    }

    pub(super) fn attention_read(app: &AppHandle) -> Result<Vec<crate::desktop_lifecycle::AttentionAlert>, String> {
        let state = app.state::<DesktopState>();
        let data = state.notification_alarms.state.lock().map_err(|_| "Alert queue unavailable")?;
        let mut alerts: Vec<_> = data.fired.values()
            .filter(|fired| !fired.acknowledged)
            .filter_map(|fired| fired.alarm.as_ref())
            .map(|alarm| crate::desktop_lifecycle::AttentionAlert {
                namespace: data.namespace.clone(),
                id: alarm.id.clone(),
                title: alarm.title.clone(),
                body: alarm.body.clone(),
                category: alarm.category.clone(),
                fullscreen: alarm.fullscreen && alarm.attention,
                fire_at: alarm.fire_at,
                timer_context: alarm.timer_context.clone(),
            })
            .collect();
        alerts.sort_unstable_by(|left, right| right.fire_at.cmp(&left.fire_at).then_with(|| left.id.cmp(&right.id)));
        Ok(alerts)
    }
    pub(super) fn attention_ack(app: &AppHandle, namespace: &str, id: &str) -> Result<(), String> {
        acknowledge_native_alert(app.clone(), app.state::<DesktopState>(), namespace.into(), get_native_alert_epoch(app.state::<DesktopState>())?, id.into())?;
        crate::desktop_lifecycle::refresh_attention(app); Ok(())
    }
    pub(super) fn attention_snooze(app: &AppHandle, namespace: &str, id: &str, minutes: u32) -> Result<(), String> {
        snooze_native_alert(app.clone(), app.state::<DesktopState>(), namespace.into(), get_native_alert_epoch(app.state::<DesktopState>())?, id.into(), minutes)?;
        crate::desktop_lifecycle::refresh_attention(app); Ok(())
    }
    pub(super) fn attention_stop_all(app: &AppHandle) -> Result<(), String> {
        stop_native_alerts(app.clone(), app.state::<DesktopState>())?; crate::desktop_lifecycle::refresh_attention(app); Ok(())
    }

    #[derive(Default)]
    pub struct DesktopState {
        quick_capture_enabled: AtomicBool,
        tray: Mutex<Option<TrayIcon>>,
        focus_action: Mutex<Option<MenuItem<tauri::Wry>>>,
        end_focus_action: Mutex<Option<MenuItem<tauri::Wry>>>,
        focus_overlay_expanded_up: Mutex<Option<bool>>,
        pub(super) notification_alarms: Arc<NotificationAlarmQueue>,
        pub(super) notification_scheduler_ready: AtomicBool,
        pub(super) native_audio: NativeAudioController,
    }

    #[tauri::command]
    pub fn preview_alert_sound(state: State<'_, DesktopState>, preset: String, volume: f32) -> Result<(), String> {
        if !volume.is_finite() || !(0.0..=1.0).contains(&volume) { return Err("Invalid alert volume".into()); }
        let (reply, response) = mpsc::sync_channel(1);
        state.native_audio.request(NativeAudioCommand::Preview {preset, volume, reply})?;
        response.recv_timeout(Duration::from_secs(2)).map_err(|_| "Audio preview timed out".to_owned())?
    }
    #[tauri::command]
    pub fn stop_alert_preview(state: State<'_, DesktopState>) -> Result<(), String> {
        state.native_audio.request(NativeAudioCommand::StopPreview)
    }
    pub(super) fn silence_before_exit(app: &AppHandle) {
        let state = app.state::<DesktopState>();
        state.native_audio.invalidate();
        let _ = state.native_audio.stop_alarm();
    }

    #[tauri::command]
    pub fn quit_desktop_app(app: AppHandle) {
        silence_before_exit(&app);
        app.exit(0);
    }
    pub(super) fn setup_banner_actions(app: &AppHandle) -> Result<(), String> {
        use tauri_plugin_notification::{Action, ActionType};
        let actions = ActionType::builder("karmyatra-alert").actions(vec![
            Action::builder("stop", "Stop alarm").build(),
            Action::builder("snooze", "Snooze 5 min").build(),
        ]).build();
        app.notification().register_action_types(vec![actions]).map_err(|e| e.to_string())?;
        let handle = app.clone();
        app.notification().on_action(move |action| {
            let Some(details) = action.notification().map(|n| n.extra()) else { return };
            let Some(id) = details.get("id").and_then(|v| v.as_str()) else { return };
            let Some(ns) = details.get("namespace").and_then(|v| v.as_str()) else { return };
            let Some(epoch) = details.get("epoch").and_then(|v| v.as_u64()) else { return };
            let state = handle.state::<DesktopState>();
            match action.action_id() {
                "stop" => { let _ = acknowledge_native_alert(handle.clone(), state, ns.into(), epoch, id.into()); }
                "snooze" => { let _ = snooze_native_alert(handle.clone(), state, ns.into(), epoch, id.into(), 5); }
                "tap" if state.notification_alarms.state.lock().is_ok_and(|q| q.namespace == ns && q.epoch == epoch) => show_main_window(&handle),
                _ => {}
            }
        }).map_err(|e| e.to_string())
    }
    #[tauri::command]
    pub async fn start_ambient_sound(
        state: State<'_, DesktopState>,
        sound_type: String,
        layers: Option<Vec<AmbientLayer>>,
        volume: f32,
    ) -> Result<(), String> {
        state.native_audio.start(layers.unwrap_or_else(|| vec![AmbientLayer { sound: sound_type, gain: 1.0 }]), volume)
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
            .spawn(move || {
                let recovered = queue.state.lock().ok().and_then(|state| {
                    let generation = app.state::<DesktopState>().native_audio.generation.load(Ordering::Acquire);
                    state.fired.values().filter(|f| !f.acknowledged)
                        .filter_map(|f| f.alarm.as_ref())
                        .find(|a| a.sound_mode.as_deref() == Some("alarm") && a.alarm_sound)
                        .map(|alarm| (alarm.clone(), state.epoch, generation))
                });
                if let Some((alarm, epoch, generation)) = recovered {
                    if alarm.attention { let _ = crate::desktop_lifecycle::present_attention(&app); }
                    else { let _ = crate::desktop_lifecycle::ensure_alarm_controls(&app); }
                    let recovery_app = app.clone();
                    let _ = thread::Builder::new().name("karmyatra-alert-recovery".into()).spawn(move || {
                        if eligible_channel(&recovery_app, epoch, &alarm.id, true) {
                            let _ = recovery_app.state::<DesktopState>().native_audio.play_alarm_chime(alarm.chime_preset, alarm.sound_volume, 3, true, alarm.ramp_seconds, generation);
                        }
                    });
                }
                loop {
                let mut state = match queue.state.lock() {
                    Ok(state) => state,
                    Err(_) => {
                        eprintln!("[notifications] Native alarm queue is unavailable");
                        return;
                    }
                };
                let local = chrono::Local::now();
                let minute = local.hour() * 60 + local.minute();
                if state.fired.values().any(|fired| !fired.acknowledged &&
                    fired.alarm.as_ref().is_some_and(|alarm| crosses_quiet_boundary(alarm, minute))) {
                    let mut updated = state.clone();
                    for fired in updated.fired.values_mut().filter(|fired| !fired.acknowledged) {
                        if let Some(alarm) = fired.alarm.as_mut().filter(|alarm| crosses_quiet_boundary(alarm, minute)) {
                            alarm.alarm_sound = false;
                            alarm.sound_mode = Some("silent".into());
                        }
                    }
                    if let Err(error) = queue.persist(&updated) {
                        eprintln!("[alerts] Could not save active quiet hours: {error}");
                    }
                    *state = updated;
                    if !has_audible_loop(&state) {
                        let desktop = app.state::<DesktopState>();
                        let audio = &desktop.native_audio;
                        audio.invalidate();
                        let _ = audio.stop_alarm();
                    }
                    drop(state);
                    let _ = app.emit("desktop:alerts-changed", ());
                    continue;
                }
                let next = state
                    .alarms
                    .values()
                    .min_by_key(|alarm| (alarm.fire_at, !alarm.high_priority))
                    .cloned();
                let Some(alarm) = next else {
                    let watch_quiet_boundary = state.fired.values().any(|fired| !fired.acknowledged &&
                        fired.alarm.as_ref().is_some_and(|alarm| alarm.alarm_sound &&
                            alarm.sound_mode.as_deref() == Some("alarm") && alarm.quiet_hours.is_some()));
                    if watch_quiet_boundary {
                        if queue.changed.wait_timeout(state, Duration::from_secs(15)).is_err() { return; }
                    } else if queue.changed.wait(state).is_err() { return; }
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
                let now = now_unix_ms();
                let local = chrono::Local::now();
                let reason = if alarm.paused { Some("paused") }
                    else if alarm.quiet_hours.as_ref().is_some_and(|q| quiet_now(q, local.hour() * 60 + local.minute())) { Some("quiet-hours") }
                    else if alarm.expires_at.unwrap_or(alarm.fire_at.saturating_add(300_000)) <= now { Some("expired") }
                    else { None };
                if let Some(reason) = reason {
                    state.fired.insert(alarm.id.clone(), FiredNotification { fired_at: now, delivered: None, alarm: Some(alarm.clone()), acknowledged: true, terminal_reason: Some(reason.into()) });
                    if let Err(error) = queue.persist(&state) {
                        eprintln!("[alerts] Could not persist outcome: {error}");
                        state.fired.remove(&alarm.id); state.alarms.insert(alarm.id.clone(), alarm);
                        drop(state); thread::sleep(Duration::from_secs(1)); continue;
                    }
                    drop(state); let _ = app.emit("desktop:alerts-changed", ()); continue;
                }
                state.fired.insert(
                    alarm.id.clone(),
                    FiredNotification {
                        fired_at: now_unix_ms(),
                        delivered: None,
                        alarm: Some(alarm.clone()), acknowledged: false, terminal_reason: None,
                    },
                );
                if let Err(error) = queue.persist(&state) { eprintln!("[notifications] Could not persist claim: {error}"); state.fired.remove(&alarm.id); state.alarms.insert(alarm.id.clone(), alarm); drop(state); thread::sleep(Duration::from_secs(1)); continue; }
                let generation = app.state::<DesktopState>().native_audio.generation.load(Ordering::Acquire);
                let epoch = state.epoch;
                let namespace = state.namespace.clone();
                drop(state);
                crate::desktop_lifecycle::notify_attention_changed(&app);
                let dispatch_app = app.clone(); let dispatch_queue = queue.clone();
                let _ = thread::Builder::new().name("karmyatra-alert-delivery".into()).spawn(move || {
                    let eligible = dispatch_queue.state.lock().map(|s| s.epoch == epoch && s.fired.get(&alarm.id).is_some_and(|f| !f.acknowledged)).unwrap_or(false);
                    if !eligible { return; }
                    if alarm.attention { let _ = crate::desktop_lifecycle::present_attention(&dispatch_app); } else if alarm.sound_mode.as_deref() == Some("alarm") && alarm.alarm_sound { let _ = crate::desktop_lifecycle::ensure_alarm_controls(&dispatch_app); }
                    let delivered = deliver_scheduled_notification(&dispatch_app, &namespace, epoch, alarm.clone(), generation);
                    if let Ok(mut state) = dispatch_queue.state.lock() {
                        if state.epoch != epoch { return; }
                        if let Some(fired) = state.fired.get_mut(&alarm.id) { if !fired.acknowledged { fired.delivered = Some(delivered); } }
                        let _ = dispatch_queue.persist(&state);
                    }
                    let _ = dispatch_app.emit("desktop:alerts-changed", ());
                });
            }});
        match started {
            Ok(_) => true,
            Err(error) => {
                eprintln!("[notifications] Native alarm scheduler could not start: {error}");
                false
            }
        }
    }

    fn native_notification_id(id: &str) -> i32 {
        let hash = id.bytes().fold(2_166_136_261_u32, |hash, byte| {
            (hash ^ u32::from(byte)).wrapping_mul(16_777_619)
        });
        (hash & 0x7fff_ffff) as i32
    }

    fn eligible_channel(app: &AppHandle, epoch: u64, id: &str, audio: bool) -> bool {
        let state = app.state::<DesktopState>();
        let Ok(queue) = state.notification_alarms.state.lock() else { return false };
        if epoch != queue.epoch { return false; }
        let Some(alarm) = queue.fired.get(id).filter(|f| !f.acknowledged).and_then(|f| f.alarm.as_ref()) else { return false };
        let now = chrono::Local::now();
        let quiet = alarm.quiet_hours.as_ref().is_some_and(|q| quiet_now(q, now.hour() * 60 + now.minute()));
        !alarm.paused && !quiet && if audio { alarm.alarm_sound && alarm.sound_volume > 0.0 } else { alarm.system_notification }
    }

    fn deliver_scheduled_notification(app: &AppHandle, namespace: &str, epoch: u64, alarm: ScheduledNotification, generation: u64) -> (Option<bool>, Option<bool>) {
        let namespace = namespace.to_string();
        let banner_app = app.clone(); let banner_alarm = alarm.clone();
        let (banner_reply, banner_result) = mpsc::sync_channel(1);
        let _ = thread::Builder::new().name("karmyatra-alert-banner".into()).spawn(move || {
            let private_banner = banner_app.state::<DesktopState>().notification_alarms.state.lock().ok()
                .and_then(|queue| queue.fired.get(&banner_alarm.id).and_then(|fired| fired.alarm.as_ref()).map(|alert| alert.private_banner))
                .unwrap_or(true);
            let delivered = if !banner_alarm.system_notification || !eligible_channel(&banner_app, epoch, &banner_alarm.id, false) ||
                banner_alarm.expires_at.is_some_and(|expiry| expiry <= now_unix_ms()) {
            false
        } else {
            banner_app.notification()
                .builder()
                .id(native_notification_id(&banner_alarm.id))
                .title(if private_banner { "karmyatra. reminder".to_string() } else { banner_alarm.title })
                .body(if private_banner { "Open karmyatra. to view this reminder.".to_string() } else { banner_alarm.body })
                .action_type_id("karmyatra-alert")
                .extra("epoch", epoch)
                .extra("namespace", namespace)
                .extra("route", banner_alarm.route)
                .extra("taskId", banner_alarm.task_id)
                .extra("id", banner_alarm.id.clone())
                .show()
                .map(|_| true)
                .unwrap_or_else(|error| {
                    eprintln!("[notifications] Native notification failed: {error}");
                    false
                })
        };
            let _ = banner_reply.send(delivered);
        });
        let mut chime_played = None;
        if alarm.alarm_sound && alarm.sound_mode.as_deref() != Some("silent") && alarm.sound_volume > 0.0 {
            for delay in [0, 1, 3, 10] {
                if delay > 0 { thread::sleep(Duration::from_secs(delay)); }
                let state = app.state::<DesktopState>();
                if !eligible_channel(app, epoch, &alarm.id, true) || generation != state.native_audio.generation.load(Ordering::Acquire) || alarm.expires_at.is_some_and(|expiry| expiry <= now_unix_ms()) { break; }
                match state.native_audio.play_alarm_chime(alarm.chime_preset.clone(), alarm.sound_volume, 3, alarm.sound_mode.as_deref() == Some("alarm"), alarm.ramp_seconds, generation) {
                    Ok(_) => { chime_played = Some(true); break; }
                    Err(error) if error.starts_with("No desktop audio output") || error.starts_with("Desktop alarm audio could not be opened") => { chime_played = Some(false); eprintln!("[notifications] Native alarm sound failed: {error}"); },
                    Err(error) => { eprintln!("[notifications] Native alarm sound outcome is uncertain: {error}"); break; }
                }
            }
        }
        let delivered = banner_result.recv_timeout(Duration::from_secs(2)).ok();
        let _ = app.emit(
            "desktop:notification-fired",
            serde_json::json!({
                "id": alarm.id,
                "delivered": delivered.unwrap_or(false),
                "chimePlayed": chime_played.unwrap_or(false),
            }),
        );
        (delivered, chime_played)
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

    pub(super) fn create_tray(app: &AppHandle) -> tauri::Result<()> {
        let state = app.state::<DesktopState>();
        let mut tray_slot = state.tray.lock().expect("tray state mutex poisoned");
        if tray_slot.is_some() {
            return Ok(());
        }

        let show = MenuItem::with_id(app, "show", "Open karmyatra.", true, None::<&str>)?;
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
        let stop_alerts = MenuItem::with_id(app, "stop-alerts", "Stop all alarms on this device", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", "Quit karmyatra.", true, None::<&str>)?;
        let separator_one = PredefinedMenuItem::separator(app)?;
        let separator_two = PredefinedMenuItem::separator(app)?;
        let separator_three = PredefinedMenuItem::separator(app)?;
        let separator_four = PredefinedMenuItem::separator(app)?;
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
                &separator_four,
                &stop_alerts,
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
                "stop-alerts" => { let _ = attention_stop_all(app); },
                "quit" => { silence_before_exit(app); app.exit(0); },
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

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct DesktopDiagnostics {
        pub platform: String,
        pub is_wayland: bool,
        pub desktop_environment: String,
        pub tray_available: bool,
        pub autostart_enabled: bool,
        pub start_minimized: bool,
        pub shortcut_supported: bool,
        pub shortcut_mode: String,
        pub quick_capture_command: String,
        pub focus_overlay_pin_supported: bool,
        pub updater_configured: bool,
        pub notes: Vec<String>,
    }

    /// Resolve the updater signing public key from either build-time env or `tauri.conf.json`.
    /// Returning `None` keeps unsigned local/CI builds from crashing at plugin initialization.
    pub(super) fn resolve_updater_pubkey(app: &AppHandle) -> Option<(String, bool)> {
        let compiled = option_env!("TAURI_UPDATER_PUBKEY").unwrap_or("").trim();
        if !compiled.is_empty() && !compiled.starts_with("REPLACE_WITH_") {
            return Some((compiled.to_owned(), true));
        }
        let configured = app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|value| value.get("pubkey"))
            .and_then(|value| value.as_str())
            .unwrap_or("")
            .trim();
        if !configured.is_empty() && !configured.starts_with("REPLACE_WITH_") {
            return Some((configured.to_owned(), false));
        }
        None
    }

    #[tauri::command]
    pub fn get_desktop_diagnostics(app: AppHandle) -> Result<DesktopDiagnostics, String> {
        let platform = std::env::consts::OS.to_string();
        let is_wayland = is_linux_wayland();
        let desktop_environment = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
        let tray_host = crate::desktop_lifecycle::tray_host_available();
        let lifecycle = app.state::<crate::desktop_lifecycle::LifecycleState>();
        let tray_available = lifecycle.tray_available.load(Ordering::Acquire) && tray_host;
        let options = crate::desktop_lifecycle::read_saved_options(&app);
        let mut notes = Vec::new();

        if is_wayland {
            notes.push("Wayland session: bind `karmyatra --quick-capture` in your compositor or desktop settings for instant global Quick Capture.".to_string());
            notes.push("Wayland compositors manage floating window pinning; configure a window rule for `karmyatra. Focus` if you want it kept above other apps.".to_string());
        }
        if platform == "linux" && !tray_host {
            if desktop_environment.to_ascii_lowercase().contains("gnome") {
                notes.push("No StatusNotifier tray host detected: install the AppIndicator extension, or closing will safely minimize to the taskbar.".to_string());
            } else {
                notes.push("No StatusNotifier tray host detected on this session. Closing the window will safely minimize to the taskbar/window list.".to_string());
            }
        }
        if platform == "linux" {
            notes.push("Hardware rendering stays enabled by default; set KARMYATRA_SOFTWARE_RENDER=1 only if you hit GPU driver glitches.".to_string());
        }
        let shortcut_supported = !is_wayland || platform != "linux";
        let shortcut_mode = if shortcut_supported {
            "native".to_string()
        } else {
            "compositor-cli".to_string()
        };
        let updater_configured = resolve_updater_pubkey(&app).is_some();

        Ok(DesktopDiagnostics {
            platform,
            is_wayland,
            desktop_environment,
            tray_available,
            autostart_enabled: options.launch_at_startup,
            start_minimized: options.start_minimized,
            shortcut_supported,
            shortcut_mode,
            quick_capture_command: "karmyatra --quick-capture".to_string(),
            focus_overlay_pin_supported: !is_wayland,
            updater_configured,
            notes,
        })
    }

    #[tauri::command]
    pub fn update_desktop_options(
        app: AppHandle,
        state: State<'_, DesktopState>,
        show_tray: bool,
        close_to_tray: bool,
        global_quick_capture: bool,
        launch_at_startup: Option<bool>,
        start_minimized: Option<bool>,
    ) -> Result<(), String> {
        let launch_startup = launch_at_startup.unwrap_or(false);
        let start_min = start_minimized.unwrap_or(false);
        if let Err(error) = crate::desktop_lifecycle::sync_launch_at_startup(launch_startup, start_min) {
            eprintln!("[desktop] Launch at startup sync warning: {error}");
        }
        crate::desktop_lifecycle::persist_lifecycle_options(&app, |opts| {
            opts.close_to_background = close_to_tray;
            opts.launch_at_startup = launch_startup;
            opts.start_minimized = start_min;
        })?;
        let show_tray = show_tray || close_to_tray;
        let tray_created = if show_tray {
            create_tray(&app).is_ok()
        } else {
            false
        };
        if let Some(tray) = state
            .tray
            .lock()
            .map_err(|_| "Tray state is unavailable".to_owned())?
            .as_ref()
        {
            let _ = tray.set_visible(show_tray);
        }
        let tray_ready = show_tray
            && (tray_created || state.tray.lock().map(|t| t.is_some()).unwrap_or(false))
            && crate::desktop_lifecycle::tray_host_available();
        crate::desktop_lifecycle::set_tray_available(&app, tray_ready);

        // On Linux Wayland, global X11 grabs cannot bind across native windows.
        // Skip noisy errors and rely on the single-instance `karmyatra --quick-capture` CLI path.
        let currently_enabled = state.quick_capture_enabled.load(Ordering::Acquire);
        if global_quick_capture && !currently_enabled {
            if !is_linux_wayland() {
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
            }
        } else if !global_quick_capture && currently_enabled {
            use tauri_plugin_global_shortcut::GlobalShortcutExt;
            app.global_shortcut()
                .unregister(QUICK_CAPTURE_SHORTCUT)
                .map_err(|error| format!("Global shortcut could not be disabled: {error}"))?;
            state.quick_capture_enabled.store(false, Ordering::Release);
        }

        Ok(())
    }

    pub(super) fn tray_focus_menu_state(status: &str) -> (&'static str, bool) {
        match status {
            "chill" => ("End Break", true),
            "running" => ("Pause focus session", true),
            "paused" => ("Resume focus session", true),
            "idle" => ("Start focus session", false),
            _ => ("Start focus session", false),
        }
    }

    #[tauri::command]
    pub fn update_tray_focus_state(
        state: State<'_, DesktopState>,
        status: String,
        countdown: Option<String>,
    ) -> Result<(), String> {
        let (label, has_session) = tray_focus_menu_state(status.as_str());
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
        if let Some(tray) = state
            .tray
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().cloned())
        {
            let tooltip = if let Some(ref text) = countdown {
                if !text.is_empty() {
                    format!("karmyatra. · {text}")
                } else {
                    default_tray_tooltip(&status)
                }
            } else {
                default_tray_tooltip(&status)
            };
            let _ = tray.set_tooltip(Some(tooltip));
        }
        Ok(())
    }

    fn default_tray_tooltip(status: &str) -> String {
        match status {
            "chill" => "karmyatra. · On Break".to_string(),
            "running" => "karmyatra. · Focusing".to_string(),
            "paused" => "karmyatra. · Focus Paused".to_string(),
            _ => "karmyatra. · Productivity".to_string(),
        }
    }

    #[cfg(test)]
    mod audio_tests {
        use super::*;

        #[test]
        fn audio_controller_stays_unstarted_until_audio_is_requested() {
            let controller = NativeAudioController::default();
            assert!(controller.sender.lock().unwrap().is_none());
        }

        #[test]
        fn lazy_alarm_ramp_preserves_the_original_pcm_envelope() {
            let samples = vec![0.5, -0.25, 1.0];
            let length = 11;
            let expected: Vec<f32> = (0..length).map(|index| {
                samples[index % samples.len()] * (0.15 + 0.85 * index as f32 / length as f32)
            }).collect();
            let source = SamplesBuffer::new(1, AMBIENT_SAMPLE_RATE, samples).repeat_infinite();
            let mut ramp = AlarmRamp::new(source, length);
            assert_eq!(ramp.channels(), 1);
            assert_eq!(ramp.sample_rate(), AMBIENT_SAMPLE_RATE);
            assert!(ramp.current_frame_len().is_some_and(|frame| frame > 0 && frame <= length));
            assert_eq!(ramp.total_duration(), Some(Duration::from_secs_f64(length as f64 / AMBIENT_SAMPLE_RATE as f64)));
            assert_eq!(ramp.by_ref().collect::<Vec<_>>(), expected);
            assert_eq!(ramp.current_frame_len(), Some(0));
            assert_eq!(ramp.next(), None);
        }

        #[test]
        fn empty_alarm_ramp_does_not_read_or_divide_by_zero() {
            let source = SamplesBuffer::new(1, AMBIENT_SAMPLE_RATE, vec![1.0]).repeat_infinite();
            assert_eq!(AlarmRamp::new(source, 0).next(), None);
        }

        #[test]
        fn every_supported_ambient_sound_generates_valid_stereo_audio() {
            let sounds = [
                "white",
                "pink",
                "brown",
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
        fn unknown_ambient_sound_is_rejected() {
            assert!(generate_ambient_samples("not-a-sound").is_err());
        }

        #[test]
        fn every_supported_alarm_ringtone_generates_valid_pcm_audio() {
            let ringtones = [
                "sunrise_arpeggio",
                "classic_radar",
                "beacon_chime",
                "digital_alarm",
                "marimba_wake",
                "urgent_siren",
            ];
            for preset in ringtones {
                let samples = generate_chime_samples(preset, 1);
                assert!(!samples.is_empty(), "{preset}");
                assert!(samples.iter().all(|sample| sample.is_finite()), "{preset}");
                assert!(samples.iter().any(|sample| sample.abs() > f32::EPSILON), "{preset}");
                assert!(samples.iter().all(|sample| (-1.0..=1.0).contains(sample)), "{preset}");
            }
        }

        #[test]
        fn smooth_ambient_ramps_gradually_and_modulates_organically() {
            let total_frames = AMBIENT_SAMPLE_RATE as usize * 4;
            let buffer = vec![0.5_f32; total_frames * 2];
            let source = SamplesBuffer::new(2, AMBIENT_SAMPLE_RATE, buffer);
            let target = Arc::new(AtomicU32::new(1.0_f32.to_bits()));
            let mut ambient = SmoothAmbient::new(source, target.clone(), "rain");
            let first = ambient.next().unwrap();
            assert!(first.abs() < 0.01, "starts from silence rather than snapping: {first}");

            // After 100ms (2205 stereo frames = 4410 samples), gain is still ramping smoothly below target.
            let mut mid = 0.0;
            for _ in 0..4410 {
                mid = ambient.next().unwrap();
            }
            assert!(mid > 0.05 && mid < 0.45, "mid-ramp should be smoothly rising: {mid}");

            // Advance to 1.5s so the ~720ms exponential attack settles into steady-state organic modulation.
            let settled_at = AMBIENT_SAMPLE_RATE as usize * 3; // 1.5s * 2 channels
            for _ in 4411..settled_at {
                let sample = ambient.next().unwrap();
                assert!(sample.is_finite());
            }

            // Measure steady-state LFO modulation over 1.0s (2.0 channels * AMBIENT_SAMPLE_RATE).
            let steady_end = settled_at + AMBIENT_SAMPLE_RATE as usize * 2;
            let mut min_steady = f32::MAX;
            let mut max_steady = f32::MIN;
            for _ in settled_at..steady_end {
                let sample = ambient.next().unwrap();
                assert!(sample.is_finite());
                min_steady = min_steady.min(sample);
                max_steady = max_steady.max(sample);
            }
            assert!(min_steady > 0.35 && max_steady < 0.65, "bounded steady output: {min_steady}..{max_steady}");

            // Trigger fade-out and verify smooth gradual decay rather than an abrupt zero cut.
            target.store(0.0_f32.to_bits(), Ordering::Relaxed);
            let immediate_after_stop = ambient.next().unwrap();
            assert!(immediate_after_stop > 0.3, "fade-out should not snap to zero: {immediate_after_stop}");
            let mut final_sample = immediate_after_stop;
            for _ in (steady_end + 1)..(total_frames * 2) {
                final_sample = ambient.next().unwrap();
                assert!(final_sample.is_finite());
            }
            assert!(final_sample < 0.02, "should decay cleanly near silence after 1.5s: {final_sample}");
        }

        #[test]
        fn distinct_ambient_sounds_have_independent_modulation_seeds_and_safe_idle_stop() {
            assert_ne!(sound_seed("rain"), sound_seed("birds"));
            assert_ne!(sound_seed("ocean"), sound_seed("fireplace"));
            let mut engine = NativeAudioEngine::default();
            engine.stop();
            engine.release_finished_ambient();
            assert!(engine.next_ambient_cleanup_at().is_none());
        }

        #[test]
        fn ambient_start_panics_become_recoverable_playback_errors() {
            let result = recover_ambient_start::<()>(|| panic!("simulated decoder panic"));
            assert_eq!(
                result.expect_err("audio panic should be reported, not propagated"),
                "Ambient playback stopped after an internal audio error. Try Play again."
            );
        }
    }
}

pub const DESKTOP_APPLICATION_NAME: &str = "karmyatra.";

#[cfg(target_os = "linux")]
fn set_desktop_process_identity() {
    // /proc/<pid>/comm and Linux task surfaces derive the main thread name from
    // prctl. This is a task-name hint, not a GTK session-bus identity override.
    extern "C" {
        fn prctl(option: i32, arg2: usize, arg3: usize, arg4: usize, arg5: usize) -> i32;
    }
    const PR_SET_NAME: i32 = 15;
    let bytes = DESKTOP_APPLICATION_NAME.as_bytes();
    let mut name = [0u8; 16];
    let len = bytes.len().min(name.len() - 1);
    name[..len].copy_from_slice(&bytes[..len]);
    unsafe {
        let _ = prctl(PR_SET_NAME, name.as_ptr() as usize, 0, 0, 0);
    }
}

#[cfg(not(target_os = "linux"))]
fn set_desktop_process_identity() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    set_desktop_process_identity();
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init());

    #[cfg(desktop)]
    use tauri::Manager;

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(desktop::DesktopState::default())
        .manage(desktop_lifecycle::LifecycleState::default())
        .invoke_handler(tauri::generate_handler![
            google_oauth::google_oauth,
            desktop::get_desktop_diagnostics,
            desktop::update_desktop_options,
            desktop::update_tray_focus_state,
            desktop::show_focus_overlay,
            desktop::set_focus_overlay_expanded,
            desktop::open_focus_workspace_from_overlay,
            desktop::set_focus_overlay_pinned,
            desktop::get_focus_overlay_status,
            desktop::hide_focus_overlay,
            desktop::reconcile_native_alerts,
            desktop::acknowledge_native_alert,
            desktop::get_native_alert_state,
            desktop::get_native_alert_namespace,
            desktop::get_native_alert_epoch,
            desktop::bind_native_alert_namespace,
            desktop::revoke_native_alerts,
            desktop::stop_native_alerts,
            desktop::snooze_native_alert,
            desktop_lifecycle::read_active_attention,
            desktop_lifecycle::acknowledge_attention,
            desktop_lifecycle::snooze_attention,
            desktop_lifecycle::stop_all_attention,
            desktop_lifecycle::attention_panel_ready,
            desktop::preview_alert_sound,
            desktop::stop_alert_preview,
            desktop::quit_desktop_app,
            desktop_lifecycle::consume_pending_quick_capture,
            desktop_lifecycle::get_system_theme,
            desktop::start_ambient_sound,
            desktop::stop_ambient_sound,
            desktop::set_ambient_sound_volume,
            desktop_snapshots::save_workspace_snapshot,
            desktop_snapshots::load_workspace_snapshot,
            desktop_snapshots::get_workspace_snapshot_meta,
            desktop_snapshots::delete_workspace_snapshot
        ])
        .setup(|app| {
            if !desktop_lifecycle::ensure_single_instance(app.handle()).map_err(std::io::Error::other)? { app.handle().exit(0); return Ok(()); }
            if let Some((pubkey, from_env)) = desktop::resolve_updater_pubkey(app.handle()) {
                let mut updater = tauri_plugin_updater::Builder::new();
                if from_env {
                    updater = updater.pubkey(pubkey);
                }
                if let Err(error) = app.handle().plugin(updater.build()) {
                    eprintln!("[updater] Desktop updater unavailable: {error}");
                }
            }
            desktop_lifecycle::initialize(app.handle(), desktop_lifecycle::AttentionBackend { read_active: desktop::attention_read, acknowledge: desktop::attention_ack, snooze: Some(desktop::attention_snooze), stop_all: desktop::attention_stop_all }).map_err(std::io::Error::other)?;
            if let Err(error) = desktop::setup_banner_actions(app.handle()) { eprintln!("[alerts] Banner actions unavailable: {error}"); }

            let saved = desktop_lifecycle::read_saved_options(app.handle());
            if saved.close_to_background || saved.start_minimized {
                match desktop::create_tray(app.handle()) {
                    Ok(()) => {
                        let host_active = desktop_lifecycle::tray_host_available();
                        desktop_lifecycle::set_tray_available(app.handle(), host_active);
                    }
                    Err(e) => eprintln!("[desktop] Tray unavailable: {e}"),
                }
            }

            let args: Vec<String> = std::env::args().collect();
            let autostart_flag = args.iter().any(|a| a == "--autostart");
            let minimized_flag = args.iter().any(|a| a == "--minimized");
            let should_start_minimized = (autostart_flag && saved.start_minimized) || minimized_flag;

            if let Some(main) = app.get_webview_window("main") {
                desktop_lifecycle::apply_saved_window_geometry(&main);
                if should_start_minimized {
                    if !desktop_lifecycle::can_hide_to_tray(app.handle()) {
                        let _ = main.minimize();
                    }
                } else {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            }

            let state = app.state::<desktop::DesktopState>();
            let queue = state.notification_alarms.clone();
            let journal_ready = app.path().app_data_dir().map_err(|e| e.to_string()).and_then(|path| queue.initialize(path.join("alerts-v1.json")));
            if let Err(error) = &journal_ready { eprintln!("[notifications] Alert journal unavailable: {error}"); }
            let ready = journal_ready.is_ok() && desktop::start_notification_scheduler(app.handle().clone(), queue);
            state
                .notification_scheduler_ready
                .store(ready, std::sync::atomic::Ordering::Release);
            Ok(())
        })
        .on_window_event(desktop_lifecycle::handle_window_event);

    builder
        .run(tauri::generate_context!())
        .expect("karmyatra. desktop runtime failed");
}

#[cfg(all(test, desktop))]
mod desktop_tray_tests {
    use super::desktop::tray_focus_menu_state;
    use super::DESKTOP_APPLICATION_NAME;

    #[test]
    fn desktop_application_name_is_exact() {
        assert_eq!(DESKTOP_APPLICATION_NAME, "karmyatra.");
    }

    #[test]
    fn tray_focus_menu_state_matches_timer_status() {
        assert_eq!(tray_focus_menu_state("chill"), ("End Break", true));
        assert_eq!(tray_focus_menu_state("running"), ("Pause focus session", true));
        assert_eq!(tray_focus_menu_state("paused"), ("Resume focus session", true));
        assert_eq!(tray_focus_menu_state("idle"), ("Start focus session", false));
    }
}
