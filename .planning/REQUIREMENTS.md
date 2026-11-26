# Requirements: RSVP Reader

**Defined:** 2026-10-25
**Core Value:** If everything else fails, the RSVP viewport must keep the pivot glyph pinned to a fixed pixel column with zero horizontal jitter while chunks advance.

## v1 Requirements

### Ingestion

- [x] **ING-01**: Ingest (EPUB/PDF/OCR) runs in a Web Worker so 500-page imports stay under 1.5 s without UI jank
- [x] **ING-02**: Scanned PDF pages are OCR'd at 300 DPI into real text (renderPageToCanvas implemented)
- [x] **ING-03**: 3-column PDFs are detected and sorted top-to-bottom, left-to-right in assignColumns
- [x] **ING-04**: EPUB title/author are extracted from OPF metadata and locators record real foliate CFIs per paragraph
- [x] **ING-05**: PDF title/author are extracted from the document info dict
- [x] **ING-06**: Line-end hyphen splits are rejoined without losing the separating space
- [x] **ING-07**: Dead `groupIntoParagraphs` is either removed or implemented correctly with tests

### Engine & Viewport

- [x] **ENG-01**: `rebuild` registers `render` exactly once (no duplicate side effects on pause)
- [x] **ENG-02**: Anti-jitter grid CSS contract remains pinned and verified by an updated Playwright gate

### Storage

- [x] **STOR-01**: Reading analytics are capped or moved to IndexedDB to prevent unbounded localStorage growth
- [x] **STOR-02**: Library backup import validates record shape before writing

### Sync

- [x] **SYNC-01**: Sync flush always persists the latest state and surfaces sync status with retry
- [x] **SYNC-02**: Google Drive read does not create empty files or crash on empty bodies
- [x] **SYNC-03**: WebDAV `list()` parses display names reliably across servers

### Platform & Shell

- [x] **PLAT-01**: `tauri-bundler >= 2.10.0` is pinned/verified in flake.nix and CI
- [x] **PLAT-02**: Rust shell has a test harness covering the NVIDIA guard, Android intent, and sync fs commands
- [x] **PLAT-03**: Wayland/NVIDIA guard auto-retries with `--disable-dmabuf` when EGL display creation fails
- [x] **PLAT-04**: Release CSP drops `unsafe-inline` and `unsafe-eval`
- [x] **PLAT-05**: `@tauri-apps/api` is a runtime dependency (not dev-only)

### Quality & Tooling

- [x] **QA-01**: ESLint/Prettier (or Biome) is configured and wired into npm scripts
- [x] **QA-02**: Playwright jitter gate selectors match the current DOM
- [x] **QA-03**: Rust `hash_file_md5` streams the first 10 MB instead of reading the whole file

### UI

- [x] **UI-01**: iA Writer Quattro font licensing is verified; replaced or removed if not redistributable

## v2 Requirements

### Dashboard

- [x] **DASH-01**: Hub Dashboard UI component with top-bar launcher and keyboard shortcut `D`
- [x] **DASH-02**: Reading analytics display with session history, reading time, total words, and average/peak WPM
- [x] **DASH-03**: Library reading progress summary and quick book navigation
- [x] **DASH-04**: Sync status monitor with manual trigger and storage health overview

### Ergonomics & Navigation

- [x] **ERGO-01**: Tap-to-read viewport and Space key toggle play/pause without hold requirement; remove hold button and cue
- [x] **ERGO-02**: W/K and S/J for text navigation up/down (prev/next chunk), A/H and D/L for speed decrease/increase (±10 WPM), and F key for full-page chapter context view
- [x] **ERGO-03**: Inline in-place WPM numeric editor on click instead of window.prompt modal dialog
- [x] **ERGO-04**: Left sliding navigation sidebar consolidating Library, Context, Dashboard, and Typography
- [x] **ERGO-05**: Dynamic estimated reading time remaining calculation and display in progress bar

### View Architecture & Reader Integration (Phase 12)

- [x] **VIEW-01**: Dedicated Reading Hub & Dashboard full-page view separate from reading canvas with two-way navigation
- [x] **CONT-01**: Rich structured sample text with headings (H1/H2), varied clauses, dialogue, and formatting for comprehensible visual testing
- [x] **CONT-02**: Integrated reader chapter context view embedded directly in reader stage with active chunk highlight and click-to-seek
- [x] **NAV-01**: Hierarchical left sidebar submenus (Typography) building from the sidepanel with back navigation
- [x] **CTRL-01**: Direct numeric input box for chunk size (1–7 words)
- [x] **CTRL-02**: Highlight mode popover dropdown menu displaying all 5 options with descriptions and single-click selection

### UI Refinements & Ergonomics (Phase 13)

- [x] **CTRL-03**: Unified chunk size stepper group '[-] [ 3w ] [+]' with direct numeric input, eliminating duplicate boxes
- [x] **UI-02**: High-contrast borders, steppers, badges, and reading time text, with centered controls toolbar layout
- [x] **NAV-02**: Clean sidebar Hub navigation with removal of redundant top-bar Hub button
- [x] **VIEW-02**: Reliable sidebar Full Chapter Context activation and bionic mode bold emphasis across all fonts

### UI Polish & Controls Streamline (Phase 14)

- [x] **UI-03**: Flush top-bar alignment and uniform 48x48 flat header icon buttons without box borders
- [x] **UI-04**: Sleek Carbon v11 toggle switch for Show on Pause and calibrated button contrast
- [x] **CTRL-04**: Chunk size popover picker (1-4 words) with no + or - buttons, ensuring screen fit
- [x] **VIEW-03**: Streamlined highlight modes (ORP & Bionic+ORP using phrase-center) and 'H' key for Hub

### Notes, Highlights & Position Stability (Phase 15)

- [x] **POS-01**: Changing chunk size keeps the reader on the same word (token-anchored remap, no jump)
- [x] **POS-02**: Saved progress/resume anchored to token index so a different chunk size resumes on the same word
- [x] **ANNO-01**: Annotation model + IndexedDB store (per-book highlights with optional note, multi-color)
- [x] **ANNO-02**: Create highlights/notes by word selection in pause view and via `B`/`N` on current RSVP chunk
- [x] **ANNO-03**: Render highlight colors in pause view and RSVP viewport without breaking the anti-jitter grid
- [x] **ANNO-04**: Sidebar Notes panel: list in reading order, jump-to, edit, delete
- [x] **ANNO-05**: Export annotations to Markdown
- [x] **ANNO-06**: Server-free sync of annotations via separate `<md5>.notes.json` (LWW merge + tombstones); `<md5>.json` stays < 15 KB

### Tauri-only, SQLite & Syncthing (Phase 16)

- [x] **PLAT-07**: Browser/PWA target dropped: manifest, service worker and web-only fallbacks removed; `AGENTS.md` updated to record the decision
- [x] **PLAT-08**: Android can read/write a Syncthing-Android folder (storage permission / SAF)
- [x] **STOR-03**: SQLite via `tauri-plugin-sql` replaces IndexedDB behind a typed repository with versioned migrations (books, progress, annotations indexed by `book_id`, analytics capped at 200)
- [x] **STOR-04**: One-time import of existing IndexedDB + localStorage analytics data into SQLite
- [x] **STOR-05**: Backup export/import works against SQLite with existing validation
- [x] **SYNC-05**: Syncthing is the only transport; WebDAV and Google Drive removed; "Sync folder" setting persisted and wired, empty path disables sync
- [x] **SYNC-06**: On book open, remote `<md5>.json` is read and the reader jumps if remote is newer
- [x] **SYNC-07**: Notes sync wired on open and on pause/close; `contents`/`content` IPC argument bug fixed
- [x] **SYNC-08**: Rust sync writes are atomic (temp file + fsync + rename) with a documented temp pattern for `.stignore`
- [x] **SYNC-09**: Syncthing `*.sync-conflict-*` copies are merged (progress newest-wins, notes per-annotation LWW) and removed
- [x] **SYNC-10**: `sync_list` returns only `<md5>.json` book state files
- [x] **QA-05**: CSS lint error fixed, jitter gate npm script added, requirement traceability reconciled

### UI Polish, Syncthing Folder Picker & Font Rendering Clarity (Phase 17)

- [x] **UI-05**: Rename "Reading Hub & Dashboard" to "Dashboard", remove themes & presets, fix dropdown colors & sharp corners, and streamline submenu header to icon-only back arrow with centered title
- [x] **CTRL-05**: Restore vim navigation keybinds (`h`/`H` moves backward, 'H' badge removed from Dashboard)
- [x] **ANNO-07**: Notes and highlights reliably save from both sidebar composer (click / Ctrl+Enter) and pause view, with SAMPLE_BOOK registered in SQLite
- [x] **SYNC-11**: Syncthing folder setting features a directory picker dialog and a Lock/Unlock toggle with confirmation dialog
- [x] **FONT-01**: Multi-monitor text clarity enhanced through subpixel font rendering, removal of forced grayscale antialiasing, layer compositing optimization, and clarity controls

### Linux Hardening & Dialog System (Phase 21)

- [x] **PLAT-09**: Linux GTK file chooser GSettings schema detection and auto-configuration to prevent crashes on file picker invocation
- [x] **UI-06**: In-app Carbon-styled dialogs (`showConfirmDialog`, `showAlertDialog`, `showPromptDialog`) replacing all native browser dialogs (`window.confirm`, `window.alert`, `window.prompt`)

### Mobile Responsive UI & Touch Reader (Phase 22)

- [x] **MOB-01**: Responsive RSVP reader stage & typography auto-scaling so 1–4 word chunks and context lines never clip horizontally on 360–412px phone viewports while preserving the three-column anti-jitter ORP grid invariant
- [x] **MOB-02**: Hybrid thumb-friendly mobile bottom HUD (`<= 640px`) with clean progress/time readout, WPM slider + ±10 steppers & tap-to-type readout, Chunk/ORP quick-pills, and `>=44px` transport buttons (`|< << ▶ >> >|`)
- [x] **MOB-03**: On-stage pause/resume cue (`Paused` / `Resume` + tap/hold support), `100dvh` safe-area layout sizing, and full-width (`100vw`) mobile sidebar drawer ergonomics

### Critical Runtime Bug Fixes (Phase 23)

- [x] **FIX-01**: EPUB ingestion runs without `DOMParser`/`XMLSerializer` worker crashes, avoids duplicating nested block elements (`<blockquote><p>`, `<li><p>`), and `.txt`/`text/plain` file imports succeed end-to-end
- [x] **FIX-02**: Multi-column PDF normalization preserves column order through `groupLines` using span-based gutter detection, and scanned-PDF OCR scales 300-DPI bboxes to 72-DPI page geometry before header/footer filtering
- [x] **FIX-03**: Chunker closes chunks at `token.paragraphEnd` so unpunctuated headings never merge into the next paragraph and `γ_para` fires; Readability `splitIntoParagraphs` preserves inline tags inside `<p>` and plain-text clipping HTML-escapes `<`/`>`
- [x] **FIX-04**: Syncthing notes sync passes soft-deleted tombstones (`getAllAnnotationsForBookIncludingDeleted`); conflict resolution writes winning state/notes before deleting conflict copies and compares against local SQLite state; `chapters` persist in SQLite; deleting the active book resets reader state cleanly
- [x] **FIX-05**: `pause-view` isolates `pointerdown`/`wheel` events from `stage` touch/wheel controls and guards `chunkSpan` clicks on text selection; `key-bindings.ts` ignores `Ctrl`/`Meta`/`Alt` combos and open modals; 1-arg `showConflictDialog` works; Dashboard escapes `errorSummary`; reading hover-reveal CSS works
- [x] **FIX-06**: Linux `.deb` depends on `libgtk-3-0`; `flake.nix` fixes `shellHook` + `gtk3` + `gsettings-desktop-schemas`; `fetch_via_curl` passes `-f` and `fetch_url` enforces a timeout; NVIDIA explicit-sync guard only activates on Wayland

### Performance, Settings Persistence & Security Hardening (Phase 24)

- [x] **PERF-01**: Direct `worker-client` import splits parsers out of the main bundle (<500 KB), `tesseract.js` is lazy-loaded, worker transfers `ArrayBuffer`, and file MD5 hashing runs off the main thread
- [x] **PERF-02**: `viewport.ts` eliminates per-frame forced reflows; `pause-view.ts` uses O(1) indexing, delegated events, and windowed/chapter rendering; Dashboard eliminates N+1 book JSON parses via stored `paragraph_count`/`token_count`; paused state no longer triggers write/sync storms; tokens are cached per book
- [x] **PERF-03**: "Default Starting WPM" (300) and all reader/typography settings persist in SQLite `app_settings`; Sync Folder UI is deduplicated across Sidebar & Dashboard; progress bar estimates remaining time from actual remaining tokens
- [x] **PERF-04**: Markdown note export and JSON backup export use native Tauri save dialogs; `importBackup` is transactional; SQLite enables WAL mode; app exit flushes sync via Tauri `onCloseRequested`
- [x] **PERF-05**: EPUB chapter HTML uses real `DOMPurify`; Rust `sync_*` commands enforce canonicalized sync-root scoping; `discover_gsettings_schema_paths` short-circuits `/nix/store`; `get_platform_diagnostics` caches probes; release CSP strips `localhost:5173`

### Codebase Pruning, Offline Fonts, Spec Sync & CI (Phase 25)

- [x] **CLEAN-01**: Remove broken/unwired iframe `createWebViewClipper`, `browser-extension.ts` scaffolding, and obsolete browser-PWA fallbacks
- [x] **CLEAN-02**: Prune unused npm deps (`eslint`, `prettier`), unused Rust crates/plugins/commands, dead UI icons/aliases/presets, unreferenced static bold fonts, and exclude `sql-wasm.wasm` from Tauri release bundles
- [x] **CLEAN-03**: Trim typography dropdown to bundled `iA Writer Quattro` + system stacks, remove blocked Google Fonts CDN `@import`, and sync `AGENTS.md` + docs to streamlined Phase 14 UI and Nix toolchain reality
- [x] **CLEAN-04**: Unify lint/format on Biome with 0 warnings across `src/` and `tests/`, extract test-only hooks from production code, and modularize `app.css`
- [x] **CLEAN-05**: Move `verify-rsvp.cjs` to `scripts/`, remove hardcoded user paths, fix false-positive Hub assertion, and add GitHub Actions CI + expanded coverage gates

### Real Android Tauri v2 Target & Share Intent Plugin (Phase 26)

- [ ] **ANDR-01**: Gate `open_devtools()` with `#[cfg(all(debug_assertions, desktop))]` and replace nonexistent `AndroidActivity` with a valid Tauri v2 Android JNI/Kotlin bridge
- [ ] **ANDR-02**: Wire Android Tauri v2 target scaffolding and `ACTION_SEND` / `ACTION_VIEW` intent delivery end-to-end with verified build/test documentation

### Future

- **SYNC-04**: Configurable sync conflict resolution UI (manual merge)
- **ING-08**: Real foliate CFI round-trip for sync jump-back precision (beyond synthetic CFIs)
- **PLAT-06**: Wayland/EGL retry telemetry and user-facing diagnostics
- **QA-04**: Coverage thresholds enforced in CI

## Out of Scope

| Feature | Reason |
|---------|--------|
| Flutter/Dart secondary path | Not started; only if reopened by user |
| GPL-3.0 code reuse (Ember/Foliate) | Licensing hard rule: MIT/Apache only |
| Server-side sync backend | Server-free by design |
| Split-native GTK4 + Compose apps | <20% code reuse, no browser target |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| ING-01 | Phase 1 | Complete |
| ING-02 | Phase 1 | Complete |
| ING-03 | Phase 1 | Complete |
| ING-04 | Phase 2 | Complete |
| ING-05 | Phase 2 | Complete |
| ING-06 | Phase 2 | Complete |
| ING-07 | Phase 2 | Complete |
| ENG-01 | Phase 3 | Complete |
| ENG-02 | Phase 3 | Complete |
| STOR-01 | Phase 4 | Complete |
| STOR-02 | Phase 4 | Complete |
| SYNC-01 | Phase 5 | Complete |
| SYNC-02 | Phase 5 | Complete |
| SYNC-03 | Phase 5 | Complete |
| PLAT-01 | Phase 6 | Complete |
| PLAT-02 | Phase 6 | Complete |
| PLAT-03 | Phase 6 | Complete |
| PLAT-04 | Phase 7 | Complete |
| PLAT-05 | Phase 7 | Complete |
| QA-01 | Phase 8 | Complete |
| QA-02 | Phase 8 | Complete |
| QA-03 | Phase 8 | Complete |
| UI-01 | Phase 9 | Complete |
| DASH-01 | Phase 10 | Complete |
| DASH-02 | Phase 10 | Complete |
| DASH-03 | Phase 10 | Complete |
| DASH-04 | Phase 10 | Complete |
| ERGO-01 | Phase 11 | Complete |
| ERGO-02 | Phase 11 | Complete |
| ERGO-03 | Phase 11 | Complete |
| ERGO-04 | Phase 11 | Complete |
| ERGO-05 | Phase 11 | Complete |
| VIEW-01 | Phase 12 | Complete |
| CONT-01 | Phase 12 | Complete |
| CONT-02 | Phase 12 | Complete |
| NAV-01 | Phase 12 | Complete |
| CTRL-01 | Phase 12 | Complete |
| CTRL-02 | Phase 12 | Complete |
| CTRL-03 | Phase 13 | Complete |
| UI-02 | Phase 13 | Complete |
| NAV-02 | Phase 13 | Complete |
| VIEW-02 | Phase 13 | Complete |
| UI-03 | Phase 14 | Complete |
| UI-04 | Phase 14 | Complete |
| CTRL-04 | Phase 14 | Complete |
| VIEW-03 | Phase 14 | Complete |
| POS-01 | Phase 15 | Complete |
| POS-02 | Phase 15 | Complete |
| ANNO-01 | Phase 15 | Complete |
| ANNO-02 | Phase 15 | Complete |
| ANNO-03 | Phase 15 | Complete |
| ANNO-04 | Phase 15 | Complete |
| ANNO-05 | Phase 15 | Complete |
| ANNO-06 | Phase 15 | Complete |
| PLAT-07 | Phase 16 | Complete |
| PLAT-08 | Phase 16 | Complete |
| STOR-03 | Phase 16 | Complete |
| STOR-04 | Phase 16 | Complete |
| STOR-05 | Phase 16 | Complete |
| SYNC-05 | Phase 16 | Complete |
| SYNC-06 | Phase 16 | Complete |
| SYNC-07 | Phase 16 | Complete |
| SYNC-08 | Phase 16 | Complete |
| SYNC-09 | Phase 16 | Complete |
| SYNC-10 | Phase 16 | Complete |
| QA-05 | Phase 16 | Complete |
| UI-05 | Phase 17 | Complete |
| CTRL-05 | Phase 17 | Complete |
| ANNO-07 | Phase 17 | Complete |
| SYNC-11 | Phase 17 | Complete |
| FONT-01 | Phase 17 | Complete |
| PLAT-09 | Phase 21 (21-01) | Complete |
| UI-06 | Phase 21 (21-02) | Complete |
| MOB-01 | Phase 22 (22-01) | Complete |
| MOB-02 | Phase 22 (22-02) | Complete |
| MOB-03 | Phase 22 (22-03) | Complete |
| FIX-01 | Phase 23 | Complete |
| FIX-02 | Phase 23 | Complete |
| FIX-03 | Phase 23 | Complete |
| FIX-04 | Phase 23 | Complete |
| FIX-05 | Phase 23 | Complete |
| FIX-06 | Phase 23 | Complete |
| PERF-01 | Phase 24 | Complete |
| PERF-02 | Phase 24 | Complete |
| PERF-03 | Phase 24 | Complete |
| PERF-04 | Phase 24 | Complete |
| PERF-05 | Phase 24 | Complete |
| CLEAN-01 | Phase 25 | Complete |
| CLEAN-02 | Phase 25 | Complete |
| CLEAN-03 | Phase 25 | Complete |
| CLEAN-04 | Phase 25 | Complete |
| CLEAN-05 | Phase 25 | Complete |
| ANDR-01 | Phase 26 | Pending |
| ANDR-02 | Phase 26 | Pending |

**Coverage:**
- Requirements: 93 total
- Mapped to phases: 93
- Unmapped: 0 ✓

---
*Requirements defined: 2026-10-25*
*Last updated: 2026-11-26 — Phase 25 requirements (`CLEAN-01`–`CLEAN-05`) completed & verified*