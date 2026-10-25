// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;

fn detect_nvidia_on_wayland() -> bool {
    // Check /proc/driver/nvidia/version exists
    if Path::new("/proc/driver/nvidia/version").exists() {
        return true;
    }
    // Check EGL renderer reports NVIDIA while WAYLAND_DISPLAY is set
    if std::env::var("WAYLAND_DISPLAY").is_ok() {
        if let Ok(output) = std::process::Command::new("glxinfo")
            .arg("-B")
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if stdout.to_lowercase().contains("nvidia") {
                return true;
            }
        }
        // Fallback: check eglinfo if available
        if let Ok(output) = std::process::Command::new("eglinfo")
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if stdout.to_lowercase().contains("nvidia") {
                return true;
            }
        }
    }
    false
}

fn apply_nvidia_guard() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|arg| arg == "--disable-dmabuf") {
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }

    if detect_nvidia_on_wayland() {
        // Prevent Wayland Protocol Error 71 with proprietary NVIDIA on WebKitGTK > 2.44
        unsafe { std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1") };
    } else {
        // Pure AMD sessions: leave untouched (full DMABUF accel, no XWayland)
    }
}

fn main() {
    apply_nvidia_guard();
    if let Err(e) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        app_lib::run();
    })) {
        eprintln!("Tauri initialization or EGL display failed: {:?}", e);
        if std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").is_err() {
            eprintln!("Retrying with WEBKIT_DISABLE_DMABUF_RENDERER=1 fallback...");
            unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
            app_lib::run();
        }
    }
}