---
phase: 23-critical-runtime-bug-fixes
status: passed
verified_at: "2026-11-26"
requirements_verified: [FIX-01, FIX-02, FIX-03, FIX-04, FIX-05, FIX-06]
---

# Phase 23 Verification: Critical Runtime Bug Fixes

## Empirical Gate Summary

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (0 errors) |
| `npm run lint` | Passed (0 errors; 14 pre-existing warnings) |
| `npm test` | Passed (47 files, 692 tests) |
| `cd src-tauri && cargo test` | Passed (14 Rust unit tests) |

## Requirement Coverage

- **FIX-01** (`23-01`): EPUB ZIP extraction runs off-thread while DOM-dependent XHTML parsing falls back safely without worker `DOMParser` crashes (`9d081ee`, `03e3ce3`), nested block elements (`<blockquote><p>`, `<li><p>`) are deduplicated, and `.txt`/`text/plain` imports work via `ingest()` (`9f7297e`). Verified by `tests/ingest/dispatcher.test.ts`, `tests/ingest/epub.cfi.test.ts`, and `tests/ingest/worker-client.test.ts`.
- **FIX-02** (`23-02`): Span-based gutter detection & column ordering preserved through `groupLines` and `linesToParagraphs` (`2a2db8f`), and 300-DPI scanned OCR bounding boxes scale back to 72-DPI page coordinates (`69ffcb7`). Verified by `tests/ingest/pdf.normalizer.test.ts` and `tests/ingest/pdf.scanned.test.ts`.
- **FIX-03** (`23-03`): `buildChunks` closes chunks on `token.paragraphEnd` (`82c9633`); Readability closest-block paragraph splitting preserves inline tags and plain-text clipping escapes HTML (`69064c8`). Verified by `tests/chunk.test.ts`, `tests/cadence.test.ts`, `tests/integration.test.ts`, `tests/scraper.test.ts`, and `tests/scraper.corpus.test.ts`.
- **FIX-04** (`23-04`, `23-08`): Migration v2 persists `chapters` (`435358a`); conflict cleanup writes & verifies winning state before removing `*.sync-conflict-*` copies (`04a69af`, `c5e7ec7`); notes sync pulls tombstones via `getAllAnnotationsForBookIncludingDeleted` and passes local SQLite progress as baseline (`c7bebfb`); deleting the active book cleanly resets reader state (`7ce5eca`). Verified by `tests/db.test.ts`, `tests/storage/sqlite.test.ts`, `tests/sync/conflicts.test.ts`, and `tests/sync/syncthing-wiring.test.ts`.
- **FIX-05** (`23-05`, `23-06`): `pause-view` stops `pointerdown`/`wheel` propagation and guards `chunkSpan` clicks on non-collapsed selection (`9d944fb`); `attachKeyboardControls` ignores `Ctrl`/`Meta`/`Alt` combos and open modals (`c5e7ec7`); 1-arg `showConflictDialog(options)` works; Dashboard renders `errorSummary` via `textContent` (`e2d0e4d`); desktop `body.is-reading` hover-reveal CSS works cleanly (`src/styles/app.css`). Verified by `tests/ui/*.test.ts`.
- **FIX-06** (`23-07`): `src-tauri/tauri.conf.json` depends on `libgtk-3-0` and `flake.nix` provides `shellHook`, `gtk3`, and `gsettings-desktop-schemas` (`522fb73`); `fetch_via_curl` passes `-fsL` with timeout, `reqwest` enforces timeout, and NVIDIA explicit-sync guard activates only when `WAYLAND_DISPLAY` is set (`c82b62e`). Verified by `cargo test` (`test_curl_args_include_fail_flag`, `test_fetch_url_rejects_http_404_with_local_server`, `test_nvidia_wayland_guard_requires_wayland`).
