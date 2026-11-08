# RSVP Reader

## What This Is

RSVP Reader is a cross-platform Rapid Serial Visual Presentation speed reader (Linux Wayland on AMD+NVIDIA and Android) built from a single TypeScript + Tauri v2 codebase (browser/PWA target dropped in Phase 16). It tokenizes source documents with `Intl.Segmenter`, groups them into punctuation-aware multi-word chunks, and displays them at a fixed ORP reticle with cadence-weighted timing, plus a full-page context view on pause. It ingests EPUB/MOBI/AZW3/FB2, selectable and scanned PDFs, web clips (four routes), and plain text, storing everything locally in SQLite (`tauri-plugin-sql`) with server-free sync via Syncthing local folder.

## Core Value

If everything else fails, the RSVP viewport must keep the pivot glyph pinned to a fixed pixel column with zero horizontal jitter while chunks advance — that single invariant is what makes RSVP reading tolerable.

## Requirements

### Validated

<!-- Inferred from existing codebase and completed phases 1-18. -->
- ✓ RSVP engine: Segmenter tokenizer, multi-word chunker (1–7, punctuation/line/width stops), ORP pivot math, cadence controller, WPM step/clamp/numeric entry (default 300) — `src/engine/*`
- ✓ Three-column anti-jitter ORP grid with code-point offsets verified by Playwright (<0.05px) — `src/ui/viewport.ts`, `verify-rsvp.cjs`
- ✓ Worker-thread ingest offloading EPUB/PDF/OCR from main thread (500-page benchmark <1.5 s) — `src/ingest/*`
- ✓ 300-DPI real scanned PDF OCR with spatial normalization and caching — `src/ingest/ocr.ts`
- ✓ 3-column PDF detection, info dictionary metadata, and lossless hyphen rejoining — `src/ingest/pdf.ts`
- ✓ EPUB OPF metadata extraction and paragraph CFI tracking — `src/ingest/epub.ts`
- ✓ Typography studio: variable font-weight slider 300–800, size/spacing, reticle offset, 1–3 context lines, dark theme styling — `src/ui/typography.ts`
- ✓ Pause-view full-page context with word click-to-jump, selection toolbar, and page-on-pause toggle — `src/ui/pause-view.ts`
- ✓ SQLite storage (`tauri-plugin-sql`) with migrations, typed repository, and legacy IndexedDB import — `src/storage/db.ts`
- ✓ Server-free Syncthing local folder sync with atomic writes, pull-on-open, push-on-pause, and conflict file resolution — `src/sync/*`
- ✓ Notes & multi-color highlights with sidebar drill-down manager and Markdown export — `src/ui/sidebar.ts`, `src/storage/export-notes.ts`
- ✓ Position-stable chunk resizing anchored to token index — `src/engine/chunk.ts`, `src/main.ts`
- ✓ Dedicated Dashboard full-page view, navigation sidebar, and sample primer book — `src/ui/hub-view.ts`
- ✓ Web scraper pipeline (4 routes via Mozilla Readability) — `src/scraper/*`
- ✓ Modular keyboard event router and shortcut dispatcher — `src/ui/key-bindings.ts`
- ✓ Biome zero-warning linting and strict TypeScript — `biome.json`, `tsconfig.json`
- ✓ 569 passing Vitest tests across 38 files and 3 passing Rust tests — `tests/`, `src-tauri/`

### Active

<!-- Remaining roadmap goals (Phases 19-20). -->
- [ ] Phase 19: Tauri Native Packaging & Platform Hardening (Linux Wayland bundle build via nix-shell, GPU/Wayland diagnostics telemetry PLAT-06, Android target setup with storage permissions & ACTION_SEND intent filter PLAT-08)
- [ ] Phase 20: Sync Conflict UI & Reading Precision (Interactive visual sync conflict resolution UI SYNC-04, deep Foliate CFI round-trip positioning ING-08, and CI coverage enforcement QA-04)

### Out of Scope

- Flutter/Dart secondary path — not started; do not begin unless reopened by the user
- GPL-3.0 code reuse from Ember/Foliate — licensing hard rule (MIT/Apache only)
- Server-side sync backend — server-free by design (local folder / WebDAV / Google Drive app folder)
- Split-native GTK4 + Compose apps — <20% code reuse, no browser target

## Context

- Brownfield project: ~57 source files, 38 test files (569 tests passing), 3 Rust unit tests passing.
- Codebase map: `.planning/codebase/` (STACK, INTEGRATIONS, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, CONCERNS).
- Locked product spec: `AGENTS.md` (source of truth for engine math, input map, typography, phase gates).
- Rust toolchain and tests accessible via `nix-shell shell.nix` (`npm run test:rust`).
- Web research/search providers (Brave/Firecrawl/Exa) are not configured in this environment.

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
| Basic ORP default highlight; 5 modes | Product decision 1 | — Complete |
| Punctuation stops mandatory in chunker | Product decision 2 | — Complete |
| Selectable PDF text primary, OCR fallback | Product decision 3 | — Complete |
| WPM steps of 10, numeric entry 50–1500, default 300 | Product decision 5 | — Complete |
| `commit_docs: false` | User chose local-only planning docs | — Complete |
| Granularity: fine | User chose fine-grained phases | — Complete |
| Model profile: smart | User chose two-model split | — Complete |

---
*Last updated: 2026-11-08 after Phase 18 quality hardening*