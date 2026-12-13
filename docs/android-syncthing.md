# Android Syncthing Integration Guide

This document describes how RSVP Reader integrates with Syncthing on Android devices and documents host environment constraints.

---

## 1. Directory Structure and Path Resolution

On Android, Syncthing operates by syncing shared local directories on the filesystem. By convention, shared directories are placed under external shared storage:

```
/storage/emulated/0/Sync/rsvp/
```

Inside this directory, RSVP Reader maintains:
- `<md5>.json` — Compact per-book reading state (progress, WPM, bookmarks, timestamps; strictly < 15 KB).
- `<md5>.notes.json` — Per-book annotations and notes synchronized with last-write-wins (LWW) and tombstones.
- `<md5>.sync-conflict-<date>-<time>-<device>.json` — Conflict copies produced by Syncthing during concurrent edits. RSVP Reader detects them on open and prompts for resolution (keep local or use remote; notes are merged), then deletes the conflict copies.

---

## 2. Storage Permissions on Android

Modern Android versions (API 30+ / Android 11+) restrict shared storage access under Scoped Storage. To access `/storage/emulated/0/Sync/rsvp/`, RSVP Reader declares the following permissions in `AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />
```

With `android:requestLegacyExternalStorage="true"` configured on `<application>`.

### Granting "All files access" (Special App Access)

For sideloaded builds on Android 11+:
1. Install the RSVP Reader APK.
2. Go to **Settings** → **Apps** → **Special app access** → **All files access** (or **Manage external storage**).
3. Find **RSVP Reader** in the list and toggle **Allow access to manage all files** to `ON`.
4. Launch RSVP Reader and set the Syncthing sync path in the Reading Hub / Settings drawer (e.g., `/storage/emulated/0/Sync/rsvp`).

---

## 3. Host Toolchain & Verification Status

As noted in `AGENTS.md`:
- The development environment uses `nix-shell shell.nix` to provide pinned Node.js (`v24.22.3`), `npm` (`11.19.1`), `rustc`, `cargo`, and desktop WebKitGTK/GTK3 libraries.
- **Verification protocol**:
  - Rust backend commands (`sync_write`, `sync_read`, `sync_delete`, `sync_list`, `sync_list_all`, `set_sync_root`, `write_export_file`, `hash_file_md5`, `get_initial_shared_intent`, and `read_shared_file`) are verified via `nix-shell shell.nix --run "cd src-tauri && cargo test"`.
  - Tauri capabilities (`src-tauri/capabilities/default.json`), tracked Android native assets (`src-tauri/android/AndroidManifest.xml`, `src-tauri/android/kotlin/com/rsvp/reader/ShareIntentPlugin.kt`, `src-tauri/android/proguard-rules.pro`), and the idempotent patcher (`scripts/patch-android-project.mjs`) are verified via `tests/android-intent.test.ts`.
  - TypeScript transport integration, conflict handling, and atomic-write IPC contracts (`LocalSyncTransport`) are empirically verified in Vitest via `tests/sync/atomic-write.test.ts`, `tests/sync/syncthing-wiring.test.ts`, and `tests/sync.test.ts`.
  - Android Rust target cross-check (`cargo check --lib --target aarch64-linux-android`) and full Android APK builds run locally in an Android SDK/NDK environment (`npm run android:init && npm run android:patch && npx tauri android build --apk`; see `docs/android-build.md`).
