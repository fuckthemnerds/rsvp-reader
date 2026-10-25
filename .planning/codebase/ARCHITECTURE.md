<!-- refreshed: 2026-10-25 -->
# Architecture

**Analysis Date:** 2026-10-25

## System Overview

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                         UI Shell (src/main.ts)                              │
│  top bar · controls HUD · stage · hold-to-read · keyboard/touch input       │
├──────────────┬──────────────┬──────────────┬──────────────┬────────────────┤
│  Viewport    │ Typography   │ Pause View   │ Library      │ Touch          │
│ src/ui/      │ Studio       │ (context)    │ Drawer       │ Controller     │
│ viewport.ts  │ typography.ts│ pause-view.ts│ library-      │ touch.ts       │
│              │              │              │ drawer.ts    │                │
└──────┬───────┴──────┬───────┴──────┬───────┴──────┬───────┴────────┬───────┘
       │              │              │              │                │
       ▼              ▼              ▼              ▼                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                     RSVP Engine (src/engine/)                               │
│   tokenize → buildChunks → resolvePivot → frameDurationMs → createPlayer     │
│   types · tokenize · chunk · orp · cadence · wpm · player                   │
└────────┬────────────────────────────┬────────────────────────────┬──────────┘
         │                            │                            │
         ▼                            ▼                            ▼
┌──────────────────┐       ┌──────────────────────┐        ┌──────────────────┐
│  Ingest (src/    │       │  Storage (src/       │        │  Sync (src/sync/)│
│  ingest/)        │       │  storage/)           │        │  engine · local  │
│  epub · pdf ·    │       │  IndexedDB ·         │        │  · webdav ·      │
│  ocr · types     │       │  analytics           │        │  gdrive          │
└────────┬─────────┘       └──────────┬───────────┘        └────────┬─────────┘
         │                            │                            │
         ▼                            ▼                            ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Scraper (src/scraper/) — readability · browser-extension · webview-clipper │
└────────────────────────────┬────────────────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Tauri v2 Rust Shell (src-tauri/) — fs · http · shell · dialog ·          │
│  clipboard · Android Share Intent · NVIDIA/Wayland guard (main.rs)         │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| `main.ts` | App bootstrap, DOM shell, input wiring, render state machine, session analytics | `src/main.ts` |
| Viewport | Anti-jitter three-column ORP grid, paint-only textContent writes | `src/ui/viewport.ts` |
| Typography Studio | Font family/weight/size/spacing, reticle offset, context lines, presets, Irlen overlays | `src/ui/typography.ts` |
| Pause View | Full-page context on pause, word click-to-jump | `src/ui/pause-view.ts` |
| Library Drawer | Book list, file import, URL clip, backup export/import | `src/ui/library-drawer.ts` |
| Touch Controller | Hold-to-read, swipe gestures, wheel | `src/ui/touch.ts` |
| Engine | Tokenize, chunk, ORP pivot, cadence timing, WPM, playback state machine | `src/engine/*` |
| Ingest | EPUB/PDF/selectable/OCR → `DocumentBook` | `src/ingest/*` |
| Scraper | Web clips via Readability → `WebClipBook` | `src/scraper/*` |
| Storage | IndexedDB library + progress + analytics | `src/storage/*` |
| Sync | Server-free cross-device state sync (local/WebDAV/GDrive) | `src/sync/*` |
| Utils | Pure MD5 (RFC 1321) for book IDs | `src/utils/md5.ts` |

## Pattern Overview

**Overall:** Single-page imperative TypeScript app (no framework) hosted in a Tauri v2 webview or browser; pure functional engine modules + imperative UI factories.

**Key Characteristics:**
- Engine modules are pure: no module state, no timers, no DOM. All side effects live in `main.ts` and UI factories.
- UI is built with `document.createElement` and factory functions returning handles (`createViewport`, `createPlayer`, etc.).
- Discriminated-result types (`IngestResult`, `SyncResult`, `WebClipResult`) instead of thrown errors for expected failures.
- Dependency injection of time via `PlayerClock` so playback is testable without real timers.

## Layers

**UI Shell (`src/main.ts` + `src/ui/`):**
- Purpose: render state, capture input, orchestrate engine/storage/sync
- Location: `src/main.ts`, `src/ui/*`
- Contains: DOM construction, event handlers, render state machine
- Depends on: engine, ingest, storage, sync, scraper
- Used by: browser/Tauri webview entry point

**Engine (`src/engine/`):**
- Purpose: pure RSVP math and playback state machine
- Location: `src/engine/*`
- Contains: tokenizer, chunker, ORP, cadence, WPM, player
- Depends on: nothing (only `./types`)
- Used by: UI shell, pause-view, typography (context chunks)

**Ingest (`src/ingest/`):**
- Purpose: convert source documents into `DocumentBook`
- Location: `src/ingest/*`
- Contains: EPUB (foliate-js + DOMPurify), PDF selectable + OCR fallback, dispatcher
- Depends on: engine types, utils/md5
- Used by: UI shell (file import), library drawer (URL clip)

**Scraper (`src/scraper/`):**
- Purpose: web clips via Mozilla Readability
- Location: `src/scraper/*`
- Contains: readability wrapper, browser extension template, WebView clipper, dispatcher
- Depends on: ingest types, utils/md5
- Used by: UI shell (`fetchAndIngestUrl`), library drawer (URL paste)

**Storage (`src/storage/`):**
- Purpose: IndexedDB library/progress + localStorage analytics
- Location: `src/storage/*`
- Contains: `db.ts`, `analytics.ts`
- Depends on: ingest types, engine types
- Used by: UI shell

**Sync (`src/sync/`):**
- Purpose: server-free cross-device state sync
- Location: `src/sync/*`
- Contains: engine (debounce/conflict), local (Tauri fs / localStorage), webdav, gdrive
- Depends on: engine types, ingest types (via md5 id)
- Used by: UI shell (`render` triggers `queueSave` on pause)

**Rust Shell (`src-tauri/`):**
- Purpose: native capabilities (fs, http, shell, dialog, clipboard, Android intent, Wayland guard)
- Location: `src-tauri/src/*`
- Contains: `main.rs` (NVIDIA/Wayland guard + `--disable-dmabuf`), `lib.rs` (commands + plugin init)
- Depends on: tauri 2, plugins, reqwest, tokio, md5
- Used by: frontend via `@tauri-apps/api` invoke (dynamic import)

## Data Flow

### Primary Request Path (read/play)

1. `rebuild()` in `src/main.ts` calls `tokenizeParagraphs(paragraphs)` (`src/engine/tokenize.ts`)
2. `buildChunks(tokens, wordsPerChunk)` (`src/engine/chunk.ts`) produces `Chunk[]`
3. `createPlayer({ chunks, clock, wpm, highlightMode, onFrame: render })` (`src/engine/player.ts`)
4. On `play()`, player schedules frames via injected `PlayerClock`; each fired frame advances `chunkIndex`, updates ramp `frameIndex`, calls `render(state)`
5. `render` paints `viewport.render(chunk, highlightMode)` (three-column grid) and updates context lines via `typography.setContextChunks`

### Ingest → display

1. File import → `handleFileImport` → `hashDocument(bytes)` (MD5 first 10 MB) → `ingest()` dispatcher (`src/ingest/index.ts`)
2. EPUB: `ingestEpub` (foliate-js + DOMPurify sanitize) → `DocumentBook`; PDF: `ingestPdfSelectable` (PDF.js + spatial normalizer + OCR fallback for scanned pages)
3. `saveBook` to IndexedDB → `loadDocumentBook` → `rebuild` (tokenize + chunk + player)

### Sync on pause/close

1. `render` on pause calls `saveProgress` (IndexedDB) and `syncEngine.queueSave(SyncState)` (debounced 1000 ms)
2. `beforeunload` calls `syncEngine.flush()` → transport `write` enforces ≤15 KB (`SYNC_STATE_MAX_BYTES`)
3. Transport: local (Tauri fs / localStorage) / WebDAV PUT / Google Drive PATCH

### Pause-view context rendering

1. `pauseView.toggle()` (or auto-mode on pause) opens the panel
2. `render(state)` maps paragraphs → chunks via locator matching, highlights the active chunk word
3. Clicking a word calls `player.seek(chunkIndex)` to jump the RSVP position

## Key Abstractions

**`DocumentBook` / `Paragraph` / `Chapter` (`src/ingest/types.ts`):**
- Purpose: unified engine-ready document contract shared by all parsers
- Examples: `src/ingest/epub.ts`, `src/ingest/pdf.ts`, `src/scraper/webview-clipper.ts`
- Pattern: discriminated `IngestResult` / `WebClipResult` (`ok: true | false`)

**`Token` / `Chunk` / `SourceLocator` (`src/engine/types.ts`):**
- Purpose: flat, locator-carrying token array and multi-word frames
- Examples: `src/engine/tokenize.ts`, `src/engine/chunk.ts`
- Pattern: `readonly` interfaces; `SourceLocator` is a discriminated union (cfi/pdf/web-clip)

**`Player` / `PlayerClock` (`src/engine/player.ts`):**
- Purpose: injected-clock playback state machine
- Examples: `createPlayer`, `createRealClock`
- Pattern: factory returning interface; at most one pending timer invariant

**`PivotGeometry` / `ViewportColumns` (`src/engine/types.ts`, `src/ui/viewport.ts`):**
- Purpose: three-column split anchoring the ORP pivot at `containerWidth / 2`
- Examples: `resolvePivot`, `computeColumns`
- Pattern: code-point (not UTF-16) offsets throughout

**`SyncTransportImpl` (`src/sync/types.ts`):**
- Purpose: common read/write/delete/list contract for local/WebDAV/GDrive
- Examples: `src/sync/local.ts`, `src/sync/webdav.ts`, `src/sync/gdrive.ts`
- Pattern: transport-specific classes with factory functions

## Entry Points

**`index.html` → `src/main.ts`:**
- Location: `index.html` line 13 (`<script type="module" src="/src/main.ts">`)
- Triggers: browser/Tauri webview load
- Responsibilities: build DOM shell, wire input, initial `rebuild()`, resume last book from IndexedDB, check Android share intent

**Tauri Rust `main()` (`src-tauri/src/main.rs`):**
- Location: `src-tauri/src/main.rs:49`
- Triggers: native app launch
- Responsibilities: apply NVIDIA/Wayland guard + `--disable-dmabuf`, then `app_lib::run()`

**`app_lib::run()` (`src-tauri/src/lib.rs`):**
- Location: `src-tauri/src/lib.rs:2`
- Triggers: called by `main()`
- Responsibilities: register plugins, invoke handlers, setup (devtools in debug, Android intent note)

**Vite dev server (`npm run dev`):**
- Location: `vite.config.ts`
- Triggers: developer
- Responsibilities: HMR dev server on `:5173` (referenced by `tauri.conf.json` `devUrl`)

## Architectural Constraints

- **Threading:** Single-threaded JS event loop for the frontend; Rust commands run on Tauri's async runtime (tokio). Heavy ingest (EPUB/PDF) is documented as running in a Web Worker in production, but the current code runs on the main thread.
- **Global state:** Module-level singletons: `segmenter` (`src/engine/tokenize.ts`), `dbInstance` (`src/storage/db.ts`), OCR `cache` (`src/ingest/ocr.ts`), `FONT_STACKS`/`PRESETS`/`IRLLEN` (`src/ui/typography.ts`).
- **Circular imports:** None observed; import graph is layered (engine ← ingest/scraper/storage/sync ← ui ← main).
- **Anti-jitter invariant:** The three-column grid (`grid-template-columns: 1fr auto 1fr`, `min-width: 0`, `overflow: hidden`, `white-space: pre`) in `src/ui/viewport.ts` is load-bearing; collapsing it into one centered span reintroduces jitter. `tests/viewport.test.ts` pins the CSS strings.
- **Code-point indexing:** All offsets (ORP, viewport, tokenizer) are Unicode code points, never UTF-16 units. Mixing the two is a latent bug.
- **Strict TS:** `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` force explicit `undefined` handling; engine code does this (e.g. `chunks[chunkIndex]` guards).

## Anti-Patterns

### Single-threaded ingest on the main thread
**What happens:** EPUB/PDF parsing and OCR run synchronously-ish on the main thread despite AGENTS.md promising a Web Worker.
**Why it's wrong:** 500-page EPUB/PDF import target is <1.5 s; main-thread parsing blocks the UI and risks jank.
**Do this instead:** Move `ingest`/`ingestPdfSelectable` into a worker and post the `DocumentBook` back, as the spec describes. No worker exists yet.

### God-object `main.ts`
**What happens:** `src/main.ts` (632 lines) owns DOM shell, input wiring, render state machine, session analytics, file import, and library wiring.
**Why it's wrong:** Hard to test in isolation; any change risks regressions across concerns.
**Do this instead:** Extract input controller and render-state machine into `src/ui/` modules; keep `main.ts` as composition root only.

### `any`-free but loose casts in ingest
**What happens:** `epub.ts` casts `epub as { sections?: ... }` and `section as { createDocument?: ... }`; `pdf.ts` casts `it as { str?: unknown }`.
**Why it's wrong:** Bypasses type safety at the untrusted-input boundary where it matters most.
**Do this instead:** Define foliate-js/PDF.js types (a `src/types/foliate-js.d.ts` exists but is minimal) and narrow with type guards.

### Fire-and-forget sync
**What happens:** `queueSave` uses `setTimeout` + `.catch(() => {})`; `flush` swallows errors.
**Why it's wrong:** Sync failures are invisible; no retry or user feedback.
**Do this instead:** Surface sync status in the UI and retry with backoff.

## Error Handling

**Strategy:** Discriminated result types for expected failures; thrown `Error`/`RangeError` for invariant violations.

**Patterns:**
- `IngestResult = { ok: true; book } | { ok: false; error: IngestError }` (`src/ingest/types.ts`)
- `SyncResult = { ok: true; state } | { ok: false; error: SyncError }` (`src/sync/types.ts`)
- `WebClipResult` analogous (`src/scraper/types.ts`)
- Engine functions throw `RangeError` on invalid input (`clampWpm`, `stepWpm`, `baseDurationMs`, `buildChunks` assert)
- UI catches and `alert()`s (`handleFileImport`, library drawer)
- Empty/destroyed guards return early rather than throw (player is a background activity)

## Cross-Cutting Concerns

**Logging:** `console` only in TS; Tauri `tauri-plugin-log` (Info) on native side. No request IDs or structured logs.

**Validation:** Input validation at engine boundaries (WPM range, chunk size 1–7, finite numbers). No schema validation of parsed EPUB/PDF/HTML content beyond DOMPurify sanitization.

**Authentication:** None for app; user-supplied tokens for sync transports only.

---
*Architecture analysis: 2026-10-25*
