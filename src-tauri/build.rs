fn main() {
    println!("cargo:rerun-if-env-changed=TAURI_UPDATER_PUBKEY");
    // Explicitly enable app-command ACLs. Without an app manifest, custom Rust
    // commands are callable from every window despite narrow plugin permissions.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "google_oauth",
            "get_desktop_diagnostics",
            "update_desktop_options", "update_tray_focus_state", "show_focus_overlay",
            "set_focus_overlay_expanded", "open_focus_workspace_from_overlay",
            "set_focus_overlay_pinned", "get_focus_overlay_status", "hide_focus_overlay",
            "start_ambient_sound", "stop_ambient_sound", "set_ambient_sound_volume",
            "reconcile_native_alerts", "acknowledge_native_alert", "get_native_alert_state", "get_native_alert_namespace", "get_native_alert_epoch", "bind_native_alert_namespace",
            "revoke_native_alerts", "stop_native_alerts", "snooze_native_alert",
            "read_active_attention", "acknowledge_attention", "snooze_attention", "stop_all_attention",
            "attention_panel_ready", "preview_alert_sound", "stop_alert_preview", "quit_desktop_app",
            "consume_pending_quick_capture", "get_system_theme",
            "save_workspace_snapshot", "load_workspace_snapshot", "get_workspace_snapshot_meta", "delete_workspace_snapshot",
        ])),
    ).expect("karmyatra. capability manifest could not be built");
}
