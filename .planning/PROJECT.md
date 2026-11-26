# RSVP Reader

## What This Is

RSVP Reader is a cross-platform Rapid Serial Visual Presentation speed reader (Linux Wayland on AMD + NVIDIA and Android) built from a single TypeScript + Tauri v2 codebase (browser/PWA target dropped in Phase 16). It tokenizes source documents with `Intl.Segmenter`, groups them into punctuation- and paragraph-aware multi-word chunks, and displays them at a fixed ORP reticle with cadence-weighted timing, plus a full-page chapter context view on pause. It ingests EPUB/MOBI/AZW3/FB2, selectable and scanned PDFs, web URLs (native Rust HTTP) and pasted/shared plain text, storing everything locally in SQLite (`tauri-plugin-sql` with WAL mode) with server-free sync via Syncthing local folder.

## Core Value

If everything else fails, the RSVP viewport must keep the pivot glyph pinned to a fixed pixel column with zero horizontal jitter while chunks advance — that single invariant is what makes RSVP reading tolerable.

## Requirements

### Validated

<!-- Verified through Phases 1–26. -->
- ✓ RSVP engine: `Intl.Segmenter` tokenizer, multi-word chunker (1–7 engine / 1–4 streamlined UI, punctuation/line/paragraph/width stops), ORP pivot math, cadence controller, WPM step/clamp/numeric entry (default 300) — `src/engine/*`
- ✓ Three-column anti-jitter ORP grid with `ResizeObserver` zero-reflow sizing verified by Playwright (`<=0.05px` desktop + mobile viewports) — `src/ui/viewport.ts`, `scripts/verify-rsvp.cjs`, `scripts/verify-mobile-rsvp.cjs`
- ✓ Worker-thread ingest offloading EPUB/PDF/OCR & 10 MB MD5 hashing from main thread (main bundle < 250 KB, 500-page benchmark < 1.5 s) — `src/ingest/*`
- ✓ 300-DPI scanned PDF OCR with 72-DPI coordinate scaling, spatial normalization, and caching — `src/ingest/ocr.ts`
- ✓ Multi-column PDF gutter detection with `[x, x+width]` spans, metadata extraction, and lossless hyphen rejoining — `src/ingest/pdf.ts`
- ✓ EPUB OPF metadata extraction, `DOMPurify` HTML sanitization, and paragraph CFI tracking — `src/ingest/epub.ts`
- ✓ Typography studio: bundled offline `iA Writer Quattro` + system stacks + local font import, variable font-weight slider 300–800, size/spacing, reticle offset, Default Starting WPM (300), Irlen tint overlays, Text Clarity modes, all persisted in SQLite `app_settings` — `src/ui/typography.ts`, `src/storage/settings.ts`
- ✓ Pause-view chapter context with click-to-seek, drag-to-select annotation toolbar, windowed/chapter rendering, and "Show on Pause" switch — `src/ui/pause-view.ts`
- ✓ SQLite storage (`tauri-plugin-sql`, WAL mode, transactional backup import/export, book count columns, native save dialogs) — `src/storage/*`
- ✓ Server-free Syncthing local folder sync with canonicalized `set_sync_root` path scoping, atomic writes, pull-on-open, close flush (`onCloseRequested`), tombstone notes sync, and interactive conflict resolution dialog — `src/sync/*`, `src/ui/conflict-dialog.ts`
- ✓ Mobile-responsive UI & touch HUD (360px–960px portrait & landscape, zero horizontal overflow) — `src/ui/touch.ts`, `src/styles/mobile.css`
- ✓ Native Web scraping & text sharing (Readability + `DOMPurify`, Rust `fetch_url` + `curl -fsL`, Android `ACTION_SEND`/CLI intake) — `src/scraper/*`
- ✓ Biome zero-warning lint & format + strict TypeScript + GitHub Actions CI (`frontend`, `rust`, `android-check`, `e2e`) + expanded coverage gates — `biome.json`, `tsconfig.json`, `vitest.config.ts`, `.github/workflows/ci.yml`
- ✓ Android Tauri v2 target & Share/View intent bridge: `ShareIntentPlugin.kt` + `src-tauri/src/share_intent.rs` (`ACTION_SEND` text/URL/EPUB/PDF & `ACTION_VIEW` with allowlisted `read_shared_file` and warm-start `shared-intent` events), `#[cfg(all(debug_assertions, desktop))]` devtools gating, idempotent `scripts/patch-android-project.mjs`, and `docs/android-build.md`

### Active

- None — all 26 roadmap phases complete (`93/93` requirements verified)

### Out of Scope

- Flutter/Dart secondary path — not started; do not begin unless reopened by the user
- GPL-3.0 code reuse from Ember/Foliate — licensing hard rule (MIT/Apache only)
- Server-side sync backend — server-free by design (Syncthing local folder)
- Split-native GTK4 + Compose apps — <20% code reuse

## Context

- Complete TypeScript + Rust application with 701 Vitest tests across 48 files, 19 Rust unit tests, and desktop/mobile Playwright E2E gates.
- Locked product spec: `AGENTS.md` (source of truth for engine math, streamlined UI, input map, typography, and Wayland/Android traps).
- Rust toolchain and Node/Biome accessible via `nix-shell shell.nix`.

## Constraints

- **Tech stack**: Tauri v2 + TypeScript + Vite; no UI framework (imperative DOM) — locked
- **Licensing**: MIT/Apache dependencies only (`iA Writer Quattro` OFL 1.1) — hard rule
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
| Tauri v2 + TS + Vite (fork speeedy) | <20% code reuse for split-native; Linux Wayland + Android focus (browser/PWA dropped in Phase 16) | Complete |
| Server-free sync (Syncthing local folder) | Low-maintenance, no backend ops, SQLite WAL-backed | Complete |
| Streamlined Phase 14 UI (1–4w, ORP/Bionic+ORP, hide context while playing) | Focus on reading clarity on desktop & mobile | Complete |
| Bundled `iA Writer Quattro` + honest system stacks | Offline-first, zero unbundled CDN font promises | Complete |
| Punctuation & paragraph stops mandatory | Prevent heading merges & fire `γ_para` breath cleanly | Complete |
| WPM steps of 10, numeric entry 50–1500, default 300 | Persisted in SQLite `app_settings` | Complete |
| `commit_docs: false` | User chose local-only planning docs | Complete |

---
*Last updated: 2026-11-26 after Phase 26 completion (all 26 roadmap phases verified)*
