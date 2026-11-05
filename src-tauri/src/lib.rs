#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            fetch_url,
            hash_file_md5,
            check_android_intent,
            sync_read,
            sync_write,
            sync_delete,
            sync_list
        ])
        .setup(|app| {
            #[cfg(debug_assertions)]
            {
                let window = app.get_webview_window("main").unwrap();
                window.open_devtools();
            }
            #[cfg(target_os = "android")]
            {
                // Android Share Intent handling is configured via AndroidManifest.xml
                // The plugin handles ACTION_SEND for text/plain
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
async fn fetch_url(url: String) -> Result<String, String> {
    let client = reqwest::Client::new();
    let response = client.get(&url)
        .header("User-Agent", "Mozilla/5.0 (compatible; RSVPReader/0.1)")
        .send()
        .await
        .map_err(|e| format!("Request failed: {}", e))?;
    let text = response.text().await
        .map_err(|e| format!("Failed to read response: {}", e))?;
    Ok(text)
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
fn check_android_intent() -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    {
        use tauri::plugin::android::activity::AndroidActivity;
        let activity = AndroidActivity::new();
        let intent = activity.get_intent();
        if let Some(action) = intent.get_action() {
            if action == "android.intent.action.SEND" {
                if let Some(text) = intent.get_string_extra("android.intent.extra.TEXT") {
                    return Ok(Some(text));
                }
                if let Some(url) = intent.get_string_extra("android.intent.extra.STREAM") {
                    return Ok(Some(url.to_string()));
                }
            }
        }
        Ok(None)
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(None)
    }
}

use std::fs;
use md5;
use reqwest;

#[tauri::command]
fn sync_read(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Failed to read sync file: {}", e))
}

#[tauri::command]
fn sync_write(path: String, content: String) -> Result<(), String> {
    // Ensure parent directory exists
    if let Some(parent) = std::path::Path::new(&path).parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir: {}", e))?;
    }
    fs::write(&path, content).map_err(|e| format!("Failed to write sync file: {}", e))
}

#[tauri::command]
fn sync_delete(path: String) -> Result<(), String> {
    fs::remove_file(&path).map_err(|e| format!("Failed to delete sync file: {}", e))
}

#[tauri::command]
fn sync_list(dir: String) -> Result<Vec<String>, String> {
    let entries = fs::read_dir(&dir).map_err(|e| format!("Failed to read dir: {}", e))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Dir entry error: {}", e))?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                files.push(name.to_string());
            }
        }
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn test_sync_read_write_delete() {
        let temp_dir = std::env::temp_dir().join("rsvp_sync_test");
        let _ = fs::create_dir_all(&temp_dir);
        let test_file = temp_dir.join("test_state.json");
        let test_path = test_file.to_string_lossy().to_string();

        let content = r#"{"progress": 0.5}"#;
        assert!(sync_write(test_path.clone(), content.to_string()).is_ok());
        assert_eq!(sync_read(test_path.clone()).unwrap(), content);

        let list = sync_list(temp_dir.to_string_lossy().to_string()).unwrap();
        assert!(list.contains(&"test_state.json".to_string()));

        assert!(sync_delete(test_path).is_ok());
        let _ = fs::remove_dir_all(&temp_dir);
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
}