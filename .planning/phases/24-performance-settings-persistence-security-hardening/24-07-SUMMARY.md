---
phase: 24-performance-settings-persistence-security-hardening
plan: 07
subsystem: storage-and-native-export
tags: [tauri, dialog, export, sqlite, transaction]
requires:
  - phase: 24-05
    provides: WAL pragma and v3 schema
provides:
  - write_export_file Rust command with .md/.json extension guard and atomic temp+sync+rename
  - saveTextFile Tauri save() + native write helper (with non-Tauri blob fallback)
  - native export wiring in exportNotesAsMarkdown and LibraryDrawer backup export
  - transactional importBackup with BEGIN/COMMIT/ROLLBACK
affects: [export-notes, book-loader, library-drawer, db, tauri-commands, capabilities]
tech-stack:
  added: []
  patterns: [atomic-export-write, sqlite-transaction-rollback, native-save-dialog]
key-files:
  created: []
  modified:
    - src-tauri/src/lib.rs
    - src-tauri/permissions/commands.toml
    - src-tauri/capabilities/default.json
    - src/storage/export-notes.ts
    - src/app/book-loader.ts
    - src/ui/library-drawer.ts
    - src/storage/db.ts
    - tests/db.test.ts
key-decisions:
  - "Restrict write_export_file to .md and .json extensions with atomic temp-file writes"
  - "Expose setExportDepsForTesting seam for deterministic Vitest coverage of Tauri save dialogs"
requirements-completed: [PERF-04]
duration: 10min
completed: 2026-11-26
---

# Phase 24 Plan 07: Native Exports & Transactional Backup Summary

**Wired `@tauri-apps/plugin-dialog` `save()` + atomic Rust `write_export_file` for Markdown/JSON exports and wrapped `importBackup` in a SQLite transaction.**

## Accomplishments

- Added `write_export_file` Tauri command (`src-tauri/src/lib.rs`), ACL entry (`commands.toml`), and window close/destroy permissions (`capabilities/default.json`), plus 2 Rust unit tests.
- Added `saveTextFile` (`src/storage/export-notes.ts`) and updated Markdown notes export (`src/app/book-loader.ts`) and JSON library backup export (`src/ui/library-drawer.ts`).
- Wrapped `importBackup` (`src/storage/db.ts`) in `BEGIN TRANSACTION;` / `COMMIT;` with `ROLLBACK;` on failure and verified atomicity in `tests/db.test.ts`.

## Self-Check: PASSED

- `npm run typecheck` passed
- `npm test -- tests/db.test.ts tests/storage/export-notes.test.ts` passed (20 tests)
- `cargo test` passed (14 Rust tests)
