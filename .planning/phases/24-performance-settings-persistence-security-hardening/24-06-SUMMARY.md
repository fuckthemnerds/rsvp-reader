---
phase: 24-performance-settings-persistence-security-hardening
plan: 06
subsystem: ui-and-settings
tags: [settings, sqlite, typography, sync-folder, set_sync_root]
requires:
  - phase: 24-05
    provides: SQLite v3 schema + app_settings helpers
  - phase: 24-03
    provides: set_sync_root Rust command
provides:
  - typed ReaderSettings loader/saver backed by SQLite app_settings
  - Default Starting WPM UI setting (300 fallback) and full settings restore on startup
  - shared createSyncFolderControl component synced across Sidebar and Dashboard
  - set_sync_root Tauri ACL & backend wiring
  - token-based remaining reading time in ControlsBar
affects: [settings, typography, sidebar, hub-view, controls-bar, book-loader, main]
tech-stack:
  added: []
  patterns: [shared-component-broadcast, clamped-settings-coercion, startup-hydration]
key-files:
  created:
    - src/storage/settings.ts
    - src/ui/sync-folder.ts
    - tests/settings-persistence.test.ts
  modified:
    - src-tauri/permissions/commands.toml
    - src/sync/local.ts
    - src/ui/typography.ts
    - src/ui/pause-view.ts
    - src/ui/controls-bar.ts
    - src/ui/sidebar.ts
    - src/ui/hub-view.ts
    - src/app/book-loader.ts
    - src/main.ts
    - tests/ui/controls-bar.test.ts
key-decisions:
  - "Suppress settings persistence during initial constructor defaults and applySettings hydration"
  - "Invoke set_sync_root via getInvoke() directly so mockInvokeFn test contracts remain untouched"
requirements-completed: [PERF-03]
duration: 18min
completed: 2026-11-26
---

# Phase 24 Plan 06: Settings Persistence & Sync Folder Deduplication Summary

**Persisted Default Starting WPM and all reader/typography settings in SQLite `app_settings`, deduplicated Sync Folder UI across Sidebar and Dashboard, wired `set_sync_root`, and switched time-remaining to actual remaining tokens.**

## Accomplishments

- Added `src/storage/settings.ts` with clamped validation/coercion for all 12 `ReaderSettings` keys (`default_starting_wpm` defaulting to 300).
- Added Default Starting WPM control, `applySettings`, and `suppressPersist` guards in `src/ui/typography.ts`, plus `setOnAutoModeChange` in `src/ui/pause-view.ts`.
- Restored settings on startup and persisted changes (debounced for numeric inputs/sliders) in `src/main.ts` and `src/app/book-loader.ts`.
- Updated `ControlsBar.updateProgress` (`src/ui/controls-bar.ts`) to accept exact remaining tokens from `main.ts`.
- Extracted shared `src/ui/sync-folder.ts` with cross-instance broadcast, replaced duplicate markup in `src/ui/sidebar.ts` and `src/ui/hub-view.ts`, and wired `set_sync_root` in `src-tauri/permissions/commands.toml`, `src/sync/local.ts`, and `src/app/book-loader.ts`.
- Added unit tests in `tests/settings-persistence.test.ts` and `tests/ui/controls-bar.test.ts`.

## Self-Check: PASSED

- `npm run typecheck` passed
- `npm run lint` passed (0 errors)
- `npm test` passed (46 files, 686 tests)
