#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "linux")]
fn configure_linux_graphics_env() {
    use std::env;
    use std::path::Path;

    // Opt-in escape hatch for broken GPU drivers or headless/VM sessions.
    if env::var_os("KARMYATRA_SOFTWARE_RENDER").is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true")) {
        if env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
        if env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
            env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
        return;
    }

    // Leave DMA-BUF enabled by default so Intel and AMD GPUs keep hardware acceleration.
    // On NVIDIA + Wayland, disabling explicit sync avoids protocol crashes without
    // forcing the slow software renderer.
    let is_wayland = env::var_os("WAYLAND_DISPLAY").is_some();
    let has_nvidia_driver = Path::new("/proc/driver/nvidia/version").exists();
    if is_wayland && has_nvidia_driver && env::var_os("__NV_DISABLE_EXPLICIT_SYNC").is_none() {
        env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
    }
}

fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_graphics_env();

    karmyatra_lib::run();
}
