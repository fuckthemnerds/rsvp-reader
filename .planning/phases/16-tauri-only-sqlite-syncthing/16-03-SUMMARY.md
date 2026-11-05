# Phase 16 Plan 03 Summary: Tauri Shell Hardening, Atomic Writes & Syncthing Permissions

## Execution Overview

Plan 16-03 hardened the Tauri Rust shell, registered `tauri-plugin-sql` and SQLite capabilities, implemented atomic temporary-file writes and sync directory listing filters in Rust, validated the IPC argument contract (`content`) in TypeScript, configured Android storage permissions, and documented Syncthing folder access on Android.

## Completed Tasks

| Task | Name | Changes | Verification |
|---|---|---|---|
| Task 1 | Add tauri-plugin-sql to Cargo.toml and permissions to capabilities | Added `tauri-plugin-sql` and `uuid` to `src-tauri/Cargo.toml`, configured `sql:default`, `sql:allow-execute`, and `sql:allow-select` permissions in `src-tauri/capabilities/default.json`, and registered the SQL plugin builder in `src-tauri/src/lib.rs`. | `grep` verified dependencies, capabilities, and builder plugin registration. |
| Task 2 | Implement atomic sync_write, filtered sync_list, and fix IPC argument in local.ts | In `src-tauri/src/lib.rs`, `sync_write` now writes to a unique temporary file (`.tmp.<uuid>`), flushes via `sync_all()`, and renames atomically to avoid partial reads by Syncthing. `sync_list` filters out `.notes.json`, conflict copies (`.sync-conflict-*`), temp files, and non-state files. Unit tests in `lib.rs` verify atomic write and filtering. Added `tests/sync/atomic-write.test.ts` testing `LocalSyncTransport` invoke parameters. | `tests/sync/atomic-write.test.ts` passing (6/6), full Vitest suite passing (522/522), `npm run typecheck` clean. |
| Task 3 | Configure Android storage permissions and document host toolchain status | Updated `src-tauri/android/AndroidManifest.xml` with `MANAGE_EXTERNAL_STORAGE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, and `requestLegacyExternalStorage="true"`. Created `docs/android-syncthing.md` explaining `/storage/emulated/0/Sync/rsvp/` directory sharing, Android 11+ All Files Access sideload setup, and host toolchain verification protocol. | `docs/android-syncthing.md` exists and verified; Vitest & typecheck clean. |

## Verification Evidence

1. **Rust Shell Hardening**:
   - `src-tauri/Cargo.toml`: `tauri-plugin-sql = { version = "2", features = ["sqlite"] }` and `uuid = { version = "1.10", features = ["v4"] }`
   - `src-tauri/capabilities/default.json`: `"sql:default"`, `"sql:allow-execute"`, `"sql:allow-select"`
   - `src-tauri/src/lib.rs`: `.plugin(tauri_plugin_sql::Builder::default().build())`
   - `src-tauri/src/lib.rs`: `test_atomic_sync_write_and_list_filter()` test harness in place.
2. **IPC Parameter Contract**:
   - `src/sync/local.ts`: `invoke('sync_write', { path, content })` matches Rust `fn sync_write(path: String, content: String)`.
   - `tests/sync/atomic-write.test.ts`: Passes all 6 tests confirming `content` is sent (never `contents`).
3. **Android Storage & Docs**:
   - `src-tauri/android/AndroidManifest.xml`: Configured with storage permissions and `requestLegacyExternalStorage="true"`.
   - `docs/android-syncthing.md`: Written with full guide for Syncthing Android paths, Scoped Storage permissions, and toolchain verification.
4. **Regressions & Typecheck**:
   - `npm test`: 35 test files passed, 522 tests passed (0 failures).
   - `npm run typecheck`: Strict TypeScript clean (0 errors).

## Commits Landed

1. `dc4a72e`: `feat(phase-16): add tauri-plugin-sql and permissions to capabilities`
2. `d6ffaf8`: `feat(phase-16): implement atomic sync write and file filtering`
3. `ecd2462`: `feat(phase-16): configure Android storage permissions and document Syncthing integration`

## Deviations

None. All tasks executed per plan requirements.
