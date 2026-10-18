#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build())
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
            check_android_intent
        ])
        .setup(|_app| {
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
    use std::io::Read;
    let mut file = fs::File::open(&path).map_err(|e| format!("Failed to open file: {}", e))?;
    let mut buffer = Vec::new();
    file.read_to_end(&mut buffer).map_err(|e| format!("Failed to read file: {}", e))?;
    let hash = md5::compute(&buffer[..buffer.len().min(10_000_000)]);
    Ok(format!("{:x}", hash))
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