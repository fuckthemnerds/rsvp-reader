# Phase 23 Research: Critical Runtime Bug Fixes

## Environment & Test Commands
- Node/npm and Cargo/Rust are provided via `nix-shell shell.nix`:
  - `nix-shell shell.nix --run 'npm run typecheck'`
  - `nix-shell shell.nix --run 'npm run lint'`
  - `nix-shell shell.nix --run 'npm test'` (43 test files / 649 tests)
  - `nix-shell shell.nix --run 'cd src-tauri && cargo test'` (9 tests)
  - `nix-shell shell.nix --run 'npm run test:jitter'`
  - `nix-shell shell.nix --run 'npm run test:mobile'`
- Working tree currently has 3 uncommitted user edits (`scripts/verify-mobile-rsvp.cjs`, `src/styles/app.css`, `src/ui/controls-bar.ts`) — do NOT revert or overwrite those changes unless making surgical targeted additions (e.g., `body.is-reading` hover fix in `src/styles/app.css`).

## Verified Root Causes & Exact Targets

### FIX-01: EPUB Worker Crash, Nested Block Duplication, and `.txt` Import
- **Worker crash**: `src/app/book-loader.ts:210` sends EPUBs to `ingestInWorker` (`src/ingest/worker-client.ts` -> `src/ingest/worker.ts`). Inside `src/ingest/epub.ts:85,120,518,521` and `foliate-js/epub.js`, `DOMParser` and `XMLSerializer` are required — both are `Window`-only and `undefined` in `DedicatedWorkerGlobalScope`.
  - Clean fix: either detect DOM availability (`typeof DOMParser === "undefined"`) in `worker-client.ts` (route EPUB on main thread or extract ZIP via `fflate` in worker and parse DOM on main thread; or parse EPUB on main thread while keeping PDF/OCR/ZIP heavy work off-thread, plus keep `ingestInWorker` routing `.txt` and `.pdf` in worker cleanly). Check `tests/ingest/worker-client.test.ts` and `tests/ingest/benchmark.test.ts` (<1.5s 500-page EPUB gate!).
- **Nested block duplication**: `src/ingest/epub.ts:391-394` runs `doc.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre")`. If an element has an ancestor or descendant block matching the same selector (e.g. `<blockquote><p>Hi</p></blockquote>` or `<li><p>Item</p></li>`), both outer and inner are emitted. Skip container blocks that contain nested matching block descendants (e.g. `if (node.querySelector("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre")) return;`).
- **`.txt` / `text/plain` import**: `src/ui/hub-view.ts:288` and `src/ui/library-drawer.ts:71` accept `.txt,text/plain`, but `src/ingest/index.ts:21-47` returns `unsupported-format`. Add plain-text ingestion branch (`lower.endsWith(".txt") || input.mime === "text/plain"`) splitting on blank lines (`/\r?\n\s*\r?\n/`) with `format: "text"` and `bookIdFromMd5(input.md5Hex)`. Check `tests/ingest/dispatcher.test.ts` so existing tests keep passing and new `.txt` tests pass!

### FIX-02: Multi-Column PDF Normalization & 300-DPI OCR Coordinate Scaling
- **`groupLines` destroys column order**: `src/ingest/pdf.ts:222-225` calls `assignColumns` then `groupLines(ordered, lineHeight)`. `groupLines` (`src/ingest/pdf.ts:285`) re-sorts all items by `a.y - b.y || a.x - b.x`, collapsing 2-column and 3-column pages into interleaved horizontal lines!
  - Fix: `assignColumns` should return column-grouped items (or preserve column index / group lines *per column* before flattening columns left-to-right), while preserving backward-compatible `assignColumns(items, pageWidth)` return shape `{ items, columns }` (plus optional `columnGroups?: PdfTextItem[][]` or a `groupLinesByColumn` helper) so `tests/ingest/pdf.normalizer.test.ts` stays compatible and gains end-to-end 2-column and 3-column `assignColumns -> groupLines -> linesToParagraphs` tests!
- **Span-based gutter detection**: `src/ingest/pdf.ts:60-77` compares gaps between `item.x` starts (`pageWidth * 0.05`). A 36pt paragraph indent on a 612pt single-column page exceeds 30.6pt and falsely triggers a 2-column split. Use horizontal coverage intervals `[x, x + Math.max(width, fontSize * 0.5)]` (merge overlapping intervals across the page, then find vertical whitespace gutters wider than threshold separating disjoint x-clusters with meaningful vertical overlap / item counts). Verify against existing 2-column and 3-column fixtures in `tests/ingest/pdf.normalizer.test.ts`!
- **300-DPI OCR bbox scaling**: `src/ingest/pdf.ts:194-209` renders scanned pages at 300 DPI (`scale = 300 / 72`) via `renderPageToCanvas(page, 300)`, so `ocrResult.lines[i].bbox` is in 300-DPI canvas pixels, while `viewport` (`src/ingest/pdf.ts:156`) is 72 DPI (`scale: 1`). Multiply `viewport.width`/`viewport.height` by `300 / 72` (or divide `ocrItems` coords by `300 / 72`) before passing to `dropHeadersFooters` and `assignColumns`!

### FIX-03: Chunk `paragraphEnd` Boundaries & Readability Inline-Tag Splitting
- **Chunk `paragraphEnd` boundary**: `src/engine/chunk.ts:75-84` (`closeReasonAfter`) checks `wordCount >= size`, `token.punctuation !== "none"`, `token.endsLine`, but NOT `token.paragraphEnd`. Adding `if (token.paragraphEnd) return "line";` (or `"paragraph"`) ensures unpunctuated headings and paragraph tails never merge into the next paragraph AND `cadence.ts:246` always sees `last.paragraphEnd === true`! Check `tests/chunk.test.ts` for any test expecting cross-paragraph merging without punctuation.
- **Readability `splitIntoParagraphs`**: `src/scraper/readability.ts:156-202` walks text nodes and flushes whenever `isBlockElement(node.parentElement)`. For `<p>Hello <em>world</em> today.</p>`, `"Hello "` has parent `<p>` and flushes immediately as its own paragraph!
  - Fix: track the closest ancestor block element (`closestBlock(node.parentElement)`) and flush only when the closest block ancestor changes (or query leaf block elements directly, avoiding nested block duplication). Check `tests/scraper.test.ts` and `tests/scraper.corpus.test.ts`.
- **Plain-text HTML escaping**: `src/scraper/index.ts:61,123` and `src/scraper/readability.ts:117,128` interpolate raw text into `<p>${p}</p>`. Escape `&`, `<`, `>` before wrapping in `<p>`.

### FIX-04: Annotation Tombstone Sync, Safe Conflict Resolution, SQLite Chapters, Active-Book Deletion
- **Tombstones**: `src/storage/db.ts:344` already exports `getAllAnnotationsForBookIncludingDeleted(bookId)`. In `src/app/book-loader.ts:90,180,363,384,402` and `src/main.ts:187`, pass all annotations including soft-deleted tombstones to `syncNotesWithRemote` (while keeping UI/render/pause-view/notes-panel filtering `deletedAt === undefined`, or storing active annotations separately from sync payload).
- **Safe conflict cleanup & local baseline**:
  - In `src/sync/conflicts.ts`: in `resolveStateConflicts` (`L235-244`) and `resolveNotesConflicts` (`L295-309`), write merged state/notes FIRST and verify success before deleting conflict files. In `resolveInteractiveConflict` (`L331,359`), check `const writeRes = await transport.write(winnerState); if (!writeRes.ok) throw ...` (or skip deleting conflict files on failure).
  - In `src/app/book-loader.ts:107-126`: construct `localState` from local SQLite `saved` (not `existingRemote.state`) when calling `checkAndPromptConflicts`!
- **Persist `chapters` in SQLite**: Add migration v2 in `src/storage/migrations.ts` (`ALTER TABLE books ADD COLUMN chapters TEXT NOT NULL DEFAULT '[]';`), update `saveBook`, `getBook`, `exportBackup`, and `importBackup` in `src/storage/db.ts` to serialize/deserialize `book.chapters`.
- **Deleting active book**: Add `onDeleteBook?: (bookId: string) => Promise<void> | void` callback on `HubViewOptions` and `LibraryDrawerOptions` (wired in `src/main.ts` / `src/app/book-loader.ts`). When the deleted book matches `currentBookId`, pause playback, call `syncEngine.delete(bookId)` if configured, and load the next remaining book (or `SAMPLE_BOOK`) so `saveProgress` never hits a SQLite foreign-key error.

### FIX-05: Pause-View Event Isolation, Keybinding Guards, Dialog & XSS Fixes, Hover CSS
- **Pause-view vs `stage` touch/wheel**: In `src/ui/pause-view.ts`, attach `pointerdown`, `pointermove`, `pointerup`, `wheel`, and `contextmenu` stop-propagation listeners on `element` (when open) so `touch.ts` attached to `stage` cannot `preventDefault()` drag-selection or hijack wheel scrolling into WPM changes. Also add non-collapsed selection check to `chunkSpan` click handler (`src/ui/pause-view.ts:309-313`).
- **Keybindings**: In `src/ui/key-bindings.ts:97-108`, return early if `keyboardEvent.ctrlKey || keyboardEvent.metaKey || keyboardEvent.altKey` OR if an open modal exists (`document.querySelector('.rsvp-confirm-dialog-backdrop, .rsvp-conflict-modal') !== null`). In `src/ui/dialog.ts` and `src/ui/conflict-dialog.ts`, call `ev.stopPropagation()` on `Escape`/`Enter` in `handleKey`.
- **1-arg `showConflictDialog`**: Fix `src/ui/conflict-dialog.ts:355-363` to call `createConflictDialog({ ...opts, onResolve, onCancel })` with 1 argument instead of passing `opts` twice.
- **Dashboard XSS**: In `src/ui/hub-view.ts:534-538`, build `syncMeta` using DOM nodes + `textContent` instead of `innerHTML` interpolation of `data.sync.errorSummary`.
- **Hover-reveal CSS**: In `src/styles/app.css:145-162`, remove `pointer-events: none` from `body.is-reading .top-bar` and `body.is-reading .controls-wrapper` (on hover-capable desktop devices) so `:hover` actually triggers and reveals the bars while reading; keep `pointer-events: none` inside `@media (hover: none), (max-width: 640px)` for mobile! Verify `npm run test:mobile` still passes 100%!

### FIX-06: Rust & Nix Platform Fixes
- `src-tauri/tauri.conf.json:44`: change `"libgtk-4-1"` to `"libgtk-3-0"`.
- `flake.nix`: fix `SHELL_HOOK =` -> `shellHook =`, replace `gtk4` with `gtk3`, add `gsettings-desktop-schemas` + export `GSETTINGS_SCHEMA_DIR`/`XDG_DATA_DIRS` (matching `shell.nix`), remove duplicate `librsvg` in `libraryPath`.
- `src-tauri/src/lib.rs`:
  - `fetch_via_curl` (`L52-78`): pass `"-f"` (`--fail`) so HTTP 4xx/5xx error pages return `Err` instead of `Ok(html)`.
  - `fetch_url` (`L87-90`): add `.timeout(std::time::Duration::from_secs(15))` to `reqwest::Client::builder()`.
  - `detect_nvidia` / `main.rs` (`L14, L310-332`): `detect_nvidia_on_wayland()` in `main.rs` (or a dedicated helper `is_wayland_session() && detect_nvidia()`) must check `WAYLAND_DISPLAY` is set and non-empty before setting `__NV_DISABLE_EXPLICIT_SYNC=1`. Add a Rust unit test covering X11 vs Wayland guard behavior without racing env vars!
