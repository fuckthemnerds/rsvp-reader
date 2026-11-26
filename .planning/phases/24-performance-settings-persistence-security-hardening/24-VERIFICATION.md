---
phase: 24-performance-settings-persistence-security-hardening
status: passed
verified_at: "2026-11-26"
requirements_verified: [PERF-01, PERF-02, PERF-03, PERF-04, PERF-05]
---

# Phase 24 Verification: Performance, Settings Persistence & Security Hardening

## Empirical Gate Summary

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (0 errors) |
| `npm run build` | Passed (`dist/assets/index-CW7-Kmn-.js` = **237.05 kB** raw / **75.66 kB** gzip, well below 500 kB; `worker-DNNPlqLs.js` = 528.30 kB; `ingest-D-80cBfH.js` = 435.39 kB) |
| `npm run lint` | Passed (0 errors; 14 pre-existing warnings) |
| `npm test` | Passed (47 files, 692 tests) |
| `cd src-tauri && cargo test` | Passed (14 Rust unit tests) |

## Requirement Coverage

- **PERF-01** (`24-01`): `book-loader.ts` imports `ingestInWorker` directly from `../ingest/worker-client`, MD5 hashing runs in worker (`hashDocumentInWorker`), worker transfers `[bytes.buffer]`, and `tesseract.js` is lazy-loaded in `src/ingest/ocr.ts` (`1b18b0a`, `f79a945`, `b4d3b53`). Main bundle entry chunk is 237.05 kB.
- **PERF-02** (`24-04`, `24-05`): `viewport.ts` caches width via `ResizeObserver` with 0.5px threshold (`a02cfc4`); `pause-view.ts` uses O(1) maps, delegated clicks, and windowed rendering (`33b06e2`); SQLite migration v3 adds `paragraph_count` + `token_count` with backfill (`0512d26`); Dashboard replaces N+1 `getBook` calls with `listBooks` + `listProgress` (`5e9bdbf`); `main.ts` adds `tokenCache`, 250 ms debounced paused progress writes, and transition-only `syncBookNotes` (`c893192`).
- **PERF-03** (`24-06`): `src/storage/settings.ts` persists `default_starting_wpm` (default 300) and all reader/typography settings in `app_settings`; `typography.ts` exposes `#rsvp-typo-default-wpm`, `applySettings`, and `suppressPersist` constructor guards; `src/main.ts` restores settings before loading books and passes exact remaining tokens to `ControlsBar.updateProgress`; shared `src/ui/sync-folder.ts` deduplicates Sidebar and Dashboard sync folder UI and wires `set_sync_root` (`4d94d59`). Verified by `tests/settings-persistence.test.ts` and `tests/ui/controls-bar.test.ts`.
- **PERF-04** (`24-07`, `24-08`): `src-tauri/src/lib.rs` adds atomic `write_export_file` (.md/.json only); `saveTextFile` uses Tauri `save()` dialog + `write_export_file` for Markdown notes and JSON backup exports; `importBackup` runs in `BEGIN TRANSACTION` / `COMMIT` / `ROLLBACK` (`87a8da4`); `src/storage/migrations.ts` enables `PRAGMA journal_mode = WAL;`; `src/app/close-flush.ts` flushes sync on `onCloseRequested` before destroying the window (`61924f5`). Verified by `tests/db.test.ts`, `tests/export-native.test.ts`, and `cargo test`.
- **PERF-05** (`24-02`, `24-03`): EPUB sanitization uses `DOMPurify` (`3430a91`, `f538ceb`); Rust `sync_*` commands enforce `canonical_sync_path` scoping against `SYNC_ROOT` (`b9002a3`, wired via `set_sync_root` in `4d94d59`); `discover_gsettings_schema_paths` short-circuits `/nix/store` scans when valid env paths exist; `detect_nvidia` is cached via `OnceLock`; release CSP omits `localhost:5173` (`6117103`).
