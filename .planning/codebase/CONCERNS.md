# Codebase Concerns

**Analysis Date:** 2026-10-25

## Tech Debt

**AGENTS.md is stale vs. actual codebase:**
- Issue: `AGENTS.md` declares "scaffold only… no `src/` and no app code yet" and "cargo/rustc/tauri NOT installed", but the repo now has ~56 source files, ~10.7k LOC, 20 passing test files, and a populated `src-tauri/target/`. The spec's status line misrepresents reality.
- Files: `AGENTS.md`
- Impact: Future agents/commands relying on AGENTS.md status will mis-scope work (e.g., assume nothing is implemented).
- Fix approach: Refresh the "Status" section of `AGENTS.md` to reflect Phase 1–6 implementation state and the build toolchain actually present.

**Ingest runs on the main thread despite the spec promising a Web Worker:**
- Issue: `ingest`, `ingestPdfSelectable`, and OCR run on the main thread. `AGENTS.md` says "Web Worker runs PDF.js" and "Divide book into 1,500-byte virtual locations". No worker file exists.
- Files: `src/ingest/index.ts`, `src/ingest/pdf.ts`, `src/ingest/epub.ts`, `src/ingest/ocr.ts`
- Impact: 500-page import gate (<1.5 s) risks jank/UI freeze; benchmark passes only because it measures parse time, not frame drops.
- Fix approach: Move ingest into a worker and post the `DocumentBook` back; keep the pure functions testable.

**God-object `main.ts`:**
- Issue: `src/main.ts` (632 lines) owns DOM shell, input wiring, render state machine, session analytics, file import, and library wiring.
- Files: `src/main.ts`
- Impact: Hard to test in isolation; changes risk cross-concern regressions.
- Fix approach: Extract input controller and render state machine into `src/ui/`; keep `main.ts` as composition root.

**Double render / double side effects in `rebuild`:**
- Issue: `createPlayer({ onFrame: render })` AND `player.subscribe(render)` both register `render`. Every emit fires `render` twice, so on pause `saveProgress` + `syncEngine.queueSave` run twice.
- Files: `src/main.ts` (rebuild, lines ~363–382)
- Impact: Duplicate IndexedDB writes and duplicate sync queue entries on every pause.
- Fix approach: Register `render` only once (either as `onFrame` or as subscriber, not both).

**Incomplete PDF paragraph grouping (`groupIntoParagraphs`):**
- Issue: Exported `groupIntoParagraphs` accumulates all lines into one paragraph and never splits on vertical gaps (code comments admit "We don't have per-line y"). The real pipeline uses `groupLines` + `linesToParagraphs`, so `groupIntoParagraphs` is dead code.
- Files: `src/ingest/pdf.ts` (`groupIntoParagraphs`)
- Impact: Dead/confusing API; if anyone calls it, output is one giant paragraph.
- Fix approach: Either delete it or implement per-line y tracking; add a test pinning behavior.

**3-column PDFs not handled:**
- Issue: `assignColumns` only detects a single largest horizontal gap → 1 or 2 columns. Spec says "detect vertical whitespace gutters on 2/3-column pages".
- Files: `src/ingest/pdf.ts` (`assignColumns`)
- Impact: 3-column PDFs sorted incorrectly.
- Fix approach: Iteratively detect gaps above a threshold, or detect 2 gutters.

**Hyphen rejoin regex is lossy:**
- Issue: `linesToParagraphs` does `.replace(/-\s+/g, '')`, deleting the hyphen and all following whitespace (joins words without a space).
- Files: `src/ingest/pdf.ts` (`linesToParagraphs`)
- Impact: "line-end-" + "hyphenated" becomes "line-endhyphenated" instead of "line-endhyphenated"? Actually loses the space entirely → merged token.
- Fix approach: Rejoin as `pending.slice(0,-1) + frag` (as `rejoinHyphens` does) and keep a space.

**Synthetic EPUB CFIs, no metadata extraction:**
- Issue: Locators are fabricated (`epubcfi(/6/${(i+1)*2})`); `title` taken from first chapter heading; author hardcoded `'Unknown'`. Real CFI tracking and OPF metadata parsing are not implemented.
- Files: `src/ingest/epub.ts` (`extractParagraphs`, `ingestEpub`)
- Impact: Sync/pause-view jump-back precision limited; library shows wrong title/author for many EPUBs.
- Fix approach: Parse OPF metadata for title/author; record real foliate CFI per paragraph.

**No PDF metadata extraction:**
- Issue: Title hardcoded `'PDF Document'`, author `'Unknown'`; PDF info dict not read.
- Files: `src/ingest/pdf.ts` (`ingestPdfSelectable`)
- Impact: Library titles are generic.
- Fix approach: Read `doc.getMetadata()` and use `info.Title`/`info.Author`.

**OCR path is a stub:**
- Issue: `renderPageToCanvas` returns a 1×1 canvas; `ingestScannedPage` runs Tesseract on it. The scanned-PDF fallback cannot actually OCR a real page.
- Files: `src/ingest/ocr.ts` (`renderPageToCanvas`)
- Impact: Scanned PDFs yield no text; "scanned PDF page OCRs accurately" gate unmet.
- Fix approach: Implement real 300-DPI render in the worker where DOM/canvas access exists; pass the rendered canvas in.

**Analytics unbounded growth:**
- Issue: `recordReadingSession` appends to a `localStorage` array with no cap or pruning.
- Files: `src/storage/analytics.ts`
- Impact: localStorage quota exhaustion over time; large parse cost on every read.
- Fix approach: Cap sessions (e.g., last N) or move to IndexedDB.

**Sync `flush` only saves if a pending timeout exists:**
- Issue: `flush(bookId)` only writes when `pendingSync.has(bookId)`. If auto-sync is disabled or no `queueSave` was called, closing the app loses the latest position. Also `flush()` iterates `lastKnownState` only via pending entries.
- Files: `src/sync/engine.ts` (`flush`)
- Impact: Progress loss on close in some paths.
- Fix approach: Track the latest state independently of pending timers and always persist on flush.

**Google Drive read has side effects + empty-body crash:**
- Issue: `findOrCreateFileId` creates an empty file on read (side effect); a newly created empty file then fails `response.json()` on an empty body.
- Files: `src/sync/gdrive.ts` (`findOrCreateFileId`, `read`)
- Impact: First-time read returns an error instead of `not-found`.
- Fix approach: Separate find from create; treat empty body as `not-found`.

**WebDAV `list()` namespace parsing is fragile:**
- Issue: `doc.querySelectorAll('d\\:displayname, displayname')` may miss elements depending on parser namespace handling.
- Files: `src/sync/webdav.ts` (`list`)
- Impact: Synced book list may be empty on some WebDAV servers.
- Fix approach: Use `getElementsByTagNameNS('DAV:', 'displayname')`.

**Rust commands are registered but `fs`/`md5` imports are loose:**
- Issue: `lib.rs` uses `fs::File` and `md5::compute` with `use std::fs;`/`use md5;` placed mid-file (lines 93–95) after command definitions; `hash_file_md5` reads the entire file into memory with no size cap beyond `min(10_000_000)` (the slice is taken after full read).
- Files: `src-tauri/src/lib.rs` (`hash_file_md5`)
- Impact: Memory spike reading large files; style/maintainability.
- Fix approach: Stream-hash the first 10 MB; move imports to top.

**NVIDIA guard does not auto-retry on EGL failure:**
- Issue: Spec says "if EGL display creation fails, the startup wrapper retries with `--disable-dmabuf`". `main.rs` only honors the flag when explicitly passed; nothing detects failure and retries.
- Files: `src-tauri/src/main.rs`
- Impact: App can still die on launch on some NVIDIA/Wayland setups unless the user passes the flag.
- Fix approach: Wrap `app_lib::run()` in a retry that sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` on failure.

**`tauri-bundler` floor unenforced:**
- Issue: Spec requires `tauri-bundler >= 2.10.0`; no version pin or assertion exists in the repo (Cargo.toml uses `tauri-build = "2"`; bundler is a CLI outside Cargo.lock). `cargo`/`tauri` are not installed on this host, so the bundler version cannot be verified here.
- Files: `src-tauri/Cargo.toml`, `flake.nix`
- Impact: Older bundlers hardcode `GDK_BACKEND=x11` → `EGL_BAD_PARAMETER` on newer AMD Mesa.
- Fix approach: Pin/verify the bundler in `flake.nix` and document the minimum in `AGENTS.md`; add a CI check.

**iA Writer Quattro font licensing:**
- Issue: `public/fonts/` bundles iA Writer Quattro (TTF/VF), but the approved bundled-family list in `AGENTS.md` is Merriweather, C059, Inglobal, Inter, JetBrains Mono, OpenDyslexic. iA Writer Quattro is a commercial font not in the approved list. `typography.ts` sets it as the default font family.
- Files: `public/fonts/iAWriterQuattro*.ttf`, `src/ui/typography.ts` (`FONT_STACKS`, default selection)
- Impact: Potential licensing violation if the font is not freely redistributable.
- Fix approach: Verify the font's license; either obtain redistribution rights, replace with an approved family, or remove from the bundle.

**No ESLint/Prettier:**
- Issue: No linting or formatting tooling is configured (verified: no config files, no dependencies).
- Files: repo root
- Impact: Style drift; only `tsc` strictness enforces correctness.
- Fix approach: Add ESLint + Prettier (or Biome) with the existing TS config; wire into `npm run` scripts.

**Playwright jitter gate is stale:**
- Issue: `verify-rsvp.cjs` queries `.play-toggle`, which does not exist in the DOM (the control is `.hold-trigger-btn` / `.wpm-readout`). The gate cannot pass as written.
- Files: `verify-rsvp.cjs`, `src/main.ts`
- Impact: Phase 3 "zero horizontal pixel jitter" gate is not actually exercised.
- Fix approach: Update selectors to current DOM (`.rsvp-viewport__cell--pivot`, `.hold-trigger-btn`) or rewrite the gate.

**CSP allows `unsafe-inline`/`unsafe-eval`:**
- Issue: `tauri.conf.json` CSP includes `'unsafe-inline'` and `'unsafe-eval'` for scripts/styles.
- Files: `src-tauri/tauri.conf.json`
- Impact: Weakens XSS protection in production.
- Fix approach: Tighten CSP for release builds; keep dev relaxation behind `devUrl`.

**`src/ui/touch.ts` wheel handler uses `e.preventDefault()` on a non-passive listener:**
- Issue: Registered with `{ passive: false }` so `preventDefault` works, but blocks page scroll globally on the stage. Minor UX concern on web.
- Files: `src/ui/touch.ts`
- Impact: Page cannot scroll when interacting with the stage in a browser.
- Fix approach: Scope wheel handling to the viewport element only.

**`src/main.ts` numeric WPM entry does not clamp `currentWpm`:**
- Issue: `wpmLabel` click handler sets `currentWpm = parsed` (raw) before `player.setWpm(parsed)` (which clamps). `currentWpm` can hold an out-of-range value.
- Files: `src/main.ts` (wpmLabel click handler)
- Impact: Stale speed shown in UI if clamping occurred.
- Fix approach: Set `currentWpm = player.getState().wpm` after `setWpm`.

**`@tauri-apps/api` is a devDependency but imported at runtime:**
- Issue: Dynamic imports of `@tauri-apps/api/core` are used in production code paths (`src/scraper/index.ts`, `src/sync/local.ts`, `src/main.ts` via library drawer). It is listed under `devDependencies`.
- Files: `package.json`, `src/scraper/index.ts`, `src/sync/local.ts`
- Impact: In a pure browser/PWA build, the module may not be bundled or may fail resolution depending on the bundler.
- Fix approach: Move `@tauri-apps/api` to `dependencies`.

**`src/storage/db.ts` `importBackup` trusts unvalidated JSON:**
- Issue: `importBackup` casts parsed JSON to `StoredBookRecord[]`/`ReadingProgressRecord[]` without validation and writes directly.
- Files: `src/storage/db.ts` (`importBackup`)
- Impact: Malformed or malicious backup corrupts the library.
- Fix approach: Validate shape (id/title/paragraphs) before writing; reject invalid entries.

**`pause-view.ts` dead `seekToChunk` branch:**
- Issue: `seekPlayer` checks for `seekToChunk`, which does not exist on `Player`; always falls back to `seek`.
- Files: `src/ui/pause-view.ts` (`seekPlayer`)
- Impact: Dead code; harmless.
- Fix approach: Remove the branch.

**Typography studio API surface bloat:**
- Issue: `TypographyStudio` exposes ~25 methods including many aliases (`setContext`/`setContextChunks`/`setContextData`, `setIrlen`/`setOverlay`/`toggleIrlen`).
- Files: `src/ui/typography.ts`
- Impact: Confusing contract; callers can use inconsistent names.
- Fix approach: Collapse to canonical names; keep aliases deprecated or remove.

## Known Bugs

**`groupIntoParagraphs` returns a single paragraph (documented above).**

**`verify-rsvp.cjs` references non-existent `.play-toggle` selector (documented above).**

**`assignColumns` 3-column mis-sort (documented above).**

## Security Considerations

**CSP relaxation (`unsafe-inline`/`unsafe-eval`):**
- Risk: XSS in webview.
- Files: `src-tauri/tauri.conf.json`
- Current mitigation: Tauri's default security; no remote content loaded except user URLs.
- Recommendations: Tighten for release; sanitize all clipped HTML (already done via DOMPurify).

**Untrusted EPUB/web HTML:**
- Risk: Script execution, XSS.
- Files: `src/ingest/epub.ts` (DOMPurify with `FORBID_TAGS`/`FORBID_ATTR`), `src/scraper/readability.ts` (DOMPurify)
- Current mitigation: Sanitization before DOM walk; scripts/iframes/forms forbidden.
- Recommendations: Also disable DOMPurify's default allowed tags more aggressively; verify no `javascript:` URLs in `href`/`src`.

**Sync credentials in memory:**
- Risk: WebDAV password / Google Drive token held in `WebDavSyncTransport`/`GoogleDriveSyncTransport` instances in memory.
- Files: `src/sync/webdav.ts`, `src/sync/gdrive.ts`
- Current mitigation: None (in-memory only, never persisted by the app).
- Recommendations: Acceptable for client-side; document that tokens are not persisted.

**Backup import trusts JSON:**
- Risk: Data corruption/injection.
- Files: `src/storage/db.ts` (`importBackup`)
- Current mitigation: None.
- Recommendations: Validate before writing.

## Performance Bottlenecks

**Main-thread ingest:**
- Problem: Large EPUB/PDF parsing blocks the UI.
- Files: `src/ingest/*`
- Cause: No worker.
- Improvement path: Move to a Web Worker; post `DocumentBook`.

**`hashDocument` allocates full padded buffer:**
- Problem: Up to ~10 MB+ allocation per import.
- Files: `src/utils/md5.ts` (`hashDocument`, `md5Bytes`)
- Cause: Allocates `padded` Uint8Array of padded length.
- Improvement path: Stream the MD5 over chunks (RFC 1321 supports incremental updates).

**Pause-view rebuilds DOM on every state change:**
- Problem: `content.textContent = ''` then rebuilds all paragraphs on every render while open.
- Files: `src/ui/pause-view.ts` (`render`)
- Cause: Full rebuild.
- Improvement path: Diff/update only the active-chunk highlight.

## Fragile Areas

**Anti-jitter viewport CSS contract:**
- Files: `src/ui/viewport.ts` (`viewportStylesheet`, `computeColumns`), `tests/viewport.test.ts`
- Why fragile: `grid-template-columns: 1fr auto 1fr`, `min-width: 0`, `overflow: hidden`, `white-space: pre` must remain exactly as pinned; any change reintroduces jitter.
- Safe modification: Run `tests/viewport.test.ts` and `verify-rsvp.cjs` after any CSS change.
- Test coverage: `tests/viewport.test.ts` pins CSS strings.

**Engine math (cadence/ORG/WPM):**
- Files: `src/engine/cadence.ts`, `src/engine/orp.ts`, `src/engine/chunk.ts`, `src/engine/wpm.ts`
- Why fragile: Locked spec values; "cleaning up" breaks behavior. A prior session shipped an inverted cadence formula (`W/60000` instead of `60000/W`) that passed unit tests but was wrong in integration.
- Safe modification: Change only with updated tests + integration verification.
- Test coverage: `tests/cadence.test.ts`, `tests/orp.test.ts`, `tests/chunk.test.ts`, `tests/wpm.test.ts`, `tests/player.test.ts`.

**`noUncheckedIndexedAccess` guards:**
- Files: all of `src/engine/`
- Why fragile: Removing a guard reintroduces `undefined`-as-value bugs.
- Safe modification: Keep guards; run `tsc --noEmit`.
- Test coverage: typecheck + unit tests.

**Sync state size limit (15 KB):**
- Files: `src/sync/types.ts` (`SYNC_STATE_MAX_BYTES`), transports
- Why fragile: Any new field on `SyncState`/`Bookmark` could push over the limit.
- Safe modification: Check `isSyncStateOversize` after adding fields; keep bookmarks bounded.
- Test coverage: `tests/sync.test.ts`.

## Scaling Limits

**localStorage analytics:**
- Current capacity: unbounded (browser quota ~5–10 MB)
- Limit: quota exhaustion → silent failure (catch ignores)
- Scaling path: Move to IndexedDB or cap sessions.

**IndexedDB library:**
- Current capacity: browser quota (often 50%+ of disk)
- Limit: large EPUBs (with embedded media) may exceed
- Scaling path: Store only text; stream media separately (not implemented).

**Sync state file:**
- Current capacity: 15 KB
- Limit: `SYNC_STATE_MAX_BYTES` (15,360 bytes)
- Scaling path: Do not add large fields; keep bookmarks bounded.

## Dependencies at Risk

**`foliate-js` (MIT, ^1.0.1):**
- Risk: Foliate is GPL-3.0; `foliate-js` is the MIT-licensed engine component. Verify the installed version's license matches.
- Impact: GPL contamination if the wrong package is used.
- Migration plan: Audit `node_modules/foliate-js/package.json` license; pin to MIT release.

**iA Writer Quattro font (license unverified):**
- Risk: Commercial font bundled without clear redistribution rights.
- Impact: Licensing violation.
- Migration plan: Replace with an approved family or remove.

**Tauri bundler (version unverified):**
- Risk: Older bundler breaks AMD Mesa Wayland.
- Impact: Linux launch failure.
- Migration plan: Pin bundler >= 2.10.0 in flake/CI.

## Missing Critical Features

**Web Worker for ingest:** Not implemented (spec Phase 2).

**Real scanned-PDF OCR:** `renderPageToCanvas` is a stub (spec Phase 2 gate).

**3-column PDF support:** Not implemented (spec Phase 2).

**EPUB metadata + real CFI locators:** Not implemented (spec Phase 2).

**Sync conflict UI / retry:** Fire-and-forget; no status surface (spec Phase 6).

**Playwright jitter gate in CI:** Manual script only; selectors stale (spec Phase 3 gate).

## Test Coverage Gaps

**Untested UI modules:**
- What's not tested: `src/ui/typography.ts`, `src/ui/pause-view.ts`, `src/ui/library-drawer.ts`
- Files: those
- Risk: Regressions in context view, theming, library import
- Priority: Medium

**Untested network transports:**
- What's not tested: `src/sync/webdav.ts`, `src/sync/gdrive.ts`
- Files: those
- Risk: Sync failures go unnoticed
- Priority: Medium

**Untested Rust shell:**
- What's not tested: all of `src-tauri/` (no Rust tests; `cargo` not installed here)
- Files: `src-tauri/src/*`
- Risk: NVIDIA guard, Android intent, sync fs unverified on this host
- Priority: High (cannot verify Phase 4–6 here)

**Untested extension template:**
- What's not tested: `src/scraper/browser-extension.ts` (string templates never executed)
- Files: `src/scraper/browser-extension.ts`
- Risk: Broken clipper
- Priority: Low

**Stale Playwright gate:**
- What's not tested: jitter (selectors broken)
- Files: `verify-rsvp.cjs`
- Risk: Phase 3 gate unverified
- Priority: High

---
*Concerns audit: 2026-10-25*
