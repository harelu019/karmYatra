#[cfg(desktop)]
mod desktop {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    };

    use tauri::{
        menu::{Menu, MenuItem, PredefinedMenuItem},
        tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
        AppHandle, Emitter, Manager, State, Window, WindowEvent,
    };

    const QUICK_CAPTURE_SHORTCUT: &str = "Ctrl+Alt+Space";

    #[derive(Default)]
    pub struct DesktopState {
        close_to_tray: AtomicBool,
        quick_capture_enabled: AtomicBool,
        tray: Mutex<Option<TrayIcon>>,
        focus_action: Mutex<Option<MenuItem<tauri::Wry>>>,
        end_focus_action: Mutex<Option<MenuItem<tauri::Wry>>>,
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
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(desktop::DesktopState::default())
        .invoke_handler(tauri::generate_handler![
            desktop::update_desktop_options,
            desktop::update_tray_focus_state
        ])
        .on_window_event(desktop::close_window_to_tray);

    builder
        .run(tauri::generate_context!())
        .expect("Karmyatra desktop runtime failed");
}
