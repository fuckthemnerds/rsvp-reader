// Copyright (c) 2026 fuckthemnerds and the rsvp-reader contributors
// SPDX-License-Identifier: GPL-2.0-or-later
use tauri::Manager;

const MAX_FETCH_BODY_BYTES: usize = 10 * 1024 * 1024;

fn append_bounded_body(body: &mut Vec<u8>, chunk: &[u8], max_bytes: usize) -> Result<(), String> {
    if chunk.len() > max_bytes.saturating_sub(body.len()) {
        return Err(format!(
            "Response body exceeds the {} byte limit",
            max_bytes
        ));
    }
    body.extend_from_slice(chunk);
    Ok(())
}

async fn read_bounded<R: tokio::io::AsyncRead + Unpin>(reader: R) -> Result<Vec<u8>, String> {
    use tokio::io::AsyncReadExt;

    let mut limited = reader.take((MAX_FETCH_BODY_BYTES + 1) as u64);
    let mut body = Vec::with_capacity(MAX_FETCH_BODY_BYTES.min(64 * 1024));
    limited
        .read_to_end(&mut body)
        .await
        .map_err(|e| format!("Failed to read response: {}", e))?;
    if body.len() > MAX_FETCH_BODY_BYTES {
        return Err(format!(
            "Response body exceeds the {} byte limit",
            MAX_FETCH_BODY_BYTES
        ));
    }
    Ok(body)
}

fn decode_response_body(body: &[u8], content_type: Option<&str>) -> String {
    let charset = content_type.and_then(|value| {
        value.split(';').find_map(|parameter| {
            let (name, value) = parameter.trim().split_once('=')?;
            name.trim()
                .eq_ignore_ascii_case("charset")
                .then(|| value.trim().trim_matches(['"', '\'']))
        })
    });
    let encoding = charset
        .and_then(|label| encoding_rs::Encoding::for_label(label.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    encoding.decode(body).0.into_owned()
}

async fn fetch_response_text(mut response: reqwest::Response) -> Result<String, String> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_FETCH_BODY_BYTES as u64)
    {
        return Err(format!(
            "Response body exceeds the {} byte limit",
            MAX_FETCH_BODY_BYTES
        ));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let mut body = Vec::with_capacity(
        response
            .content_length()
            .unwrap_or(0)
            .min(MAX_FETCH_BODY_BYTES as u64) as usize,
    );
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Failed to read response: {}", e))?
    {
        append_bounded_body(&mut body, &chunk, MAX_FETCH_BODY_BYTES)?;
    }
    Ok(decode_response_body(&body, content_type.as_deref()))
}

pub mod share_intent;
pub use share_intent::extract_shared_text_from_args;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(share_intent::init())
        .invoke_handler(tauri::generate_handler![
            fetch_url,
            hash_file_md5,
            get_initial_shared_text,
            get_initial_shared_intent,
            read_shared_file,
            sync_read,
            sync_write,
            sync_delete,
            sync_list,
            sync_list_all,
            set_sync_root,
            write_export_file,
            get_platform_diagnostics
        ])
        .setup(|_app| {
            #[cfg(all(debug_assertions, desktop))]
            if let Some(window) = _app.get_webview_window("main") {
                window.open_devtools();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

pub fn is_disallowed_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            let octets = v4.octets();
            let is_cgnat = octets[0] == 100 && (octets[1] & 0b1100_0000) == 64;
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_unspecified()
                || v4.is_multicast()
                || is_cgnat
        }
        std::net::IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_disallowed_ip(std::net::IpAddr::V4(mapped));
            }
            let seg0 = v6.segments()[0];
            let is_ula = (seg0 & 0xfe00) == 0xfc00;
            let is_unicast_link_local = (seg0 & 0xffc0) == 0xfe80;
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || is_ula
                || is_unicast_link_local
        }
    }
}

pub fn validate_public_url(url: &reqwest::Url) -> Result<(), String> {
    match url.scheme() {
        "http" | "https" => {}
        scheme => return Err(format!("Blocked URL scheme: {}", scheme)),
    }
    let host = url
        .host_str()
        .ok_or_else(|| "Blocked URL: missing host".to_string())?;
    let host_trimmed = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = host_trimmed.parse::<std::net::IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err(format!("Blocked private or local IP address: {}", ip));
        }
        return Ok(());
    }
    let lower = host_trimmed.trim_end_matches('.').to_ascii_lowercase();
    if lower.is_empty()
        || lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
        || lower == "ip6-localhost"
        || lower == "ip6-loopback"
    {
        return Err(format!("Blocked local host: {}", host));
    }
    Ok(())
}

pub fn curl_fetch_args(url: &str) -> Vec<String> {
    vec![
        "-fsL".to_string(),
        "--proto".to_string(),
        "=http,https".to_string(),
        "--proto-redir".to_string(),
        "=http,https".to_string(),
        "--max-redirs".to_string(),
        "10".to_string(),
        "--max-filesize".to_string(),
        "10485760".to_string(),
        "--max-time".to_string(),
        "15".to_string(),
        "-H".to_string(),
        "User-Agent: Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0".to_string(),
        "-H".to_string(),
        "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8".to_string(),
        "-H".to_string(),
        "Accept-Language: en-US,en;q=0.5".to_string(),
        "--compressed".to_string(),
        url.to_string(),
    ]
}

async fn fetch_via_curl(url: &str) -> Result<String, String> {
    let args = curl_fetch_args(url);
    let mut child = tokio::process::Command::new("curl")
        .args(&args)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("curl execution error: {}", e))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "curl stdout unavailable".to_string())?;
    let body = match read_bounded(stdout).await {
        Ok(body) => body,
        Err(err) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err(err);
        }
    };
    let status = child
        .wait()
        .await
        .map_err(|e| format!("curl execution error: {}", e))?;

    if status.success() {
        let text = String::from_utf8_lossy(&body).to_string();
        if text.trim().len() > 50 {
            return Ok(text);
        }
    }
    Err("curl returned empty or error response".to_string())
}

pub fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 10 {
                return attempt.error("Too many redirects");
            }
            if let Err(msg) = validate_public_url(attempt.url()) {
                return attempt.error(msg);
            }
            attempt.follow()
        }))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))
}

async fn fetch_url_internal(url: String, enforce_public_host: bool) -> Result<String, String> {
    let mut normalized = url.trim().to_string();
    if !normalized.starts_with("http://") && !normalized.starts_with("https://") {
        normalized = format!("https://{}", normalized);
    }

    if enforce_public_host {
        let parsed = reqwest::Url::parse(&normalized)
            .map_err(|e| format!("Invalid URL: {}", e))?;
        validate_public_url(&parsed)?;
    }

    let client = if enforce_public_host {
        build_http_client()?
    } else {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::limited(10))
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {}", e))?
    };

    let req_res = client
        .get(&normalized)
        .header(
            "User-Agent",
            "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
        )
        .header(
            "Accept",
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        )
        .header("Accept-Language", "en-US,en;q=0.5")
        .header("Upgrade-Insecure-Requests", "1")
        .header("Sec-Fetch-Dest", "document")
        .header("Sec-Fetch-Mode", "navigate")
        .header("Sec-Fetch-Site", "none")
        .header("Sec-Fetch-User", "?1")
        .send()
        .await;

    if let Err(ref e) = req_res {
        if enforce_public_host && (e.is_redirect() || e.to_string().contains("Blocked")) {
            return Err(format!("Request blocked: {}", e));
        }
    }

    let need_fallback = match &req_res {
        Ok(r) => r.status() == reqwest::StatusCode::FORBIDDEN || !r.status().is_success(),
        Err(_) => true,
    };

    if need_fallback {
        if let Ok(curl_text) = fetch_via_curl(&normalized).await {
            return Ok(curl_text);
        }
    }

    let response = req_res.map_err(|e| format!("Request failed: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        if status == reqwest::StatusCode::FORBIDDEN {
            return Err("HTTP 403: Forbidden (This website blocks automated scrapers or requires login/CAPTCHA verification)".to_string());
        }
        return Err(format!(
            "HTTP {}: {}",
            status.as_u16(),
            status.canonical_reason().unwrap_or("Error")
        ));
    }

    fetch_response_text(response).await
}

#[tauri::command]
async fn fetch_url(url: String) -> Result<String, String> {
    fetch_url_internal(url, true).await
}

#[tauri::command]
fn hash_file_md5(path: String) -> Result<String, String> {
    use std::io::{BufReader, Read};
    let file = fs::File::open(&path).map_err(|e| format!("Failed to open file: {}", e))?;
    let mut reader = BufReader::new(file);
    let mut context = md5::Context::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut total_read = 0usize;
    const MAX_BYTES: usize = 10_000_000;

    while total_read < MAX_BYTES {
        let to_read = (MAX_BYTES - total_read).min(buffer.len());
        let n = reader.read(&mut buffer[..to_read]).map_err(|e| format!("Failed to read file: {}", e))?;
        if n == 0 {
            break;
        }
        context.consume(&buffer[..n]);
        total_read += n;
    }

    let digest = context.compute();
    Ok(format!("{:x}", digest))
}

#[tauri::command]
fn get_initial_shared_text(app: tauri::AppHandle) -> Option<String> {
    share_intent::take_initial_shared_text(&app)
}

#[tauri::command]
fn get_initial_shared_intent(app: tauri::AppHandle) -> Option<share_intent::SharedIntentPayload> {
    share_intent::take_initial_shared_intent(&app)
}

#[tauri::command]
fn read_shared_file(app: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let state = app
        .try_state::<share_intent::ShareIntentState>()
        .ok_or_else(|| "ShareIntentState is not initialized".to_string())?;
    let bytes = state.read_allowed_file(&path)?;
    Ok(tauri::ipc::Response::new(bytes))
}

use std::fs;
use md5;
use reqwest;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub static SYNC_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);
static NVIDIA_DETECTED: OnceLock<bool> = OnceLock::new();

pub fn canonical_sync_path(path: &str) -> Result<PathBuf, String> {
    let guard = SYNC_ROOT.lock().unwrap_or_else(|e| e.into_inner());
    let root = guard
        .as_ref()
        .ok_or_else(|| "Sync root is not configured".to_string())?
        .clone();
    drop(guard);

    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Failed to canonicalize sync root: {}", e))?;

    enum TailComp {
        Normal(std::ffi::OsString),
        CurDir,
        ParentDir,
        Invalid,
    }
    let requested = Path::new(path);
    let mut existing = requested.to_path_buf();
    let mut tail: Vec<TailComp> = Vec::new();
    while !existing.exists() {
        let comp = match existing.components().next_back() {
            Some(std::path::Component::Normal(s)) => TailComp::Normal(s.to_os_string()),
            Some(std::path::Component::CurDir) => TailComp::CurDir,
            Some(std::path::Component::ParentDir) => TailComp::ParentDir,
            Some(std::path::Component::RootDir | std::path::Component::Prefix(_)) => TailComp::Invalid,
            None => break,
        };
        tail.push(comp);
        if !existing.pop() {
            break;
        }
    }

    let mut resolved = existing
        .canonicalize()
        .map_err(|e| format!("Failed to canonicalize sync path ancestor: {}", e))?;

    for comp in tail.into_iter().rev() {
        match comp {
            TailComp::Normal(seg) => resolved.push(seg),
            TailComp::CurDir => {}
            TailComp::ParentDir => {
                if !resolved.pop() {
                    return Err("Path traversal outside root".to_string());
                }
            }
            TailComp::Invalid => {
                return Err("Invalid path component in sync path".to_string());
            }
        }
    }

    if !resolved.starts_with(&canonical_root) {
        return Err(format!("Path outside sync root: {}", resolved.display()));
    }
    Ok(resolved)
}

#[tauri::command]
fn set_sync_root(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        let mut guard = SYNC_ROOT.lock().unwrap_or_else(|e| e.into_inner());
        *guard = None;
        return Ok(());
    }
    fs::create_dir_all(trimmed)
        .map_err(|e| format!("Failed to create sync root directory: {}", e))?;
    let canonical = Path::new(trimmed)
        .canonicalize()
        .map_err(|e| format!("Failed to canonicalize sync root: {}", e))?;
    let mut guard = SYNC_ROOT.lock().unwrap_or_else(|e| e.into_inner());
    *guard = Some(canonical);
    Ok(())
}

#[tauri::command]
fn sync_read(path: String) -> Result<String, String> {
    let path = canonical_sync_path(&path)?;
    fs::read_to_string(&path).map_err(|e| format!("Failed to read sync file: {}", e))
}

#[tauri::command]
fn sync_write(path: String, content: String) -> Result<(), String> {
    let path = canonical_sync_path(&path)?;
    // Ensure parent directory exists
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir: {}", e))?;
        }
    }
    let tmp_path = format!("{}.tmp.{}", path.display(), uuid::Uuid::new_v4());
    let write_res = (|| -> std::io::Result<()> {
        fs::write(&tmp_path, &content)?;
        let f = fs::File::open(&tmp_path)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp_path, &path)?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to write sync file: {}", err));
    }
    Ok(())
}

#[tauri::command]
fn write_export_file(path: String, content: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Export path cannot be empty".to_string());
    }
    let target = Path::new(trimmed);
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    match ext.as_deref() {
        Some("md") | Some("json") => {}
        _ => {
            return Err("Export path must have a .md or .json extension".to_string());
        }
    }
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create export dir: {}", e))?;
        }
    }
    let tmp_path = format!("{}.tmp.{}", target.display(), uuid::Uuid::new_v4());
    let write_res = (|| -> std::io::Result<()> {
        fs::write(&tmp_path, &content)?;
        let f = fs::File::open(&tmp_path)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp_path, target)?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to write export file: {}", err));
    }
    Ok(())
}

#[tauri::command]
fn sync_delete(path: String) -> Result<(), String> {
    let path = canonical_sync_path(&path)?;
    fs::remove_file(&path).map_err(|e| format!("Failed to delete sync file: {}", e))
}

#[tauri::command]
fn sync_list(dir: String) -> Result<Vec<String>, String> {
    let dir = canonical_sync_path(&dir)?;
    let entries = fs::read_dir(&dir).map_err(|e| format!("Failed to read dir: {}", e))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Dir entry error: {}", e))?;
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
            if is_book_state_file(name) {
                files.push(name.to_string());
            }
        }
    }
    Ok(files)
}

#[tauri::command]
fn sync_list_all(dir: String) -> Result<Vec<String>, String> {
    let dir = canonical_sync_path(&dir)?;
    let entries = fs::read_dir(&dir).map_err(|e| format!("Failed to read dir: {}", e))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Dir entry error: {}", e))?;
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
            files.push(name.to_string());
        }
    }
    Ok(files)
}

fn is_book_state_file(name: &str) -> bool {
    if !name.ends_with(".json") || name.starts_with('.') {
        return false;
    }
    if name.contains(".notes.") || name.ends_with(".notes.json") {
        return false;
    }
    if name.contains(".sync-conflict-") {
        return false;
    }
    if name.contains(".tmp.") || name.contains(".tmp") {
        return false;
    }
    true
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PlatformDiagnostics {
    pub os: String,
    pub wayland_active: bool,
    pub nvidia_detected: bool,
    pub dmabuf_disabled: bool,
    pub explicit_sync_disabled: bool,
}

pub fn is_wayland_display(wayland_display: Option<&str>) -> bool {
    wayland_display
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false)
}

pub fn should_apply_nvidia_wayland_guard(
    wayland_display: Option<&str>,
    nvidia_detected: bool,
) -> bool {
    is_wayland_display(wayland_display) && nvidia_detected
}

pub fn detect_nvidia_on_wayland() -> bool {
    should_apply_nvidia_wayland_guard(
        std::env::var("WAYLAND_DISPLAY").ok().as_deref(),
        detect_nvidia(),
    )
}

pub fn detect_nvidia() -> bool {
    // Check /proc/driver/nvidia/version exists
    if std::path::Path::new("/proc/driver/nvidia/version").exists() {
        return true;
    }
    // Check EGL renderer reports NVIDIA while WAYLAND_DISPLAY is set
    if is_wayland_display(std::env::var("WAYLAND_DISPLAY").ok().as_deref()) {
        if let Ok(output) = std::process::Command::new("glxinfo").arg("-B").output() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if stdout.to_lowercase().contains("nvidia") {
                return true;
            }
        }
        // Fallback: check eglinfo if available
        if let Ok(output) = std::process::Command::new("eglinfo").output() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if stdout.to_lowercase().contains("nvidia") {
                return true;
            }
        }
    }
    false
}

#[tauri::command]
fn get_platform_diagnostics() -> PlatformDiagnostics {
    let os = std::env::consts::OS.to_string();
    let wayland_active = std::env::var("WAYLAND_DISPLAY")
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);
    let nvidia_detected = *NVIDIA_DETECTED.get_or_init(detect_nvidia);
    let dmabuf_disabled = std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").as_deref() == Ok("1");
    let explicit_sync_disabled = std::env::var("__NV_DISABLE_EXPLICIT_SYNC").as_deref() == Ok("1");

    PlatformDiagnostics {
        os,
        wayland_active,
        nvidia_detected,
        dmabuf_disabled,
        explicit_sync_disabled,
    }
}

pub fn discover_gsettings_schema_paths() -> Vec<std::path::PathBuf> {
    let mut results: Vec<std::path::PathBuf> = Vec::new();

    macro_rules! add_if_valid {
        ($p:expr) => {
            let p = $p;
            if p.join("gschemas.compiled").exists() && !results.contains(&p) {
                results.push(p);
            }
        };
    }

    // Check GSETTINGS_SCHEMA_DIR first
    if let Ok(schema_dir) = std::env::var("GSETTINGS_SCHEMA_DIR") {
        for dir in std::env::split_paths(&schema_dir) {
            add_if_valid!(dir.clone());
            if dir.file_name().and_then(|s| s.to_str()) != Some("schemas") {
                add_if_valid!(dir.join("glib-2.0/schemas"));
            }
        }
    }

    // Check existing XDG_DATA_DIRS entries
    if let Ok(xdg) = std::env::var("XDG_DATA_DIRS") {
        for dir in std::env::split_paths(&xdg) {
            add_if_valid!(dir.join("glib-2.0/schemas"));
            add_if_valid!(dir);
        }
    }

    // 1. Check /run/current-system/sw/share/gsettings-schemas/*/glib-2.0/schemas
    let current_system_schemas = std::path::Path::new("/run/current-system/sw/share/gsettings-schemas");
    if let Ok(entries) = std::fs::read_dir(current_system_schemas) {
        for entry in entries.flatten() {
            add_if_valid!(entry.path().join("glib-2.0/schemas"));
        }
    }
    add_if_valid!(std::path::PathBuf::from("/run/current-system/sw/share/glib-2.0/schemas"));

    // 2. Check standard Linux paths: /usr/share/glib-2.0/schemas, /usr/local/share/glib-2.0/schemas
    add_if_valid!(std::path::PathBuf::from("/usr/share/glib-2.0/schemas"));
    add_if_valid!(std::path::PathBuf::from("/usr/local/share/glib-2.0/schemas"));

    // Short-circuit before scanning /nix/store if we already have valid schema paths
    if !results.is_empty() {
        return results;
    }

    // 3. Scan /nix/store for gtk+3-* and gsettings-desktop-schemas-*
    let nix_store = std::path::Path::new("/nix/store");
    if nix_store.is_dir() {
        if let Ok(entries) = std::fs::read_dir(nix_store) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_str = name.to_string_lossy();
                if name_str.contains("-gtk+3-") || name_str.contains("-gsettings-desktop-schemas-") {
                    let share_schemas = entry.path().join("share/gsettings-schemas");
                    if let Ok(sub_entries) = std::fs::read_dir(&share_schemas) {
                        for sub in sub_entries.flatten() {
                            add_if_valid!(sub.path().join("glib-2.0/schemas"));
                        }
                    }
                }
            }
        }
    }

    results
}

pub fn configure_gsettings_environment() {
    #[cfg(target_os = "linux")]
    {
        let paths = discover_gsettings_schema_paths();
        if !paths.is_empty() {
            // Join discovered paths with any existing GSETTINGS_SCHEMA_DIR
            let mut schema_dirs = paths.clone();
            if let Ok(current_schema_dir) = std::env::var("GSETTINGS_SCHEMA_DIR") {
                for p in std::env::split_paths(&current_schema_dir) {
                    if !schema_dirs.contains(&p) {
                        schema_dirs.push(p);
                    }
                }
            }
            if let Ok(joined) = std::env::join_paths(schema_dirs) {
                unsafe { std::env::set_var("GSETTINGS_SCHEMA_DIR", joined) };
            }

            // For each <dir>/glib-2.0/schemas path, find its parent share/gsettings-schemas/* root (or data root)
            // and prepend to XDG_DATA_DIRS
            let mut data_dirs: Vec<std::path::PathBuf> = Vec::new();
            for p in &paths {
                if let Some(parent) = p.parent().and_then(|glib| glib.parent()) {
                    let parent_buf = parent.to_path_buf();
                    if !data_dirs.contains(&parent_buf) {
                        data_dirs.push(parent_buf);
                    }
                }
            }
            if let Ok(current_xdg) = std::env::var("XDG_DATA_DIRS") {
                for p in std::env::split_paths(&current_xdg) {
                    if !data_dirs.contains(&p) {
                        data_dirs.push(p);
                    }
                }
            }
            if let Ok(joined) = std::env::join_paths(data_dirs) {
                unsafe { std::env::set_var("XDG_DATA_DIRS", joined) };
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    static TEST_SYNC_ROOT_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn test_sync_read_write_delete() {
        let _sync_guard = TEST_SYNC_ROOT_LOCK.lock().unwrap();
        let temp_dir = std::env::temp_dir().join("rsvp_sync_test");
        let _ = fs::create_dir_all(&temp_dir);
        set_sync_root(temp_dir.to_string_lossy().to_string()).unwrap();
        let test_file = temp_dir.join("test_state.json");
        let test_path = test_file.to_string_lossy().to_string();

        let content = r#"{"progress": 0.5}"#;
        assert!(sync_write(test_path.clone(), content.to_string()).is_ok());
        assert_eq!(sync_read(test_path.clone()).unwrap(), content);

        let list = sync_list(temp_dir.to_string_lossy().to_string()).unwrap();
        assert!(list.contains(&"test_state.json".to_string()));

        assert!(sync_delete(test_path).is_ok());
        let _ = set_sync_root(String::new());
        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_atomic_sync_write_and_list_filter() {
        let _sync_guard = TEST_SYNC_ROOT_LOCK.lock().unwrap();
        let temp_dir = std::env::temp_dir().join("rsvp_atomic_test");
        let _ = fs::create_dir_all(&temp_dir);
        set_sync_root(temp_dir.to_string_lossy().to_string()).unwrap();

        let book_md5 = "e2fc714c4727ee9395f324cd2e7f331f";
        let book_file = temp_dir.join(format!("{}.json", book_md5));
        let notes_file = temp_dir.join(format!("{}.notes.json", book_md5));
        let conflict_file = temp_dir.join(format!("{}.sync-conflict-20261105-120000-DEV1.json", book_md5));
        let tmp_file = temp_dir.join(format!("{}.json.tmp.12345", book_md5));
        let unrelated_file = temp_dir.join("readme.txt");

        // Write content atomically via sync_write
        let content = r#"{"bookId":"foliate:e2fc714c4727ee9395f324cd2e7f331f","progress":0.75}"#;
        assert!(sync_write(book_file.to_string_lossy().to_string(), content.to_string()).is_ok());
        assert_eq!(sync_read(book_file.to_string_lossy().to_string()).unwrap(), content);

        // Manually write other files to test filter
        fs::write(&notes_file, r#"[]"#).unwrap();
        fs::write(&conflict_file, r#"{"progress": 0.5}"#).unwrap();
        fs::write(&tmp_file, r#"partial"#).unwrap();
        fs::write(&unrelated_file, "text").unwrap();

        let list = sync_list(temp_dir.to_string_lossy().to_string()).unwrap();

        // Must include valid book state
        assert!(list.contains(&format!("{}.json", book_md5)));

        // Must NOT include notes, conflict copies, temp files, or non-json files
        assert!(!list.iter().any(|f| f.contains(".notes.")));
        assert!(!list.iter().any(|f| f.contains(".sync-conflict-")));
        assert!(!list.iter().any(|f| f.contains(".tmp.")));
        assert!(!list.contains(&"readme.txt".to_string()));

        // Cleanup
        let _ = set_sync_root(String::new());
        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_sync_root_fail_closed_and_blocks_traversal() {
        let _sync_guard = TEST_SYNC_ROOT_LOCK.lock().unwrap();
        set_sync_root(String::new()).unwrap();
        assert!(canonical_sync_path("/tmp/anything.json").is_err());

        let base = std::env::temp_dir().join(format!("rsvp_guard_test_{}", uuid::Uuid::new_v4()));
        let sync_dir = base.join("sync_folder");
        // set_sync_root should create the missing directory
        set_sync_root(sync_dir.to_string_lossy().to_string()).unwrap();
        assert!(sync_dir.is_dir());

        let valid = sync_dir.join("nested").join("book.json");
        assert!(canonical_sync_path(&valid.to_string_lossy()).is_ok());

        let traversal = sync_dir.join("missing_sub").join("..").join("..").join("evil.json");
        assert!(canonical_sync_path(&traversal.to_string_lossy()).is_err());

        let _ = set_sync_root(String::new());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_hash_file_md5_streaming() {
        let temp_dir = std::env::temp_dir().join("rsvp_hash_test");
        let _ = fs::create_dir_all(&temp_dir);
        let test_file = temp_dir.join("test_hash.bin");
        let test_path = test_file.to_string_lossy().to_string();

        let mut file = fs::File::create(&test_file).unwrap();
        file.write_all(b"hello rsvp reader").unwrap();
        drop(file);

        let hash = hash_file_md5(test_path).unwrap();
        let expected = format!("{:x}", md5::compute(b"hello rsvp reader"));
        assert_eq!(hash, expected);

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_platform_diagnostics_structure() {
        let diag = get_platform_diagnostics();
        assert_eq!(diag.os, std::env::consts::OS);
        let _ = diag.wayland_active;
        let _ = diag.nvidia_detected;
    }

    #[test]
    fn test_platform_diagnostics_flags() {
        unsafe {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
        }
        let diag = get_platform_diagnostics();
        assert!(diag.dmabuf_disabled);
        assert!(diag.explicit_sync_disabled);
        unsafe {
            std::env::remove_var("WEBKIT_DISABLE_DMABUF_RENDERER");
            std::env::remove_var("__NV_DISABLE_EXPLICIT_SYNC");
        }
    }

    #[test]
    fn test_extract_shared_text_from_args() {
        // Flag separated
        let args = vec!["rsvp-reader".to_string(), "--shared-text".to_string(), "hello world".to_string()];
        assert_eq!(extract_shared_text_from_args(&args), Some("hello world".to_string()));

        // Flag equals
        let args = vec!["rsvp-reader".to_string(), "--shared-text=https://example.com".to_string()];
        assert_eq!(extract_shared_text_from_args(&args), Some("https://example.com".to_string()));

        // --share alias
        let args = vec!["rsvp-reader".to_string(), "--share".to_string(), "sample text".to_string()];
        assert_eq!(extract_shared_text_from_args(&args), Some("sample text".to_string()));

        let args = vec!["rsvp-reader".to_string(), "--share=https://example.org".to_string()];
        assert_eq!(extract_shared_text_from_args(&args), Some("https://example.org".to_string()));

        // Positional URL
        let args = vec!["rsvp-reader".to_string(), "https://example.com/speed-reading".to_string()];
        assert_eq!(extract_shared_text_from_args(&args), Some("https://example.com/speed-reading".to_string()));

        // No share args
        let args = vec!["rsvp-reader".to_string(), "--debug".to_string()];
        assert_eq!(extract_shared_text_from_args(&args), None);
    }

    #[test]
    fn test_get_initial_shared_text_does_not_panic() {
        let state = share_intent::ShareIntentState::default();
        assert_eq!(state.take_next_text(), None);
        assert_eq!(share_intent::extract_shared_intent_from_args(&[]), None);
    }

    #[test]
    fn test_discover_gsettings_schema_paths_does_not_panic() {
        let paths = discover_gsettings_schema_paths();
        for p in &paths {
            assert!(p.join("gschemas.compiled").exists());
        }
    }

    #[test]
    fn test_configure_gsettings_environment() {
        let old_schema = std::env::var("GSETTINGS_SCHEMA_DIR").ok();
        let old_xdg = std::env::var("XDG_DATA_DIRS").ok();

        configure_gsettings_environment();

        #[cfg(target_os = "linux")]
        {
            let paths = discover_gsettings_schema_paths();
            if !paths.is_empty() {
                let schema_var = std::env::var("GSETTINGS_SCHEMA_DIR").unwrap_or_default();
                assert!(!schema_var.is_empty(), "GSETTINGS_SCHEMA_DIR should not be empty");
                let first_path = paths[0].to_string_lossy();
                assert!(
                    schema_var.contains(&*first_path),
                    "GSETTINGS_SCHEMA_DIR should contain discovered schema path"
                );
            }
        }

        // Restore env
        if let Some(val) = old_schema {
            unsafe { std::env::set_var("GSETTINGS_SCHEMA_DIR", val) };
        } else {
            unsafe { std::env::remove_var("GSETTINGS_SCHEMA_DIR") };
        }
        if let Some(val) = old_xdg {
            unsafe { std::env::set_var("XDG_DATA_DIRS", val) };
        } else {
            unsafe { std::env::remove_var("XDG_DATA_DIRS") };
        }
    }

    #[test]
    fn test_nvidia_wayland_guard_requires_wayland() {
        assert!(!should_apply_nvidia_wayland_guard(None, true));
        assert!(!should_apply_nvidia_wayland_guard(Some(""), true));
        assert!(!should_apply_nvidia_wayland_guard(Some("   "), true));
        assert!(!should_apply_nvidia_wayland_guard(Some("wayland-0"), false));
        assert!(should_apply_nvidia_wayland_guard(Some("wayland-0"), true));
    }

    #[test]
    fn test_curl_args_include_fail_flag() {
        let args = curl_fetch_args("https://example.com");
        assert!(args.iter().any(|a| a == "-f" || a == "-fsL"));
        assert!(args.windows(2).any(|w| w[0] == "--proto" && w[1] == "=http,https"));
        assert!(args.windows(2).any(|w| w[0] == "--proto-redir" && w[1] == "=http,https"));
        assert!(args.windows(2).any(|w| w[0] == "--max-redirs" && w[1] == "10"));
        assert!(args.windows(2).any(|w| w[0] == "--max-filesize" && w[1] == "10485760"));
    }

    #[test]
    fn test_fetch_url_blocks_ssrf_hosts() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        for target in [
            "http://127.0.0.1:8080/secret",
            "http://localhost/admin",
            "http://router.local/config",
            "http://192.168.1.1/",
            "http://[::1]:11434/api/tags",
            "file:///etc/passwd",
        ] {
            let res = rt.block_on(fetch_url(target.to_string()));
            assert!(res.is_err(), "expected SSRF target {} to be blocked", target);
        }
    }

    #[test]
    fn test_append_bounded_body_rejects_chunk_without_growing_buffer() {
        let mut body = b"abc".to_vec();
        let err = append_bounded_body(&mut body, b"de", 4).unwrap_err();
        assert!(err.contains("limit"));
        assert_eq!(body, b"abc");
    }

    #[test]
    fn test_curl_body_reader_stops_at_configured_limit() {
        let body = vec![b'x'; MAX_FETCH_BODY_BYTES + 1];
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        let result = rt.block_on(read_bounded(&body[..]));
        assert!(result.unwrap_err().contains("limit"));
    }

    #[test]
    fn test_fetch_url_rejects_oversized_content_length() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let addr = listener.local_addr().expect("local addr");
        let server = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf);
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    MAX_FETCH_BODY_BYTES + 1,
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });

        let url = format!("http://{}/large", addr);
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        let result = rt.block_on(fetch_url_internal(url, false));
        let _ = server.join();

        assert!(result.unwrap_err().contains("limit"));
    }

    #[test]
    fn test_fetch_url_rejects_http_404_with_local_server() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let addr = listener.local_addr().expect("local addr");
        let server = std::thread::spawn(move || {
            for _ in 0..2 {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut buf = [0u8; 1024];
                    let _ = stream.read(&mut buf);
                    let body = "<html><body><h1>404 Not Found</h1><p>The requested page does not exist on this server at all.</p></body></html>";
                    let resp = format!(
                        "HTTP/1.1 404 Not Found\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
            }
        });

        let url = format!("http://{}/missing", addr);
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        let res = rt.block_on(fetch_url_internal(url, false));
        let _ = server.join();

        assert!(res.is_err(), "expected 404 to return Err, got: {:?}", res);
        let err = res.unwrap_err();
        assert!(err.contains("404"), "expected error to contain 404, got: {}", err);
    }

    #[test]
    fn test_write_export_file_md_and_json_atomic() {
        let dir = std::env::temp_dir().join(format!("rsvp_export_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let md_path = dir.join("notes.md");
        write_export_file(md_path.to_string_lossy().to_string(), "# Notes\n".to_string()).unwrap();
        assert_eq!(fs::read_to_string(&md_path).unwrap(), "# Notes\n");

        let json_path = dir.join("nested").join("backup.JSON");
        write_export_file(json_path.to_string_lossy().to_string(), "{\"ok\":true}".to_string()).unwrap();
        assert_eq!(fs::read_to_string(&json_path).unwrap(), "{\"ok\":true}");

        // No leftover .tmp. files
        let entries: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp."))
            .collect();
        assert!(entries.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_write_export_file_rejects_disallowed_extension() {
        let dir = std::env::temp_dir().join(format!("rsvp_export_reject_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let bad_path = dir.join("payload.sh");
        let res = write_export_file(bad_path.to_string_lossy().to_string(), "echo pwn".to_string());
        assert!(res.is_err());
        assert!(!bad_path.exists());

        let empty_res = write_export_file("   ".to_string(), "x".to_string());
        assert!(empty_res.is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
