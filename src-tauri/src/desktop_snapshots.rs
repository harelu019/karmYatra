//! Atomic per-workspace JSON snapshots stored under OS `app_data_dir/snapshots/<hash>/`.
//! Protects offline karmyatra. workspaces on desktop against WebView cache resets.

use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufReader, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager, WebviewWindow};

const MAX_SNAPSHOT_BYTES: usize = 64 * 1024 * 1024; // 64 MB safety cap
// Serialize rotation, reads, and deletion even when native calls overlap.
static SNAPSHOT_IO: Mutex<()> = Mutex::new(());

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
    #[serde(default)]
    documents: Option<RecoveryArray>,
    #[serde(default)]
    offline_intents: Option<RecoveryArray>,
    #[serde(default)]
    account_outbox: Option<RecoveryArray>,
}

// Validate recovery-array presence and type without retaining document/history
// values. Incomplete JSON must not hide, or rotate over, a usable previous copy.
struct RecoveryArray;

impl<'de> serde::Deserialize<'de> for RecoveryArray {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ArrayVisitor;
        impl<'de> serde::de::Visitor<'de> for ArrayVisitor {
            type Value = RecoveryArray;

            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("a workspace recovery array")
            }

            fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut sequence: A) -> Result<Self::Value, A::Error> {
                while sequence.next_element::<serde::de::IgnoredAny>()?.is_some() {}
                Ok(RecoveryArray)
            }
        }
        deserializer.deserialize_seq(ArrayVisitor)
    }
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

fn supported_snapshot_header(header: &SnapshotHeader, expected_uid: &str) -> bool {
    matches!(header.version, 1 | 2)
        && header.workspace_uid == expected_uid
        && header.documents.is_some()
        && header.offline_intents.is_some()
        && (header.version == 1 || header.account_outbox.is_some())
}

// Metadata/rotation checks stream over document bodies without allocating another
// full history string. A bounded reader also handles files growing during reads.
fn read_snapshot_header_at(path: &Path, expected_uid: &str) -> Option<(u64, Option<u64>)> {
    let file = fs::File::open(path).ok()?;
    let bytes = file.metadata().ok()?.len();
    if bytes > MAX_SNAPSHOT_BYTES as u64 {
        return None;
    }
    let mut reader = BufReader::new(file.take((MAX_SNAPSHOT_BYTES + 1) as u64));
    let header: SnapshotHeader = serde_json::from_reader(&mut reader).ok()?;
    let bytes = (MAX_SNAPSHOT_BYTES + 1) as u64 - reader.get_ref().limit();
    if bytes > MAX_SNAPSHOT_BYTES as u64 {
        return None;
    }
    supported_snapshot_header(&header, expected_uid).then_some((bytes, header.saved_at))
}

fn read_valid_snapshot_at(path: &Path, expected_uid: &str) -> Option<(String, u64, Option<u64>)> {
    let file = fs::File::open(path).ok()?;
    if file.metadata().ok()?.len() > MAX_SNAPSHOT_BYTES as u64 {
        return None;
    }
    let mut text = String::new();
    file.take((MAX_SNAPSHOT_BYTES + 1) as u64).read_to_string(&mut text).ok()?;
    if text.len() > MAX_SNAPSHOT_BYTES {
        return None;
    }
    let header: SnapshotHeader = serde_json::from_str(&text).ok()?;
    if !supported_snapshot_header(&header, expected_uid) {
        return None;
    }
    let len = text.len() as u64;
    Some((text, len, header.saved_at))
}

fn save_snapshot_files(dir: &Path, workspace_uid: &str, payload: &[u8]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let latest = dir.join("latest.json");
    let previous = dir.join("previous.json");
    if read_snapshot_header_at(&latest, workspace_uid).is_some() {
        // Do not replace a good recovery copy with corrupt latest data. Backup
        // rotation itself is atomic and durable before replacing the latest file.
        let backup_tmp = previous.with_extension("json.tmp");
        fs::copy(&latest, &backup_tmp).map_err(|e| e.to_string())?;
        fs::OpenOptions::new().write(true).open(&backup_tmp)
            .and_then(|file| file.sync_all()).map_err(|e| e.to_string())?;
        replace_file_atomic(&backup_tmp, &previous)?;
    }
    write_atomic_bytes(&latest, payload)
}

// Disk sync/rotation and JSON scans can be substantial for a long-lived
// workspace. Keep them off Tauri's event loop and async executor threads.
async fn snapshot_io<T: Send + 'static>(
    operation: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = SNAPSHOT_IO.lock()
            .map_err(|_| "Workspace snapshot lock is unavailable".to_owned())?;
        operation()
    }).await.map_err(|error| format!("Workspace snapshot worker failed: {error}"))?
}

#[tauri::command]
pub async fn save_workspace_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
    payload: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    validate_workspace_uid(&workspace_uid)?;
    if payload.len() > MAX_SNAPSHOT_BYTES {
        return Err("Workspace snapshot exceeds the 64 MB desktop limit.".to_owned());
    }
    snapshot_io(move || {
        let header: SnapshotHeader = serde_json::from_str(&payload)
            .map_err(|e| format!("Workspace snapshot is invalid JSON: {e}"))?;
        if !supported_snapshot_header(&header, &workspace_uid) {
            return Err("Workspace snapshot recovery data does not match the active workspace.".to_owned());
        }
        let dir = snapshot_dir(&app, &workspace_uid)?;
        save_snapshot_files(&dir, &workspace_uid, payload.as_bytes())
    }).await
}

#[tauri::command]
pub async fn load_workspace_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    validate_workspace_uid(&workspace_uid)?;
    snapshot_io(move || {
        let dir = snapshot_dir(&app, &workspace_uid)?;
        for candidate in [dir.join("latest.json"), dir.join("previous.json")] {
            if let Some((text, _, _)) = read_valid_snapshot_at(&candidate, &workspace_uid) {
                return Ok(Some(text));
            }
        }
        Ok(None)
    }).await
}

#[tauri::command]
pub async fn get_workspace_snapshot_meta(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
) -> Result<DesktopSnapshotMeta, String> {
    ensure_main_window(&window)?;
    validate_workspace_uid(&workspace_uid)?;
    snapshot_io(move || {
        let dir = snapshot_dir(&app, &workspace_uid)?;
        for candidate in [dir.join("latest.json"), dir.join("previous.json")] {
            if let Some((bytes, saved_at)) = read_snapshot_header_at(&candidate, &workspace_uid) {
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
    }).await
}

#[tauri::command]
pub async fn delete_workspace_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    workspace_uid: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    validate_workspace_uid(&workspace_uid)?;
    snapshot_io(move || {
        let dir = snapshot_dir(&app, &workspace_uid)?;
        if dir.exists() {
            fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
        }
        Ok(())
    }).await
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

        let valid_v1 = r#"{"version":1,"workspaceUid":"user-a","savedAt":12345,"documents":[],"offlineIntents":[]}"#;
        write_atomic_bytes(&previous, valid_v1.as_bytes()).unwrap();
        fs::write(&latest, b"{corrupt").unwrap();

        assert!(read_valid_snapshot_at(&latest, "user-a").is_none());
        let (_, bytes, saved_at) = read_valid_snapshot_at(&previous, "user-a").unwrap();
        assert_eq!(bytes, valid_v1.len() as u64);
        assert_eq!(saved_at, Some(12345));
        assert!(read_valid_snapshot_at(&previous, "user-b").is_none());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn corrupt_latest_does_not_replace_previous_and_v2_remains_readable() {
        let root = std::env::temp_dir().join(format!("karmyatra-snapshot-rotation-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let previous = root.join("previous.json");
        let latest = root.join("latest.json");
        let v1 = r#"{"version":1,"workspaceUid":"user-a","savedAt":1,"documents":[],"offlineIntents":[]}"#;
        let v2 = r#"{"version":2,"workspaceUid":"user-a","savedAt":2,"documents":[],"offlineIntents":[],"accountOutbox":[]}"#;
        write_atomic_bytes(&previous, v1.as_bytes()).unwrap();
        fs::write(&latest, b"{corrupt").unwrap();
        save_snapshot_files(&root, "user-a", v2.as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(&previous).unwrap(), v1);
        assert_eq!(read_snapshot_header_at(&latest, "user-a"), Some((v2.len() as u64, Some(2))));
        assert!(read_valid_snapshot_at(&latest, "user-a").is_some());
        assert!(read_snapshot_header_at(&latest, "user-b").is_none());
        save_snapshot_files(&root, "user-a", v1.as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(&previous).unwrap(), v2);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn incomplete_latest_recovery_data_does_not_replace_previous() {
        let root = std::env::temp_dir().join(format!("karmyatra-snapshot-shape-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let previous = root.join("previous.json");
        let latest = root.join("latest.json");
        let valid = r#"{"version":2,"workspaceUid":"user-a","documents":[],"offlineIntents":[],"accountOutbox":[]}"#;
        write_atomic_bytes(&previous, valid.as_bytes()).unwrap();
        for invalid in [
            r#"{"version":2,"workspaceUid":"user-a"}"#,
            r#"{"version":2,"workspaceUid":"user-a","documents":[],"offlineIntents":[]}"#,
            r#"{"version":2,"workspaceUid":"user-a","documents":{},"offlineIntents":[],"accountOutbox":[]}"#,
            r#"{"version":2,"workspaceUid":"user-a","documents":[],"offlineIntents":null,"accountOutbox":[]}"#,
        ] {
            fs::write(&latest, invalid).unwrap();
            assert!(read_snapshot_header_at(&latest, "user-a").is_none());
            assert!(read_valid_snapshot_at(&latest, "user-a").is_none());
            save_snapshot_files(&root, "user-a", valid.as_bytes()).unwrap();
            assert_eq!(fs::read_to_string(&previous).unwrap(), valid);
        }
        let _ = fs::remove_dir_all(&root);
    }
}
