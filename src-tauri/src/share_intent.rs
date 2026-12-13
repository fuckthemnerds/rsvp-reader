// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
//! Cross-platform share intent bridge (Android ACTION_SEND / ACTION_VIEW + desktop CLI intake).

use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Runtime, plugin::TauriPlugin};

pub const SHARED_INTENT_EVENT: &str = "shared-intent";
pub const MAX_SHARED_FILE_BYTES: u64 = 150 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SharedIntentPayload {
    Text {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        subject: Option<String>,
    },
    File {
        path: String,
        filename: String,
        mime: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        uri: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PendingIntentResponse {
    #[serde(default)]
    pub intent: Option<SharedIntentPayload>,
}

#[derive(Default)]
pub struct ShareIntentState {
    pending: Mutex<VecDeque<SharedIntentPayload>>,
    allowed_files: Mutex<HashSet<PathBuf>>,
    cli_consumed: Mutex<bool>,
}

impl ShareIntentState {
    /// Queues a shared intent payload and authorizes any referenced local file path.
    pub fn enqueue(&self, payload: SharedIntentPayload) {
        self.authorize_payload(&payload);
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        pending.push_back(payload);
    }

    fn authorize_payload(&self, payload: &SharedIntentPayload) {
        if let SharedIntentPayload::File { path, .. } = payload {
            let _ = self.allow_file_path(Path::new(path));
        }
    }

    /// Canonicalizes and records a file path in the shared-file read allowlist.
    pub fn allow_file_path(&self, path: &Path) -> Result<PathBuf, String> {
        let canonical = fs::canonicalize(path)
            .map_err(|e| format!("Failed to resolve shared file path: {e}"))?;
        if !canonical.is_file() {
            return Err("Shared path is not a regular file".to_string());
        }
        let mut allowed = self
            .allowed_files
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        allowed.insert(canonical.clone());
        Ok(canonical)
    }

    /// Returns whether the given path resolves to an authorized shared file.
    pub fn is_file_allowed(&self, path: &Path) -> bool {
        let Ok(canonical) = fs::canonicalize(path) else {
            return false;
        };
        let allowed = self
            .allowed_files
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        allowed.contains(&canonical)
    }

    /// Pops and returns the oldest queued shared intent payload, if any.
    pub fn take_next(&self) -> Option<SharedIntentPayload> {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        pending.pop_front()
    }

    /// Removes and returns the oldest queued text intent without discarding queued file intents.
    pub fn take_next_text(&self) -> Option<String> {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        let idx = pending
            .iter()
            .position(|item| matches!(item, SharedIntentPayload::Text { .. }))?;
        match pending.remove(idx) {
            Some(SharedIntentPayload::Text { text, .. }) => Some(text),
            _ => None,
        }
    }

    /// Reads an allowlisted shared file up to `MAX_SHARED_FILE_BYTES`.
    pub fn read_allowed_file(&self, path: &str) -> Result<Vec<u8>, String> {
        if path.trim().is_empty() {
            return Err("Shared file path cannot be empty".to_string());
        }
        let canonical = fs::canonicalize(Path::new(path))
            .map_err(|e| format!("Failed to resolve shared file path: {e}"))?;
        let is_allowed = {
            let allowed = self
                .allowed_files
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            allowed.contains(&canonical)
        };
        if !is_allowed {
            return Err("Shared file path is not authorized".to_string());
        }
        let metadata = fs::metadata(&canonical)
            .map_err(|e| format!("Failed to inspect shared file: {e}"))?;
        if metadata.len() > MAX_SHARED_FILE_BYTES {
            return Err(format!(
                "Shared file exceeds maximum supported size ({MAX_SHARED_FILE_BYTES} bytes)"
            ));
        }
        fs::read(&canonical).map_err(|e| format!("Failed to read shared file: {e}"))
    }
}

/// Maps supported document file extensions (`.epub`, `.pdf`, `.txt`) to MIME types.
pub fn infer_mime_from_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "epub" => Some("application/epub+zip"),
        "pdf" => Some("application/pdf"),
        "txt" => Some("text/plain"),
        _ => None,
    }
}

/// Extracts shared URL or plain-text payload from desktop CLI arguments.
pub fn extract_shared_text_from_args(args: &[String]) -> Option<String> {
    for (i, arg) in args.iter().enumerate() {
        if (arg == "--shared-text" || arg == "--share") && i + 1 < args.len() {
            return Some(args[i + 1].clone());
        }
        if let Some(stripped) = arg.strip_prefix("--shared-text=") {
            return Some(stripped.to_string());
        }
        if let Some(stripped) = arg.strip_prefix("--share=") {
            return Some(stripped.to_string());
        }
    }
    for arg in args.iter().skip(1) {
        if arg.starts_with("http://") || arg.starts_with("https://") {
            return Some(arg.clone());
        }
    }
    None
}

/// Extracts either a text/URL share or a local `.epub`/`.pdf`/`.txt` file from desktop CLI arguments.
pub fn extract_shared_intent_from_args(args: &[String]) -> Option<SharedIntentPayload> {
    if let Some(text) = extract_shared_text_from_args(args) {
        return Some(SharedIntentPayload::Text {
            text,
            subject: None,
        });
    }
    for arg in args.iter().skip(1) {
        if arg.starts_with('-') {
            continue;
        }
        let path = Path::new(arg);
        if let Some(mime) = infer_mime_from_path(path) {
            if path.is_file() {
                let filename = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("shared-book")
                    .to_string();
                return Some(SharedIntentPayload::File {
                    path: path.to_string_lossy().to_string(),
                    filename,
                    mime: mime.to_string(),
                    uri: None,
                });
            }
        }
    }
    None
}

#[cfg(target_os = "android")]
struct AndroidSharePlugin<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RegisterListenerPayload {
    event: String,
    handler: tauri::ipc::Channel,
}

#[cfg(target_os = "android")]
fn deliver_runtime_intent<R: Runtime>(app: &AppHandle<R>, payload: SharedIntentPayload) {
    use tauri::Emitter;

    if let Some(state) = app.try_state::<ShareIntentState>() {
        state.authorize_payload(&payload);
    }
    let _ = app.emit(SHARED_INTENT_EVENT, &payload);
}

#[cfg(target_os = "android")]
fn query_android_pending_intent<R: Runtime>(app: &AppHandle<R>) -> Option<SharedIntentPayload> {
    let plugin = app.try_state::<AndroidSharePlugin<R>>()?;
    plugin
        .0
        .run_mobile_plugin::<PendingIntentResponse>("getPendingIntent", serde_json::json!({}))
        .ok()
        .and_then(|resp| resp.intent)
}

/// Initializes the internal Tauri v2 share-intent state and Android Kotlin plugin bridge.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("share-intent")
        .setup(|app, _api| {
            app.manage(ShareIntentState::default());

            #[cfg(target_os = "android")]
            {
                let handle = _api.register_android_plugin("com.rsvp.reader", "ShareIntentPlugin")?;
                let app_handle = app.clone();
                let channel = tauri::ipc::Channel::new(move |message| {
                    if let tauri::ipc::InvokeResponseBody::Json(json) = message {
                        if let Ok(payload) = serde_json::from_str::<SharedIntentPayload>(&json) {
                            deliver_runtime_intent(&app_handle, payload);
                        }
                    }
                    Ok(())
                });
                let _ = handle.run_mobile_plugin::<serde_json::Value>(
                    "registerListener",
                    RegisterListenerPayload {
                        event: SHARED_INTENT_EVENT.to_string(),
                        handler: channel,
                    },
                );
                app.manage(AndroidSharePlugin(handle));
            }

            Ok(())
        })
        .build()
}

/// Consumes the next initial shared intent (text, URL, or file) on startup.
pub fn take_initial_shared_intent<R: Runtime>(app: &AppHandle<R>) -> Option<SharedIntentPayload> {
    let state = app.try_state::<ShareIntentState>()?;

    if let Some(payload) = state.take_next() {
        state.authorize_payload(&payload);
        return Some(payload);
    }

    #[cfg(target_os = "android")]
    if let Some(payload) = query_android_pending_intent(app) {
        state.authorize_payload(&payload);
        return Some(payload);
    }

    let mut consumed = state.cli_consumed.lock().unwrap_or_else(|e| e.into_inner());
    if *consumed {
        return None;
    }
    *consumed = true;
    drop(consumed);

    let args: Vec<String> = std::env::args().collect();
    let payload = extract_shared_intent_from_args(&args)?;
    state.authorize_payload(&payload);
    Some(payload)
}

/// Consumes the next initial shared text/URL payload without dropping queued file intents.
pub fn take_initial_shared_text<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let state = app.try_state::<ShareIntentState>()?;

    if let Some(text) = state.take_next_text() {
        return Some(text);
    }

    #[cfg(target_os = "android")]
    if let Some(payload) = query_android_pending_intent(app) {
        match payload {
            SharedIntentPayload::Text { text, .. } => return Some(text),
            file_payload @ SharedIntentPayload::File { .. } => {
                // Preserve file intents so a subsequent get_initial_shared_intent call receives them.
                state.enqueue(file_payload);
                return None;
            }
        }
    }

    let mut consumed = state.cli_consumed.lock().unwrap_or_else(|e| e.into_inner());
    if *consumed {
        return None;
    }
    let args: Vec<String> = std::env::args().collect();
    if let Some(text) = extract_shared_text_from_args(&args) {
        *consumed = true;
        return Some(text);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_shared_intent_payload_json_roundtrip() {
        let text_json = r#"{"kind":"text","text":"https://example.com/article","subject":"Speed Reading"}"#;
        let parsed_text: SharedIntentPayload = serde_json::from_str(text_json).unwrap();
        assert_eq!(
            parsed_text,
            SharedIntentPayload::Text {
                text: "https://example.com/article".to_string(),
                subject: Some("Speed Reading".to_string()),
            }
        );

        let bare_text_json = r#"{"kind":"text","text":"Plain clipboard excerpt"}"#;
        let parsed_bare: SharedIntentPayload = serde_json::from_str(bare_text_json).unwrap();
        assert_eq!(
            parsed_bare,
            SharedIntentPayload::Text {
                text: "Plain clipboard excerpt".to_string(),
                subject: None,
            }
        );

        let file_json = r#"{"kind":"file","path":"/data/cache/shared-imports/book.epub","filename":"book.epub","mime":"application/epub+zip","uri":"content://downloads/public_downloads/1"}"#;
        let parsed_file: SharedIntentPayload = serde_json::from_str(file_json).unwrap();
        assert_eq!(
            parsed_file,
            SharedIntentPayload::File {
                path: "/data/cache/shared-imports/book.epub".to_string(),
                filename: "book.epub".to_string(),
                mime: "application/epub+zip".to_string(),
                uri: Some("content://downloads/public_downloads/1".to_string()),
            }
        );

        let empty_resp: PendingIntentResponse = serde_json::from_str("{}").unwrap();
        assert_eq!(empty_resp.intent, None);

        let null_resp: PendingIntentResponse = serde_json::from_str(r#"{"intent":null}"#).unwrap();
        assert_eq!(null_resp.intent, None);

        let present_resp: PendingIntentResponse =
            serde_json::from_str(&format!(r#"{{"intent":{file_json}}}"#)).unwrap();
        assert_eq!(present_resp.intent, Some(parsed_file));
    }

    #[test]
    fn test_extract_shared_intent_from_args_text_and_files() {
        let text_args = vec![
            "rsvp-reader".to_string(),
            "--shared-text".to_string(),
            "hello world".to_string(),
        ];
        assert_eq!(
            extract_shared_intent_from_args(&text_args),
            Some(SharedIntentPayload::Text {
                text: "hello world".to_string(),
                subject: None,
            })
        );

        let share_args = vec![
            "rsvp-reader".to_string(),
            "--share=example text".to_string(),
        ];
        assert_eq!(
            extract_shared_intent_from_args(&share_args),
            Some(SharedIntentPayload::Text {
                text: "example text".to_string(),
                subject: None,
            })
        );

        let url_args = vec![
            "rsvp-reader".to_string(),
            "https://example.org/essay".to_string(),
        ];
        assert_eq!(
            extract_shared_intent_from_args(&url_args),
            Some(SharedIntentPayload::Text {
                text: "https://example.org/essay".to_string(),
                subject: None,
            })
        );

        let tmp_dir =
            std::env::temp_dir().join(format!("rsvp_cli_intent_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&tmp_dir).unwrap();

        let epub_path = tmp_dir.join("sample.epub");
        let pdf_path = tmp_dir.join("paper.PDF");
        let txt_path = tmp_dir.join("notes.txt");
        let exe_path = tmp_dir.join("program.exe");
        fs::write(&epub_path, b"epub").unwrap();
        fs::write(&pdf_path, b"pdf").unwrap();
        fs::write(&txt_path, b"txt").unwrap();
        fs::write(&exe_path, b"exe").unwrap();

        assert_eq!(
            extract_shared_intent_from_args(&[
                "rsvp-reader".to_string(),
                epub_path.to_string_lossy().to_string(),
            ]),
            Some(SharedIntentPayload::File {
                path: epub_path.to_string_lossy().to_string(),
                filename: "sample.epub".to_string(),
                mime: "application/epub+zip".to_string(),
                uri: None,
            })
        );
        assert_eq!(
            extract_shared_intent_from_args(&[
                "rsvp-reader".to_string(),
                pdf_path.to_string_lossy().to_string(),
            ]),
            Some(SharedIntentPayload::File {
                path: pdf_path.to_string_lossy().to_string(),
                filename: "paper.PDF".to_string(),
                mime: "application/pdf".to_string(),
                uri: None,
            })
        );
        assert_eq!(
            extract_shared_intent_from_args(&[
                "rsvp-reader".to_string(),
                txt_path.to_string_lossy().to_string(),
            ]),
            Some(SharedIntentPayload::File {
                path: txt_path.to_string_lossy().to_string(),
                filename: "notes.txt".to_string(),
                mime: "text/plain".to_string(),
                uri: None,
            })
        );
        assert_eq!(
            extract_shared_intent_from_args(&[
                "rsvp-reader".to_string(),
                exe_path.to_string_lossy().to_string(),
            ]),
            None
        );
        assert_eq!(
            extract_shared_intent_from_args(&[
                "rsvp-reader".to_string(),
                tmp_dir.join("missing.epub").to_string_lossy().to_string(),
            ]),
            None
        );

        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_share_intent_state_preserves_file_when_taking_text() {
        let state = ShareIntentState::default();
        let file_payload = SharedIntentPayload::File {
            path: "/tmp/nonexistent-book.epub".to_string(),
            filename: "nonexistent-book.epub".to_string(),
            mime: "application/epub+zip".to_string(),
            uri: None,
        };
        let text_payload = SharedIntentPayload::Text {
            text: "https://example.com".to_string(),
            subject: None,
        };

        state.enqueue(file_payload.clone());
        state.enqueue(text_payload);

        assert_eq!(
            state.take_next_text(),
            Some("https://example.com".to_string())
        );
        assert_eq!(state.take_next_text(), None);
        assert_eq!(state.take_next(), Some(file_payload));
        assert_eq!(state.take_next(), None);
    }

    #[test]
    fn test_read_allowed_file_enforces_allowlist() {
        let tmp_dir =
            std::env::temp_dir().join(format!("rsvp_allow_file_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&tmp_dir).unwrap();

        let allowed_path = tmp_dir.join("allowed.epub");
        let denied_path = tmp_dir.join("denied.epub");
        fs::write(&allowed_path, b"PK\x03\x04allowed-epub-bytes").unwrap();
        fs::write(&denied_path, b"secret-data").unwrap();

        let state = ShareIntentState::default();
        state.enqueue(SharedIntentPayload::File {
            path: allowed_path.to_string_lossy().to_string(),
            filename: "allowed.epub".to_string(),
            mime: "application/epub+zip".to_string(),
            uri: None,
        });

        assert!(state.is_file_allowed(&allowed_path));
        assert!(!state.is_file_allowed(&denied_path));

        let read_ok = state
            .read_allowed_file(&allowed_path.to_string_lossy())
            .unwrap();
        assert_eq!(read_ok, b"PK\x03\x04allowed-epub-bytes");

        let err_denied = state
            .read_allowed_file(&denied_path.to_string_lossy())
            .unwrap_err();
        assert!(
            err_denied.contains("not authorized"),
            "unexpected error: {err_denied}"
        );

        assert!(state.read_allowed_file("   ").is_err());

        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_infer_mime_from_path() {
        assert_eq!(
            infer_mime_from_path(Path::new("/a/b/book.epub")),
            Some("application/epub+zip")
        );
        assert_eq!(
            infer_mime_from_path(Path::new("/a/b/BOOK.EPUB")),
            Some("application/epub+zip")
        );
        assert_eq!(
            infer_mime_from_path(Path::new("/a/b/paper.pdf")),
            Some("application/pdf")
        );
        assert_eq!(
            infer_mime_from_path(Path::new("/a/b/note.txt")),
            Some("text/plain")
        );
        assert_eq!(infer_mime_from_path(Path::new("/a/b/image.png")), None);
        assert_eq!(infer_mime_from_path(Path::new("/a/b/noext")), None);
    }
}
