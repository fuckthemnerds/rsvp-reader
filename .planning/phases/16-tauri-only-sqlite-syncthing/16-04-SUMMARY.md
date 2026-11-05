# Phase 16 Plan 04 Summary: Syncthing Sync Wiring & Conflict Handling

## Execution Overview

Plan 16-04 wired the Syncthing synchronization pipeline end-to-end:
1. Implemented Syncthing conflict file detection (`.sync-conflict-*` regexes) and resolution for book state (`lastModified` LWW) and annotations (bidirectional LWW merger with tombstones), deleting conflict copies upon merge.
2. Added `sync_list_all` and `deleteRaw` to Rust and TypeScript transport layers, guarded `SyncEngine` against unconfigured paths to prevent writing to root `/`, and added a persistent "Sync Folder" input in both the sidebar and reading hub view backed by the `app_settings` SQLite table.
3. Fully integrated pull-on-open and push-on-pause/close in `src/main.ts`, automatically pulling newer remote positions and WPM, synchronizing annotations bidirectionally, resolving Syncthing conflict files, and flushing state on pause/close.

## Completed Tasks

| Task | Name | Changes | Verification |
|---|---|---|---|
| Task 1 | Implement Syncthing conflict file detector and merger | Created `src/sync/conflicts.ts` with regexes `STATE_CONFLICT_REGEX` and `NOTES_CONFLICT_REGEX`, `findConflictFiles()`, `resolveStateConflicts()`, and `resolveNotesConflicts()`. Added `deleteRaw` and `listRaw` to `SyncTransportImpl` and `LocalSyncTransport`, plus `sync_list_all` in Rust `src-tauri/src/lib.rs`. | `tests/sync/conflicts.test.ts` (11/11 tests passing). |
| Task 2 | Guard SyncEngine and add persistent Sync Folder setting in UI | Guarded `SyncEngine` methods (`load`, `save`, `queueSave`, `flush`, `getStatus`) when path is empty; added `isConfigured(): boolean`. Added `getAppSetting` and `setAppSetting` helpers in `src/storage/db.ts`. Added Syncthing sync folder input and save actions in `src/ui/sidebar.ts` and `src/ui/hub-view.ts`. Updated `tests/sync.test.ts` and `tests/storage/sqlite.test.ts`. | `tests/sync.test.ts` (10/10), `tests/storage/sqlite.test.ts` (6/6), `tests/ui/hub-view.test.ts` (8/8), `tests/ui/sidebar.test.ts` (16/16), `npm run typecheck` clean. |
| Task 3 | Wire pull-on-open and push-on-pause/close in main.ts | In `src/main.ts`, load `sync_folder` setting on app initialization; in `loadDocumentBook()`, detect and resolve conflict files, pull remote progress (adopting token index and WPM if newer), and synchronize annotations bidirectionally. Sync notes and state on pause and flush on close. Prevented rebuild progress clobbering with `isRebuilding` guard. Created `tests/sync/syncthing-wiring.test.ts`. | `tests/sync/syncthing-wiring.test.ts` (6/6 passing), full Vitest suite passing (541/541 tests across 37 files), `npm run typecheck` clean. |

## Verification Evidence

1. **Conflict Detection & Merging**:
   - `tests/sync/conflicts.test.ts`: Passes 11 tests verifying regex matching, conflict file isolation, LWW state resolution, and bidirectional annotation merge with file cleanup.
2. **SyncEngine Guard & SQLite Persistence**:
   - `tests/sync.test.ts`: Unconfigured `SyncEngine` reports `status: 'disabled'`, rejects `save()` with `io-error: Sync folder not configured`, returns `not-found` for `load()`, and ignores `queueSave()` and `flush()` without touching `/`.
   - `tests/storage/sqlite.test.ts`: Confirms `getAppSetting` and `setAppSetting` upsert and retrieve persistent settings from `app_settings`.
3. **End-to-End Syncthing Integration**:
   - `tests/sync/syncthing-wiring.test.ts`: Passes all 6 integration tests verifying:
     - Pull newer remote state: advances position, updates WPM, updates SQLite.
     - Local newer than remote: retains local position and WPM.
     - Notes synchronization: merges local and remote annotations on open.
     - Conflict resolution: discovers and merges device conflict copies, deletes conflict files, and adopts newer state.
     - Disabled sync state: remains disabled when unconfigured without filesystem writes.
     - Push on flush: flushes pending sync state to destination folder.
4. **Full Test Suite & Strict Typing**:
   - `npm test`: 37 test files passed, 541 tests passed (0 failures).
   - `npm run typecheck`: 0 TypeScript errors.

## Commits Landed

1. `6f1ae89`: `feat(phase-16): implement Syncthing conflict file detector and merger`
2. `0bf71eb`: `feat(phase-16): guard sync engine against unconfigured paths and add sync folder setting`
3. `d15cd3c`: `feat(phase-16): wire pull-on-open and push-on-pause/close Syncthing synchronization`

## Deviations

1. Added `sync_list_all` command in Rust and `listRaw` / `deleteRaw` methods on `SyncTransportImpl` and `LocalSyncTransport` so conflict detection can list and prune conflict copies without colliding with `sync_list`'s primary state filter.
2. Added `isRebuilding` guard in `src/main.ts` so `rebuild()` (invoked when opening a book or cycling settings) does not immediately clobber the newly pulled remote progress with `Date.now()`.
