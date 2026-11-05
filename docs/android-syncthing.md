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
- `<md5>.sync-conflict-<date>-<time>-<device>.json` — Conflict copies produced by Syncthing during concurrent edits, automatically detected, merged, and deleted by RSVP Reader on open.

---

## 2. Storage Permissions on Android

Modern Android versions (API 30+ / Android 11+) restrict shared storage access under Scoped Storage. To access `/storage/emulated/0/Sync/rsvp/`, RSVP Reader declares the following permissions in `AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" />
<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" />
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

As noted in `AGENTS.md` and `.gsd/STATE.md`:
- The primary development host currently operates with `node v24.21.0`, `npm 11.19.0`, `bun 1.4.2`, and `git 2.55.0`.
- Native Rust toolchains (`cargo`, `rustc`) and `tauri-cli` are not installed on this specific environment.
- **Verification protocol**:
  - Rust shell commands (`sync_write`, `sync_read`, `sync_delete`, `sync_list`, and `hash_file_md5`) are statically verified and tested via `#[cfg(test)]` harness blocks in `src-tauri/src/lib.rs`.
  - Tauri capabilities (`src-tauri/capabilities/default.json`) and Android manifest definitions (`src-tauri/android/AndroidManifest.xml`) are tracked and strictly validated against Tauri v2 specifications.
  - TypeScript transport integration and parameter contracts (`LocalSyncTransport`, atomic writes, IPC argument keys) are empirically verified in Vitest via `tests/sync/atomic-write.test.ts` and `tests/sync.test.ts`.
  - Android APK compilation and Wayland native builds are executed on build machines or CI environments equipped with the Android NDK and Rust toolchain.
