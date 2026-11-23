//! Atomic per-workspace JSON snapshots stored under OS `app_data_dir/snapshots/<hash>/`.
//! Protects offline karmyatra. workspaces on desktop against WebView cache resets.

use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager, WebviewWindow};

const MAX_SNAPSHOT_BYTES: usize = 64 * 1024 * 1024; // 64 MB safety cap

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSnapshotMeta {
    pub exists: bool,
    pub saved_at: Option<u64>,
    pub bytes: u64,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotHeader {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    workspace_uid: String,
    #[serde(default)]
    saved_at: Option<u64>,
}

fn ensure_main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main workspace window may manage snapshots.".to_owned());
    }
    Ok(())
}

fn validate_workspace_uid(workspace_uid: &str) -> Result<(), String> {
    if workspace_uid.is_empty()
        || workspace_uid.len() > 256
        || workspace_uid.chars().any(char::is_control)
    {
        return Err("Invalid workspace identifier.".to_owned());
    }
    Ok(())
}

fn workspace_hash(workspace_uid: &str) -> String {
    let digest = Sha256::digest(workspace_uid.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn snapshot_dir(app: &AppHandle, workspace_uid: &str) -> Result<PathBuf, String> {
    validate_workspace_uid(workspace_uid)?;
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(root.join("snapshots").join(workspace_hash(workspace_uid)))
}

fn replace_file_atomic(from: &Path, to: &Path) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        fs::rename(from, to).map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
        };
        let from_w: Vec<u16> = from.as_os_str().encode_wide().chain(Some(0)).collect();
        let to_w: Vec<u16> = to.as_os_str().encode_wide().chain(Some(0)).collect();
        if unsafe {
            MoveFileExW(
                from_w.as_ptr(),
                to_w.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        } == 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
    }
    #[cfg(unix)]
    if let Some(parent) = to.parent() {
        fs::File::open(parent)
            .and_then(|dir| dir.sync_all())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_atomic_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    replace_file_atomic(&tmp, path)
}

fn read_valid_snapshot_at(path: &Path, expected_uid: &str) -> Option<(String, u64, Option<u64>)> {
    let text = fs::read_to_string(path).ok()?;
    if text.len() > MAX_SNAPSHOT_BYTES {
        return None;
    }
    let header: SnapshotHeader = serde_json::from_str(&text).ok()?;
    if header.version != 1 || header.workspace_uid != expected_uid {
        return None;
    }
    let len = text.len() as u64;
    Some((text, len, header.saved_at))
}

#[tauri::command]
pub fn save_workspace_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
    payload: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    if payload.len() > MAX_SNAPSHOT_BYTES {
        return Err("Workspace snapshot exceeds the 64 MB desktop limit.".to_owned());
    }
    let header: SnapshotHeader = serde_json::from_str(&payload)
        .map_err(|e| format!("Workspace snapshot is invalid JSON: {e}"))?;
    if header.version != 1 || header.workspace_uid != workspace_uid {
        return Err("Workspace snapshot metadata does not match the active workspace.".to_owned());
    }

    let dir = snapshot_dir(&app, &workspace_uid)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let latest = dir.join("latest.json");
    let previous = dir.join("previous.json");

    if latest.exists() {
        // Keep the last known good copy before replacing latest.json.
        let _ = fs::copy(&latest, &previous);
    }

    write_atomic_bytes(&latest, payload.as_bytes())
}

#[tauri::command]
pub fn load_workspace_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    let dir = snapshot_dir(&app, &workspace_uid)?;
    let latest = dir.join("latest.json");
    if let Some((text, _, _)) = read_valid_snapshot_at(&latest, &workspace_uid) {
        return Ok(Some(text));
    }
    let previous = dir.join("previous.json");
    if let Some((text, _, _)) = read_valid_snapshot_at(&previous, &workspace_uid) {
        return Ok(Some(text));
    }
    Ok(None)
}

#[tauri::command]
pub fn get_workspace_snapshot_meta(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
) -> Result<DesktopSnapshotMeta, String> {
    ensure_main_window(&window)?;
    let dir = snapshot_dir(&app, &workspace_uid)?;
    for candidate in [dir.join("latest.json"), dir.join("previous.json")] {
        if let Some((_, bytes, saved_at)) = read_valid_snapshot_at(&candidate, &workspace_uid) {
            return Ok(DesktopSnapshotMeta {
                exists: true,
                saved_at,
                bytes,
            });
        }
    }
    Ok(DesktopSnapshotMeta {
        exists: false,
        saved_at: None,
        bytes: 0,
    })
}

#[tauri::command]
pub fn delete_workspace_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    let dir = snapshot_dir(&app, &workspace_uid)?;
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_validation_and_hashing_isolate_workspaces() {
        assert!(validate_workspace_uid("local-device").is_ok());
        assert!(validate_workspace_uid("").is_err());
        assert!(validate_workspace_uid("bad\nuid").is_err());
        assert_ne!(workspace_hash("local-device"), workspace_hash("user-1"));
    }

    #[test]
    fn atomic_snapshot_write_and_fallback_validation() {
        let root = std::env::temp_dir().join(format!(
            "karmyatra-snapshot-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let latest = root.join("latest.json");
        let previous = root.join("previous.json");

        let valid_v1 = r#"{"version":1,"workspaceUid":"user-a","savedAt":12345,"documents":[]}"#;
        write_atomic_bytes(&previous, valid_v1.as_bytes()).unwrap();
        fs::write(&latest, b"{corrupt").unwrap();

        assert!(read_valid_snapshot_at(&latest, "user-a").is_none());
        let (_, bytes, saved_at) = read_valid_snapshot_at(&previous, "user-a").unwrap();
        assert_eq!(bytes, valid_v1.len() as u64);
        assert_eq!(saved_at, Some(12345));
        assert!(read_valid_snapshot_at(&previous, "user-b").is_none());

        let _ = fs::remove_dir_all(&root);
    }
}
