# RSVP Reader

## What This Is

RSVP Reader is a cross-platform Rapid Serial Visual Presentation speed reader (Linux Wayland on AMD+NVIDIA and Android) built from a single TypeScript + Tauri v2 codebase (browser/PWA target dropped in Phase 16). It tokenizes source documents with `Intl.Segmenter`, groups them into punctuation-aware multi-word chunks, and displays them at a fixed ORP reticle with cadence-weighted timing, plus a full-page context view on pause. It ingests EPUB/MOBI/AZW3/FB2, selectable and scanned PDFs, web clips (four routes), and plain text, storing everything locally in SQLite (`tauri-plugin-sql`) with server-free sync via Syncthing local folder.

## Core Value

If everything else fails, the RSVP viewport must keep the pivot glyph pinned to a fixed pixel column with zero horizontal jitter while chunks advance — that single invariant is what makes RSVP reading tolerable.

## Requirements

### Validated

<!-- Inferred from existing codebase (see .planning/codebase/). -->
- ✓ RSVP engine: Segmenter tokenizer, multi-word chunker (1–7, punctuation/line/width stops), ORP pivot math, cadence controller, WPM step/clamp/numeric entry (default 300) — `src/engine/*`
- ✓ Three-column anti-jitter ORP grid with code-point offsets — `src/ui/viewport.ts`
- ✓ Typography studio: variable font-weight slider 300–800 step 25, font size/spacing, reticle offset, 1–3 dimmed context lines, 10 presets, Irlen overlays, local font import — `src/ui/typography.ts`
- ✓ Pause-view full-page context with word click-to-jump and page-on-pause toggle — `src/ui/pause-view.ts`
- ✓ SQLite storage (`tauri-plugin-sql`) + reading progress + backup export/import — `src/storage/db.ts`
- ✓ Reading analytics (sessions, aggregate stats) — `src/storage/analytics.ts`
- ✓ Server-free sync engine with Syncthing local folder transport and 15 KB state cap — `src/sync/*`
- ✓ EPUB ingestion via foliate-js + DOMPurify (script-disabled) — `src/ingest/epub.ts`
- ✓ PDF selectable-text path with header/footer drop, column assignment, hyphen rejoin, paragraph breaks — `src/ingest/pdf.ts`
- ✓ PDF scanned-page detection (<15 selectable chars + raster image) + Tesseract OCR fallback + per-page cache — `src/ingest/ocr.ts`, `src/ingest/pdf.ts`
- ✓ Four web-clip routes through Mozilla Readability — `src/scraper/*`
- ✓ Tauri v2 shell: NVIDIA/Wayland guard, `--disable-dmabuf`, Android Share Intent + file association, capabilities for linux+android — `src-tauri/*`
- ✓ Touch/hold-to-read controller + keyboard input map — `src/ui/touch.ts`, `src/main.ts`
- ✓ PWA manifest + service worker (dropped in Phase 16; Tauri-only)
- ✓ 403 passing Vitest tests across 20 files — `tests/`

### Active

<!-- Goals for this work (closing gaps from .planning/codebase/CONCERNS.md). -->
- [ ] Move ingest (EPUB/PDF/OCR) off the main thread into a Web Worker so 500-page imports stay <1.5 s without UI jank
- [ ] Implement real 300-DPI scanned-PDF OCR (`renderPageToCanvas` is a stub)
- [ ] Support 3-column PDFs in `assignColumns`
- [ ] Extract real EPUB metadata (title/author) and record real foliate CFIs per paragraph
- [ ] Extract PDF metadata (title/author) from the info dict
- [ ] Fix lossy hyphen rejoin in `linesToParagraphs` (`/-\s+/g` deletes the space)
- [ ] Remove dead `groupIntoParagraphs` or implement it correctly
- [ ] Fix double-render in `rebuild` (render registered as both `onFrame` and subscriber)
- [ ] Make sync `flush` always persist the latest state (not only when a timer is pending); surface sync status/retry
- [ ] Fix Google Drive read side-effect/empty-body crash; harden WebDAV `list()` namespace parsing
- [ ] Resolve iA Writer Quattro font licensing (not in approved bundle list) or replace it
- [ ] Pin/verify `tauri-bundler >= 2.10.0` in flake/CI and add a Rust test harness
- [ ] Add auto-retry on EGL failure in the NVIDIA/Wayland guard
- [ ] Tighten CSP for release builds (drop `unsafe-inline`/`unsafe-eval`)
- [ ] Move `@tauri-apps/api` to `dependencies`; validate backup import shape
- [ ] Fix stale Playwright jitter gate selectors (`verify-rsvp.cjs`)
- [ ] Add ESLint/Prettier (or Biome) and wire into scripts
- [ ] Cap analytics growth (localStorage unbounded) or move to IndexedDB
- [ ] Stream-hash the first 10 MB in Rust instead of reading the whole file

### Out of Scope

- Flutter/Dart secondary path — not started; do not begin unless reopened by the user
- GPL-3.0 code reuse from Ember/Foliate — licensing hard rule (MIT/Apache only)
- Server-side sync backend — server-free by design (local folder / WebDAV / Google Drive app folder)
- Split-native GTK4 + Compose apps — <20% code reuse, no browser target

## Context

- Brownfield project: ~56 source files, ~10.7k LOC, 20 test files (403 tests passing), Tauri shell present.
- Codebase map: `.planning/codebase/` (STACK, INTEGRATIONS, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, CONCERNS).
- Locked product spec: `AGENTS.md` (source of truth for engine math, input map, typography, phase gates).
- `cargo`/`rustc`/`tauri` are not installed on this host, so Phases 4–6 (Tauri builds, Android packaging, Wayland/NVIDIA guard) cannot be verified here; `src-tauri/target/` exists from a prior build.
- Web research/search providers (Brave/Firecrawl/Exa) are not configured in this environment.
- WebDAV/Google Drive sync is user-credential-driven; no OAuth refresh logic implemented.

## Constraints

- **Tech stack**: Tauri v2 + TypeScript + Vite; no UI framework (imperative DOM) — locked
- **Licensing**: MIT/Apache dependencies only — hard rule
- **Engine math**: Tokenizer/chunker/ORP/cadence/WPM formulas are locked; do not "clean up"
- **Anti-jitter**: Three-column grid (`1fr auto 1fr`, `min-width: 0`, `overflow: hidden`, `white-space: pre`) is load-bearing
- **Sync state**: `<md5>.json` must stay under 15 KB (15,360 bytes)
- **Wayland**: `tauri-bundler >= 2.10.0` floor; capabilities must list `linux` + `android`
- **TypeScript**: strict with `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `verbatimModuleSyntax`
- **Package manager**: npm owns the lockfile; Bun may run scripts but must not install
- **Commits**: Conventional Commits 1.0.0, enforced by `.githooks/commit-msg`

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Tauri v2 + TS + Vite (fork speeedy) | <20% code reuse for split-native; Linux Wayland + Android focus (browser/PWA dropped in Phase 16) | — Complete |
| Server-free sync (Syncthing local folder) | Low-maintenance, no backend ops, SQLite-backed | — Complete |
| Basic ORP default highlight; 5 modes | Product decision 1 | — Pending |
| Punctuation stops mandatory in chunker | Product decision 2 | — Pending |
| Selectable PDF text primary, OCR fallback | Product decision 3 | — Pending |
| WPM steps of 10, numeric entry 50–1500, default 300 | Product decision 5 | — Pending |
| `commit_docs: false` | User chose local-only planning docs | — Pending |
| Granularity: fine | User chose fine-grained phases | — Pending |
| Model profile: smart | User chose two-model split | — Pending |

---
*Last updated: 2026-10-25 after initialization*