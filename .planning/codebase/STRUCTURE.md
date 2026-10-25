# Codebase Structure

**Analysis Date:** 2026-10-25

## Directory Layout

```
rsvp-reader/
├── src/                    # TypeScript frontend (engine, ingest, scraper, storage, sync, ui, utils)
│   ├── engine/             # Pure RSVP math + playback
│   ├── ingest/             # Document parsers (EPUB, PDF, OCR)
│   ├── scraper/            # Web clip intake (Readability)
│   ├── storage/            # IndexedDB + analytics
│   ├── sync/               # Server-free sync transports
│   ├── ui/                 # Viewport, typography, pause-view, library, touch, icons
│   ├── utils/              # MD5
│   ├── styles/             # app.css
│   ├── types/              # foliate-js.d.ts
│   ├── main.ts             # App entry / composition root
│   └── vite-env.d.ts
├── tests/                  # Vitest suites (20 files)
│   └── ingest/             # jsdom-env ingest tests (4 files)
├── src-tauri/              # Rust/Tauri shell
│   ├── src/                # main.rs, lib.rs
│   ├── capabilities/       # default.json (linux + android)
│   ├── android/            # AndroidManifest.xml
│   ├── icons/              # app icons
│   ├── build.rs
│   ├── Cargo.toml / Cargo.lock
│   └── tauri.conf.json
├── public/                 # Static assets (fonts, icon, manifest, sw.js)
├── scripts/                # install-git-hooks.mjs
├── .githooks/              # commit-msg hook
├── .opencode/              # GSD tooling (not app code)
├── dist/                   # Vite build output (gitignored)
├── index.html              # Web entry
├── package.json / package-lock.json
├── tsconfig.json / vitest.config.ts / vite.config.ts
├── commitlint.config.mjs
├── flake.nix / shell.nix
├── AGENTS.md               # Locked product/arch spec (source of truth)
└── verify-rsvp.cjs         # Playwright jitter gate
```

## Directory Purposes

**`src/engine/`:**
- Purpose: pure RSVP math and playback state machine
- Contains: `types.ts`, `tokenize.ts`, `chunk.ts`, `orp.ts`, `cadence.ts`, `wpm.ts`, `player.ts`
- Key files: `player.ts` (state machine), `tokenize.ts` (Segmenter), `chunk.ts` (boundary rules)

**`src/ingest/`:**
- Purpose: convert source documents into `DocumentBook`
- Contains: `types.ts`, `index.ts` (dispatcher), `epub.ts`, `pdf.ts`, `ocr.ts`
- Key files: `pdf.ts` (spatial normalizer + scanned fallback), `epub.ts` (DOMPurify + foliate-js)

**`src/scraper/`:**
- Purpose: web clip intake via Mozilla Readability
- Contains: `types.ts`, `index.ts` (dispatcher + fetch), `readability.ts`, `browser-extension.ts`, `webview-clipper.ts`

**`src/storage/`:**
- Purpose: IndexedDB library/progress + localStorage analytics
- Contains: `db.ts`, `analytics.ts`

**`src/sync/`:**
- Purpose: server-free cross-device sync
- Contains: `types.ts`, `index.ts`, `engine.ts`, `local.ts`, `webdav.ts`, `gdrive.ts`

**`src/ui/`:**
- Purpose: DOM factories and visual components
- Contains: `viewport.ts`, `typography.ts`, `pause-view.ts`, `library-drawer.ts`, `touch.ts`, `icons.ts`

**`src/utils/`:**
- Purpose: pure helpers
- Contains: `md5.ts` (RFC 1321 + `hashDocument`)

**`tests/`:**
- Purpose: Vitest suites
- Contains: 16 top-level `*.test.ts` + `tests/ingest/` (4 files)

**`src-tauri/`:**
- Purpose: Rust/Tauri shell
- Contains: `src/main.rs`, `src/lib.rs`, `Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`, `android/AndroidManifest.xml`

**`public/`:**
- Purpose: static assets served by Vite and the PWA
- Contains: `fonts/` (iA Writer Quattro), `icon.png`, `manifest.webmanifest`, `sw.js`

## Key File Locations

**Entry Points:**
- `index.html`: web entry (loads `/src/main.ts`)
- `src/main.ts`: app composition root
- `src-tauri/src/main.rs`: native entry (NVIDIA/Wayland guard)
- `src-tauri/src/lib.rs`: Tauri builder + command handlers

**Configuration:**
- `tsconfig.json`: strict TS config
- `vitest.config.ts`: two test projects
- `src-tauri/tauri.conf.json`: Tauri app config
- `src-tauri/capabilities/default.json`: permissions + platforms
- `flake.nix` / `shell.nix`: Nix dev shell
- `commitlint.config.mjs`: conventional commits

**Core Logic:**
- `src/engine/tokenize.ts`: `tokenizeParagraphs`, `estimateSyllables`
- `src/engine/chunk.ts`: `buildChunks`, `MAX_CHUNK_CHARS`
- `src/engine/orp.ts`: `orpPivotIndex`, `resolvePivot`
- `src/engine/cadence.ts`: `baseDurationMs`, `frameDurationMs`, `rampFactor`
- `src/engine/wpm.ts`: `clampWpm`, `stepWpm`, `setWpm`
- `src/engine/player.ts`: `createPlayer`, `createRealClock`
- `src/ingest/pdf.ts`: `dropHeadersFooters`, `assignColumns`, `groupLines`, `linesToParagraphs`, `isScannedPage`
- `src/ui/viewport.ts`: `createViewport`, `computeColumns`, `viewportStylesheet`

**Testing:**
- `tests/*.test.ts`: engine + storage + sync + scraper + viewport + touch
- `tests/ingest/*.test.ts`: PDF normalizer, OCR, dispatcher, types, benchmark

## Naming Conventions

**Files:**
- `kebab-case.ts` for multi-word modules (`pause-view.ts`, `library-drawer.ts`, `webview-clipper.ts`, `browser-extension.ts`)
- Single-word lowercase for single-concept modules (`chunk.ts`, `orp.ts`, `cadence.ts`, `wpm.ts`, `player.ts`, `tokenize.ts`, `viewport.ts`, `touch.ts`, `icons.ts`, `typography.ts`)
- `*.test.ts` for tests; co-located under `tests/` (not beside source)

**Directories:**
- lowercase, hyphenated only where needed (none currently hyphenated)

**Symbols:**
- `camelCase` functions/variables, `PascalCase` types/interfaces/classes, `UPPER_SNAKE` constants (`MAX_CHUNK_CHARS`, `WPM_MIN`, `DEFAULT_WPM`, `HIGHLIGHT_MODES`, `SYNC_STATE_MAX_BYTES`)
- Factory functions named `createX` / `attachX` (`createPlayer`, `createViewport`, `attachTouchControls`)
- Handle interfaces named `XHandle` / `XStudio` (`ViewportHandle`, `TypographyStudio`, `LibraryDrawerHandle`)

## Where to Add New Code

**New Feature:**
- Primary code: `src/<subsystem>/` matching the feature (engine math → `src/engine/`; new parser → `src/ingest/`; new intake route → `src/scraper/`)
- Tests: `tests/<name>.test.ts` (engine) or `tests/ingest/<name>.test.ts` (ingest, jsdom env)
- Wiring: `src/main.ts`

**New Component/Module:**
- Implementation: `src/ui/<name>.ts` exporting `createX` factory + `XHandle` interface
- Mount in `src/main.ts` (`root.append(...)`)

**Utilities:**
- Shared helpers: `src/utils/<name>.ts`

**Rust command:**
- Add `#[tauri::command]` in `src-tauri/src/lib.rs`, register in `generate_handler![...]`, invoke from TS via `@tauri-apps/api/core` `invoke`

## Special Directories

**`dist/`:**
- Purpose: Vite build output
- Generated: Yes (`npm run build`)
- Committed: No (gitignored)

**`src-tauri/target/`:**
- Purpose: Rust build output (tens of thousands of files)
- Generated: Yes
- Committed: No (gitignored)

**`src-tauri/gen/`:**
- Purpose: Tauri generated schemas (capabilities, ACL manifests)
- Generated: Yes
- Committed: No (gitignored) — present in working tree but gitignored

**`.opencode/`:**
- Purpose: GSD tooling, agents, commands, workflows, templates, SDK
- Generated: No (vendored tooling)
- Committed: Untracked in current status (`?? .opencode/`); not part of app code

**`public/fonts/`:**
- Purpose: bundled offline font files (iA Writer Quattro)
- Generated: No
- Committed: Yes

---
*Structure analysis: 2026-10-25*
