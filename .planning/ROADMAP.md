# Roadmap: RSVP Reader

## Overview

RSVP Reader is a substantially implemented brownfield codebase (Phases 1–6 of the original spec already shipped). This roadmap covers a **hardening milestone** that closes the gaps captured in `.planning/codebase/CONCERNS.md`: real scanned-PDF OCR, worker-thread ingest, 3-column PDFs, real EPUB/PDF metadata, sync robustness, platform verification, and tooling. Granularity is fine (9 phases) so each concern can be verified independently.

## Phases

- [x] **Phase 1: Worker-thread ingest + performance gate** — Move EPUB/PDF/OCR off the main thread; keep 500-page import <1.5 s
- [x] **Phase 2: PDF metadata + 3-column + hyphen + dead code** — Real PDF title/author, 3-column sort, lossless hyphen rejoin, clean up groupIntoParagraphs
- [x] **Phase 3: EPUB metadata + real CFIs** — OPF title/author, real foliate CFI per paragraph
- [x] **Phase 4: Real scanned-PDF OCR** — Implement 300-DPI renderPageToCanvas
- [x] **Phase 5: Engine double-render fix + jitter gate** — Single render registration; update Playwright selectors
- [x] **Phase 6: Storage hardening** — Cap analytics; validate backup import
- [x] **Phase 7: Sync robustness** — Flush always persists; GDrive/WebDAV fixes; status + retry
- [x] **Phase 8: Platform & shell verification** — tauri-bundler floor, Rust tests, EGL auto-retry, CSP
- [x] **Phase 9: Tooling + font licensing** — ESLint/Prettier (or Biome), Playwright gate, stream-hash, iA Writer Quattro license
- [x] **Phase 10: Full Hub Dashboard** — Reading analytics aggregator and formatters (UI elevated into Phase 12's dedicated view)
- [x] **Phase 12: Dedicated Reading Hub, Integrated Reader & Navigation Architecture** — Separate Hub view from reading view, structured sample text with headers, inline reader chapter context, hierarchical left submenus, chunk numeric input box, and highlight mode options menu
- [x] **Phase 13: UI Refinements, High-Contrast Ergonomics & Viewport Fixes** — Unified chunk stepper without repetition, high-contrast borders and reading time text, centered controls HUD, bionic mode bold fix, and sidebar Hub navigation
- [x] **Phase 14: UI Polish, Controls Streamline & Design Refinements** — Flush top bar, uniform flat header buttons, chunk size picker (1-4 words), phrase-center ORP highlight modes, 'H' hub shortcut, and sleek toggle switch
- [x] **Phase 15: Notes & Highlights + Position-Stable Chunk Resizing** — Token-anchored chunk resizing and progress resume, multi-color annotations with note text, pause-view selection toolbar and RSVP display, sidebar notes panel, server-free `<md5>.notes.json` sync, and Markdown export
- [x] **Phase 16: Tauri-only, SQLite Storage & Syncthing Sync Hardening** — Drop the browser/PWA target, replace IndexedDB + localStorage with SQLite (`tauri-plugin-sql`), make sync Syncthing-only and actually wired end-to-end (folder setting, pull-on-open, notes sync, atomic writes, conflict-file merge), plus housekeeping fixes
- [x] **Phase 17: UI Polish, Syncthing Folder Picker & Font Rendering Clarity** — Rename Dashboard, fix switching grey screen, restore vim H keybind, fix notes saving, remove themes/presets, fix dropdown styling and sharp corners, icon-only submenu back button, Syncthing directory picker with lock dialog, and multi-monitor text clarity
- [x] **Phase 18: Quality Hardening, Jitter Gate & Codebase Hygiene** — Space key play/pause toggle fix, Playwright jitter gate pass, Biome lint warnings remediation, god-object main.ts decomposition, and documentation status synchronization
- [x] **Phase 19: Tauri Native Packaging & Platform Hardening** — Linux Wayland bundle build via nix-shell, GPU/Wayland diagnostics telemetry (PLAT-06), and Android target setup with storage permissions & ACTION_SEND intent filter (PLAT-08)
- [x] **Phase 20: Sync Conflict UI & Reading Precision** — Interactive visual sync conflict resolution UI (SYNC-04), deep Foliate CFI round-trip positioning (ING-08), and CI coverage enforcement (QA-04)
- [x] **Phase 21: Linux File Chooser Schema Fix & In-App Native Dialogs** — Fix GSettings schema 'org.gtk.Settings.FileChooser' crash in Linux Tauri runtime and replace all browser dialogs with native Carbon in-app modals
- [x] **Phase 22: Mobile Responsive Reader UI & Touch HUD** — Hybrid mobile bottom transport/WPM deck, on-stage pause/resume cue, responsive chunk & context font scaling without horizontal clipping, `100dvh` safe-area layout, and full-width Carbon mobile drawer ergonomics
- [x] **Phase 23: Critical Runtime Bug Fixes** — Fix EPUB worker `DOMParser` crash, PDF multi-column ordering & 300-DPI OCR scaling, chunk `paragraphEnd` boundaries, Readability inline-tag splitting, `.txt` import, annotation tombstone sync & safe conflict cleanup, pause-view touch/wheel isolation, keyboard modifier/modal guards, active-book deletion, XSS & dialog overload bugs, and Rust/Nix GTK3/NVIDIA/curl fixes
- [x] **Phase 24: Performance, Settings Persistence & Security Hardening** — Main-bundle code splitting (`worker-client`), `viewport.ts` reflow reduction, `pause-view` O(1)/windowed rendering, Dashboard N+1 & token-based progress fix, paused write-storm elimination, token caching, Default Starting WPM & full settings persistence, native Tauri exports, real DOMPurify for EPUB, Rust path scoping & `/nix/store` short-circuit, SQLite WAL + transactional backup import, and Sync Folder deduplication
- [x] **Phase 25: Codebase Pruning, Offline Fonts, Spec Sync & CI** — Remove unwired WebView iframe clipper & browser extension scaffolding, prune unused npm/Rust deps/plugins/commands/icons/aliases/browser fallbacks, trim typography dropdown to bundled fonts + system stacks, sync `AGENTS.md` to streamlined Phase 14 UI, unify on Biome (0 warnings), fix `verify-rsvp.cjs` & move to `scripts/`, and add GitHub Actions CI + coverage gates
- [x] **Phase 26: Real Android Tauri v2 Target & Share Intent Plugin** — Repeatable Tauri v2 Android scaffolding & idempotent patcher (`scripts/patch-android-project.mjs`), real Kotlin/Rust `ShareIntentPlugin` (`ACTION_SEND` + `ACTION_VIEW` intent bridge with `read_shared_file` allowlist & runtime `shared-intent` events), `#[cfg(all(debug_assertions, desktop))]` devtools gating, `android-check` CI job, and Android build/intent docs (`docs/android-build.md`)

## Phase Details

### Phase 1: Worker-thread ingest + performance gate
**Goal**: Ingest runs off the main thread; 500-page EPUB/PDF imports complete in <1.5 s without UI jank.
**Depends on**: Nothing (first phase)
**Requirements**: ING-01
**Success Criteria** (what must be TRUE):
  1. A Web Worker module exists and `ingest`/`ingestPdfSelectable` run inside it
  2. `main.ts` calls the worker and receives a `DocumentBook` via postMessage
  3. The 500-page EPUB and 2-column PDF benchmark tests still pass (<1.5 s)
  4. The UI remains responsive (no long task >50 ms) during a 500-page import
**Plans**: 2 created (planning loop)

### Phase 2: PDF metadata + 3-column + hyphen + dead code
**Goal**: PDF ingestion produces real metadata, handles 3-column layouts, rejoins hyphens losslessly, and has no dead paragraph-grouping code.
**Depends on**: Phase 1
**Requirements**: ING-03, ING-05, ING-06, ING-07
**Success Criteria** (what must be TRUE):
  1. `ingestPdfSelectable` reads `doc.getMetadata()` and uses Title/Author when present
  2. `assignColumns` correctly orders a 3-column fixture (verified by test)
  3. `linesToParagraphs` rejoins "word-\nword" into "wordword" without dropping spaces elsewhere
  4. `groupIntoParagraphs` is either deleted or implemented and tested
  5. New/updated Vitest tests cover each behavior
**Plans**: 2 created (planning loop)

### Phase 3: EPUB metadata + real CFIs
**Goal**: EPUB ingestion extracts real title/author and records real foliate CFIs per paragraph.
**Depends on**: Phase 1
**Requirements**: ING-04
**Success Criteria** (what must be TRUE):
  1. Title and author come from OPF metadata (with sensible fallbacks)
  2. Each paragraph's locator CFI is derived from foliate's section/document, not fabricated
  3. Pause-view and sync jump-back land on the correct paragraph for a sample EPUB
  4. Tests verify metadata extraction and CFI stability
**Plans**: 1 created (planning loop)

### Phase 4: Real scanned-PDF OCR
**Goal**: Scanned PDF pages are rendered at 300 DPI and OCR'd into real text, cached per (md5, page).
**Depends on**: Phase 1
**Requirements**: ING-02
**Success Criteria** (what must be TRUE):
  1. `renderPageToCanvas` renders a PDF.js page to an offscreen canvas at 300 DPI
  2. `ingestScannedPage` runs Tesseract on the rendered canvas
  3. OCR output flows through the same spatial normalizer (dropHeadersFooters, assignColumns, groupLines, linesToParagraphs)
  4. Cache key `${md5}:${page}` prevents re-OCR
  5. A scanned-PDF fixture produces non-empty, accurate text in tests
**Plans**: 1 created (planning loop)

### Phase 5: Engine double-render fix + jitter gate
**Goal**: `render` is registered once and the Playwright jitter gate passes with current selectors.
**Depends on**: Nothing (independent)
**Requirements**: ENG-01, ENG-02, QA-02
**Success Criteria** (what must be TRUE):
  1. `rebuild` registers `render` either as `onFrame` or as subscriber, not both
  2. No duplicate IndexedDB writes or sync queue entries on pause
  3. `verify-rsvp.cjs` (or a Playwright spec) uses current DOM selectors (`.rsvp-viewport__cell--pivot`)
  4. The jitter gate runs and reports stable pivot x-coordinates (zero jitter)
**Plans**: 1 created (planning loop)

### Phase 6: Storage hardening
**Goal**: Analytics growth is bounded and backup import is safe.
**Depends on**: Nothing
**Requirements**: STOR-01, STOR-02
**Success Criteria** (what must be TRUE):
  1. Analytics sessions are capped (or stored in IndexedDB) with a documented limit
  2. `importBackup` validates record shape and rejects malformed entries
  3. Tests cover both behaviors
**Plans**: 1 created (planning loop)

### Phase 7: Sync robustness
**Goal**: Sync flush always persists the latest state, and GDrive/WebDAV transports are hardened.
**Depends on**: Phase 6
**Requirements**: SYNC-01, SYNC-02, SYNC-03
**Success Criteria** (what must be TRUE):
  1. `flush()` persists the latest state even when no timer is pending
  2. Sync status is surfaced to the UI with retry on failure
  3. Google Drive read returns `not-found` (not an error) for a missing file and does not create files on read
  4. WebDAV `list()` works against a fixture/real server
  5. Tests cover flush, GDrive, and WebDAV paths
**Plans**: 1 created (planning loop)

### Phase 8: Platform & shell verification
**Goal**: Tauri platform requirements (bundler floor, Rust tests, EGL retry, CSP) are verified and enforced.
**Depends on**: Nothing
**Requirements**: PLAT-01, PLAT-02, PLAT-03, PLAT-04
**Success Criteria** (what must be TRUE):
  1. `tauri-bundler >= 2.10.0` is pinned in `flake.nix` and checked in CI/docs
  2. A Rust test harness exists (`cargo test`) covering the NVIDIA guard, Android intent parsing, and sync fs commands
  3. The guard auto-retries with `--disable-dmabuf` on EGL failure (or documents why not feasible)
  4. Release CSP no longer contains `unsafe-inline`/`unsafe-eval` (dev-only relaxation)
  5. Note: cargo/rustc/tauri are not installed on this host, so Rust verification is documented as pending on a toolchain-enabled machine
**Plans**: 1 created (planning loop)

### Phase 9: Tooling + font licensing
**Goal**: Lint/format tooling is wired, the Playwright gate is green, Rust hashing streams, and font licensing is resolved.
**Depends on**: Phase 5, Phase 8
**Requirements**: PLAT-05, QA-01, QA-03, UI-01
**Success Criteria** (what must be TRUE):
  1. ESLint/Prettier (or Biome) is configured and `npm run lint`/`format` scripts exist
  2. `@tauri-apps/api` is in `dependencies`
  3. Rust `hash_file_md5` streams the first 10 MB (no full-file allocation)
  4. iA Writer Quattro licensing is verified; font is replaced or removed if not redistributable
  5. All Vitest tests still pass; typecheck clean
**Plans**: 1 created (planning loop)

### Phase 10: Full Hub Dashboard
**Goal**: Provide a unified Hub Dashboard modal/view that surfaces reading analytics (time, words, average & peak WPM, recent sessions), library reading progress per book, real-time sync status with manual retry/trigger, and storage health.
**Depends on**: Phase 6, Phase 7
**Requirements**: DASH-01, DASH-02, DASH-03, DASH-04
**Success Criteria** (what must be TRUE):
  1. A `createDashboard` UI component exists and is accessible via a top bar "Dashboard" button (and keyboard shortcut `D`).
  2. The dashboard displays aggregate reading analytics (total reading time formatted nicely, total words read, average WPM, peak WPM, session count, and a list of recent sessions with velocity/WPM).
  3. The dashboard displays library book progress (each book with title, author, reading progress %, token/paragraph position, and quick jump-to-read).
  4. The dashboard displays sync status (transport type, connection state, last sync time, pending syncs, and a manual "Sync Now" / "Retry" trigger).
  5. The dashboard displays storage health (analytics session count vs cap, IndexedDB book count, storage usage estimate via `navigator.storage.estimate` if available).
  6. Unit and component tests verify dashboard data aggregation, formatting, rendering, and interaction callbacks.
**Plans**: 2 created (1 complete, 1 pending)

### Phase 11: Ergonomic Controls, Left Sidebar & Time-Remaining Display
**Goal**: Overhaul reading ergonomics: tap-to-read, vim/wasd speed controls, F context toggle, in-place WPM editing without dialogs, a unified left sliding navigation sidebar, and dynamic reading time-remaining indicator.
**Depends on**: Phase 10
**Requirements**: ERGO-01, ERGO-02, ERGO-03, ERGO-04, ERGO-05
**Success Criteria** (what must be TRUE):
  1. Touching the screen or pressing Space toggles reading (play/pause); hold button and cue are removed.
  2. W/K increases speed (+10 WPM), S/J decreases speed (-10 WPM), and F toggles full-page chapter context view.
  3. Clicking WPM readout turns into an inline numeric input right in place, saving on Enter/blur without modal prompts.
  4. A left sliding navigation sidebar consolidates Library, Chapter Context, Reading Hub & Dashboard, and Typography.
  5. The progress bar displays estimated time remaining (e.g. `14 min left`) based on remaining words and current speed.
  6. Unit and component tests verify gestures, keyboard navigation, inline editing, and sidebar interactions.
**Plans**: 2 created (2 complete)

### Phase 12: Dedicated Reading Hub, Integrated Reader & Navigation Architecture
**Goal**: Separate the Reading Hub & Dashboard from the Reading View into two distinct full views, provide structured sample text with headings and formatting, incorporate chapter context directly into the reader stage, unify sidebar submenus on the left with back navigation, add direct numeric chunk input, and show all highlight modes in a popover menu.
**Depends on**: Phase 10, Phase 11
**Requirements**: DASH-01, DASH-03, VIEW-01, CONT-01, CONT-02, NAV-01, CTRL-01, CTRL-02
**Success Criteria** (what must be TRUE):
  1. A dedicated Reading Hub & Dashboard full-page view exists separately from the RSVP reading canvas with seamless two-way navigation.
  2. Sample text includes document title, chapter headings (H1/H2), formatted clauses, dialogue, and varied sentence lengths.
  3. Chapter context view renders inline directly inside the reader stage container rather than an isolated backdrop modal popup, with active chunk highlighting and word-jump seeking.
  4. All sidebar submenus (Display & Typography) build hierarchically from the left sidepanel with a '< Back to Menu' header button, never opening unexpectedly on the right.
  5. Chunk size control features a direct numeric input box (1–7) alongside steppers and keyboard shortcuts.
  6. Highlight mode control opens a popover menu displaying all 5 modes with descriptions and active checkmark.
**Plans**: 3 created (3 complete)

### Phase 13: UI Refinements, High-Contrast Ergonomics & Viewport Fixes
**Goal**: Unify chunk size control into a single stepper without box repetition, elevate border and text contrast for steppers, badges, and reading time, center the controls HUD under the viewport, fix bionic mode bolding across all fonts, remove the awkwardly positioned top-bar Hub button, and fix sidebar chapter context activation.
**Depends on**: Phase 12
**Requirements**: CTRL-03, UI-02, NAV-02, VIEW-02
**Success Criteria** (what must be TRUE):
  1. Chunk size control renders as a single unified stepper '[-] [ 3w ] [+]' with direct numeric input, eliminating the duplicate side-by-side boxes.
  2. Control buttons, steppers, badges, and reading time text have high contrast against dark backgrounds.
  3. Controls toolbar is centered on screen aligned with the reading viewport.
  4. Bionic mode letters render bold (+200 weight on variable fonts, 700 bold on standard fonts).
  5. Top bar has no redundant Hub button, and sidebar cleanly incorporates Hub & Dashboard navigation.
  6. "Full Chapter Context" button in the sidebar reliably pauses the player and reveals the chapter context view.
**Plans**: 2 created (2 complete)

### Phase 14: UI Polish, Controls Streamline & Design Refinements
**Goal**: Flush top bar alignment, uniform flat header buttons without boxes/borders, chunk size popover picker (1–4 words) without + or - clutter, streamlined phrase-center ORP highlight modes, 'H' keyboard shortcut for the dashboard, calibrated button contrast, and sleek Carbon toggle switch for Show on Pause.
**Depends on**: Phase 13
**Requirements**: UI-03, UI-04, CTRL-04, VIEW-03
**Success Criteria** (what must be TRUE):
  1. Top bar has zero horizontal padding, allowing the sidebar hamburger button to sit completely flush on the left.
  2. Fullscreen button is styled as a flat 48x48 icon button matching the hamburger button, without box borders or backdrops.
  3. Chunk size control operates as a single picker button (no + or - buttons) opening a 1–4 word popover menu.
  4. Multi-word chunks up to 4 words fit comfortably on screen without clipping.
  5. Highlight modes are streamlined to ORP (always phrase-center for 1 or multi-word chunks) and Bionic with ORP.
  6. 'H' or 'h' key reliably toggles/opens the Reading Hub & Dashboard.
  7. 'Show on Pause' is an elegant Carbon v11 toggle switch matching the UI.
**Plans**: 2 created (2 complete)

### Phase 15: Notes & Highlights + Position-Stable Chunk Resizing
**Goal**: Readers can highlight text and attach notes (multi-color), browse/edit/delete/export them, see highlights while reading in RSVP, and have them persist locally and sync server-free via a separate `<md5>.notes.json`. Changing chunk size keeps the reader on the exact same word instead of jumping.
**Depends on**: Phase 14
**Requirements**: POS-01, POS-02, ANNO-01, ANNO-02, ANNO-03, ANNO-04, ANNO-05, ANNO-06
**Success Criteria** (what must be TRUE):
  1. Changing chunk size (picker, `[`/`]`) keeps the first word of the current chunk visible: the new active chunk contains the same token index as before (verified by test for every 1↔7 transition, mid-paragraph and at punctuation boundaries).
  2. Saved reading progress and resume are anchored to token index (not chunk index), so resuming with a different chunk size lands on the same word; legacy chunk-index records are migrated/handled.
  3. Annotations (`{id, bookId, startToken, endToken, locator, color, note?, createdAt, updatedAt}`) are stored in IndexedDB per book and survive reload.
  4. In the full-page pause view, selecting words offers Highlight (color choice) and Add Note; during RSVP, `B` highlights and `N` notes the current chunk.
  5. Highlighted words render with their color in the pause view and in the RSVP viewport without breaking the three-column anti-jitter pivot grid.
  6. A sidebar Notes panel lists annotations in reading order with jump-to, edit, and delete; notes export to Markdown.
  7. Annotations sync through `<md5>.notes.json` on all transports (local/WebDAV/GDrive) with per-annotation last-write-wins merge and tombstones for deletes; the `<md5>.json` state file is unchanged and stays < 15 KB.
  8. Vitest covers position mapping, annotation CRUD/storage, range math, merge, and Markdown export; typecheck + build clean.
**Plans**: 4 created (4 complete)

### Phase 16: Tauri-only, SQLite Storage & Syncthing Sync Hardening
**Goal**: The app ships only as a Tauri app (Linux Wayland + Android). All local data lives in one SQLite database, and reading progress plus notes sync between devices through a user-chosen Syncthing folder, including pulling remote state on open and merging Syncthing conflict copies, with no silent data loss.
**Depends on**: Phase 15
**Requirements**: PLAT-07, PLAT-08, STOR-03, STOR-04, STOR-05, SYNC-05, SYNC-06, SYNC-07, SYNC-08, SYNC-09, SYNC-10, QA-05
**Decision record (user, 2026-11-05)**: Browser/PWA target dropped. SQLite replaces IndexedDB. Syncthing is the only sync transport. This overrides the "installable offline PWA" line and the browser columns/gates in `AGENTS.md`, which must be updated in this phase.
**Success Criteria** (what must be TRUE):
  1. `AGENTS.md`, `PROJECT.md` and `REQUIREMENTS.md` reflect the decision: no browser/PWA target, SQLite storage, Syncthing-only sync. The Phase 6 gate no longer lists "browser".
  2. PWA artifacts (`public/manifest.webmanifest`, `public/sw.js`, service-worker registration) and web-only fallbacks (`localStorage` paths in the sync transports, "not in Tauri" branches) are removed. WebDAV and Google Drive transports and their tests are deleted.
  3. Storage uses SQLite through `tauri-plugin-sql` (MIT/Apache) behind a typed repository interface, with versioned SQL migrations and tables for books, progress, annotations (indexed on `book_id`) and analytics sessions (still capped at 200). IndexedDB and the localStorage analytics store are gone.
  4. On first launch after upgrade, any existing IndexedDB library/progress/annotations and localStorage analytics are imported into SQLite once, then marked migrated.
  5. Backup export/import still works against SQLite, with the same validation.
  6. A "Sync folder" setting picks the Syncthing directory. It is persisted and passed to the local transport. An empty path disables sync (no writes to `/`).
  7. Opening a book reads `<md5>.json` and `<md5>.notes.json`. If remote progress is newer it jumps there; notes are merged via the existing LWW + tombstones and written back. Notes also sync on pause/close.
  8. The JS→Rust `sync_write` argument mismatch (`contents` vs `content`) is fixed. Rust writes are atomic (write to a temp file in the same dir, fsync, rename). Temp files use a fixed pattern that `sync_list` skips and that is documented for `.stignore`.
  9. `*.sync-conflict-*` copies of `<md5>.json` / `<md5>.notes.json` are detected, merged (progress: newest `lastModified`; notes: per-annotation LWW), and deleted after a successful merge.
  10. `sync_list` returns only book state files (`<md5>.json`), excluding `.notes.json`, conflict copies and temp files.
  11. Android can read/write a Syncthing-Android folder (e.g. `/storage/emulated/0/Sync`) via the required storage permission/SAF path. Documented as statically verified only on this host.
  12. Housekeeping: duplicate `font-weight` lint error in `src/styles/app.css` fixed so `npm run lint` exits 0 on errors. Jitter gate wrapped in an npm script that starts Vite and runs `verify-rsvp.cjs` (dev-only use of a browser engine is fine). Stale requirement checkboxes and traceability reconciled.
  13. Vitest covers the repository layer (run against an in-process SQLite such as `sql.js` using the same migrations), the IndexedDB→SQLite migration, the sync folder setting, pull-on-open, notes sync wiring, conflict-file merge and list filtering. Typecheck, build and tests are clean.
  14. Rust changes (`tauri-plugin-sql` registration, atomic write, list filter, Android permissions) have `cargo test` cases but are marked "pending toolchain" since `cargo`/`tauri` are not installed on this host.
**Plans**: 5 created (5 complete)

### Phase 17: UI Polish, Syncthing Folder Picker & Font Rendering Clarity
**Goal**: Streamline Dashboard naming and view transition without empty grey screen, restore vim navigation (`H` for prev, remove 'H' badge from Dashboard), fix notes & highlights saving, remove themes and presets in favor of authentic Carbon dark mode, fix selection box colors and enforce sharp 0px corners, modernize subpanel header with icon-only back arrow and centered title, provide Syncthing directory picker with confirmation dialog locking, and optimize text rendering clarity for low-resolution / multi-monitor setups.
**Depends on**: Phase 16
**Requirements**: UI-05, CTRL-05, ANNO-07, SYNC-11, FONT-01
**Success Criteria** (what must be TRUE):
  1. "Reading Hub & Dashboard" is renamed to "Dashboard" everywhere (sidebar, header, aria labels).
  2. Switching to the Dashboard renders immediately without an empty grey screen flash.
  3. 'H' / 'h' no longer opens the Dashboard; it functions as vim navigation ('h' = prev chunk/word), and the Dashboard sidebar badge 'H' is removed.
  4. Notes and highlights save reliably from both the sidebar composer (via button click or Ctrl+Enter) and pause view, with SAMPLE_BOOK properly registered in SQLite.
  5. Themes and color presets are removed; Display & Typography preserves sharp Carbon dark styling.
  6. Selection dropdowns in Display & Typography have authentic dark theme colors (not light grey native OS dropdowns with white text).
  7. All boxes and dropdowns in Display & Typography have sharp corners (`border-radius: 0;`), with no unintended rounding.
  8. Sidebar submenu back navigation uses only a 32x32 arrow button without the "Back to Menu" text, and the submenu title is centered.
  9. Syncthing folder setting supports opening a directory picker dialog menu, plus a Lock/Unlock button with an interactive confirmation dialog.
  10. Text clarity on lower-resolution monitors is enhanced by removing forced grayscale antialiasing, enabling subpixel text rendering, optimizing layer compositing, and offering a Text Clarity configuration.
**Plans**: 3 created (3 complete, verified)

### Phase 18: Quality Hardening, Jitter Gate & Codebase Hygiene
**Goal**: Restore play/pause Space key toggle while preserving optional hold-to-read, ensure the Playwright jitter gate test (`verify-rsvp.cjs`) passes cleanly with zero jitter, resolve all 103 Biome lint warnings, modularize `src/main.ts` into isolated controllers, and synchronize requirements and documentation status.
**Depends on**: Phase 17
**Requirements**: ERGO-01, QA-01, QA-02, TECH-01, DOCS-01
**Success Criteria** (what must be TRUE):
  1. Space key toggles play/pause cleanly on tap without requiring continuous holding; `npm run test:jitter` passes with zero jitter (<0.05px) and correct WPM assertions.
  2. All 103 Biome lint warnings across `src/` and `tests/` are resolved; `npm run lint` reports 0 errors and 0 warnings.
  3. `src/main.ts` is modularized by extracting keyboard shortcuts and view routing into dedicated controllers, bringing `main.ts` under 350 lines.
  4. `AGENTS.md` and `.planning/REQUIREMENTS.md` reflect current truth, ticking off completed requirements and removing outdated caveats.
**Plans**: 4 created (4 complete, verified)

### Phase 19: Tauri Native Packaging & Platform Hardening
**Goal**: Verify native Linux bundle build via Tauri in `nix-shell`, implement renderer telemetry/diagnostics (`PLAT-06`), and configure the Android target with intent filtering (`PLAT-08`).
**Depends on**: Phase 18
**Requirements**: PLAT-01, PLAT-02, PLAT-03, PLAT-06, PLAT-08
**Success Criteria** (what must be TRUE):
  1. `tauri build` compiles and packages native Linux bundles (`.deb` / `.AppImage`) in `nix-shell` successfully.
  2. Renderer & GPU diagnostics command (`PLAT-06`) surfaces Wayland/DMABUF/software fallback status in the Dashboard system health card.
  3. Android project is initialized with Tauri v2 Android target, configured with Syncthing local folder permissions and `ACTION_SEND` intent filter for web/text clipping.
**Plans**: 2 created (2 complete, verified)

### Phase 20: Sync Conflict UI & Reading Precision
**Goal**: Build an interactive sync conflict resolution UI (`SYNC-04`), enhance EPUB foliate CFI round-trip precision (`ING-08`), and establish CI test coverage thresholds (`QA-04`).
**Depends on**: Phase 19
**Requirements**: SYNC-04, ING-08, QA-04
**Success Criteria** (what must be TRUE):
  1. Conflicting `<md5>.json` or `<md5>.notes.json` states present a side-by-side visual diff modal allowing the user to inspect differences and choose "Keep Local", "Accept Remote", or "Merge Both".
  2. Granular sub-paragraph CFI locators are preserved during EPUB ingestion and pause-view/RSVP synchronization.
  3. Vitest coverage configuration enforces 90%+ branch and statement thresholds on engine, storage, and sync modules.
**Plans**: 2 created (2 complete, verified)

### Phase 21: Linux File Chooser Schema Fix & In-App Native Dialogs
**Goal**: Eliminate the Linux WebKitGTK / GtkFileChooser fatal abort (`GLib-GIO-ERROR: Settings schema 'org.gtk.Settings.FileChooser' is not installed`) during file picker calls and replace all legacy browser dialogs (`window.confirm`, `window.alert`, `window.prompt`) across the UI with authentic Carbon v11 in-app dialogs.
**Depends on**: Phase 20
**Requirements**: PLAT-09, UI-06
**Success Criteria** (what must be TRUE):
  1. Opening file pickers (book import, backup restore, custom font) and folder pickers (Syncthing folder browse) on Linux Wayland/X11 never crashes with GLib missing schema errors.
  2. `src-tauri/src/main.rs` discovers Nix store and system GTK/desktop schemas and configures `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS` at process startup before GTK initializes.
  3. `shell.nix` explicitly provides `gsettings-desktop-schemas` and exports `GSETTINGS_SCHEMA_DIR` and `XDG_DATA_DIRS` for developer shells.
  4. A unified Carbon v11 dialog system (`src/ui/dialog.ts`) provides accessible, promise-based in-app modals for `showConfirmDialog`, `showAlertDialog`, and `showPromptDialog`.
  5. Deleting books in both Dashboard (`src/ui/hub-view.ts`) and Library Drawer (`src/ui/library-drawer.ts`) uses an in-app confirmation modal with a danger action button rather than `window.confirm`.
  6. All `alert()` and `prompt()` calls in `src/app/book-loader.ts`, `src/ui/library-drawer.ts`, `src/ui/typography.ts`, and `src/ui/sidebar.ts` are replaced with in-app dialogs; `git grep -E '(confirm|alert|prompt)\(' src/` returns zero browser dialog calls.
  7. Vitest test suite (`tests/ui/dialog.test.ts`) and Rust test suite pass cleanly with 100% green coverage on new dialog functionality.
**Plans**: 2 created (2 complete, verified)
**Status**: ✅ Complete

### Phase 22: Mobile Responsive Reader UI & Touch HUD
**Goal**: Redesign the mobile viewport (`<= 640px`, 360–412px phones) with a Hybrid thumb-friendly layout: keep Carbon drawers and Chunk/ORP pills while eliminating horizontal chunk/context clipping, replacing the cramped bottom bar with a `>=44px` transport & WPM slider/stepper deck, adding an unobtrusive on-stage pause/resume cue, and fixing `100dvh` / safe-area / full-width sidebar ergonomics without breaking desktop layout or the three-column anti-jitter ORP invariant.
**Depends on**: Phase 21
**Requirements**: MOB-01, MOB-02, MOB-03
**Success Criteria** (what must be TRUE):
  1. On a 360–412px mobile viewport, 1–4 word chunks up to `L_max ≈ 28` and dimmed context lines fit within the stage width with zero horizontal clipping (`scrollWidth <= innerWidth`) while keeping the three-column anti-jitter ORP pivot grid pinned (`<0.05px` variance in Playwright).
  2. On mobile (`<= 640px`), the bottom HUD presents a non-wrapping progress/time-left indicator, WPM slider + ±10 steppers with tap-to-type readout (50–1500), Chunk Size (`1–4w`) and Highlight (`ORP`/`Bionic`) quick-pills, and `>=44px` touch transport controls (`|< << ▶ >> >|`).
  3. When paused on mobile (with Pause View off), a subtle on-stage pause/resume indicator (`Paused` / `Resume`) guides tap/hold reading without blocking touch gestures (`touch.ts`).
  4. `#app` uses `100dvh` (with `100vh` fallback) and `env(safe-area-inset-*)`, and `.rsvp-sidebar` expands cleanly (`100vw`) with stacked Sync Folder controls on `<= 640px`, while desktop (`> 640px`) remains unchanged and clean.
  5. Vitest UI tests and a Playwright mobile viewport check (`390×844`) verify layout bounds, zero horizontal overflow, zero ORP jitter, and transport/WPM controls.
**Plans**: 3 created (3 complete, verified)
**Status**: ✅ Complete

### Phase 23: Critical Runtime Bug Fixes
**Goal**: Eliminate every P0 runtime bug uncovered by the empirical codebase review across ingestion, engine chunking, sync/storage integrity, pause-view/keyboard/dialog UI interactions, and Rust/Nix platform tooling.
**Depends on**: Phase 22
**Requirements**: FIX-01, FIX-02, FIX-03, FIX-04, FIX-05, FIX-06
**Success Criteria** (what must be TRUE):
  1. EPUB ingestion no longer crashes in a real Web Worker (DOM-dependent EPUB parsing runs cleanly without `ReferenceError: DOMParser is not defined`), nested blocks (`<blockquote><p>`, `<li><p>`) are not duplicated, and `.txt` / `text/plain` imports work end-to-end.
  2. Multi-column PDF normalization preserves column reading order through `groupLines` (no horizontal re-interleaving), `assignColumns` detects real gutters using horizontal `[x, x+width]` spans without falsely splitting single-column indents, and scanned-PDF OCR scales 300-DPI bboxes into 72-DPI page coordinates before `dropHeadersFooters` / `assignColumns`.
  3. `buildChunks` closes chunks at `token.paragraphEnd` so unpunctuated headings never merge with the next paragraph and `γ_para` cadence pauses always fire; `splitIntoParagraphs` preserves inline tags (`<em>`, `<a>`, `<strong>`) inside a single `<p>` and plain-text clipping HTML-escapes `<`/`>`.
  4. Deleted annotations sync tombstones via `getAllAnnotationsForBookIncludingDeleted` so deleted notes never resurrect; conflict resolution writes and verifies the winning state/notes *before* deleting `*.sync-conflict-*` copies and uses local SQLite progress as `localState`; `saveBook`/`getBook` persist `chapters`; deleting the currently active book resets active reader state cleanly without FK errors.
  5. `pause-view` stops `pointerdown`/`wheel` propagation so chapter scrolling and drag-to-select work inside `stage`, `chunkSpan` click guards non-collapsed selections, `attachKeyboardControls` ignores `Ctrl`/`Meta`/`Alt` shortcuts and suppresses keys behind open modals, `showConflictDialog(options)` 1-arg overload works, Dashboard `errorSummary` is safely rendered via `textContent`, and `body.is-reading` hover-reveal CSS works without `pointer-events: none` blocking hover.
  6. `src-tauri/tauri.conf.json` depends on `libgtk-3-0`, `flake.nix` uses `shellHook` + `gtk3` + `gsettings-desktop-schemas`, `fetch_via_curl` passes `-f`/`--fail` and `fetch_url` sets a timeout, and `detect_nvidia` / `apply_nvidia_guard` only apply `__NV_DISABLE_EXPLICIT_SYNC=1` when `WAYLAND_DISPLAY` is active.

### Phase 24: Performance, Settings Persistence & Security Hardening
**Goal**: Eliminate main-bundle bloat, per-frame reflows, quadratic pause-view/Dashboard bottlenecks, and paused write storms; persist Default Starting WPM and all reader/typography settings in SQLite; wire native Tauri file exports; and harden EPUB sanitization, Rust filesystem scoping, SQLite WAL/transactions, and close-time sync flush.
**Depends on**: Phase 23
**Requirements**: PERF-01, PERF-02, PERF-03, PERF-04, PERF-05
**Success Criteria** (what must be TRUE):
  1. `book-loader.ts` imports `ingestInWorker` directly from `../ingest/worker-client`, `tesseract.js` is lazy-loaded, worker transfers `[bytes.buffer]`, and `vite build` produces a main chunk well under 500 KB; MD5 hashing runs off the main thread.
  2. `viewport.ts` avoids per-frame forced synchronous reflows via `ResizeObserver` + threshold check; `pause-view.ts` uses `O(1)` paragraph/chunk indexing, delegated click listeners, and windowed/chapter rendering (no PDF page duplication); Dashboard stores/reads `paragraph_count` + `token_count` columns (no N+1 full-book JSON parses); `main.ts` caches tokenized book and debounces progress writes without firing undebounced notes sync on every paused keypress.
  3. "Default Starting WPM" (default 300) and all reader/typography preferences (font family, weight, size, letter spacing, reticle offset, context lines, Irlen tint, chunk size, highlight mode, Show on Pause) persist in SQLite `app_settings` and restore on launch; Sync Folder UI is deduplicated into one shared component synced across Sidebar and Dashboard; time-remaining uses actual remaining token count.
  4. Markdown note export and JSON backup export use `@tauri-apps/plugin-dialog` `save()` + native file write in Tauri; `importBackup` runs in a SQLite transaction; SQLite enables `PRAGMA journal_mode = WAL;`; app exit flushes sync via Tauri `onCloseRequested`.
  5. EPUB chapter HTML uses real `DOMPurify`; Rust `sync_*` commands enforce canonicalized sync-root path scoping against traversal; `discover_gsettings_schema_paths` short-circuits before scanning `/nix/store`; `get_platform_diagnostics` caches static probes; release CSP drops `localhost:5173`.

### Phase 25: Codebase Pruning, Offline Fonts, Spec Sync & CI
**Goal**: Remove unwired/obsolete code and dependencies, align typography dropdown and `AGENTS.md` to user-locked decisions (bundled `iA Writer Quattro` + system stacks, streamlined Phase 14 UI), unify on Biome with 0 warnings, fix Playwright E2E gates, and add GitHub Actions CI.
**Depends on**: Phase 24
**Requirements**: CLEAN-01, CLEAN-02, CLEAN-03, CLEAN-04, CLEAN-05
**Success Criteria** (what must be TRUE):
  1. Broken/unwired iframe `createWebViewClipper` and `browser-extension.ts` scaffolding, plus dropped browser-PWA fallbacks (`fetch()` CORS branch, `showDirectoryPicker`/`webkitdirectory`, `navigator.storage.estimate()`, multi-transport duck-typing), are removed.
  2. Unused npm deps (`eslint`, `prettier`, `.prettierrc`), unused Rust crates/plugins/commands (`anyhow`, `url`, `tauri-plugin-http`, `tauri-plugin-shell`, `tauri-plugin-opener`, `tauri-plugin-clipboard-manager`, `greet`, duplicate `check_android_intent`), unused icons (`iconPlay`..`iconSkipForward`), dead `PRESETS`/`createTypographyContent`/method aliases, and unreferenced static bold font files are removed; `sql-wasm.wasm` is excluded from Tauri production bundles.
  3. Typography dropdown lists only bundled `iA Writer Quattro` + honest system stacks, external/unbundled font references are removed from CSS, and `AGENTS.md` + stale docs are updated to reflect the streamlined Phase 14 UI (1–4 words, ORP / Bionic+ORP, chrome/context hidden during playback) and current Nix toolchain reality.
  4. Biome handles both lint and format with 0 errors and 0 warnings across `src/` and `tests/`; test-only global hooks are moved out of production code; `src/styles/app.css` is modularized.
  5. `verify-rsvp.cjs` is moved to `scripts/`, removes hardcoded user paths, fixes the false-positive `H` Hub assertion, and GitHub Actions CI runs typecheck, Biome, Vitest + coverage thresholds, and `cargo test`.
**Plans**: 5 executed (`25-01` through `25-05`, verified)
**Status**: ✅ Complete

### Phase 26: Real Android Tauri v2 Target & Share Intent Plugin
**Goal**: Make the Android Tauri v2 target genuinely buildable with a real JNI/Kotlin `ACTION_SEND` & `VIEW` intent bridge and properly gated desktop-only calls.
**Depends on**: Phase 25
**Requirements**: ANDR-01, ANDR-02
**Success Criteria** (what must be TRUE):
  1. `src-tauri/src/lib.rs` gates `window.open_devtools()` with `#[cfg(all(debug_assertions, desktop))]` and replaces the nonexistent `tauri::plugin::android::activity::AndroidActivity` import with a valid Tauri v2 Android plugin/JNI bridge (or clean `android` module) that compiles under Android targets.
  2. Android project scaffolding (`src-tauri/gen/android/` or documented repeatable init/patch script + manifest/Kotlin intent receiver) wires `ACTION_SEND` (`text/plain`) and `ACTION_VIEW` (EPUB/PDF) into `get_initial_shared_text` / runtime event delivery and passes Rust checks cleanly.
**Plans**: 2 executed (`26-01`, `26-02`, verified)
**Status**: ✅ Complete

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → ... → 22 → 23 → 24 → 25 → 26

[██████████] 100% (26/26 phases complete)